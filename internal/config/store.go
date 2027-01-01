package config

import (
	"errors"
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/SpherePrime/CLI/vendordeps/catwalk/pkg/catwalk"
	hyperp "github.com/SpherePrime/CLI/internal/agent/hyper"
	"github.com/SpherePrime/CLI/internal/agent/primeai"
	"github.com/SpherePrime/CLI/internal/env"
	"github.com/SpherePrime/CLI/internal/home"
	"github.com/SpherePrime/CLI/internal/lock"
	"github.com/SpherePrime/CLI/internal/oauth"
	"github.com/SpherePrime/CLI/internal/oauth/copilot"
	"github.com/SpherePrime/CLI/internal/oauth/hyper"
	"github.com/SpherePrime/CLI/internal/oauth/openai"
	"github.com/SpherePrime/CLI/vendordeps/tidwall/gjson"
	"github.com/SpherePrime/CLI/vendordeps/tidwall/sjson"
	"github.com/SpherePrime/CLI/vendordeps/x/sync/singleflight"
)

// configLockDeadline bounds how long lockConfig waits for the
// cross-process flock before giving up. A few seconds is plenty for
// honest contention; longer suggests something is wedged.
const configLockDeadline = 5 * time.Second

// refreshLockDeadline bounds how long RefreshOAuthToken waits for the
// per-provider cross-process refresh lock. It must exceed the token
// exchange HTTP timeout (30s) so that a peer mid-exchange is given time
// to finish and publish its result, which we then adopt instead of
// running our own exchange. Running our own would reuse an
// already-rotated refresh token and trip the provider's reuse detection,
// revoking the whole token family.
const refreshLockDeadline = 45 * time.Second

// credentialWriteLockDeadline bounds how long a credential write (e.g.
// storing the token from a fresh interactive login) waits for the
// per-provider refresh lock. It is deliberately shorter than
// refreshLockDeadline because a user is watching: if a peer is wedged we
// would rather write and risk a rare clobber than hang the UI.
const credentialWriteLockDeadline = 10 * time.Second

// fileSnapshot captures metadata about a config file at a point in time.
type fileSnapshot struct {
	Path    string
	Exists  bool
	Size    int64
	ModTime int64 // UnixNano
}

// RuntimeOverrides holds per-session settings that are never persisted to
// disk. They are applied on top of the loaded Config and survive only for
// the lifetime of the process (or workspace).
type RuntimeOverrides struct {
	SkipPermissionRequests bool
	GameDev                *bool
	StrictVerify           *bool
	// EnabledChannels lists the MCP servers opted in as channels for this
	// session (via the --channels flag). A server present in MCP config only
	// pushes channel events when it also appears here. Entries may be written
	// as "server:<name>" or as a bare "<name>".
	EnabledChannels []string
	// Models records the model choices made in this instance, whether
	// persisted or not. They are reapplied after a config reload so that a
	// selection made here always outranks whatever the shared config file
	// happens to hold — see pinPreferredModelLocked.
	Models map[SelectedModelType]SelectedModel
}

// ConfigStore is the single entry point for all config access. It owns the
// pure-data Config, runtime state (working directory, resolver, known
// providers), and persistence to both global and workspace config files.
//
// mu serialises all config file mutations (SetConfigFields,
// RemoveConfigField, RefreshOAuthToken) to prevent both in-process
// goroutine races and, together with the shared lock.File, cross-process
// races on the config file.
//
// writeMu serialises every operation that produces a new in-memory Config:
// the typed copy-on-write mutators (SetCompactMode, UpdatePreferredModel,
// ...) and ReloadFromDisk. Typed mutators take Lock; autoReload takes
// TryLock so a write triggered re-entrantly during a reload (e.g.
// configureProviders calling RemoveConfigField) skips the nested reload
// instead of deadlocking. This is what lets published Configs be treated
// as immutable: a mutator clones, mutates the clone, and swaps it in under
// writeMu rather than mutating the live Config in place.
type ConfigStore struct {
	config             *Config
	workingDir         string
	resolver           VariableResolver
	globalDataPath     string   // global config anchor: ~/.config/prime/prime.json
	workspacePath      string   // .prime/prime.json
	loadedPaths        []string // config files that were successfully loaded
	knownProviders     []catwalk.Provider
	pendingDiscovery   []discoveredModelUpdate
	overrides          RuntimeOverrides
	trackedConfigPaths []string                // unique, normalized config file paths
	snapshots          map[string]fileSnapshot // path -> snapshot at last capture

	// configMu guards the config pointer field against concurrent
	// readers (Config) and the writeMu-serialised swap (setConfig). It
	// protects the pointer word only; the pointed-to Config is treated
	// as immutable once published, since both reloads and typed mutators
	// build a fresh Config rather than mutating the live one.
	configMu sync.RWMutex

	mu      sync.Mutex   // serialises config file writes
	writeMu sync.RWMutex // serialises in-memory config production (mutators + reload); RLock for readers

	// refreshSF collapses concurrent in-process OAuth refreshes for the
	// same provider into a single attempt. Combined with the per-provider
	// cross-process refresh lock, it ensures only one token exchange runs
	// at a time. See RefreshOAuthToken.
	refreshSF singleflight.Group

	// exchangeToken performs the provider-specific OAuth token exchange.
	// It is a field so tests can substitute a fake exchange without making
	// real network calls. Production code leaves it nil, and exchange falls
	// back to the real provider clients.
	exchangeToken func(ctx context.Context, providerID, refreshToken string) (*oauth.Token, error)

	// fetchOpenAIModels fetches the ChatGPT model catalog. A field for the
	// same reason as exchangeToken: tests stub it to avoid network calls,
	// production leaves it nil and refetchOpenAIModels calls the real one.
	fetchOpenAIModels func(ctx context.Context, token *oauth.Token) ([]catwalk.Model, error)

	// authSignalMu guards authSignals, which maps provider IDs to
	// channels that WaitForTokenChange blocks on. SignalAuthComplete
	// closes the channel to unblock waiters; a new channel is created
	// on the next wait.
	authSignalMu sync.Mutex
	authSignals  map[string]chan struct{}

	discoveryHookMu       sync.Mutex
	onBackgroundDiscovery func()
}

func (s *ConfigStore) SetOnBackgroundDiscovery(fn func()) {
	if s == nil {
		return
	}
	s.discoveryHookMu.Lock()
	s.onBackgroundDiscovery = fn
	s.discoveryHookMu.Unlock()
}

func (s *ConfigStore) backgroundDiscoveryHook() func() {
	if s == nil {
		return nil
	}
	s.discoveryHookMu.Lock()
	fn := s.onBackgroundDiscovery
	s.discoveryHookMu.Unlock()
	return fn
}

// Config returns the pure-data config struct (read-only after load).
//
// The pointer read is guarded by configMu so it can never tear against
// the reload swap in reloadFromDiskLocked. Reloads build a brand-new
// Config and swap it in rather than mutating the live one, so holding the
// returned pointer stays safe even across a concurrent reload — the reader
// keeps reading its (now immutable) snapshot.
func (s *ConfigStore) Config() *Config {
	s.configMu.RLock()
	defer s.configMu.RUnlock()
	return s.config
}

// setConfig atomically swaps the active config pointer under configMu.
// Used by the reload path; in-place field mutators leave the pointer
// untouched and run under mu instead.
func (s *ConfigStore) setConfig(cfg *Config) {
	s.configMu.Lock()
	defer s.configMu.Unlock()
	s.config = cfg
}

// WorkingDir returns the current working directory.
func (s *ConfigStore) WorkingDir() string {
	return s.workingDir
}

// Resolver returns the variable resolver.
func (s *ConfigStore) Resolver() VariableResolver {
	s.writeMu.RLock()
	defer s.writeMu.RUnlock()
	return s.resolver
}

// Resolve resolves a variable reference using the configured resolver.
func (s *ConfigStore) Resolve(key string) (string, error) {
	s.writeMu.RLock()
	r := s.resolver
	s.writeMu.RUnlock()
	if r == nil {
		return "", fmt.Errorf("no variable resolver configured")
	}
	return r.ResolveValue(key)
}

