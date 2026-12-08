package config

import (
	"fmt"
	"maps"
	"slices"

	"github.com/SpherePrime/CLI/vendordeps/catwalk/pkg/catwalk"
)

const (
	OrchestratorReviewRequestReview = "request_review"
	OrchestratorReviewAgentDecides  = "agent_decides"
	OrchestratorReviewAlwaysProceed = "always_proceed"

	OrchestratorExecutionPlanning = "planning"
	OrchestratorExecutionFast     = "fast"
)

type OrchestratorConfig struct {
	Enabled            bool           `json:"enabled,omitempty" jsonschema:"description=Enable Orchestrator mode by default for new chats"`
	Planner            *SelectedModel `json:"planner,omitempty" jsonschema:"description=Model and reasoning configuration for the read-only planner/reviewer"`
	Executor           *SelectedModel `json:"executor,omitempty" jsonschema:"description=Model and reasoning configuration for the fast executor"`
	Verifier           *SelectedModel `json:"verifier,omitempty" jsonschema:"description=Model and reasoning configuration for the strict verifier"`
	FinalReview        *bool          `json:"final_review,omitempty" jsonschema:"description=Run a final read-only verification pass by the planner after code edits"`
	ReviewPolicy       string         `json:"review_policy,omitempty" jsonschema:"description=Artifact review policy: request_review, agent_decides, always_proceed"`
	ExecutionMode      string         `json:"execution_mode,omitempty" jsonschema:"description=Default orchestrator execution mode: planning or fast"`
	WorktreeIsolation  *bool          `json:"worktree_isolation,omitempty" jsonschema:"description=Isolate parallel swarm workers in dedicated git worktrees"`
	ZeroTokenParking   *bool          `json:"zero_token_parking,omitempty" jsonschema:"description=Park completed swarm workers with zero token overhead until mentioned"`
	CheckpointsEnabled *bool          `json:"checkpoints_enabled,omitempty" jsonschema:"description=Persist durable graph checkpoints for pause/resume and time-travel"`
}

type OrchestratorUpdate struct {
	Enabled            *bool          `json:"enabled,omitempty"`
	Planner            *SelectedModel `json:"planner,omitempty"`
	Executor           *SelectedModel `json:"executor,omitempty"`
	Verifier           *SelectedModel `json:"verifier,omitempty"`
	FinalReview        *bool          `json:"final_review,omitempty"`
	ReviewPolicy       *string        `json:"review_policy,omitempty"`
	ExecutionMode      *string        `json:"execution_mode,omitempty"`
	WorktreeIsolation  *bool          `json:"worktree_isolation,omitempty"`
	ZeroTokenParking   *bool          `json:"zero_token_parking,omitempty"`
	CheckpointsEnabled *bool          `json:"checkpoints_enabled,omitempty"`
}

func NormalizeOrchestratorReviewPolicy(policy string) string {
	switch policy {
	case OrchestratorReviewRequestReview, OrchestratorReviewAgentDecides, OrchestratorReviewAlwaysProceed:
		return policy
	default:
		return OrchestratorReviewRequestReview
	}
}

func NormalizeOrchestratorExecutionMode(mode string) string {
	switch mode {
	case OrchestratorExecutionFast:
		return OrchestratorExecutionFast
	default:
		return OrchestratorExecutionPlanning
	}
}

func cloneSelectedModelPtr(m *SelectedModel) *SelectedModel {
	if m == nil {
		return nil
	}
	cp := *m
	if m.Temperature != nil {
		v := *m.Temperature
		cp.Temperature = &v
	}
	if m.TopP != nil {
		v := *m.TopP
		cp.TopP = &v
	}
	if m.TopK != nil {
		v := *m.TopK
		cp.TopK = &v
	}
	if m.FrequencyPenalty != nil {
		v := *m.FrequencyPenalty
		cp.FrequencyPenalty = &v
	}
	if m.PresencePenalty != nil {
		v := *m.PresencePenalty
		cp.PresencePenalty = &v
	}
	if m.ProviderOptions != nil {
		cp.ProviderOptions = maps.Clone(m.ProviderOptions)
	}
	return &cp
}

