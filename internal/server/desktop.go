package server

import (
	"context"
	"net/http"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/SpherePrime/CLI/internal/agent/primeai"
	"github.com/SpherePrime/CLI/internal/config"
	"github.com/SpherePrime/CLI/internal/permission"
	"github.com/SpherePrime/CLI/internal/proto"
	"github.com/SpherePrime/CLI/internal/question"
	"github.com/SpherePrime/CLI/internal/shell"
)

func (c *controllerV1) handleGetCapabilities(w http.ResponseWriter, r *http.Request) {
	jsonEncode(w, proto.DesktopCapabilities{ProtocolVersion: 1, RunRegistry: true, RunRegistryPersistence: "sqlite", PendingRequests: true, ModelCapabilities: true, Plugins: true, VoiceUpload: true, QueueControl: true})
}

// handleGetProjectSessions returns the session lists of the requested
// project paths without opening workspaces. Failures for one path never
// fail the whole batch: the project simply contributes an empty list.
func (c *controllerV1) handleGetProjectSessions(w http.ResponseWriter, r *http.Request) {
	raw := strings.TrimSpace(r.URL.Query().Get("paths"))
	if raw == "" {
		jsonError(w, http.StatusBadRequest, "paths is required")
		return
	}
	result := proto.ProjectSessionsResponse{Projects: map[string][]proto.Session{}}
	for _, path := range strings.Split(raw, ",") {
		path = strings.TrimSpace(path)
		if path == "" {
			continue
		}
		sessions, err := c.backend.ProjectSessions(r.Context(), path)
		if err != nil {
			c.server.logError(r, "Failed to read project sessions", "path", path, "error", err)
			sessions = []proto.Session{}
		}
		result.Projects[path] = sessions
	}
	jsonEncode(w, result)
}

func (c *controllerV1) handleGetPending(w http.ResponseWriter, r *http.Request) {
	ws, err := c.backend.GetWorkspace(r.PathValue("id"))
	if err != nil {
		c.handleError(w, r, err)
		return
	}
	permissions := []permission.PermissionRequest{}
	var pendingQuestion *question.Request
	if service, ok := ws.Permissions.(interface {
		Pending() []permission.PermissionRequest
	}); ok {
		permissions = service.Pending()
	}
	if service, ok := ws.Questions.(interface{ Pending() *question.Request }); ok {
		pendingQuestion = service.Pending()
	}
	jsonEncode(w, struct {
		Permissions []permission.PermissionRequest `json:"permissions"`
		Question    *question.Request              `json:"question"`
	}{permissions, pendingQuestion})
}

func (c *controllerV1) handleGetRuns(w http.ResponseWriter, r *http.Request) {
	runs, err := c.backend.ListRuns(r.PathValue("id"))
	if err != nil {
		c.handleError(w, r, err)
		return
	}
	jsonEncode(w, runs)
}

func (c *controllerV1) handleGetRun(w http.ResponseWriter, r *http.Request) {
	run, err := c.backend.GetRun(r.PathValue("id"), r.PathValue("run_id"))
	if err != nil {
		c.handleError(w, r, err)
		return
	}
	jsonEncode(w, run)
}