// KnownProviders returns the list of known providers.
func (s *ConfigStore) KnownProviders() []catwalk.Provider {
	s.writeMu.RLock()
	defer s.writeMu.RUnlock()
	return s.knownProviders
}

// RefetchHyperProvider re-fetches the Hyper provider catalog from the
// remote API and updates the in-memory known providers list and config.
// This is called after OAuth authentication completes so the latest
// models are available without restarting.
func (s *ConfigStore) RefetchHyperProvider(ctx context.Context) error {
	// Build a fresh client that reads the API key from the live config,
	// not the stale snapshot captured at startup. The syncer's original
	// client closes over the startup config and would send an expired
	// token after OAuth re-authentication.
	freshClient := realHyperClient{
		baseURL:    hyperp.BaseURL(),
		resolveKey: func() string { return resolveHyperAPIKey(s.Config()) },
	}
	hyperSyncer.SetClient(freshClient)

	hyperProvider, err := hyperSyncer.Refetch(ctx)
	if err != nil {
		return fmt.Errorf("failed to refetch Hyper provider: %w", err)
	}
	if hyperProvider.ID == "" {
		return nil
	}

	s.writeMu.Lock()
	defer s.writeMu.Unlock()

	// Replace or insert the Hyper entry in knownProviders.
	found := false
	for i, p := range s.knownProviders {
		if string(p.ID) == string(hyperProvider.ID) {
			s.knownProviders[i] = hyperProvider
			found = true
			break
		}
	}
	if !found {
		s.knownProviders = append([]catwalk.Provider{hyperProvider}, s.knownProviders...)
	}

	// Update the Hyper provider config with the refreshed model list
	// and endpoint. Use cloneForWrite so readers always see a consistent
	// snapshot (the store's contract forbids in-place config mutation).
	nc := s.config.cloneForWrite()
	if pc, ok := nc.Providers.Get(string(hyperProvider.ID)); ok {
		pc.Models = hyperProvider.Models
		if hyperProvider.APIEndpoint != "" {
			pc.BaseURL = hyperProvider.APIEndpoint
		}
		nc.Providers.Set(string(hyperProvider.ID), pc)
	}
	s.setConfig(nc)

	// Also update the memoized provider list so callers of
	// config.Providers() (e.g. the models dialog) see fresh data.
	UpdateProviderInList(hyperProvider)

	s.SetupAgents()
	return nil
}

func (s *ConfigStore) PrimeAIModelAccess(modelID string) (primeai.ModelAccess, bool) {
	return primeaiSyncer.ModelAccess(modelID)
}

func (s *ConfigStore) PrimeAIModelAccessMap() map[string]primeai.ModelAccess {
	return primeaiSyncer.ModelAccessMap()
}

func (s *ConfigStore) RefreshPrimeAIIfStale(ctx context.Context, maxAge time.Duration) error {
	cfg := s.Config()
	if cfg == nil || cfg.Options == nil || cfg.Options.DisableDefaultProviders || !hasPrimeAccountToken() {
		return nil
	}
	client := realPrimeAIClient{
		accountToken: primeAccountToken,
	}
	if !primeaiSyncer.init.Load() {
		primeaiSyncer.Init(client, cachePathFor("primeai"), !cfg.Options.DisableProviderAutoUpdate)
	} else {
		primeaiSyncer.SetClient(client)
	}
	provider, refreshed, err := primeaiSyncer.RefetchIfStale(ctx, maxAge)
	if err != nil {
		return err
	}
	if !refreshed {
		existing, ok := cfg.Providers.Get(primeai.Name)
		if ok && (existing.Disable || slices.EqualFunc(existing.Models, provider.Models, func(a, b catwalk.Model) bool {
			return a.ID == b.ID && a.Name == b.Name && a.DefaultMaxTokens == b.DefaultMaxTokens
		})) {
			return nil
		}
	}
	return s.applyPrimeAIProvider(provider)
}

func (s *ConfigStore) EnsurePrimeAI(ctx context.Context) error {
	if s.Config().Options.DisableDefaultProviders || !hasPrimeAccountToken() {
		return nil
	}
	client := realPrimeAIClient{
		accountToken: primeAccountToken,
	}
	if !primeaiSyncer.init.Load() {
		primeaiSyncer.Init(client, cachePathFor("primeai"), !s.Config().Options.DisableProviderAutoUpdate)
	} else {
		primeaiSyncer.SetClient(client)
	}
	provider, err := primeaiSyncer.Refetch(ctx)
	if err != nil {
		return err
	}
	return s.applyPrimeAIProvider(provider)
}

func (s *ConfigStore) applyPrimeAIProvider(provider catwalk.Provider) error {
	provider = sanitizePrimeAIProvider(provider)

	s.writeMu.Lock()
	defer s.writeMu.Unlock()

	found := false
	for i, p := range s.knownProviders {
		if string(p.ID) == string(provider.ID) {
			s.knownProviders[i] = provider
			found = true
			break
		}
	}
	if !found {
		s.knownProviders = append([]catwalk.Provider{provider}, s.knownProviders...)
	}

	nc := s.config.cloneForWrite()
	existing, ok := nc.Providers.Get(string(provider.ID))
	if !ok || !existing.Disable {
		pc := existing
		pc.ID = string(provider.ID)
		pc.Name = provider.Name
		if strings.TrimSpace(pc.BaseURL) == "" || primeai.IsLegacyBaseURL(pc.BaseURL) {
			pc.BaseURL = provider.APIEndpoint
		}
		pc.Type = provider.Type
		autoDiscover := true
		pc.AutoDiscoverModels = &autoDiscover
		pc.Models = mergePrimeAIModels(pc.Models, provider.Models)
		if pc.ExtraParams == nil {
			pc.ExtraParams = make(map[string]string)
		}
		nc.Providers.Set(string(provider.ID), pc)
	}
	if _, hasLarge := nc.Models[SelectedModelTypeLarge]; !hasLarge && nc.IsConfigured() {
		if resolved, rerr := resolveSelectedModels(nc, s.knownProviders); rerr == nil {
			nc.Models[SelectedModelTypeLarge] = resolved.Large
			nc.Models[SelectedModelTypeSmall] = resolved.Small
		}
	}
	s.setConfig(nc)
	UpdateProviderInList(provider)
	s.SetupAgents()
	return nil
}

func mergePrimeAIModels(existing, fresh []catwalk.Model) []catwalk.Model {
	if len(fresh) > 0 {
		return slices.Clone(fresh)
	}
	return slices.Clone(existing)
}

// SetupAgents configures the coder and task agents on the config.
func (s *ConfigStore) SetupAgents() {
	s.Config().SetupAgents()
}

// Overrides returns the runtime overrides for this store.
func (s *ConfigStore) Overrides() *RuntimeOverrides {
	s.writeMu.RLock()
	defer s.writeMu.RUnlock()
	return &s.overrides
}

// LoadedPaths returns the config file paths that were successfully loaded.
func (s *ConfigStore) LoadedPaths() []string {
	s.writeMu.RLock()
	defer s.writeMu.RUnlock()
	return slices.Clone(s.loadedPaths)
}

// lockConfig locks the anchor file for a scope. Section writes lock their own
// file via lockConfigFile, so this is only used by callers that need to hold a
// scope-wide lock across separate I/O steps.
//
// The returned release function drops both locks. Callers must call it as soon
// as the file access is complete — no I/O should be performed while the lock
// is held.
func (s *ConfigStore) lockConfig(scope Scope) (func(), error) {
	path, err := s.configPath(scope)
	if err != nil {
		return nil, err
	}
	return s.lockConfigFile(path)
}

// lockConfigFile locks one config file, creating its directory when needed.
func (s *ConfigStore) lockConfigFile(path string) (func(), error) {
	s.mu.Lock()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		s.mu.Unlock()
		return nil, fmt.Errorf("create config directory: %w", err)
	}
	home.Chown(filepath.Dir(path))
	ctx, cancel := context.WithTimeout(context.Background(), configLockDeadline)
	defer cancel()
	release, err := lock.File(ctx, path+".lock")
	if err != nil {
		s.mu.Unlock()
		return nil, fmt.Errorf("acquire config lock: %w", err)
	}
	return func() {
		release()
		s.mu.Unlock()
	}, nil
}