func cloneBoolPtr(v *bool) *bool {
	if v == nil {
		return nil
	}
	cp := *v
	return &cp
}

func (o OrchestratorConfig) clone() OrchestratorConfig {
	cp := o
	cp.Planner = cloneSelectedModelPtr(o.Planner)
	cp.Executor = cloneSelectedModelPtr(o.Executor)
	cp.Verifier = cloneSelectedModelPtr(o.Verifier)
	cp.FinalReview = cloneBoolPtr(o.FinalReview)
	cp.WorktreeIsolation = cloneBoolPtr(o.WorktreeIsolation)
	cp.ZeroTokenParking = cloneBoolPtr(o.ZeroTokenParking)
	cp.CheckpointsEnabled = cloneBoolPtr(o.CheckpointsEnabled)
	return cp
}

// IsOrchestratorEnabled reports whether Orchestrator mode is active for
// sessionID. A per-session override in SessionOrchestrator takes precedence
// over Orchestrator.Enabled.
func (c *Config) IsOrchestratorEnabled(sessionID string) bool {
	if c == nil {
		return false
	}
	if sessionID != "" && c.SessionOrchestrator != nil {
		if enabled, ok := c.SessionOrchestrator[sessionID]; ok {
			return enabled
		}
	}
	return c.Orchestrator.Enabled
}

func (c *Config) OrchestratorFinalReviewEnabled() bool {
	if c == nil || c.Orchestrator.FinalReview == nil {
		return true
	}
	return *c.Orchestrator.FinalReview
}

func (c *Config) OrchestratorReviewPolicy() string {
	if c == nil {
		return OrchestratorReviewRequestReview
	}
	return NormalizeOrchestratorReviewPolicy(c.Orchestrator.ReviewPolicy)
}

func (c *Config) OrchestratorExecutionMode() string {
	if c == nil {
		return OrchestratorExecutionPlanning
	}
	return NormalizeOrchestratorExecutionMode(c.Orchestrator.ExecutionMode)
}

func (c *Config) OrchestratorWorktreeIsolationEnabled() bool {
	if c == nil || c.Orchestrator.WorktreeIsolation == nil {
		return true
	}
	return *c.Orchestrator.WorktreeIsolation
}

func (c *Config) OrchestratorZeroTokenParkingEnabled() bool {
	if c == nil || c.Orchestrator.ZeroTokenParking == nil {
		return true
	}
	return *c.Orchestrator.ZeroTokenParking
}

func (c *Config) OrchestratorCheckpointsEnabled() bool {
	if c == nil || c.Orchestrator.CheckpointsEnabled == nil {
		return true
	}
	return *c.Orchestrator.CheckpointsEnabled
}

func (c *Config) ResolveOrchestratorVerifier(sessionID string) SelectedModel {
	if c == nil {
		return SelectedModel{}
	}
	if c.Orchestrator.Verifier != nil && c.Orchestrator.Verifier.Provider != "" && c.Orchestrator.Verifier.Model != "" {
		return *c.Orchestrator.Verifier
	}
	return c.ResolveOrchestratorPlanner(sessionID)
}

// ResolveOrchestratorPlanner returns the model configuration used by the
// Orchestrator planner/reviewer role.
func (c *Config) ResolveOrchestratorPlanner(sessionID string) SelectedModel {
	if c == nil {
		return SelectedModel{}
	}
	if c.Orchestrator.Planner != nil && c.Orchestrator.Planner.Provider != "" && c.Orchestrator.Planner.Model != "" {
		return *c.Orchestrator.Planner
	}
	if sessionID != "" && c.SessionModels != nil {
		if m, ok := c.SessionModels[sessionID]; ok && m.Provider != "" && m.Model != "" {
			return m
		}
	}
	if c.Models != nil {
		return c.Models[SelectedModelTypeLarge]
	}
	return SelectedModel{}
}

