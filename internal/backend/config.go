package backend

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/SpherePrime/CLI/internal/agent"
	mcptools "github.com/SpherePrime/CLI/internal/agent/tools/mcp"
	"github.com/SpherePrime/CLI/internal/commands"
	"github.com/SpherePrime/CLI/internal/config"
	"github.com/SpherePrime/CLI/internal/oauth"
	"github.com/SpherePrime/CLI/internal/proto"
	"github.com/SpherePrime/CLI/internal/pubsub"
	"github.com/SpherePrime/CLI/internal/skills"
)

// publishConfigChanged publishes a ConfigChanged event on the workspace's
// event broker so all subscribers (e.g. remote clients) refresh their
// cached config snapshot. It also re-initializes any MCP servers whose
// configuration changed as a result of the write.
func publishConfigChanged(ws *Workspace) {
	if ws == nil || ws.App == nil {
		return
	}

	// Re-init MCP servers whose config changed. MCP state is process-global,
	// so this only needs to happen once regardless of which workspace
	// triggered the write. Run async so unrelated config writes (model
	// switches, API keys) don't block on MCP reconciliation. Bound to the
	// workspace ctx so teardown cancels any in-flight init.
	go mcptools.Reinitialize(ws.ctx, ws.Cfg)

	ws.SendEvent(pubsub.Event[proto.ConfigChanged]{
		Type:    pubsub.UpdatedEvent,
		Payload: proto.ConfigChanged{WorkspaceID: ws.ID},
	})
}

func (b *Backend) bindBackgroundDiscovery(ws *Workspace) {
	if ws == nil || ws.Cfg == nil {
		return
	}
	ws.Cfg.SetOnBackgroundDiscovery(func() {
		if ws.ctx == nil || ws.ctx.Err() != nil {
			return
		}
		if ws.Coordinator() != nil {
			updateCtx, cancel := context.WithTimeout(ws.ctx, 15*time.Second)
			if err := ws.UpdateAgentModel(updateCtx); err != nil {
				slog.Warn("Failed to refresh agent after background model discovery", "error", err)
			}
			cancel()
		}
		if ws.ctx.Err() == nil && ws.App != nil {
			ws.SendEvent(pubsub.Event[proto.ConfigChanged]{
				Type:    pubsub.UpdatedEvent,
				Payload: proto.ConfigChanged{WorkspaceID: ws.ID},
			})
		}
	})
}

// MCPResourceContents holds the contents of an MCP resource returned
// by the backend.
type MCPResourceContents struct {
	URI      string `json:"uri"`
	MIMEType string `json:"mime_type,omitempty"`
	Text     string `json:"text,omitempty"`
	Blob     []byte `json:"blob,omitempty"`
}

// SetConfigField sets a key/value pair in the config file for the
// given scope.
func (b *Backend) SetConfigField(workspaceID string, scope config.Scope, key string, value any) error {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return err
	}
	if err := ws.Cfg.SetConfigField(scope, key, value); err != nil {
		return err
	}
	publishConfigChanged(ws)
	return nil
}

// RemoveConfigField removes a key from the config file for the given
// scope.
func (b *Backend) RemoveConfigField(workspaceID string, scope config.Scope, key string) error {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return err
	}
	if err := ws.Cfg.RemoveConfigField(scope, key); err != nil {
		return err
	}
	publishConfigChanged(ws)
	return nil
}

// UpdatePreferredModel updates the preferred model for the given type
// and persists it to the config file at the given scope.
func (b *Backend) UpdatePreferredModel(workspaceID string, scope config.Scope, modelType config.SelectedModelType, model config.SelectedModel) error {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return err
	}
	if model.ReasoningMode != "" {
		catalogModel := ws.Cfg.Config().GetModel(model.Provider, model.Model)
		if catalogModel == nil {
			return fmt.Errorf("model %q not found", model.Model)
		}
		normalized, err := config.NormalizeModelReasoningMode(*catalogModel, model.ReasoningMode)
		if err != nil {
			return err
		}
		model.ReasoningMode = normalized
	}
	if err := ws.Cfg.UpdatePreferredModel(scope, modelType, model); err != nil {
		return err
	}
	b.forgetSubAgents(ws, scope == config.ScopeGlobal)
	publishConfigChanged(ws)
	return nil
}