// atomicWriteFileContents applies fn to one config file under its lock.
func (s *ConfigStore) atomicWriteFileContents(path string, fn func(current []byte) ([]byte, error)) error {
	unlock, err := s.lockConfigFile(path)
	if err != nil {
		return err
	}
	defer unlock()

	data, err := os.ReadFile(path)
	if err != nil {
		if os.IsNotExist(err) {
			data = []byte("{}")
		} else {
			return fmt.Errorf("read config file: %w", err)
		}
	}

	newData, err := fn(data)
	if err != nil {
		return err
	}

	return atomicWriteFile(path, newData, 0o600)
}

// configPath returns the anchor file for the given scope. Keys are stored in
// per-section files next to it; this path is the legacy single-file location
// and the base callers use to derive the scope's directory.
func (s *ConfigStore) configPath(scope Scope) (string, error) {
	switch scope {
	case ScopeWorkspace:
		if s.workspacePath == "" {
			return "", ErrNoWorkspaceConfig
		}
		return s.workspacePath, nil
	default:
		return s.globalDataPath, nil
	}
}

// HasConfigField checks whether a key exists in the config for the given
// scope. Both the section file that owns the key and the legacy single file
// are consulted, so configs written before the split keep working.
func (s *ConfigStore) HasConfigField(scope Scope, key string) bool {
	path, err := s.configPathForKey(scope, key)
	if err != nil {
		return false
	}
	if readConfigKey(path, key) {
		return true
	}
	dir, err := s.configDirForScope(scope)
	if err != nil {
		return false
	}
	return readConfigKey(legacyConfigPath(dir), key)
}

// readConfigKey reports whether a dotted key is present in one config file.
func readConfigKey(path, key string) bool {
	data, err := os.ReadFile(path)
	if err != nil {
		return false
	}
	return gjson.Get(string(data), key).Exists()
}

// SetConfigField sets a key/value pair in the config file for the given scope.
// After a successful write, it automatically reloads config to keep in-memory
// state fresh.
func (s *ConfigStore) SetConfigField(scope Scope, key string, value any) error {
	return s.SetConfigFields(scope, map[string]any{key: value})
}

// SetConfigFields sets multiple key/value pairs in the config file for the
// given scope in a single write, then reloads in-memory state from disk.
//
// Use this for arbitrary external edits where the in-memory effect of the
// change is not known ahead of time. The typed mutators (which know exactly
// what changed) go through update instead and skip the reload.
//
// The write is protected by an in-process mutex and a cross-process flock
// to prevent races between concurrent writers in different processes.
func (s *ConfigStore) SetConfigFields(scope Scope, kv map[string]any) error {
	if err := s.writeConfigFields(scope, kv); err != nil {
		return err
	}
	// Auto-reload to keep in-memory state fresh after config edits.
	// We use context.Background() since this is an internal operation that
	// shouldn't be cancelled by user context.
	if err := s.autoReload(context.Background()); err != nil {
		// Log warning but don't fail the write - disk is already updated.
		slog.Warn("Config file updated but failed to reload in-memory state", "error", err)
	}
	return nil
}

// writeConfigFields persists key/value pairs, routing each key to the section
// file that owns it. It does not touch in-memory config state or the staleness
// snapshot: callers either reload (SetConfigFields, whose reload recaptures the
// snapshot) or have already published an updated clone and capture the snapshot
// themselves (update). Both of those run under writeMu, which is what keeps the
// snapshot map free of concurrent writers.
func (s *ConfigStore) writeConfigFields(scope Scope, kv map[string]any) error {
	dir, err := s.configDirForScope(scope)
	if err != nil {
		return err
	}

	// Sort keys for deterministic output regardless of map iteration order.
	// This also ensures consistent results when callers pass overlapping
	// JSONPath keys (e.g. "a" and "a.b").
	keys := make([]string, 0, len(kv))
	for k := range kv {
		keys = append(keys, k)
	}
	slices.Sort(keys)

	for _, path := range sectionPathsForKeys(dir, keys) {
		pathKeys := keysForSectionFile(dir, path, keys)
		err := s.atomicWriteFileContents(path, func(data []byte) ([]byte, error) {
			v := string(data)
			for _, key := range pathKeys {
				var sErr error
				if v, sErr = sjson.Set(v, key, kv[key]); sErr != nil {
					return nil, fmt.Errorf("failed to set config field %s: %w", key, sErr)
				}
			}
			return []byte(v), nil
		})
		if err != nil {
			return err
		}
	}
	return nil
}

// mutateInMemory applies a copy-on-write change to the config without
// persisting. Under writeMu it clones the live config, lets mutate edit the
// clone, and publishes it. This is the single primitive every in-memory
// config change goes through, so a published Config is never mutated in
// place and readers always see a consistent snapshot.
func (s *ConfigStore) mutateInMemory(mutate func(*Config)) {
	s.writeMu.Lock()
	defer s.writeMu.Unlock()

	nc := s.Config().cloneForWrite()
	mutate(nc)
	s.setConfig(nc)
}

// update applies a copy-on-write change and persists the reported fields.
// mutate edits the clone and returns the JSON-path fields to write to disk;
// because the clone already reflects the change, no reload is needed.
// Returning an empty map publishes the clone without a disk write.
func (s *ConfigStore) update(scope Scope, mutate func(*Config) map[string]any) error {
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	return s.updateLocked(scope, mutate)
}

// updateLocked is the lock-free core of update. Caller must hold writeMu.
func (s *ConfigStore) updateLocked(scope Scope, mutate func(*Config) map[string]any) error {
	nc := s.Config().cloneForWrite()
	fields := mutate(nc)
	s.setConfig(nc)
	if len(fields) == 0 {
		return nil
	}
	if err := s.writeConfigFields(scope, fields); err != nil {
		return err
	}
	// Refresh the staleness snapshot so the file watcher does not treat
	// our own write as an external change. Safe to touch the snapshot map
	// here because we hold writeMu.
	if dir, err := s.configDirForScope(scope); err == nil {
		s.captureStalenessSnapshot(append(slices.Clone(s.loadedPaths), configFilesForDir(dir)...))
	}
	return nil
}

// OverridePreferredModel sets the preferred model for the given type in
// memory only, without persisting. It is for per-run overrides (such as the
// non-interactive --model flags) that must not be written to the user's
// config file.
func (s *ConfigStore) OverridePreferredModel(modelType SelectedModelType, model SelectedModel) {
	s.mutateInMemory(func(c *Config) {
		if c.Models == nil {
			c.Models = make(map[SelectedModelType]SelectedModel)
		}
		c.Models[modelType] = model
		s.pinPreferredModelLocked(modelType, model)
	})
}

// pinPreferredModelLocked records a model choice made in this instance so
// that a later config reload cannot replace it with a choice made
// somewhere else. Several Prime instances share one global config file, so
// a reload triggered by an unrelated write (a token refresh, say) would
// otherwise import whichever model a sibling instance last selected and
// switch models out from under the user mid-session.
//
// Caller must hold writeMu.
func (s *ConfigStore) pinPreferredModelLocked(modelType SelectedModelType, model SelectedModel) {
	if s.overrides.Models == nil {
		s.overrides.Models = make(map[SelectedModelType]SelectedModel)
	}
	s.overrides.Models[modelType] = model
}

// RemoveConfigField removes a key from the config for the given scope. The key
// is dropped from its section file and from the legacy single file, so a value
// written before the file split cannot reappear through the older copy.
// After a successful write, it automatically reloads config to keep in-memory
// state fresh.
//
// The write is protected by an in-process mutex and a cross-process flock.
func (s *ConfigStore) RemoveConfigField(scope Scope, key string) error {
	if err := s.removeConfigKey(scope, key, sectionFileFor(key)); err != nil {
		return err
	}
	if dir, err := s.configDirForScope(scope); err == nil {
		if legacy := legacyConfigPath(dir); fileHasContent(legacy) {
			if err := s.atomicWriteFileContents(legacy, deleteKeyFn(key)); err != nil {
				return err
			}
		}
	}

	if err := s.autoReload(context.Background()); err != nil {
		slog.Warn("Config file updated but failed to reload in-memory state", "error", err)
	}

	return nil
}