func (c *controllerV1) handleGetModelCapabilities(w http.ResponseWriter, r *http.Request) {
	ws, err := c.backend.GetWorkspace(r.PathValue("id"))
	if err != nil {
		c.handleError(w, r, err)
		return
	}
	var cfg *config.Config
	if ws.Cfg != nil {
		cfg = ws.Cfg.Config()
		if cfg != nil && !cfg.Options.DisableDefaultProviders {
			var acctToken string
			if svc := c.accountService(); svc != nil {
				acctToken = svc.Token()
			}
			if acctToken != "" {
				refreshCtx, cancel := context.WithTimeout(r.Context(), 2500*time.Millisecond)
				if p, ok := cfg.Providers.Get(primeai.Name); !ok || (!p.Disable && len(p.Models) <= 1) {
					_ = ws.Cfg.EnsurePrimeAI(refreshCtx)
				} else if !p.Disable {
					_ = ws.Cfg.RefreshPrimeAIIfStale(refreshCtx, 20*time.Second)
				}
				cancel()
				cfg = ws.Cfg.Config()
			}
		}
	}
	if cfg == nil {
		cfg, err = c.backend.GetWorkspaceConfig(r.PathValue("id"))
		if err != nil {
			c.handleError(w, r, err)
			return
		}
	}
	models := []proto.ModelCapabilities{}
	for providerID, provider := range cfg.Providers.Seq2() {
		if provider.Disable {
			continue
		}
		for _, model := range provider.Models {
			if config.IsImageOutputModel(model) {
				continue
			}
			if providerID == primeai.Name && model.ID == primeai.AutomaticModelID {
				continue
			}
			var planLabel string
			var locked bool
			var allowedTariffs []string
			var tokenMultiplier float64
			if providerID == primeai.Name && ws.Cfg != nil {
				if access, ok := ws.Cfg.PrimeAIModelAccess(model.ID); ok {
					planLabel = access.PlanLabel
					locked = access.Locked
					tokenMultiplier = access.TokenMultiplier
					if len(access.AllowedTariffNames) > 0 {
						allowedTariffs = append([]string(nil), access.AllowedTariffNames...)
					} else if len(access.AllowedTariffIDs) > 0 {
						allowedTariffs = append([]string(nil), access.AllowedTariffIDs...)
					}
				}
			}
			modes := append([]string{config.ReasoningModeOff}, config.AllReasoningModes()...)
			models = append(models, proto.ModelCapabilities{
				ProviderID:           providerID,
				ProviderName:         provider.Name,
				ModelID:              model.ID,
				Name:                 model.Name,
				CanReason:            model.CanReason,
				ReasoningModes:       modes,
				ReasoningLevels:      model.ReasoningLevels,
				DefaultReasoningMode: config.SelectedModel{}.ResolveReasoningMode(model),
				SupportsAttachments:  model.SupportsImages,
				ContextWindow:        model.ContextWindow,
				DefaultMaxTokens:     model.DefaultMaxTokens,
				PlanLabel:            planLabel,
				Locked:               locked,
				AllowedTariffs:       allowedTariffs,
				TokenMultiplier:      tokenMultiplier,
			})
		}
	}
	sort.Slice(models, func(i, j int) bool {
		iPrime := models[i].ProviderID == primeai.Name
		jPrime := models[j].ProviderID == primeai.Name
		if iPrime != jPrime {
			return iPrime
		}
		return models[i].ProviderID+"/"+models[i].ModelID < models[j].ProviderID+"/"+models[j].ModelID
	})
	jsonEncode(w, models)
}

func (c *controllerV1) handleGetJobs(w http.ResponseWriter, r *http.Request) {
	ws, err := c.backend.GetWorkspace(r.PathValue("id"))
	if err != nil {
		c.handleError(w, r, err)
		return
	}
	jobs := []proto.BackgroundJob{}
	manager := shell.GetBackgroundShellManager()
	for _, id := range manager.List() {
		job, ok := manager.Get(id)
		if !ok || !sameProjectPath(job.WorkspacePath, ws.Path) {
			continue
		}
		if sessionID := r.URL.Query().Get("session_id"); sessionID != "" && job.SessionID != sessionID {
			continue
		}
		stdout, stderr, done, jobErr := job.GetOutput()
		errorText := ""
		if jobErr != nil {
			errorText = jobErr.Error()
		}
		stdout = truncateTailUTF8(stdout, 65536)
		stderr = truncateTailUTF8(stderr, 65536)
		jobs = append(jobs, proto.BackgroundJob{SessionID: job.SessionID, ID: id, Command: job.Command, Description: job.Description, Done: done, Stdout: stdout, Stderr: stderr, Error: errorText})
	}
	jsonEncode(w, jobs)
}

func truncateTailUTF8(s string, maxBytes int) string {
	if len(s) <= maxBytes {
		return s
	}
	start := len(s) - maxBytes
	for start < len(s) && !utf8.RuneStart(s[start]) {
		start++
	}
	return s[start:]
}

func sameProjectPath(left, right string) bool {
	normalize := func(path string) string {
		if absolute, err := filepath.Abs(path); err == nil {
			path = absolute
		}
		if resolved, err := filepath.EvalSymlinks(path); err == nil {
			path = resolved
		}
		return filepath.Clean(path)
	}
	left, right = normalize(left), normalize(right)
	if runtime.GOOS == "windows" {
		return strings.EqualFold(left, right)
	}
	return left == right
}