func (b *Backend) UpdateSessionModel(workspaceID, sessionID string, model *config.SelectedModel) error {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return err
	}
	if model != nil && model.ReasoningMode != "" {
		catalogModel := ws.Cfg.Config().GetModel(model.Provider, model.Model)
		if catalogModel == nil {
			return fmt.Errorf("model %q not found", model.Model)
		}
		normalized, err := config.NormalizeModelReasoningMode(*catalogModel, model.ReasoningMode)
		if err != nil {
			return err
		}
		model.ReasoningMode = normalized
	}
	if err := ws.Cfg.SetSessionModel(sessionID, model); err != nil {
		return err
	}
	if model != nil {
		selected := ws.Cfg.Config().SessionModels[sessionID]
		if err := ws.Cfg.UpdatePreferredModel(config.ScopeGlobal, config.SelectedModelTypeLarge, selected); err != nil {
			return err
		}
	}
	b.forgetSubAgents(ws, model != nil)
	publishConfigChanged(ws)
	return nil
}

// UpdateOrchestratorConfig updates Orchestrator mode settings and persists them
// to the config file.
func (b *Backend) UpdateOrchestratorConfig(workspaceID string, req proto.ConfigOrchestratorRequest) error {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return err
	}
	cfg := ws.Cfg.Config()
	normalizeModel := func(role string, m *config.SelectedModel) (*config.SelectedModel, error) {
		if m == nil {
			return nil, nil
		}
		cp := *m
		if cp.Provider == "" && cp.Model == "" {
			return &cp, nil
		}
		if cp.Provider == "" || cp.Model == "" {
			return nil, fmt.Errorf("%s model requires both provider and model", role)
		}
		if cp.ReasoningMode != "" {
			catalogModel := cfg.GetModel(cp.Provider, cp.Model)
			if catalogModel == nil {
				return nil, fmt.Errorf("model %q not found", cp.Model)
			}
			normalized, err := config.NormalizeModelReasoningMode(*catalogModel, cp.ReasoningMode)
			if err != nil {
				return nil, err
			}
			cp.ReasoningMode = normalized
		}
		return &cp, nil
	}

	planner, err := normalizeModel("planner", req.Planner)
	if err != nil {
		return err
	}
	executor, err := normalizeModel("executor", req.Executor)
	if err != nil {
		return err
	}
	verifier, err := normalizeModel("verifier", req.Verifier)
	if err != nil {
		return err
	}

	if req.SessionID != "" && req.Enabled != nil {
		if err := ws.Cfg.UpdateOrchestratorConfig(config.ScopeWorkspace, req.SessionID, config.OrchestratorUpdate{
			Enabled: req.Enabled,
		}); err != nil {
			return err
		}
	}

	scoped := config.OrchestratorUpdate{
		Planner:            planner,
		Executor:           executor,
		Verifier:           verifier,
		FinalReview:        req.FinalReview,
		ReviewPolicy:       req.ReviewPolicy,
		ExecutionMode:      req.ExecutionMode,
		WorktreeIsolation:  req.WorktreeIsolation,
		ZeroTokenParking:   req.ZeroTokenParking,
		CheckpointsEnabled: req.CheckpointsEnabled,
	}
	if req.SessionID == "" {
		scoped.Enabled = req.Enabled
	}
	if scoped.Enabled != nil ||
		scoped.Planner != nil ||
		scoped.Executor != nil ||
		scoped.Verifier != nil ||
		scoped.FinalReview != nil ||
		scoped.ReviewPolicy != nil ||
		scoped.ExecutionMode != nil ||
		scoped.WorktreeIsolation != nil ||
		scoped.ZeroTokenParking != nil ||
		scoped.CheckpointsEnabled != nil {
		if err := ws.Cfg.UpdateOrchestratorConfig(req.Scope, "", scoped); err != nil {
			return err
		}
	}

	includeAll := req.Scope == config.ScopeGlobal &&
		(planner != nil ||
			executor != nil ||
			verifier != nil ||
			req.FinalReview != nil ||
			req.ReviewPolicy != nil ||
			req.ExecutionMode != nil ||
			req.WorktreeIsolation != nil ||
			req.ZeroTokenParking != nil ||
			req.CheckpointsEnabled != nil ||
			(req.SessionID == "" && req.Enabled != nil))
	b.forgetSubAgents(ws, includeAll)
	publishConfigChanged(ws)
	return nil
}

func (b *Backend) UpdateGameDevConfig(workspaceID string, req proto.ConfigGameDevRequest) error {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return err
	}
	scope := req.Scope
	if req.SessionID != "" {
		scope = config.ScopeWorkspace
	} else if scope != config.ScopeGlobal && scope != config.ScopeWorkspace {
		scope = config.ScopeGlobal
	}
	if err := ws.Cfg.UpdateGameDevConfig(scope, req.SessionID, req.Enabled); err != nil {
		return err
	}
	publishConfigChanged(ws)
	return nil
}