// removeConfigKey deletes a key from one file of the scope's config directory.
func (s *ConfigStore) removeConfigKey(scope Scope, key, file string) error {
	dir, err := s.configDirForScope(scope)
	if err != nil {
		return err
	}
	path := filepath.Join(dir, file)
	if !fileHasContent(path) {
		return nil
	}
	return s.atomicWriteFileContents(path, deleteKeyFn(key))
}

// deleteKeyFn returns the transform that removes key from a config file body.
func deleteKeyFn(key string) func([]byte) ([]byte, error) {
	return func(data []byte) ([]byte, error) {
		v, err := sjson.Delete(string(data), key)
		if err != nil {
			return nil, fmt.Errorf("failed to delete config field %s: %w", key, err)
		}
		return []byte(v), nil
	}
}

// UpdatePreferredModel updates the preferred model for the given type and
// persists it to the config file at the given scope. The selected model and
// the recent-models list are written together in a single config write.
//
// The write skips the full disk reparse/reload (which would rebuild the
// provider catalog and agents on every model switch and dominate selection
// latency); agents are refreshed separately by the caller (see
// UpdateAgentModel).
func (s *ConfigStore) UpdatePreferredModel(scope Scope, modelType SelectedModelType, model SelectedModel) error {
	return s.update(scope, func(c *Config) map[string]any {
		return s.updatePreferredModelFields(c, modelType, model)
	})
}

// updatePreferredModelFields builds the fields map for persisting a preferred
// model change. Shared between UpdatePreferredModel and direct updateLocked
// callers (e.g. Load). Caller must hold writeMu.
func (s *ConfigStore) updatePreferredModelFields(c *Config, modelType SelectedModelType, model SelectedModel) map[string]any {
	if c.Models == nil {
		c.Models = make(map[SelectedModelType]SelectedModel)
	}
	// Record and restore per-model overrides first: the write below replaces
	// the whole selected-model object, and callers that rebuild it from the
	// catalog or from session metadata would otherwise drop the values the
	// model settings dialog stored.
	model = c.rememberModelSettings(model)
	c.Models[modelType] = model
	s.pinPreferredModelLocked(modelType, model)

	fields := map[string]any{
		fmt.Sprintf("models.%s", modelType): model,
	}
	if len(c.ModelSettings) > 0 {
		fields["model_settings"] = c.ModelSettings
	}
	if updated, changed := nextRecentModels(c, modelType, model); changed {
		if c.RecentModels == nil {
			c.RecentModels = make(map[SelectedModelType][]SelectedModel)
		}
		c.RecentModels[modelType] = updated
		fields[fmt.Sprintf("recent_models.%s", modelType)] = updated
	}
	return fields
}

// SetSessionModel stores or clears the model chosen for a specific chat.
// A nil model clears the override so the session falls back to the shared
// preferred model. The choice is persisted in the workspace config.
func (s *ConfigStore) SetSessionModel(sessionID string, model *SelectedModel) error {
	return s.update(ScopeWorkspace, func(c *Config) map[string]any {
		if c.SessionModels == nil {
			c.SessionModels = make(map[string]SelectedModel)
		}
		if model == nil {
			delete(c.SessionModels, sessionID)
		} else {
			c.SessionModels[sessionID] = c.rememberModelSettings(*model)
		}
		return map[string]any{"session_models": c.SessionModels}
	})
}

// SetCompactMode sets the compact mode setting and persists it.
func (s *ConfigStore) SetCompactMode(scope Scope, enabled bool) error {
	return s.update(scope, func(c *Config) map[string]any {
		c.ensureTUI().CompactMode = enabled
		return map[string]any{"options.tui.compact_mode": enabled}
	})
}

// SetTransparentBackground sets the transparent background setting and persists it.
func (s *ConfigStore) SetTransparentBackground(scope Scope, enabled bool) error {
	return s.update(scope, func(c *Config) map[string]any {
		c.ensureTUI().Transparent = &enabled
		return map[string]any{"options.tui.transparent": enabled}
	})
}

// ErrProviderNotFound is returned when a provider id is not configured.
var ErrProviderNotFound = errors.New("provider not found")

// RemoveProvider deletes a provider from the given scope's config and drops
// it from the in-memory state, along with every model that referenced it and
// any agent pinned to one of those models. Leaving those behind would point
// the selected models and agent overrides at a provider that no longer
// exists, which surfaces later as a confusing "provider not configured"
// error instead of the deletion the user asked for.
func (s *ConfigStore) RemoveProvider(scope Scope, providerID string) error {
	if providerID == "" {
		return errors.New("provider id is required")
	}

	cfg := s.Config()
	if cfg == nil || cfg.Providers == nil {
		return ErrProviderNotFound
	}
	if _, ok := cfg.Providers.Get(providerID); !ok {
		return fmt.Errorf("%w: %s", ErrProviderNotFound, providerID)
	}

	// Unpin agents first, while the override is still readable. A selected
	// model on this provider is dropped rather than left as an empty entry:
	// a null value would deserialize to a zero SelectedModel that still
	// satisfies a "is it set" lookup.
	for id, agent := range cfg.Agents {
		ov := agent.ModelOverride
		if ov == nil || ov.Provider != providerID {
			continue
		}
		agent.ModelOverride = nil
		cfg.Agents[id] = agent
		if err := s.SetConfigField(scope, "agents."+id, agent); err != nil {
			return err
		}
	}

	for _, slot := range []SelectedModelType{SelectedModelTypeLarge, SelectedModelTypeSmall} {
		if sel, ok := cfg.Models[slot]; ok && sel.Provider == providerID {
			if err := s.RemoveConfigField(scope, "models."+string(slot)); err != nil {
				return err
			}
		}
	}

	// Also drop it from the recent-models list so it does not linger as a
	// suggestion pointing at a provider that no longer exists.
	if err := s.RemoveConfigField(scope, "providers."+providerID); err != nil {
		return err
	}
	return s.autoReload(context.Background())
}