// ResolveOrchestratorExecutor returns the model configuration used by the
// Orchestrator executor role.
func (c *Config) ResolveOrchestratorExecutor() SelectedModel {
	if c == nil {
		return SelectedModel{}
	}
	if c.Orchestrator.Executor != nil && c.Orchestrator.Executor.Provider != "" && c.Orchestrator.Executor.Model != "" {
		return *c.Orchestrator.Executor
	}
	if c.Models != nil {
		if small, ok := c.Models[SelectedModelTypeSmall]; ok && small.Provider != "" && small.Model != "" {
			return small
		}
		return c.Models[SelectedModelTypeLarge]
	}
	return SelectedModel{}
}

func ResolveOrchestratorRoleReasoning(role string, sel SelectedModel, model catwalk.Model) string {
	if sel.HasExplicitReasoningMode() {
		explicit := sel.EffectiveReasoningMode()
		if role != "planner" || !model.CanReason || explicit != ReasoningModeOff {
			return explicit
		}
	}
	if !model.CanReason {
		return ReasoningModeOff
	}
	levels := model.ReasoningLevels
	if model.DefaultReasoningEffort != "" {
		normDefault := NormalizeReasoningMode(model.DefaultReasoningEffort)
		supported := len(levels) == 0 || slices.Contains(levels, model.DefaultReasoningEffort) || slices.Contains(levels, normDefault)
		if supported {
			if role == "planner" {
				if normDefault != ReasoningModeOff {
					return normDefault
				}
			} else {
				return normDefault
			}
		}
	}
	if role == "planner" {
		if len(levels) == 0 || slices.Contains(levels, ReasoningModeHigh) {
			return ReasoningModeHigh
		}
		if slices.Contains(levels, ReasoningModeMedium) {
			return ReasoningModeMedium
		}
		for _, level := range levels {
			if mode := NormalizeReasoningMode(level); mode != ReasoningModeOff {
				return mode
			}
		}
		return ReasoningModeMedium
	}
	if len(levels) == 0 || slices.Contains(levels, ReasoningModeMedium) {
		return ReasoningModeMedium
	}
	if slices.Contains(levels, ReasoningModeLow) {
		return ReasoningModeLow
	}
	if len(levels) > 0 {
		return NormalizeReasoningMode(levels[0])
	}
	return ReasoningModeOff
}