func (b *Backend) UpdateStrictVerifyConfig(workspaceID string, req proto.ConfigStrictVerifyRequest) error {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return err
	}
	scope := req.Scope
	if req.SessionID != "" {
		scope = config.ScopeWorkspace
	} else if scope != config.ScopeGlobal && scope != config.ScopeWorkspace {
		scope = config.ScopeGlobal
	}
	if err := ws.Cfg.UpdateStrictVerifyConfig(scope, req.SessionID, req.Enabled); err != nil {
		return err
	}
	publishConfigChanged(ws)
	return nil
}

// forgetSubAgents clears cached sub-agents on the target workspace's
// coordinator (and on all open workspaces when a global model change occurs).
func (b *Backend) forgetSubAgents(ws *Workspace, includeAll bool) {
	if ws != nil {
		if coord := ws.Coordinator(); coord != nil {
			coord.ForgetSubAgents()
		}
	}
	if !includeAll || b.workspaces == nil {
		return
	}
	for _, opened := range b.workspaces.Seq2() {
		if opened == nil || opened == ws {
			continue
		}
		if coord := opened.Coordinator(); coord != nil {
			coord.ForgetSubAgents()
		}
	}
}

// SetCompactMode sets the compact mode setting and persists it.
func (b *Backend) SetCompactMode(workspaceID string, scope config.Scope, enabled bool) error {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return err
	}
	if err := ws.Cfg.SetCompactMode(scope, enabled); err != nil {
		return err
	}
	publishConfigChanged(ws)
	return nil
}

// SetProviderAPIKey sets the API key for a provider and persists it.
func (b *Backend) SetProviderAPIKey(workspaceID string, scope config.Scope, providerID string, apiKey any) error {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return err
	}
	if err := ws.Cfg.SetProviderAPIKey(scope, providerID, apiKey); err != nil {
		return err
	}
	publishConfigChanged(ws)
	return nil
}

// ImportCopilot attempts to import a GitHub Copilot token from disk.
func (b *Backend) ImportCopilot(workspaceID string) (*oauth.Token, bool, error) {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return nil, false, err
	}
	token, ok := ws.Cfg.ImportCopilot()
	if ok {
		publishConfigChanged(ws)
	}
	return token, ok, nil
}

// RefreshOAuthToken refreshes the OAuth token for a provider.
func (b *Backend) RefreshOAuthToken(ctx context.Context, workspaceID string, scope config.Scope, providerID string) error {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return err
	}
	if err := ws.Cfg.RefreshOAuthToken(ctx, scope, providerID); err != nil {
		return err
	}
	publishConfigChanged(ws)
	return nil
}

// ProjectNeedsInitialization checks whether the project in this
// workspace needs initialization.
func (b *Backend) ProjectNeedsInitialization(workspaceID string) (bool, error) {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return false, err
	}
	return config.ProjectNeedsInitialization(ws.Cfg)
}

// MarkProjectInitialized marks the project as initialized.
func (b *Backend) MarkProjectInitialized(workspaceID string) error {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return err
	}
	if err := config.MarkProjectInitialized(ws.Cfg); err != nil {
		return err
	}
	publishConfigChanged(ws)
	return nil
}

// InitializePrompt builds the initialization prompt for the workspace.
func (b *Backend) InitializePrompt(workspaceID string) (string, error) {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return "", err
	}
	return agent.InitializePrompt(ws.Cfg)
}

// ReadSkill reads a skill's content by ID.
func (b *Backend) ReadSkill(ctx context.Context, workspaceID, skillID string) ([]byte, proto.SkillReadResult, error) {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return nil, proto.SkillReadResult{}, err
	}

	mgr := ws.Skills
	content, result, err := skills.ReadContent(
		mgr.ActiveSkills(), mgr.ResolvedPaths(), mgr.WorkingDir(), skillID,
	)
	if err != nil {
		return nil, proto.SkillReadResult{}, err
	}
	return content, proto.SkillReadResult{
		Name:        result.Name,
		Description: result.Description,
		Source:      string(result.Source),
		Builtin:     result.Builtin,
	}, nil
}