// SetProviderAPIKey sets the API key for a provider and persists it.
// The OpenAI provider holds exactly one credential: storing a ChatGPT
// token removes a previously entered API key, and storing an API key
// removes a previous ChatGPT login.
func (s *ConfigStore) SetProviderAPIKey(scope Scope, providerID string, apiKey any) error {
	var providerConfig ProviderConfig
	var exists bool
	var setKeyOrToken func()
	isToken := false

	switch v := apiKey.(type) {
	case string:
		if err := s.SetConfigField(scope, fmt.Sprintf("providers.%s.api_key", providerID), v); err != nil {
			return fmt.Errorf("failed to save api key to config file: %w", err)
		}
		setKeyOrToken = func() {
			providerConfig.APIKey = v
			if providerID == string(catwalk.InferenceProviderOpenAI) {
				// Either OAuth or an API key, never both: the login
				// leaves nothing usable on the API-key side behind.
				providerConfig.OAuthToken = nil
				providerConfig.ChatGPTModels = nil
			}
		}
		if providerID == string(catwalk.InferenceProviderOpenAI) {
			// Either OAuth or an API key, never both: the new key
			// leaves nothing usable on the ChatGPT side behind.
			if err := s.RemoveConfigField(scope, fmt.Sprintf("providers.%s.oauth", providerID)); err != nil {
				return err
			}
			if err := s.RemoveConfigField(scope, fmt.Sprintf("providers.%s.chatgpt_models", providerID)); err != nil {
				return err
			}
		}
	case *oauth.Token:
		// Hold the refresh lock across the write so a peer's in-flight
		// token exchange cannot land on top of a credential the user just
		// obtained interactively — which would silently invalidate the
		// login they only just completed.
		fields := map[string]any{
			fmt.Sprintf("providers.%s.oauth", providerID): v,
		}
		if providerID != string(catwalk.InferenceProviderOpenAI) {
			fields[fmt.Sprintf("providers.%s.api_key", providerID)] = v.AccessToken
		}
		if err := s.withRefreshLock(providerID, func() error {
			return s.SetConfigFields(scope, fields)
		}); err != nil {
			return err
		}
		if providerID == string(catwalk.InferenceProviderOpenAI) {
			// Either OAuth or an API key, never both: the login retires
			// any key that came before it.
			if err := s.RemoveConfigField(scope, fmt.Sprintf("providers.%s.api_key", providerID)); err != nil {
				return err
			}
		}
		setKeyOrToken = func() {
			providerConfig.OAuthToken = v
			if providerID == string(catwalk.InferenceProviderOpenAI) {
				isToken = true
				providerConfig.APIKey = ""
				return
			}
			providerConfig.APIKey = v.AccessToken
			if providerID == string(catwalk.InferenceProviderCopilot) {
				providerConfig.SetupGitHubCopilot()
			}
		}
	}

	cfg := s.Config()
	providerConfig, exists = cfg.Providers.Get(providerID)
	if exists {
		setKeyOrToken()
		cfg.Providers.Set(providerID, providerConfig)
	} else {
		var foundProvider *catwalk.Provider
		for _, p := range s.knownProviders {
			if string(p.ID) == providerID {
				foundProvider = &p
				break
			}
		}

		if foundProvider != nil {
			providerConfig = ProviderConfig{
				ID:           providerID,
				Name:         foundProvider.Name,
				BaseURL:      foundProvider.APIEndpoint,
				Type:         foundProvider.Type,
				Disable:      false,
				ExtraHeaders: make(map[string]string),
				ExtraParams:  make(map[string]string),
				Models:       foundProvider.Models,
			}
			setKeyOrToken()
		} else if s.HasConfigField(scope, fmt.Sprintf("providers.%s", providerID)) {
			return fmt.Errorf("provider %s is saved but could not be loaded: it has no models or its API endpoint is unreachable", providerID)
		} else {
			return fmt.Errorf("provider with ID %s not found in known providers", providerID)
		}
		cfg.Providers.Set(providerID, providerConfig)
	}

	// After authenticating with Hyper, re-fetch the provider catalog so
	// the latest models are available without restarting.
	if providerID == "hyper" {
		if refetchErr := s.RefetchHyperProvider(context.Background()); refetchErr != nil {
			slog.Warn("Failed to refetch Hyper provider after auth", "error", refetchErr)
		}
	}
	// After authenticating with a ChatGPT account, fetch the Codex model
	// catalog the subscription grants and persist it so the models
	// dialog can offer it beside the API-key catalog.
	if providerID == string(catwalk.InferenceProviderOpenAI) && isToken {
		s.refetchOpenAIModels(context.Background(), scope)
	}
	return nil
}

// refetchOpenAIModels stores the Codex model catalog the ChatGPT plan
// grants next to the provider's API-key models. Best effort: a failure
// leaves the existing catalog in place and the login still succeeds.
func (s *ConfigStore) refetchOpenAIModels(ctx context.Context, scope Scope) {
	cfg := s.Config()
	pc, ok := cfg.Providers.Get(string(catwalk.InferenceProviderOpenAI))
	if !ok || pc.OAuthToken == nil {
		return
	}
	fetchModels := s.fetchOpenAIModels
	if fetchModels == nil {
		fetchModels = openai.Models
	}
	models, err := fetchModels(ctx, pc.OAuthToken)
	if err != nil {
		slog.Warn("Failed to fetch ChatGPT model catalog after auth", "error", err)
		return
	}
	if err := s.update(scope, func(c *Config) map[string]any {
		p, ok := c.Providers.Get(string(catwalk.InferenceProviderOpenAI))
		if !ok {
			return nil
		}
		p.ChatGPTModels = models
		c.Providers.Set(string(catwalk.InferenceProviderOpenAI), p)
		return map[string]any{
			"providers.openai.chatgpt_models": models,
		}
	}); err != nil {
		slog.Warn("Failed to persist ChatGPT model catalog", "error", err)
	}
}

// RefetchOpenAIChatGPTModels fills in the ChatGPT model catalog when the
// OpenAI provider is signed in but has none — because the fetch at login
// time failed, or the credentials predate the catalog. A no-op once the
// catalog exists, so callers can invoke it freely on model updates.
func (s *ConfigStore) RefetchOpenAIChatGPTModels(ctx context.Context) {
	cfg := s.Config()
	pc, ok := cfg.Providers.Get(string(catwalk.InferenceProviderOpenAI))
	if !ok || pc.OAuthToken == nil || len(pc.ChatGPTModels) > 0 {
		return
	}
	s.refetchOpenAIModels(ctx, ScopeGlobal)
}

// RefreshOAuthToken refreshes the OAuth token for the given provider.
//
// Providers like Hyper rotate refresh tokens: each exchange consumes the
// caller's refresh token, issues a new pair, and revokes the old one. If
// two prime instances (or two goroutines) refresh concurrently with the
// same stored refresh token, the second exchange reuses an already-revoked
// token, trips the provider's reuse detection, and revokes the entire
// token family — leaving both with dead tokens even though each refresh
// "succeeded".
//
// To prevent that, refreshes are single-flighted at two levels:
//
//   - In-process: refreshSF collapses concurrent goroutines for the same
//     provider into one attempt.
//   - Cross-process: a per-provider advisory lock is held across the whole
//     read-decide-exchange-write cycle, so only one process exchanges at a
//     time. A process that acquires the lock after a peer rotated finds the
//     peer's fresh token on disk and adopts it instead of exchanging.
func (s *ConfigStore) RefreshOAuthToken(ctx context.Context, scope Scope, providerID string) error {
	key := fmt.Sprintf("%d\x00%s", scope, providerID)
	_, err, _ := s.refreshSF.Do(key, func() (any, error) {
		return nil, s.refreshOAuthTokenLocked(ctx, scope, providerID)
	})
	return err
}

// refreshOAuthTokenLocked performs the cross-process single-flighted
// refresh. It is invoked through refreshSF, so at most one goroutine per
// provider runs it at a time within this process.
func (s *ConfigStore) refreshOAuthTokenLocked(ctx context.Context, scope Scope, providerID string) error {
	cfg := s.Config()
	providerConfig, exists := cfg.Providers.Get(providerID)
	if !exists {
		return fmt.Errorf("provider %s not found", providerID)
	}
	if providerConfig.OAuthToken == nil {
		return fmt.Errorf("provider %s does not have an OAuth token", providerID)
	}
	entryToken := providerConfig.OAuthToken

	// Acquire the per-provider cross-process refresh lock. This is a
	// dedicated lock file, not the config-write lock, and it does not take
	// s.mu — so the network exchange below cannot stall unrelated config
	// operations. The deadline exceeds the exchange timeout so that a peer
	// mid-exchange has time to publish a token we can adopt. Lock ordering:
	// the refresh lock is always taken before the config-write lock (via
	// SetConfigFields), never the reverse, so no deadlock is possible.
	lockCtx, cancel := context.WithTimeout(ctx, refreshLockDeadline)
	defer cancel()
	release, lockErr := lock.File(lockCtx, s.refreshLockPath(providerID))
	if lockErr != nil {
		// Could not acquire the lock (peer wedged or deadline hit). Prefer a
		// usable token already on disk over forcing our own exchange, which
		// would risk reusing a rotated refresh token.
		if diskToken := s.usableDiskToken(scope, providerID, entryToken); diskToken != nil {
			slog.Warn("Refresh lock unavailable; adopting token from disk", "provider", providerID, "error", lockErr)
			return s.applyToken(providerConfig, diskToken, providerID)
		}
		return fmt.Errorf("acquire refresh lock for provider %s: %w", providerID, lockErr)
	}
	defer release()

	// Now that we hold the lock, disk is the authority on which credential
	// is current: a peer may have rotated ours away while we waited. Adopt
	// a newer token outright when it is still usable, and otherwise switch
	// to its refresh token for the exchange below. Presenting our own
	// already-rotated refresh token would trip the provider's reuse
	// detection and revoke the whole family, forcing an interactive login.
	if diskToken := s.newerDiskToken(scope, providerID, entryToken); diskToken != nil {
		if !diskToken.IsExpired() {
			slog.Info("Adopting token refreshed by another session", "provider", providerID)
			return s.applyToken(providerConfig, diskToken, providerID)
		}
		slog.Info("Exchanging with refresh token rotated by another session", "provider", providerID)
		entryToken = diskToken
	}

	// Disk still holds our token (or no newer peer token exists) and we hold
	// the lock, so we are the sole exchanger. Perform the exchange.
	refreshedToken, refreshErr := s.exchange(ctx, providerID, entryToken.RefreshToken)
	if refreshErr != nil {
		// The exchange may have failed because a peer rotated the refresh
		// token in a window we did not cover. Re-check disk: adopt a usable
		// token, or retry once with the peer's newer refresh token.
		if diskToken := s.newerDiskToken(scope, providerID, entryToken); diskToken != nil {
			if !diskToken.IsExpired() {
				slog.Info("Adopting token refreshed by another session after exchange failure", "provider", providerID)
				return s.applyToken(providerConfig, diskToken, providerID)
			}
			slog.Info("Retrying exchange with refresh token rotated by another session", "provider", providerID)
			refreshedToken, refreshErr = s.exchange(ctx, providerID, diskToken.RefreshToken)
		}
	}
	if refreshErr != nil {
		return fmt.Errorf("failed to refresh OAuth token for provider %s: %w", providerID, refreshErr)
	}

	slog.Info("Successfully refreshed OAuth token", "provider", providerID)
	if err := s.applyToken(providerConfig, refreshedToken, providerID); err != nil {
		return err
	}

	if err := s.SetConfigFields(scope, tokenFields(providerID, refreshedToken)); err != nil {
		return fmt.Errorf("failed to persist refreshed token: %w", err)
	}
	return nil
}