// UpdateOrchestratorConfig updates Orchestrator settings in memory and persists
// them to models.json at the requested scope. Planner and Executor model
// selections are preserved when Enabled is toggled off.
func (s *ConfigStore) UpdateOrchestratorConfig(scope Scope, sessionID string, update OrchestratorUpdate) error {
	if update.Planner != nil && (update.Planner.Provider == "") != (update.Planner.Model == "") {
		return fmt.Errorf("planner model requires both provider and model")
	}
	if update.Executor != nil && (update.Executor.Provider == "") != (update.Executor.Model == "") {
		return fmt.Errorf("executor model requires both provider and model")
	}
	if update.Verifier != nil && (update.Verifier.Provider == "") != (update.Verifier.Model == "") {
		return fmt.Errorf("verifier model requires both provider and model")
	}
	if update.ReviewPolicy != nil && *update.ReviewPolicy != "" {
		switch *update.ReviewPolicy {
		case OrchestratorReviewRequestReview, OrchestratorReviewAgentDecides, OrchestratorReviewAlwaysProceed:
		default:
			return fmt.Errorf("invalid orchestrator review policy %q", *update.ReviewPolicy)
		}
	}
	if update.ExecutionMode != nil && *update.ExecutionMode != "" {
		switch *update.ExecutionMode {
		case OrchestratorExecutionPlanning, OrchestratorExecutionFast:
		default:
			return fmt.Errorf("invalid orchestrator execution mode %q", *update.ExecutionMode)
		}
	}

	s.writeMu.Lock()
	defer s.writeMu.Unlock()

	var removeKeys []string
	err := s.updateLocked(scope, func(c *Config) map[string]any {
		fields := make(map[string]any)
		if update.Enabled != nil {
			if sessionID != "" {
				if c.SessionOrchestrator == nil {
					c.SessionOrchestrator = make(map[string]bool)
				}
				c.SessionOrchestrator[sessionID] = *update.Enabled
				fields["session_orchestrator"] = c.SessionOrchestrator
			} else {
				c.Orchestrator.Enabled = *update.Enabled
				fields["orchestrator.enabled"] = c.Orchestrator.Enabled
			}
		}
		if update.FinalReview != nil {
			val := *update.FinalReview
			c.Orchestrator.FinalReview = &val
			fields["orchestrator.final_review"] = val
		}
		if update.ReviewPolicy != nil {
			policy := NormalizeOrchestratorReviewPolicy(*update.ReviewPolicy)
			c.Orchestrator.ReviewPolicy = policy
			fields["orchestrator.review_policy"] = policy
		}
		if update.ExecutionMode != nil {
			mode := NormalizeOrchestratorExecutionMode(*update.ExecutionMode)
			c.Orchestrator.ExecutionMode = mode
			fields["orchestrator.execution_mode"] = mode
		}
		if update.WorktreeIsolation != nil {
			val := *update.WorktreeIsolation
			c.Orchestrator.WorktreeIsolation = &val
			fields["orchestrator.worktree_isolation"] = val
		}
		if update.ZeroTokenParking != nil {
			val := *update.ZeroTokenParking
			c.Orchestrator.ZeroTokenParking = &val
			fields["orchestrator.zero_token_parking"] = val
		}
		if update.CheckpointsEnabled != nil {
			val := *update.CheckpointsEnabled
			c.Orchestrator.CheckpointsEnabled = &val
			fields["orchestrator.checkpoints_enabled"] = val
		}
		if update.Verifier != nil {
			if update.Verifier.Provider == "" && update.Verifier.Model == "" {
				c.Orchestrator.Verifier = nil
				removeKeys = append(removeKeys, "orchestrator.verifier")
			} else {
				sel := c.rememberModelSettings(*update.Verifier)
				c.Orchestrator.Verifier = &sel
				fields["orchestrator.verifier"] = sel
				if len(c.ModelSettings) > 0 {
					fields["model_settings"] = c.ModelSettings
				}
			}
		}
		if update.Planner != nil {
			if update.Planner.Provider == "" && update.Planner.Model == "" {
				c.Orchestrator.Planner = nil
				removeKeys = append(removeKeys, "orchestrator.planner")
			} else {
				sel := c.rememberModelSettings(*update.Planner)
				c.Orchestrator.Planner = &sel
				fields["orchestrator.planner"] = sel
				if len(c.ModelSettings) > 0 {
					fields["model_settings"] = c.ModelSettings
				}
			}
		}
		if update.Executor != nil {
			if update.Executor.Provider == "" && update.Executor.Model == "" {
				c.Orchestrator.Executor = nil
				removeKeys = append(removeKeys, "orchestrator.executor")
			} else {
				sel := c.rememberModelSettings(*update.Executor)
				c.Orchestrator.Executor = &sel
				fields["orchestrator.executor"] = sel
				if len(c.ModelSettings) > 0 {
					fields["model_settings"] = c.ModelSettings
				}
			}
		}
		return fields
	})
	if err != nil {
		return err
	}
	if len(removeKeys) > 0 {
		for _, key := range removeKeys {
			if err := s.removeConfigKey(scope, key, sectionFileFor(key)); err != nil {
				return err
			}
			if dir, dirErr := s.configDirForScope(scope); dirErr == nil {
				if legacy := legacyConfigPath(dir); fileHasContent(legacy) {
					if err := s.atomicWriteFileContents(legacy, deleteKeyFn(key)); err != nil {
						return err
					}
				}
			}
		}
		if dir, dirErr := s.configDirForScope(scope); dirErr == nil {
			s.captureStalenessSnapshot(append(slices.Clone(s.loadedPaths), configFilesForDir(dir)...))
		}
	}
	return nil
}