// ListSkills returns the effective visible skills for a workspace.
func (b *Backend) ListSkills(workspaceID string) ([]proto.SkillInfo, error) {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return nil, err
	}
	mgr := ws.Skills
	entries := skills.Catalog(mgr.ActiveSkills(), mgr.ResolvedPaths(), mgr.WorkingDir())
	result := make([]proto.SkillInfo, len(entries))
	for i, entry := range entries {
		result[i] = proto.SkillInfo{
			ID:            entry.ID,
			Name:          entry.Name,
			Description:   entry.Description,
			Label:         entry.Label,
			Source:        string(entry.Source),
			UserInvocable: entry.UserInvocable,
		}
	}
	return result, nil
}

// EnableDockerMCP validates Docker MCP availability, stages the
// configuration, starts the MCP client, and persists the config.
func (b *Backend) EnableDockerMCP(ctx context.Context, workspaceID string) error {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return err
	}

	mcpConfig, err := ws.Cfg.PrepareDockerMCPConfig()
	if err != nil {
		return err
	}

	if err := mcptools.InitializeSingle(ctx, config.DockerMCPName, ws.Cfg); err != nil {
		disableErr := mcptools.DisableSingle(ws.Cfg, config.DockerMCPName)
		ws.Cfg.RemoveDockerMCPInMemory()
		return fmt.Errorf("failed to start docker MCP: %w", errors.Join(err, disableErr))
	}

	if err := ws.Cfg.PersistDockerMCPConfig(mcpConfig); err != nil {
		disableErr := mcptools.DisableSingle(ws.Cfg, config.DockerMCPName)
		ws.Cfg.RemoveDockerMCPInMemory()
		return fmt.Errorf("docker MCP started but failed to persist configuration: %w", errors.Join(err, disableErr))
	}

	publishConfigChanged(ws)
	return nil
}

// DisableDockerMCP closes the Docker MCP client, removes the
// configuration, and persists the change.
func (b *Backend) DisableDockerMCP(workspaceID string) error {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return err
	}

	if err := mcptools.DisableSingle(ws.Cfg, config.DockerMCPName); err != nil {
		return fmt.Errorf("failed to disable docker MCP: %w", err)
	}

	if err := ws.Cfg.DisableDockerMCP(); err != nil {
		return err
	}

	publishConfigChanged(ws)
	return nil
}

// RefreshMCPTools refreshes the tools for a named MCP server.
func (b *Backend) RefreshMCPTools(ctx context.Context, workspaceID, name string) error {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return err
	}
	mcptools.RefreshTools(ctx, ws.Cfg, name)
	return nil
}

// ReadMCPResource reads a resource from a named MCP server.
func (b *Backend) ReadMCPResource(ctx context.Context, workspaceID, name, uri string) ([]MCPResourceContents, error) {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return nil, err
	}
	contents, err := mcptools.ReadResource(ctx, ws.Cfg, name, uri)
	if err != nil {
		return nil, err
	}
	result := make([]MCPResourceContents, len(contents))
	for i, c := range contents {
		result[i] = MCPResourceContents{
			URI:      c.URI,
			MIMEType: c.MIMEType,
			Text:     c.Text,
			Blob:     c.Blob,
		}
	}
	return result, nil
}

// GetMCPPrompt retrieves a prompt from a named MCP server.
func (b *Backend) GetMCPPrompt(workspaceID, clientID, promptID string, args map[string]string) (string, error) {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return "", err
	}
	return commands.GetMCPPrompt(ws.Cfg, clientID, promptID, args)
}

func (b *Backend) ListMCPPrompts(workspaceID string) ([]proto.MCPPrompt, error) {
	if _, err := b.GetWorkspace(workspaceID); err != nil {
		return nil, err
	}
	prompts, err := commands.LoadMCPPrompts()
	if err != nil {
		return nil, err
	}
	result := make([]proto.MCPPrompt, len(prompts))
	for i, prompt := range prompts {
		arguments := make([]proto.MCPPromptArgument, len(prompt.Arguments))
		for j, argument := range prompt.Arguments {
			arguments[j] = proto.MCPPromptArgument{
				ID:          argument.ID,
				Title:       argument.Title,
				Description: argument.Description,
				Required:    argument.Required,
			}
		}
		result[i] = proto.MCPPrompt{
			ID:          prompt.ID,
			Title:       prompt.Title,
			Description: prompt.Description,
			PromptID:    prompt.PromptID,
			ClientID:    prompt.ClientID,
			Arguments:   arguments,
		}
	}
	return result, nil
}

// GetWorkingDir returns the working directory for a workspace.
func (b *Backend) GetWorkingDir(workspaceID string) (string, error) {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return "", err
	}
	return ws.Cfg.WorkingDir(), nil
}