// tokenFields builds the config fields that persist an OAuth token. The
// OpenAI provider does not mirror the access token into api_key so a
// manually entered API key can coexist with the ChatGPT login.
func tokenFields(providerID string, token *oauth.Token) map[string]any {
	fields := map[string]any{
		fmt.Sprintf("providers.%s.oauth", providerID): token,
	}
	if providerID != string(catwalk.InferenceProviderOpenAI) {
		fields[fmt.Sprintf("providers.%s.api_key", providerID)] = token.AccessToken
	}
	return fields
}

// WaitForTokenChange blocks until SignalAuthComplete is called for the
// given provider or the context is cancelled. It is used by OnAuthRefresh
// callbacks to wait for interactive re-authentication to complete before
// retrying a failed request. The channel is created atomically with the
// wait registration so a concurrent SignalAuthComplete cannot miss it.
func (s *ConfigStore) WaitForTokenChange(ctx context.Context, providerID string) error {
	s.authSignalMu.Lock()
	ch, ok := s.authSignals[providerID]
	if !ok {
		ch = make(chan struct{})
		if s.authSignals == nil {
			s.authSignals = make(map[string]chan struct{})
		}
		s.authSignals[providerID] = ch
	}
	s.authSignalMu.Unlock()

	select {
	case <-ch:
		// Remove the consumed signal so a subsequent
		// SignalAuthComplete does not close an already-closed
		// channel.
		s.authSignalMu.Lock()
		if s.authSignals[providerID] == ch {
			delete(s.authSignals, providerID)
		}
		s.authSignalMu.Unlock()
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

// SignalAuthComplete unblocks any goroutine waiting in WaitForTokenChange
// for the given provider. If no waiter exists yet, it pre-creates and
// immediately closes the channel so a subsequent WaitForTokenChange
// returns without blocking. This eliminates the race where the signal
// fires before the waiter registers.
func (s *ConfigStore) SignalAuthComplete(providerID string) {
	s.authSignalMu.Lock()
	defer s.authSignalMu.Unlock()
	if ch, ok := s.authSignals[providerID]; ok {
		delete(s.authSignals, providerID)
		select {
		case <-ch:
			// Already closed by a previous signal; nothing to do.
		default:
			close(ch)
		}
	} else {
		// No waiter yet. Pre-create a closed channel so the next
		// WaitForTokenChange returns immediately.
		if s.authSignals == nil {
			s.authSignals = make(map[string]chan struct{})
		}
		ch := make(chan struct{})
		close(ch)
		s.authSignals[providerID] = ch
	}
}

// newerDiskToken returns the on-disk token for the provider when it is
// newer than entryToken — i.e. another session (possibly in another
// process) has already rotated the credential. It returns nil when disk
// holds nothing newer than what we started with.
//
// Newness is judged by expiry as well as identity, so a config file that
// somehow holds an older token cannot drag us backwards. The result may
// itself be expired: providers that rotate refresh tokens invalidate ours
// the moment a peer refreshes, so the peer's refresh token is the only one
// the provider will still accept even after its access token ages out.
// Callers decide whether to adopt the token wholesale or merely borrow its
// refresh token.
func (s *ConfigStore) newerDiskToken(scope Scope, providerID string, entryToken *oauth.Token) *oauth.Token {
	diskToken, err := s.loadTokenFromDisk(scope, providerID)
	if err != nil {
		slog.Warn("Failed to read token from config file", "provider", providerID, "error", err)
		return nil
	}
	if diskToken == nil {
		return nil
	}
	if diskToken.AccessToken == entryToken.AccessToken {
		// Same token we started with; nobody rotated since.
		return nil
	}
	if diskToken.RefreshToken == "" && entryToken.RefreshToken != "" {
		// Adopting would strand us with no way to refresh later, and
		// there is nothing to borrow for an exchange.
		return nil
	}
	if diskToken.ExpiresAt < entryToken.ExpiresAt {
		// Older than ours; nothing to gain from adopting it.
		return nil
	}
	return diskToken
}

// usableDiskToken returns the on-disk token only when it is both newer
// than entryToken and still valid, meaning it can be adopted as-is with
// no exchange at all.
func (s *ConfigStore) usableDiskToken(scope Scope, providerID string, entryToken *oauth.Token) *oauth.Token {
	diskToken := s.newerDiskToken(scope, providerID, entryToken)
	if diskToken == nil || diskToken.IsExpired() {
		return nil
	}
	return diskToken
}

// exchange performs the provider-specific OAuth token exchange. Tests may
// override it via the exchangeToken field; production uses the real
// provider clients.
func (s *ConfigStore) exchange(ctx context.Context, providerID, refreshToken string) (*oauth.Token, error) {
	if s.exchangeToken != nil {
		return s.exchangeToken(ctx, providerID, refreshToken)
	}
	switch providerID {
	case string(catwalk.InferenceProviderCopilot):
		return copilot.RefreshToken(ctx, refreshToken)
	case string(catwalk.InferenceProviderOpenAI):
		return openai.RefreshToken(ctx, refreshToken)
	case hyperp.Name:
		return hyper.ExchangeToken(ctx, refreshToken)
	default:
		return nil, fmt.Errorf("OAuth refresh not supported for provider %s", providerID)
	}
}

// withRefreshLock runs fn while holding the per-provider cross-process
// refresh lock, so a credential write cannot interleave with a peer's
// token exchange. Acquisition is best effort: when the lock cannot be
// taken in time, fn runs anyway rather than blocking a write the user is
// waiting on.
func (s *ConfigStore) withRefreshLock(providerID string, fn func() error) error {
	ctx, cancel := context.WithTimeout(context.Background(), credentialWriteLockDeadline)
	defer cancel()
	release, err := lock.File(ctx, s.refreshLockPath(providerID))
	if err != nil {
		slog.Warn("Writing credentials without the refresh lock", "provider", providerID, "error", err)
		return fn()
	}
	defer release()
	return fn()
}

// refreshLockPath returns the path to the per-provider cross-process refresh
// lock file. Lock files live under a dedicated locks/ subdirectory of the data
// dir so they do not clutter the config directory. The file is created
// on demand by lock.File and is never removed (flock keys on inode, not
// path).
func (s *ConfigStore) refreshLockPath(providerID string) string {
	dir := filepath.Join(filepath.Dir(GlobalConfigData()), "locks")
	_ = os.MkdirAll(dir, 0o755)
	home.Chown(dir)
	return filepath.Join(dir, fmt.Sprintf("%s.refresh.lock", providerID))
}

// applyToken updates the in-memory provider config with the given token.
func (s *ConfigStore) applyToken(providerConfig ProviderConfig, token *oauth.Token, providerID string) error {
	providerConfig.OAuthToken = token
	// The OpenAI provider holds exactly one credential, so a ChatGPT
	// token means there is no API key side by side with it.
	if providerID != string(catwalk.InferenceProviderOpenAI) {
		providerConfig.APIKey = token.AccessToken
	}
	if providerID == string(catwalk.InferenceProviderCopilot) {
		providerConfig.SetupGitHubCopilot()
	}
	s.Config().Providers.Set(providerID, providerConfig)
	return nil
}

// loadTokenFromDisk reads the OAuth token for the given provider from the
// config files on disk. Returns nil if the token is not found or matches the
// current in-memory token. The legacy single file is consulted as a fallback so
// a config that has not been split yet still authenticates.
func (s *ConfigStore) loadTokenFromDisk(scope Scope, providerID string) (*oauth.Token, error) {
	oauthKey := fmt.Sprintf("providers.%s.oauth", providerID)

	path, err := s.configPathForKey(scope, oauthKey)
	if err != nil {
		return nil, err
	}
	candidates := []string{path}
	if dir, err := s.configDirForScope(scope); err == nil {
		if legacy := legacyConfigPath(dir); legacy != path {
			candidates = append(candidates, legacy)
		}
	}

	for _, candidate := range candidates {
		token, found, err := readTokenFromConfigFile(candidate, oauthKey)
		if err != nil || found {
			return token, err
		}
	}
	return nil, nil
}

// readTokenFromConfigFile decodes the OAuth token stored at oauthKey, if any.
func readTokenFromConfigFile(path, oauthKey string) (*oauth.Token, bool, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, false, nil
		}
		return nil, false, err
	}

	oauthResult := gjson.Get(string(data), oauthKey)
	if !oauthResult.Exists() {
		return nil, false, nil
	}

	var token oauth.Token
	if err := json.Unmarshal([]byte(oauthResult.Raw), &token); err != nil {
		return nil, false, err
	}
	if token.AccessToken == "" {
		return nil, false, nil
	}
	return &token, true, nil
}

// nextRecentModels computes the recent-models list for the given type
// after recording the supplied model at the front, operating on the
// provided config without persisting anything. It returns the new slice
// and whether it differs from cfg's current list. Callers fold the result
// into a clone they are about to publish.
func nextRecentModels(cfg *Config, modelType SelectedModelType, model SelectedModel) ([]SelectedModel, bool) {
	if model.Provider == "" || model.Model == "" {
		return nil, false
	}

	eq := func(a, b SelectedModel) bool {
		return a.Provider == b.Provider && a.Model == b.Model
	}

	entry := SelectedModel{
		Provider: model.Provider,
		Model:    model.Model,
	}

	current := cfg.RecentModels[modelType]
	withoutCurrent := slices.DeleteFunc(slices.Clone(current), func(existing SelectedModel) bool {
		return eq(existing, entry)
	})

	updated := append([]SelectedModel{entry}, withoutCurrent...)
	if len(updated) > maxRecentModelsPerType {
		updated = updated[:maxRecentModelsPerType]
	}

	if slices.EqualFunc(current, updated, eq) {
		return current, false
	}

	return updated, true
}

// NewTestStore creates a ConfigStore for testing purposes.
func NewTestStore(cfg *Config, loadedPaths ...string) *ConfigStore {
	return &ConfigStore{
		config:      cfg,
		loadedPaths: loadedPaths,
		resolver:    NewShellVariableResolver(env.New()),
	}
}

// ImportCopilot attempts to import a GitHub Copilot token from disk.
func (s *ConfigStore) ImportCopilot() (*oauth.Token, bool) {
	if s.HasConfigField(ScopeGlobal, "providers.copilot.api_key") || s.HasConfigField(ScopeGlobal, "providers.copilot.oauth") {
		return nil, false
	}

	diskToken, hasDiskToken := copilot.RefreshTokenFromDisk()
	if !hasDiskToken {
		return nil, false
	}

	slog.Info("Found existing GitHub Copilot token on disk. Authenticating...")
	token, err := copilot.RefreshToken(context.TODO(), diskToken)
	if err != nil {
		slog.Error("Unable to import GitHub Copilot token", "error", err)
		return nil, false
	}

	if err := s.SetProviderAPIKey(ScopeGlobal, string(catwalk.InferenceProviderCopilot), token); err != nil {
		return token, false
	}

	if err := s.SetConfigFields(ScopeGlobal, map[string]any{
		"providers.copilot.api_key": token.AccessToken,
		"providers.copilot.oauth":   token,
	}); err != nil {
		slog.Error("Unable to save GitHub Copilot token to disk", "error", err)
	}

	slog.Info("GitHub Copilot successfully imported")
	return token, true
}

// StalenessResult contains the result of a staleness check.
type StalenessResult struct {
	Dirty   bool
	Changed []string
	Missing []string
	Errors  map[string]error // stat errors by path
}

// ConfigStaleness checks whether any tracked config files have changed on disk
// since the last snapshot. Returns dirty=true if any files changed or went
// missing, along with sorted lists of affected paths. Stat errors are
// captured in Errors map but still treated as non-existence for dirty detection.
func (s *ConfigStore) ConfigStaleness() StalenessResult {
	var result StalenessResult
	result.Errors = make(map[string]error)

	for _, path := range s.trackedConfigPaths {
		snapshot, hadSnapshot := s.snapshots[path]

		info, err := os.Stat(path)
		exists := err == nil && !info.IsDir()

		if err != nil && !os.IsNotExist(err) {
			// Capture permission/IO errors separately from non-existence
			result.Errors[path] = err
			result.Dirty = true
		}

		if !exists {
			if hadSnapshot && snapshot.Exists {
				// File existed before but now missing
				result.Missing = append(result.Missing, path)
				result.Dirty = true
			}
			continue
		}

		// File exists now
		if !hadSnapshot || !snapshot.Exists {
			// File didn't exist before but does now
			result.Changed = append(result.Changed, path)
			result.Dirty = true
			continue
		}

		// Check for content or metadata changes
		if snapshot.Size != info.Size() || snapshot.ModTime != info.ModTime().UnixNano() {
			result.Changed = append(result.Changed, path)
			result.Dirty = true
		}
	}

	// Sort for deterministic output
	slices.Sort(result.Changed)
	slices.Sort(result.Missing)

	return result
}

// RefreshStalenessSnapshot captures fresh snapshots of all tracked config files.
// Call this after reloading config to clear dirty state.
func (s *ConfigStore) RefreshStalenessSnapshot() error {
	if s.snapshots == nil {
		s.snapshots = make(map[string]fileSnapshot)
	}

	for _, path := range s.trackedConfigPaths {
		info, err := os.Stat(path)
		exists := err == nil && !info.IsDir()

		snapshot := fileSnapshot{
			Path:   path,
			Exists: exists,
		}

		if exists {
			snapshot.Size = info.Size()
			snapshot.ModTime = info.ModTime().UnixNano()
		}

		s.snapshots[path] = snapshot
	}

	return nil
}

// CaptureStalenessSnapshot captures snapshots for the given paths, building the
// tracked config paths list. Paths are deduplicated and normalized.
func (s *ConfigStore) CaptureStalenessSnapshot(paths []string) {
	// Build unique set of normalized paths
	seen := make(map[string]struct{})
	addTracked := func(path string) {
		if path == "" {
			return
		}
		abs, err := filepath.Abs(path)
		if err != nil {
			abs = path
		}
		seen[abs] = struct{}{}
	}
	for _, p := range paths {
		addTracked(p)
	}

	// Also track every config file of both scopes: with per-section storage a
	// hand edit can touch any of them, and a new section file appearing counts
	// as a change.
	if dir, err := s.configDirForScope(ScopeWorkspace); err == nil {
		for _, path := range configFilesForDir(dir) {
			addTracked(path)
		}
	}
	if dir, err := s.configDirForScope(ScopeGlobal); err == nil {
		for _, path := range configFilesForDir(dir) {
			addTracked(path)
		}
	}
	// Build sorted list for deterministic ordering
	s.trackedConfigPaths = make([]string, 0, len(seen))
	for p := range seen {
		s.trackedConfigPaths = append(s.trackedConfigPaths, p)
	}
	slices.Sort(s.trackedConfigPaths)

	// Capture initial snapshots
	s.RefreshStalenessSnapshot()
}

// captureStalenessSnapshot is an alias for CaptureStalenessSnapshot for internal use.
func (s *ConfigStore) captureStalenessSnapshot(paths []string) {
	s.CaptureStalenessSnapshot(paths)
}

// ReloadFromDisk re-runs the config load/merge flow and updates the in-memory
// config atomically. It rebuilds the staleness snapshot after successful reload.
// On failure, the store state is rolled back to its previous state.
// Concurrent calls are serialised via writeMu.
func (s *ConfigStore) ReloadFromDisk(ctx context.Context) error {
	if s.workingDir == "" {
		return fmt.Errorf("cannot reload: working directory not set")
	}
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	return s.reloadFromDiskLocked(ctx)
}

// reloadFromDiskLocked performs the actual reload. Caller must hold writeMu.
func (s *ConfigStore) reloadFromDiskLocked(ctx context.Context) error {
	// Migrate deprecated disable_notifications before reloading config.
	migrateDisableNotifications()
	// Hand dictation back its language choice when the configured one is not a
	// language tag the endpoint can be asked about.
	migrateVoiceLanguage()
	// Pick up any config a sibling instance still has in the old single file.
	migrateToSectionFiles()

	configPaths := lookupConfigs(s.workingDir)
	// A store can be pointed at a config directory outside the standard
	// locations (a custom --data-dir, or a test sandbox whose anchor is also a
	// project file). Its section files sit next to that anchor, so add the ones
	// discovery did not already report, last so they win like any other
	// machine-written config.
	if dir, err := s.configDirForScope(ScopeGlobal); err == nil {
		for _, path := range configFilesForDir(dir) {
			if !slices.Contains(configPaths, path) {
				configPaths = append(configPaths, path)
			}
		}
	}
	cfg, loadedPaths, err := loadFromConfigPaths(ctx, configPaths)
	if err != nil {
		return fmt.Errorf("failed to reload config: %w", err)
	}

	// Apply defaults (using existing data directory if set)
	var dataDir string
	if cur := s.Config(); cur != nil && cur.Options != nil {
		dataDir = cur.Options.DataDirectory
	}
	cfg.setDefaults(s.workingDir, dataDir)

	// Merge workspace config if present
	workspacePath := filepath.Join(cfg.Options.DataDirectory, fmt.Sprintf("%s.json", appName))
	if merged, wsLoaded, wsErr := mergeWorkspaceConfig(cfg, workspacePath, s.workingDir); wsErr != nil {
		return fmt.Errorf("failed to reload workspace config: %w", wsErr)
	} else if len(wsLoaded) > 0 {
		cfg = merged
		loadedPaths = append(loadedPaths, wsLoaded...)
	}

	// Validate hooks after all config merging is complete so matcher
	// regexes are recompiled on the reloaded config (mirrors Load).
	if err := cfg.ValidateHooks(); err != nil {
		return fmt.Errorf("invalid hook configuration on reload: %w", err)
	}

	// Save current state for potential rollback BEFORE configureProviders,
	// which may write to disk via RemoveConfigField (e.g. removing stale
	// OAuth providers). Capturing after would snapshot a config that has
	// already been mutated, and the rollback would restore corrupted state.
	oldConfig := s.Config()
	oldLoadedPaths := s.loadedPaths
	oldResolver := s.resolver
	oldKnownProviders := s.knownProviders
	oldOverrides := s.overrides
	oldWorkspacePath := s.workspacePath

	// Preserve runtime overrides
	overrides := s.overrides

	// Reapply model choices made in this instance. The global config file is
	// shared, so it may now name a model a sibling instance selected; a
	// reload triggered by an unrelated write must not swap the user's model
	// mid-session. An external edit to the config still takes effect for any
	// model type this instance never chose.
	maps.Copy(cfg.Models, overrides.Models)
	if overrides.GameDev != nil {
		cfg.SetGameDevOverride(overrides.GameDev)
		if cfg.Options == nil {
			cfg.Options = &Options{}
		}
		cfg.Options.GameDev = *overrides.GameDev
	}
	if overrides.StrictVerify != nil {
		cfg.SetStrictVerifyOverride(overrides.StrictVerify)
		if cfg.Options == nil {
			cfg.Options = &Options{}
		}
		cfg.Options.StrictVerify = *overrides.StrictVerify
	}

	// Reconfigure providers
	env := env.New()
	resolver := NewShellVariableResolver(env)

	// Apply top-level env vars before configuring providers so variables
	// like AWS_PROFILE are visible to the AWS SDK credential chain.
	cfg.applyEnv(resolver)

	providers, err := Providers(cfg)
	if err != nil {
		if len(providers) == 0 {
			return fmt.Errorf("failed to load providers during reload: %w", err)
		}
		slog.Warn("Reload continuing with the previously known providers", "error", err)
	}

	if err := cfg.configureProviders(ctx, s, env, resolver, providers); err != nil {
		return fmt.Errorf("failed to configure providers during reload: %w", err)
	}

	// Update store state BEFORE running model/agent setup (so they see new config)
	s.setConfig(cfg)
	s.loadedPaths = loadedPaths
	s.resolver = resolver
	s.knownProviders = providers
	s.overrides = overrides
	s.workspacePath = workspacePath

	// Mirror startup flow: setup models and agents against NEW config.
	var setupErr error
	if !cfg.IsConfigured() {
		slog.Warn("No providers configured after reload")
	} else {
		resolved, resolveErr := resolveSelectedModels(cfg, providers)
		if resolveErr != nil {
			setupErr = fmt.Errorf("failed to configure selected models during reload: %w", resolveErr)
		} else {
			cfg.Models[SelectedModelTypeLarge] = resolved.Large
			cfg.Models[SelectedModelTypeSmall] = resolved.Small
			s.SetupAgents()
		}
	}

	// Rollback on setup failure
	if setupErr != nil {
		s.setConfig(oldConfig)
		s.loadedPaths = oldLoadedPaths
		s.resolver = oldResolver
		s.knownProviders = oldKnownProviders
		s.overrides = oldOverrides
		s.workspacePath = oldWorkspacePath
		return setupErr
	}

	s.flushDiscoveredModels()

	// Rebuild staleness tracking. Track every discovered config path, not
	// just the ones that loaded, so a config file created after this reload
	// is detected as a change on the next staleness check.
	s.captureStalenessSnapshot(append(slices.Clone(configPaths), loadedPaths...))

	return nil
}

// autoReload conditionally reloads config from disk after writes.
// It returns nil (no error) for expected skip cases: when auto-reload is
// disabled during load/reload flows, or when working directory is not set
// (e.g., during testing). Only actual reload failures return an error.
func (s *ConfigStore) autoReload(ctx context.Context) error {
	if s.workingDir == "" {
		return nil // Expected skip: working directory not set
	}
	// Skip if a reload is already in progress. This handles both
	// concurrent auto-reloads after parallel writes and re-entrant
	// calls from configureProviders during a reload.
	//
	// Note: if a write completes after the in-progress reload has
	// already read the config file, that write won't be reflected in
	// memory until the next reload. This is acceptable because writes
	// are rare and the next user action or file-watch tick will pick
	// up the change. Callers that need guaranteed fresh state after a
	// write should call ReloadFromDisk explicitly.
	if !s.writeMu.TryLock() {
		return nil
	}
	defer s.writeMu.Unlock()
	return s.reloadFromDiskLocked(ctx)
}
