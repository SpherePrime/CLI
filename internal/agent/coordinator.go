package agent

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/SpherePrime/CLI/internal/agent/hyper"
	"github.com/SpherePrime/CLI/internal/agent/notify"
	"github.com/SpherePrime/CLI/internal/agent/primeai"
	"github.com/SpherePrime/CLI/internal/agent/prompt"
	"github.com/SpherePrime/CLI/internal/agent/tools"
	"github.com/SpherePrime/CLI/internal/agent/tools/mcp"
	"github.com/SpherePrime/CLI/internal/config"
	"github.com/SpherePrime/CLI/internal/customagents"
	"github.com/SpherePrime/CLI/internal/discover"
	"github.com/SpherePrime/CLI/internal/filetracker"
	"github.com/SpherePrime/CLI/internal/goal"
	"github.com/SpherePrime/CLI/internal/history"
	"github.com/SpherePrime/CLI/internal/hooks"
	primelog "github.com/SpherePrime/CLI/internal/log"
	"github.com/SpherePrime/CLI/internal/lsp"
	"github.com/SpherePrime/CLI/internal/message"
	"github.com/SpherePrime/CLI/internal/oauth"
	"github.com/SpherePrime/CLI/internal/permission"
	"github.com/SpherePrime/CLI/internal/pubsub"
	"github.com/SpherePrime/CLI/internal/question"
	"github.com/SpherePrime/CLI/internal/session"
	"github.com/SpherePrime/CLI/internal/skills"
	"github.com/SpherePrime/CLI/vendordeps/catwalk/pkg/catwalk"
	"github.com/SpherePrime/CLI/vendordeps/fantasy"
	"github.com/SpherePrime/CLI/vendordeps/x/sync/errgroup"

	"github.com/SpherePrime/CLI/vendordeps/fantasy/providers/anthropic"
	"github.com/SpherePrime/CLI/vendordeps/fantasy/providers/azure"
	"github.com/SpherePrime/CLI/vendordeps/fantasy/providers/bedrock"
	"github.com/SpherePrime/CLI/vendordeps/fantasy/providers/google"
	"github.com/SpherePrime/CLI/vendordeps/fantasy/providers/openai"
	"github.com/SpherePrime/CLI/vendordeps/fantasy/providers/openaicompat"
	"github.com/SpherePrime/CLI/vendordeps/fantasy/providers/openrouter"
	"github.com/SpherePrime/CLI/vendordeps/fantasy/providers/vercel"
	"github.com/SpherePrime/CLI/vendordeps/qjebbs/go-jsons"
)

// Coordinator errors.
var (
	errCoderAgentNotConfigured         = errors.New("coder agent not configured")
	errPlanAgentNotConfigured          = errors.New("plan agent not configured")
	errMainAgentNotFound               = errors.New("main agent not found")
	errModelProviderNotConfigured      = errors.New("model provider not configured")
	errLargeModelNotSelected           = errors.New("large model not selected")
	errSmallModelNotSelected           = errors.New("small model not selected")
	errLargeModelProviderNotConfigured = errors.New("large model provider not configured")
	errSmallModelProviderNotConfigured = errors.New("small model provider not configured")
	errLargeModelNotFound              = errors.New("large model not found in provider config")
	errSmallModelNotFound              = errors.New("small model not found in provider config")
)

// Copilot models that use the Responses API instead of Chat Completions.
var copilotResponsesModels = map[string]bool{
	"gpt-5.2":       true,
	"gpt-5.2-codex": true,
	"gpt-5.3-codex": true,
	"gpt-5.4":       true,
	"gpt-5.4-mini":  true,
	"gpt-5.5":       true,
	"gpt-5-mini":    true,
	"gpt-5.6-luna":  true,
	"gpt-5.6-terra": true,
	"gpt-5.6-sol":   true,
	"gpt-6-astra":   true,
	"grok-4.5":      true,
	"grok-4.6":      true,
}

// OpenCode models that use the Anthropic Messages API instead of Chat
// Completions. Which endpoint serves each model differs per provider, see
// https://opencode.ai/docs/zen and https://opencode.ai/docs/go.
func isOpenCodeMessagesModel(providerID, modelID string) bool {
	switch providerID {
	case string(catwalk.InferenceProviderOpenCodeGo):
		return strings.HasPrefix(modelID, "minimax-") ||
			strings.HasPrefix(modelID, "qwen3.6-") ||
			strings.HasPrefix(modelID, "qwen3.7-") ||
			strings.HasPrefix(modelID, "qwen3.8-")
	case string(catwalk.InferenceProviderOpenCodeZen):
		return strings.HasPrefix(modelID, "claude-") ||
			strings.HasPrefix(modelID, "qwen3.5-") ||
			strings.HasPrefix(modelID, "qwen3.6-") ||
			strings.HasPrefix(modelID, "qwen3.7-") ||
			strings.HasPrefix(modelID, "qwen3.8-")
	}
	return false
}

// OpenCode models that use the OpenAI Responses API instead of Chat
// Completions. See https://opencode.ai/docs/zen and https://opencode.ai/docs/go.
func isOpenCodeResponsesModel(modelID string) bool {
	return strings.HasPrefix(modelID, "gpt-") ||
		strings.HasPrefix(modelID, "grok-") ||
		strings.HasPrefix(modelID, "muse-spark-")
}

type Coordinator interface {
	SetMainAgent(agentName string) error
	Run(ctx context.Context, sessionID, prompt string, attachments ...message.Attachment) (*fantasy.AgentResult, error)
	// RunAccepted runs a call that was already accepted via
	// BeginAccepted on the fire-and-forget dispatch path. The handle is
	// the only carrier of accept-state across the backend.runAgent /
	// Coordinator / sessionAgent.Run layers: it reaches
	// sessionAgent.Run as SessionAgentCall.Accepted, where it is
	// consumed under dispatchMu once the accepted -> (cancel-on-entry |
	// queued | active) transition is chosen.
	RunAccepted(ctx context.Context, accept *AcceptedRun, sessionID, prompt string, attachments ...message.Attachment) (*fantasy.AgentResult, error)
	BeginAccepted(sessionID string) *AcceptedRun
	Cancel(sessionID string)
	CancelAll()
	IsSessionBusy(sessionID string) bool
	IsBusy() bool
	QueuedPrompts(sessionID string) int
	QueuedPromptsList(sessionID string) []string
	ClearQueue(sessionID string)
	Summarize(context.Context, string) error
	Model() Model
	UpdateModels(ctx context.Context) error
	ForgetSubAgents()
	GenerateTitle(ctx context.Context, sessionID, prompt string)
}

type coordinator struct {
	cfg         *config.ConfigStore
	sessions    session.Service
	messages    message.Service
	permissions permission.Service
	questions   question.Service
	history     history.Service
	filetracker filetracker.Service
	goals       goal.Store
	lspManager  *lsp.Manager
	notify      pubsub.Publisher[notify.Notification]
	runComplete pubsub.Publisher[notify.RunComplete]
	customAgents *customagents.Service
	interactive bool

	// agentMu guards mainAgent and mainAgentName: SetMainAgent runs on
	// HTTP handler goroutines while runs, cancels, and probes read the
	// current agent from their own goroutines.
	agentMu       sync.RWMutex
	mainAgent     SessionAgent
	mainAgentName string
	agents        map[string]SessionAgent

	// subAgents caches sub-agents built on demand by the agent tool, keyed by
	// config agent name. Building one wires a provider and two models, which
	// is far too expensive to redo on every call.
	subAgentMu sync.Mutex
	subAgents  map[string]SessionAgent

	// agentJobs tracks sub-agents started with the agent tool's background
	// mode, keyed by job id. The registry is the only record of an
	// in-flight background run, so it must outlive the step that started it.
	jobMu             sync.Mutex
	agentJobs         map[string]*agentJob
	agentJobSeq       int64
	workerCostMu      sync.Mutex
	workerLifecycle   context.Context
	teamNoticeMu      sync.Mutex
	teamNoticePending map[string]bool
	teamReasoning     sync.Map
	teamGameDev       sync.Map
	teamStrictVerify  sync.Map
	verifyTrackers    sync.Map

	// Skills discovery results (session-start snapshot).
	allSkills    []*skills.Skill // Pre-filter: all discovered after dedup.
	activeSkills []*skills.Skill // Post-filter: active skills only.
	skillTracker *skills.Tracker

	readyWg errgroup.Group

	// backgroundWakeRunner, when set by tests, replaces the run dispatch
	// behind background job wake-ups.
	backgroundWakeRunner func(ctx context.Context, sessionID, prompt string)
	wakeMu               sync.Mutex
	pendingWakes         map[string]int
}

// CoordinatorOptions holds the dependencies for NewCoordinator. Using a
// struct keeps the constructor self-documenting and avoids a long
// positional parameter list.
type CoordinatorOptions struct {
	Config      *config.ConfigStore
	Sessions    session.Service
	Messages    message.Service
	Permissions permission.Service
	Questions   question.Service
	History     history.Service
	FileTracker filetracker.Service
	Goals       goal.Store
	LSPManager  *lsp.Manager
	Notify      pubsub.Publisher[notify.Notification]
	RunComplete  pubsub.Publisher[notify.RunComplete]
	Skills       *skills.Manager
	CustomAgents *customagents.Service
	Interactive  bool
}

func NewCoordinator(ctx context.Context, opts CoordinatorOptions) (Coordinator, error) {
	// Skills are pre-discovered by the caller (see app.New /
	// backend.CreateWorkspace) and passed in via the manager. If no
	// manager was provided (legacy callers), fall back to an in-line
	// discovery so the coordinator still works.
	var allSkills, activeSkills []*skills.Skill
	if opts.Skills != nil {
		allSkills = opts.Skills.AllSkills()
		activeSkills = opts.Skills.ActiveSkills()
	} else {
		allSkills, activeSkills = discoverSkills(opts.Config)
	}
	skillTracker := skills.NewTracker(activeSkills)

	c := &coordinator{
		cfg:             opts.Config,
		sessions:        opts.Sessions,
		messages:        opts.Messages,
		permissions:     opts.Permissions,
		questions:       opts.Questions,
		history:         opts.History,
		filetracker:     opts.FileTracker,
		goals:           opts.Goals,
		lspManager:      opts.LSPManager,
		notify:          opts.Notify,
		runComplete:     opts.RunComplete,
		customAgents:    opts.CustomAgents,
		agents:          make(map[string]SessionAgent),
		subAgents:       make(map[string]SessionAgent),
		agentJobs:       make(map[string]*agentJob),
		workerLifecycle: ctx,
		allSkills:       allSkills,
		activeSkills:    activeSkills,
		skillTracker:    skillTracker,
		interactive:     opts.Interactive,
	}

	agentCfg, ok := opts.Config.Config().Agents[config.AgentGeneral]
	if !ok {
		return nil, errCoderAgentNotConfigured
	}

	coderPrompt, err := coderPrompt(prompt.WithWorkingDir(c.cfg.WorkingDir()))
	if err != nil {
		return nil, err
	}

	agent, err := c.buildAgent(ctx, coderPrompt, agentCfg, false)
	if err != nil {
		return nil, err
	}
	c.agents[config.AgentGeneral] = agent

	planCfg, ok := c.cfg.Config().Agents[config.AgentPlan]
	if !ok {
		return nil, errPlanAgentNotConfigured
	}

	planSystemPrompt, err := planPrompt(prompt.WithWorkingDir(c.cfg.WorkingDir()))
	if err != nil {
		return nil, err
	}

	planAgent, err := c.buildAgent(ctx, planSystemPrompt, planCfg, false)
	if err != nil {
		return nil, err
	}
	c.agents[config.AgentPlan] = planAgent

	// The task agent is normally spawned on demand by the agent tool, which
	// builds its own instance from the same config. Registering it here as
	// well keeps c.agents consistent with the agent list the UI offers, so
	// switching the main agent to "task" resolves instead of failing with
	// errMainAgentNotFound.
	//
	// Registration is best-effort: unlike coder and plan, task has no
	// dedicated model requirement, so failing to build it must not stop the
	// app from starting. Without a registry entry it simply stays unavailable
	// as a main agent and is still built on demand by the agent tool.
	if taskCfg, ok := c.cfg.Config().Agents[config.AgentTask]; ok {
		if taskSystemPrompt, perr := taskPrompt(prompt.WithWorkingDir(c.cfg.WorkingDir())); perr != nil {
			slog.Warn("Task agent not registered as a main agent", "error", perr)
		} else if taskAgent, berr := c.buildAgent(ctx, taskSystemPrompt, taskCfg, false); berr != nil {
			slog.Warn("Task agent not registered as a main agent", "error", berr)
		} else {
			c.agents[config.AgentTask] = taskAgent
		}
	}

	if designerCfg, ok := c.cfg.Config().Agents[config.AgentDesigner]; ok {
		if designerSystemPrompt, perr := designerPrompt(prompt.WithWorkingDir(c.cfg.WorkingDir())); perr != nil {
			slog.Warn("Designer agent not registered", "error", perr)
		} else if designerAgent, berr := c.buildAgent(ctx, designerSystemPrompt, designerCfg, false); berr != nil {
			slog.Warn("Designer agent not registered", "error", berr)
		} else {
			c.agents[config.AgentDesigner] = designerAgent
		}
	}

	c.mainAgent = agent
	c.mainAgentName = config.AgentGeneral
	return c, nil
}

// activeAgent returns the coordinator's current main agent and its config
// name as one snapshot. Callers use the snapshot for the whole operation,
// so a SetMainAgent racing mid-flight never splits a run, model refresh, or
// summarize across two agents.
func (c *coordinator) activeAgent() (SessionAgent, string) {
	c.agentMu.RLock()
	defer c.agentMu.RUnlock()
	return c.mainAgent, c.mainAgentName
}

// currentAgent returns the current main agent.
func (c *coordinator) currentAgent() SessionAgent {
	agent, _ := c.activeAgent()
	return agent
}

func (c *coordinator) SetMainAgent(agentName string) error {
	c.agentMu.Lock()
	defer c.agentMu.Unlock()
	agent, ok := c.agents[agentName]
	if !ok {
		return fmt.Errorf("%w: %s", errMainAgentNotFound, agentName)
	}
	c.mainAgent = agent
	c.mainAgentName = agentName
	return nil
}

// Run implements Coordinator.
func (c *coordinator) Run(ctx context.Context, sessionID string, prompt string, attachments ...message.Attachment) (*fantasy.AgentResult, error) {
	return c.run(ctx, nil, sessionID, prompt, attachments...)
}

// RunAccepted implements Coordinator.
func (c *coordinator) RunAccepted(ctx context.Context, accept *AcceptedRun, sessionID string, prompt string, attachments ...message.Attachment) (*fantasy.AgentResult, error) {
	return c.run(ctx, accept, sessionID, prompt, attachments...)
}

// run is the shared implementation behind Run and RunAccepted. When
// accept is non-nil it is threaded onto the SessionAgentCall as
// Accepted so sessionAgent.Run can consume the accept reservation under
// dispatchMu; when nil (the in-process/local path) no accept tracking
// applies.
func (c *coordinator) run(ctx context.Context, accept *AcceptedRun, sessionID string, prompt string, attachments ...message.Attachment) (*fantasy.AgentResult, error) {
	publishCtx := ctx
	if accept != nil {
		var cancelRun context.CancelFunc
		ctx, cancelRun = accept.BindContext(ctx)
		defer cancelRun()
	}
	handoffCanceled := func(target SessionAgent) (*fantasy.AgentResult, error, bool) {
		if accept == nil || ctx.Err() == nil || publishCtx.Err() != nil {
			return nil, nil, false
		}
		if target == nil {
			target = c.currentAgent()
		}
		res, runErr := target.Run(publishCtx, SessionAgentCall{
			SessionID:   sessionID,
			RunID:       RunIDFromContext(publishCtx),
			Prompt:      prompt,
			Attachments: attachments,
			Accepted:    accept,
		})
		return res, runErr, true
	}
	if err := c.readyWg.Wait(); err != nil {
		return nil, err
	}
	ctx = c.withTeamReasoning(ctx, sessionID)
	gameDevEnabled := c.resolveRunGameDev(ctx, sessionID)
	strictVerifyEnabled := c.resolveRunStrictVerify(ctx, sessionID)
	verifyTracker := newRunVerifyTracker()
	c.verifyTrackers.Store(sessionID, verifyTracker)
	defer c.verifyTrackers.Delete(sessionID)
	ctx = withVerifyTracker(ctx, verifyTracker)

	if !c.interactive {
		if err := mcp.WaitForInitBudget(ctx, mcp.InitWaitBudget); err != nil {
			if res, runErr, handled := handoffCanceled(nil); handled {
				return res, runErr
			}
			return nil, fmt.Errorf("failed to wait for MCP initialization: %w", err)
		}
	}

	agent, agentName := c.activeAgent()
	c.ForgetSubAgents()
	if err := c.updateAgentModels(ctx, agent, agentName); err != nil {
		if res, runErr, handled := handoffCanceled(agent); handled {
			return res, runErr
		}
		return nil, fmt.Errorf("failed to update models: %w", err)
	}

	var (
		model       Model
		providerCfg config.ProviderConfig
		maxTokens   int64
		mergedOptions fantasy.ProviderOptions
		temp        *float64
		topP        *float64
		topK        *int64
		freqPenalty *float64
		presPenalty *float64
		orchCall    *OrchestratorCallConfig
		err         error
	)

	if agentName == config.AgentGeneral && c.cfg.Config().IsOrchestratorEnabled(sessionID) {
		cfg := c.cfg.Config()
		plannerSel := cfg.ResolveOrchestratorPlanner(sessionID)
		executorSel := cfg.ResolveOrchestratorExecutor()

		if catModel := cfg.GetModel(plannerSel.Provider, plannerSel.Model); catModel != nil && catModel.CanReason {
			if !plannerSel.HasExplicitReasoningMode() || plannerSel.EffectiveReasoningMode() == config.ReasoningModeOff {
				plannerSel.ReasoningMode = config.ResolveOrchestratorRoleReasoning("planner", plannerSel, *catModel)
				plannerSel.ReasoningEffort = ""
			}
		}
		plannerModel, plannerProviderCfg, pErr := c.buildSelectedModel(ctx, plannerSel, false)
		if pErr != nil {
			if res, runErr, handled := handoffCanceled(agent); handled {
				return res, runErr
			}
			return nil, pErr
		}
		plannerModel = resolveOrchestratorRoleModel("planner", plannerModel)
		if rErr := c.refreshTokenIfExpired(ctx, plannerProviderCfg); rErr != nil {
			slog.Error("Failed to refresh OAuth2 token for orchestrator planner. Proceeding with existing token.", "error", rErr)
		}

		if catModel := cfg.GetModel(executorSel.Provider, executorSel.Model); catModel != nil && !executorSel.HasExplicitReasoningMode() && catModel.CanReason {
			executorSel.ReasoningMode = config.ResolveOrchestratorRoleReasoning("executor", executorSel, *catModel)
		}
		executorModel, executorProviderCfg, eErr := c.buildSelectedModel(ctx, executorSel, false)
		if eErr != nil {
			if res, runErr, handled := handoffCanceled(agent); handled {
				return res, runErr
			}
			return nil, eErr
		}
		executorModel = resolveOrchestratorRoleModel("executor", executorModel)
		if executorProviderCfg.ID != plannerProviderCfg.ID {
			if rErr := c.refreshTokenIfExpired(ctx, executorProviderCfg); rErr != nil {
				slog.Error("Failed to refresh OAuth2 token for orchestrator executor. Proceeding with existing token.", "error", rErr)
			}
		}

		plannerOpts, pTemp, pTopP, pTopK, pFreq, pPres := mergeCallOptions(plannerModel, plannerProviderCfg)
		plannerMaxTokens := callMaxOutputTokens(ctx, c.cfg, plannerModel, plannerProviderCfg.Type)
		executorOpts, eTemp, eTopP, eTopK, eFreq, ePres := mergeCallOptions(executorModel, executorProviderCfg)
		executorMaxTokens := callMaxOutputTokens(ctx, c.cfg, executorModel, executorProviderCfg.Type)

		orchCall = &OrchestratorCallConfig{
			Enabled:            true,
			FinalReviewEnabled: cfg.OrchestratorFinalReviewEnabled(),
			GameDev:            gameDevEnabled,
			ReviewPolicy:       cfg.OrchestratorReviewPolicy(),
			ExecutionMode:      cfg.OrchestratorExecutionMode(),
			Planner: OrchestratorRoleConfig{
				Model:              plannerModel,
				ProviderOptions:    plannerOpts,
				SystemPromptPrefix: plannerProviderCfg.SystemPromptPrefix,
				MaxOutputTokens:    plannerMaxTokens,
				Temperature:        pTemp,
				TopP:               pTopP,
				TopK:               callTopK(plannerProviderCfg, pTopK),
				FrequencyPenalty:   pFreq,
				PresencePenalty:    pPres,
				OnAuthRefresh:      c.makeAuthRefreshCallback(plannerProviderCfg),
			},
			Executor: OrchestratorRoleConfig{
				Model:              executorModel,
				ProviderOptions:    executorOpts,
				SystemPromptPrefix: executorProviderCfg.SystemPromptPrefix,
				MaxOutputTokens:    executorMaxTokens,
				Temperature:        eTemp,
				TopP:               eTopP,
				TopK:               callTopK(executorProviderCfg, eTopK),
				FrequencyPenalty:   eFreq,
				PresencePenalty:    ePres,
				OnAuthRefresh:      c.makeAuthRefreshCallback(executorProviderCfg),
			},
		}

		model = plannerModel
		providerCfg = plannerProviderCfg
		maxTokens = plannerMaxTokens
		mergedOptions = plannerOpts
		temp = pTemp
		topP = pTopP
		topK = pTopK
		freqPenalty = pFreq
		presPenalty = pPres
	} else {
		model = agent.Model()
		if override := c.sessionModel(ctx, sessionID); override != nil {
			model = *override
		}
		var ok bool
		providerCfg, ok = c.cfg.Config().Providers.Get(model.ModelCfg.Provider)
		if !ok {
			return nil, errModelProviderNotConfigured
		}
		model, err = c.applyRunReasoning(ctx, model, providerCfg)
		if err != nil {
			if res, runErr, handled := handoffCanceled(agent); handled {
				return res, runErr
			}
			return nil, err
		}
		maxTokens = callMaxOutputTokens(ctx, c.cfg, model, providerCfg.Type)

		mergedOptions, temp, topP, topK, freqPenalty, presPenalty = mergeCallOptions(model, providerCfg)

		if err := c.refreshTokenIfExpired(ctx, providerCfg); err != nil {
			// NOTE(@dwertyfa288): We don't return here because the event handling to ask the user to reauthenticate
			// depends on the flow below. If refresh fails, proceed with the token we have.
			slog.Error("Failed to refresh OAuth2 token. Proceeding with existing token.", "error", err)
		}
	}

	if res, runErr, handled := handoffCanceled(agent); handled {
		return res, runErr
	}

	// Coalesce per-attempt RunComplete payloads so only the final
	// outcome reaches subscribers. Without this, the first attempt's
	// failed RunComplete (unauthorized) would race ahead of the
	// retry's success, and `prime run` would exit on the stale error
	// before ever seeing the retry result. Each attempt's
	// SessionAgentCall.OnComplete hook overwrites latest; we publish
	// exactly once after retries resolve, via PublishMustDeliver, so
	// a momentarily-full subscriber buffer can't silently drop the
	// terminal event.
	var (
		latest    notify.RunComplete
		hasLatest bool
	)
	onComplete := func(rc notify.RunComplete) {
		latest = rc
		hasLatest = true
	}
	// Propagate the caller-supplied RunID (set via agent.WithRunID
	// at the HTTP boundary in backend.SendMessage) onto the
	// SessionAgentCall so the terminal RunComplete event echoes it
	// back. Both attempts in the retry chain reuse the same RunID;
	// the coalesce closure publishes the final outcome under that
	// same correlator.
	runID := RunIDFromContext(ctx)
	teamNote := ""
	customAgentsNote := ""
	if !message.HiddenUserMessage(ctx) {
		if orchCall == nil {
			teamNote = c.teamNote(ctx, sessionID)
		}
		if agentName != config.AgentDesigner {
			customAgentsNote = c.customAgentsIndexNote(ctx)
		}
	}
	goalNote, goalActive := c.goalNote(ctx, sessionID)
	run := func() (*fantasy.AgentResult, error) {
		return agent.Run(ctx, SessionAgentCall{
			ModelOverride:     &model,
			SessionID:         sessionID,
			RunID:             runID,
			Prompt:            prompt,
			TeamNote:          teamNote,
			GoalNote:          goalNote,
			CustomAgentsNote:  customAgentsNote,
			KeepTodos:         goalActive,
			HiddenUserMessage: message.HiddenUserMessage(ctx),
			Attachments:       attachments,
			MaxOutputTokens:   maxTokens,
			ProviderOptions:   mergedOptions,
			Temperature:       temp,
			TopP:              topP,
			TopK:              callTopK(providerCfg, topK),
			FrequencyPenalty:  freqPenalty,
			PresencePenalty:   presPenalty,
			OnComplete:        onComplete,
			Accepted:          accept,
			OnAuthRefresh:     c.makeAuthRefreshCallback(providerCfg),
			Orchestrator:      orchCall,
			GameDev:           gameDevEnabled,
			StrictVerify:      strictVerifyEnabled,
		})
	}
	// continueRun replays the request with a different prompt and without the
	// accept reservation: that reservation belongs to the first attempt.
	continueRun := func(nextPrompt string) (*fantasy.AgentResult, error) {
		currentGoalNote, _ := c.goalNote(ctx, sessionID)
		return agent.Run(ctx, SessionAgentCall{
			ModelOverride:     &model,
			SessionID:         sessionID,
			RunID:             runID,
			Prompt:            nextPrompt,
			GoalNote:          currentGoalNote,
			KeepTodos:         true,
			HiddenUserMessage: true,
			MaxOutputTokens:   maxTokens,
			ProviderOptions:   mergedOptions,
			Temperature:       temp,
			TopP:              topP,
			TopK:              callTopK(providerCfg, topK),
			FrequencyPenalty:  freqPenalty,
			PresencePenalty:   presPenalty,
			OnComplete:        onComplete,
			OnAuthRefresh:     c.makeAuthRefreshCallback(providerCfg),
			Orchestrator:      orchCall,
			GameDev:           gameDevEnabled,
			StrictVerify:      strictVerifyEnabled,
		})
	}
	beforeLoaded := c.skillTracker.LoadedNames()
	result, originalErr := run()
	recoverFromOverflow := func(stepPrompt string) {
		if isContextOverflowError(originalErr) && !c.cfg.Config().Options.DisableAutoSummarize {
			summarizeCtx := withSummarizeModel(ctx, model, providerCfg.SystemPromptPrefix)
			summarizeOpts := mergedOptions
			summarizeAuthRefresh := c.makeAuthRefreshCallback(providerCfg)
			if orchCall != nil {
				summarizeCtx = withSummarizeModel(ctx, orchCall.Planner.Model, orchCall.Planner.SystemPromptPrefix)
				summarizeOpts = orchCall.Planner.ProviderOptions
				summarizeAuthRefresh = orchCall.Planner.OnAuthRefresh
			}
			summarizeCtx = context.WithValue(summarizeCtx, overflowCompactionKey{}, true)
			if summarizeErr := agent.Summarize(summarizeCtx, sessionID, summarizeOpts, summarizeAuthRefresh); summarizeErr != nil {
				originalErr = summarizeErr
				slog.Warn("Failed to summarize after context overflow", "error", summarizeErr, "session_id", sessionID)
			} else {
				result, originalErr = continueRun(contextOverflowContinuation(stepPrompt))
			}
		}
	}
	// A provider error — a timeout, a rate limit, a dropped stream — ends the
	// turn before the task is done. With auto-continue on, the chat resumes
	// itself the same way a sub-agent does, so the user does not have to press
	// retry by hand. A cancelled or normally finished run never continues.
	recoverFromProviderErrors := func() {
		for attempt := 0; autoContinueEnabled(c.cfg.Config(), ctx, originalErr, attempt); attempt++ {
			slog.Info("Continuing chat after provider error",
				"session_id", sessionID,
				"attempt", attempt+1,
				"error", originalErr,
			)
			result, originalErr = continueRun(autoContinuePrompt)
		}
	}
	recoverFromOverflow(prompt)
	recoverFromProviderErrors()
	for attempt := 0; attempt < 2 && originalErr == nil && ctx.Err() == nil && result != nil; attempt++ {
		current, getErr := c.sessions.Get(ctx, sessionID)
		if getErr != nil || !unfinishedProgress(result.Response.Content.Text(), session.HasIncompleteTodos(current.Todos)) {
			break
		}
		result, originalErr = continueRun(progressContinuationPrompt)
		recoverFromOverflow(progressContinuationPrompt)
		recoverFromProviderErrors()
	}
	if !goalActive && agentName != config.AgentPlan && orchCall == nil {
		canDelegate := c.cfg == nil || c.cfg.Config() == nil || c.cfg.Config().Options == nil || !c.cfg.Config().Options.DisableMultiAgent
		reasoning := coordinatorReasoningMode(ctx, model.ModelCfg)
		for attempt := 0; originalErr == nil && ctx.Err() == nil && result != nil && c.QueuedPrompts(sessionID) == 0; attempt++ {
			gatePrompt, needGate := verifyTracker.nextGatePrompt(strictVerifyEnabled, reasoning, canDelegate, attempt)
			if !needGate {
				break
			}
			result, originalErr = continueRun(gatePrompt)
			recoverFromOverflow(gatePrompt)
			recoverFromProviderErrors()
		}
	}
	goalDriver := goal.NewDriver()
	for originalErr == nil && ctx.Err() == nil {
		stepPrompt, stop := c.nextGoalStep(ctx, sessionID, goalDriver)
		if stop != goal.StopNone {
			if stop != goal.StopNoGoal {
				slog.Info("Chat goal loop stopped", "session_id", sessionID, "reason", stop)
			}
			break
		}
		result, originalErr = continueRun(stepPrompt)
		recoverFromOverflow(stepPrompt)
		recoverFromProviderErrors()
	}
	logTurnSkillUsage(sessionID, prompt, c.activeSkills, c.skillTracker, beforeLoaded)

	// Notify only if still unauthorized after retry — a successful
	// retry means the user doesn't need to re-authenticate. AWS SSO is
	// handled transparently inside OnAuthRefresh, so it needs no post-run
	// notification here.
	if originalErr != nil && isUnauthorized(originalErr) && c.notify != nil {
		notified := map[string]bool{}
		for _, pid := range []string{model.ModelCfg.Provider} {
			if pid == hyper.Name || pid == primeai.Name {
				notified[pid] = true
				c.notify.Publish(pubsub.CreatedEvent, notify.Notification{
					Type:       notify.TypeReAuthenticate,
					ProviderID: pid,
				})
			}
		}
		if orchCall != nil {
			pid := orchCall.Executor.Model.ModelCfg.Provider
			if (pid == hyper.Name || pid == primeai.Name) && !notified[pid] {
				c.notify.Publish(pubsub.CreatedEvent, notify.Notification{
					Type:       notify.TypeReAuthenticate,
					ProviderID: pid,
				})
			}
		}
	}

	c.finishBackgroundWork(sessionID, result, originalErr)
	if hasLatest && c.runComplete != nil {
		c.runComplete.PublishMustDeliver(publishCtx, pubsub.UpdatedEvent, latest)
		MarkRunCompletePublished(publishCtx)
	}
	return result, originalErr
}

func resolveOrchestratorRoleModel(role string, model Model) Model {
	if !model.CatwalkCfg.CanReason {
		return model
	}
	if model.ModelCfg.HasExplicitReasoningMode() && (role != "planner" || model.ModelCfg.EffectiveReasoningMode() != config.ReasoningModeOff) {
		return model
	}
	model.ModelCfg.ReasoningMode = config.ResolveOrchestratorRoleReasoning(role, model.ModelCfg, model.CatwalkCfg)
	if role == "planner" {
		model.ModelCfg.ReasoningEffort = ""
	}
	return model
}

func effectiveReasoningMode(model Model) string {
	return model.ModelCfg.ResolveReasoningMode(model.CatwalkCfg)
}

// mapModeToProviderEffort converts a unified reasoning mode to the
// provider-specific effort value. The mapping preserves all levels
// for providers that support them (Anthropic, Google):
//
//	off    → "" (disabled)
//	low    → low
//	medium → medium
//	high   → high
//	xhigh  → xhigh
//	max    → max
//
// For OpenAI-compatible providers that only support low/medium/high,
// xhigh and max map to high (the highest available level).
func mapModeToProviderEffort(mode string) string {
	switch mode {
	case config.ReasoningModeLow:
		return "low"
	case config.ReasoningModeMedium:
		return "medium"
	case config.ReasoningModeHigh:
		return "high"
	case config.ReasoningModeXHigh:
		return "xhigh"
	case config.ReasoningModeMax:
		return "max"
	default:
		return ""
	}
}

// mapModeToOpenAIEffort converts a unified reasoning mode to the
// OpenAI-compatible effort value. OpenAI only supports low/medium/high,
// so xhigh and max map to high.
func mapModeToOpenAIEffort(mode string) string {
	switch mode {
	case config.ReasoningModeLow:
		return "low"
	case config.ReasoningModeMedium:
		return "medium"
	case config.ReasoningModeHigh, config.ReasoningModeXHigh, config.ReasoningModeMax:
		return "high"
	default:
		return ""
	}
}

// thinkingEnabled returns true if the reasoning mode indicates thinking
// should be enabled at the API level.
func thinkingEnabled(mode string) bool {
	return mode != config.ReasoningModeOff && mode != ""
}

// usesReasoningEffortToggle reports whether an OpenAI-compatible provider
// controls reasoning only through reasoning_effort. Providers with their own
// thinking switch in extra_body are excluded.
func usesReasoningEffortToggle(providerID string) bool {
	switch providerID {
	case hyper.Name,
		primeai.Name,
		string(catwalk.InferenceProviderIoNet),
		string(catwalk.InferenceProviderZAI),
		string(catwalk.InferenceProviderDeepSeek),
		string(catwalk.InferenceProviderFireworks),
		string(catwalk.InferenceProviderBaseten),
		string(catwalk.InferenceProviderOpenCodeGo),
		string(catwalk.InferenceProviderOpenCodeZen),
		string(catwalk.InferenceProviderAlibabaSingapore),
		string(catwalk.InferenceProviderAlibabaUS):
		return false
	}
	return true
}

func getProviderOptions(model Model, providerCfg config.ProviderConfig) fantasy.ProviderOptions {
	options := fantasy.ProviderOptions{}

	cfgOpts := []byte("{}")
	providerCfgOpts := []byte("{}")
	catwalkOpts := []byte("{}")

	if model.ModelCfg.ProviderOptions != nil {
		data, err := json.Marshal(model.ModelCfg.ProviderOptions)
		if err == nil {
			cfgOpts = data
		}
	}

	if providerCfg.ProviderOptions != nil {
		data, err := json.Marshal(providerCfg.ProviderOptions)
		if err == nil {
			providerCfgOpts = data
		}
	}

	if model.CatwalkCfg.Options.ProviderOptions != nil {
		data, err := json.Marshal(model.CatwalkCfg.Options.ProviderOptions)
		if err == nil {
			catwalkOpts = data
		}
	}

	readers := []io.Reader{
		bytes.NewReader(catwalkOpts),
		bytes.NewReader(providerCfgOpts),
		bytes.NewReader(cfgOpts),
	}

	got, err := jsons.Merge(readers)
	if err != nil {
		slog.Error("Could not merge call config", "err", err)
		return options
	}

	mergedOptions := make(map[string]any)

	err = json.Unmarshal([]byte(got), &mergedOptions)
	if err != nil {
		slog.Error("Could not create config for call", "err", err)
		return options
	}

	reasoningMode := effectiveReasoningMode(model)
	shouldSetEffort := thinkingEnabled(reasoningMode)
	providerEffort := providerReasoningEffort(model, reasoningMode)
	openAIEffort := openAIReasoningEffort(model, reasoningMode)

	switch providerCfg.Type {
	case openai.Name, azure.Name:
		_, hasReasoningEffort := mergedOptions["reasoning_effort"]
		if !hasReasoningEffort && shouldSetEffort {
			mergedOptions["reasoning_effort"] = openAIEffort
		} else if offEffort := reasoningOffEffort(model); !hasReasoningEffort && offEffort != "" {
			mergedOptions["reasoning_effort"] = offEffort
		}
		if openai.IsResponsesModel(model.CatwalkCfg.ID) {
			if openai.IsResponsesReasoningModel(model.CatwalkCfg.ID) {
				mergedOptions["reasoning_summary"] = "auto"
				mergedOptions["include"] = []openai.IncludeType{openai.IncludeReasoningEncryptedContent}
			}
			parsed, err := openai.ParseResponsesOptions(mergedOptions)
			if err == nil {
				options[openai.Name] = parsed
			}
		} else {
			parsed, err := openai.ParseOptions(mergedOptions)
			if err == nil {
				options[openai.Name] = parsed
			}
		}

	case anthropic.Name, bedrock.Name:
		var (
			_, hasEffort = mergedOptions["effort"]
			_, hasThink  = mergedOptions["thinking"]
			extraBody    = make(map[string]any)
		)

		switch providerCfg.ID {
		case string(catwalk.InferenceProviderAlibabaSingapore), string(catwalk.InferenceProviderAlibabaUS):
			switch {
			case !hasEffort && shouldSetEffort:
				extraBody["reasoning_effort"] = providerEffort
			case !hasThink && thinkingEnabled(reasoningMode):
				extraBody["thinking"] = map[string]any{"type": "enabled"}
			case !hasThink:
				extraBody["thinking"] = map[string]any{"type": "disabled"}
			}
			mergedOptions["extra_body"] = extraBody

		default:
			if !hasThink && shouldSetEffort {
				mergedOptions["thinking"] = map[string]any{"budget_tokens": anthropicThinkingBudget(model, reasoningMode)}
			}
			if !hasEffort && shouldSetEffort && anthropicSupportsEffort(model) {
				mergedOptions["effort"] = providerEffort
			}
		}

		parsed, err := anthropic.ParseOptions(mergedOptions)
		if err == nil {
			options[anthropic.Name] = parsed
		}

	case openrouter.Name:
		_, hasReasoning := mergedOptions["reasoning"]
		if !hasReasoning && shouldSetEffort {
			mergedOptions["reasoning"] = map[string]any{
				"enabled": true,
				"effort":  providerEffort,
			}
		}
		parsed, err := openrouter.ParseOptions(mergedOptions)
		if err == nil {
			options[openrouter.Name] = parsed
		}

	case vercel.Name:
		_, hasReasoning := mergedOptions["reasoning"]
		if !hasReasoning && shouldSetEffort {
			mergedOptions["reasoning"] = map[string]any{
				"enabled": true,
				"effort":  providerEffort,
			}
		}
		parsed, err := vercel.ParseOptions(mergedOptions)
		if err == nil {
			options[vercel.Name] = parsed
		}

	case google.Name:
		_, hasReasoning := mergedOptions["thinking_config"]
		if !hasReasoning && (model.CatwalkCfg.CanReason || model.ModelCfg.HasExplicitReasoningMode()) {
			mergedOptions["thinking_config"] = googleThinkingConfig(model, reasoningMode)
		}
		parsed, err := google.ParseOptions(mergedOptions)
		if err == nil {
			options[google.Name] = parsed
		}

	case primeai.Name:
		showReasoning := thinkingEnabled(reasoningMode)
		options[primeai.Name] = &primeai.Options{
			ReasoningEffort: openAIEffort,
			ShowReasoning:   &showReasoning,
		}

	case openaicompat.Name, hyper.Name:
		extraBody := make(map[string]any)

		_, hasReasoningEffort := mergedOptions["reasoning_effort"]
		if !hasReasoningEffort && shouldSetEffort {
			switch providerCfg.ID {
			case string(catwalk.InferenceProviderIoNet):
				extraBody["reasoning"] = map[string]string{"effort": providerEffort}
			case string(catwalk.InferenceProviderOpenCodeGo), string(catwalk.InferenceProviderOpenCodeZen):
				// MiniMax models use the "thinking" parameter instead of
				// "reasoning_effort". Other models on these providers still
				// use the standard field.
				if !strings.HasPrefix(strings.ToLower(model.CatwalkCfg.ID), "minimax") {
					mergedOptions["reasoning_effort"] = openAIEffort
				}
			default:
				mergedOptions["reasoning_effort"] = compatReasoningEffort(model, reasoningMode)
			}
		}
		if !hasReasoningEffort && !shouldSetEffort && usesReasoningEffortToggle(providerCfg.ID) {
			if offEffort := reasoningOffEffort(model); offEffort != "" {
				mergedOptions["reasoning_effort"] = offEffort
			}
		}

		// "reasoning effort" is a standard OpenAI field, but "thinking" is not.
		// Setting it in the right way for each provider.
		// TODO: Abstract this in Fantasy somehow?
		// TODO: Allow custom providers to specify how to set this?
		switch providerCfg.ID {
		case hyper.Name:
			extraBody["thinking"] = thinkingEnabled(reasoningMode)
		case string(catwalk.InferenceProviderIoNet):
			if _, ok := extraBody["reasoning"]; !ok {
				if thinkingEnabled(reasoningMode) {
					extraBody["reasoning"] = map[string]string{"effort": providerEffort}
				} else {
					extraBody["reasoning"] = map[string]string{"effort": "none"}
				}
			}

		case string(catwalk.InferenceProviderZAI), string(catwalk.InferenceProviderDeepSeek):
			if thinkingEnabled(reasoningMode) {
				extraBody["thinking"] = map[string]any{"type": "enabled"}
			} else {
				extraBody["thinking"] = map[string]any{"type": "disabled"}
			}

		case string(catwalk.InferenceProviderFireworks):
			// NOTE: Fireworks break if we set both `reasoning_effort` and `thinking`.
			if !shouldSetEffort {
				if thinkingEnabled(reasoningMode) {
					extraBody["thinking"] = map[string]any{"type": "enabled"}
				} else {
					extraBody["thinking"] = map[string]any{"type": "disabled"}
				}
			}

		case string(catwalk.InferenceProviderBaseten):
			extraBody["chat_template_args"] = map[string]any{
				"enable_thinking": thinkingEnabled(reasoningMode),
			}

		case string(catwalk.InferenceProviderOpenCodeGo), string(catwalk.InferenceProviderOpenCodeZen):
			// MiniMax M3 uses the "thinking" parameter to control reasoning.
			// "reasoning_split" must be true so thinking content is returned
			// in the "reasoning_content" field instead of inline in "content".
			if strings.HasPrefix(strings.ToLower(model.CatwalkCfg.ID), "minimax") {
				if thinkingEnabled(reasoningMode) {
					extraBody["thinking"] = map[string]any{"type": "adaptive"}
					extraBody["reasoning_split"] = true
				} else {
					extraBody["thinking"] = map[string]any{"type": "disabled"}
				}
			}

		case string(catwalk.InferenceProviderAlibabaSingapore), string(catwalk.InferenceProviderAlibabaUS):
			if thinkingEnabled(reasoningMode) {
				extraBody["enable_thinking"] = true
			} else {
				extraBody["enable_thinking"] = false
			}
		}

		mergedOptions["extra_body"] = extraBody

		parsed, err := openaicompat.ParseOptions(mergedOptions)
		if err == nil {
			options[openaicompat.Name] = parsed
		}

	default:
		// Known custom providers (litellm, llamacpp, lmstudio, ollama,
		// omlx) are openai-compat under the hood.
		if discover.IsKnownCustomProvider(string(providerCfg.Type)) {
			// Set "top_k" under "extra_body", as it is not part of the OpenAI protocol
			// and will be explicitly omitted by Fantasy downstream.
			topK := cmp.Or(model.ModelCfg.TopK, model.CatwalkCfg.Options.TopK)
			if topK != nil {
				extraBody, hasExtraBody := mergedOptions["extra_body"].(map[string]any)
				if !hasExtraBody {
					extraBody = make(map[string]any)
					mergedOptions["extra_body"] = extraBody
				}
				if _, hasTopK := extraBody["top_k"]; !hasTopK {
					extraBody["top_k"] = *topK
				}
			}

			_, hasReasoningEffort := mergedOptions["reasoning_effort"]
			if effort := compatReasoningEffort(model, reasoningMode); !hasReasoningEffort && effort != "" {
				mergedOptions["reasoning_effort"] = effort
			}

			parsed, err := openaicompat.ParseOptions(mergedOptions)
			if err == nil {
				options[openaicompat.Name] = parsed
			} else {
				if topK != nil {
					slog.Warn(
						"Failed to parse provider_options, falling back to top_k only",
						"provider", providerCfg.ID,
						"error", err,
					)

					fallbackMergeOptions := map[string]any{
						"extra_body": map[string]any{"top_k": *topK},
					}
					parsed, err := openaicompat.ParseOptions(fallbackMergeOptions)
					if err == nil {
						options[openaicompat.Name] = parsed
					} else {
						slog.Warn(
							"Failed to parse fallback provider options, this should never happen",
							"provider", providerCfg.ID,
							"error", err,
						)
					}
				}
			}
		}
	}

	return options
}

func mergeCallOptions(model Model, cfg config.ProviderConfig) (fantasy.ProviderOptions, *float64, *float64, *int64, *float64, *float64) {
	modelOptions := getProviderOptions(model, cfg)
	temp := cmp.Or(model.ModelCfg.Temperature, model.CatwalkCfg.Options.Temperature)
	topP := cmp.Or(model.ModelCfg.TopP, model.CatwalkCfg.Options.TopP)
	topK := cmp.Or(model.ModelCfg.TopK, model.CatwalkCfg.Options.TopK)
	freqPenalty := cmp.Or(model.ModelCfg.FrequencyPenalty, model.CatwalkCfg.Options.FrequencyPenalty)
	presPenalty := cmp.Or(model.ModelCfg.PresencePenalty, model.CatwalkCfg.Options.PresencePenalty)
	return modelOptions, temp, topP, topK, freqPenalty, presPenalty
}

func (c *coordinator) buildAgent(ctx context.Context, prompt *prompt.Prompt, agent config.Agent, isSubAgent bool) (SessionAgent, error) {
	large, small, err := c.buildAgentModels(ctx, isSubAgent, agent)
	if err != nil {
		return nil, err
	}

	largeProviderCfg, _ := c.cfg.Config().Providers.Get(large.ModelCfg.Provider)
	result := NewSessionAgent(SessionAgentOptions{
		LargeModel:           large,
		SmallModel:           small,
		SystemPromptPrefix:   largeProviderCfg.SystemPromptPrefix,
		SystemPrompt:         "",
		IsSubAgent:           isSubAgent,
		Agent:                agent,
		DisableAutoSummarize: c.cfg.Config().Options.DisableAutoSummarize,
		AutoSummarizePercent: c.cfg.Config().Options.GetAutoSummarizePercent(),
		IsYolo:               c.permissions.SkipRequests(),
		Sessions:             c.sessions,
		Messages:             c.messages,
		Tools:                nil,
		Notify:               c.notify,
		RunComplete:          c.runComplete,
		MaxParallelTools:     c.cfg.Config().Options.GetMaxParallelTools(),
		DataDir:              c.cfg.Config().Options.DataDirectory,
	})

	// The readiness goroutines below perform one-time setup — building the
	// system prompt and the initial tool list — whose results the
	// coordinator needs for its whole lifetime, so they must survive the
	// caller's context being canceled. Several entry points build an agent
	// from a short-lived HTTP request context: the server's
	// InitAgent/UpdateAgent handlers, and UpdateModels -> buildTools ->
	// agentTool -> buildAgent for the sub-agent. The tool-list build reads
	// the MCP registry as it stands; servers still connecting are picked up
	// by later runs. WithoutCancel drops cancellation while keeping context
	// values; the work is local and always completes.
	initCtx := context.WithoutCancel(ctx)

	c.readyWg.Go(func() error {
		systemPrompt, err := prompt.Build(initCtx, large.Model.Provider(), large.Model.Model(), c.cfg)
		if err != nil {
			return err
		}
		result.SetSystemPrompt(systemPrompt)
		return nil
	})

	c.readyWg.Go(func() error {
		tools, err := c.buildTools(initCtx, agent, isSubAgent)
		if err != nil {
			return err
		}
		result.SetTools(tools)
		return nil
	})

	return result, nil
}

func (c *coordinator) buildTools(ctx context.Context, agent config.Agent, isSubAgent bool) ([]fantasy.AgentTool, error) {
	if c.cfg.Config().Options.IsRemoteWorkspace() {
		return c.buildRemoteWorkspaceTools(agent, isSubAgent), nil
	}
	var allTools []fantasy.AgentTool
	allTools = append(allTools, c.agentMessageTool())
	if slices.Contains(agent.AllowedTools, AgentToolName) {
		agentTool, err := c.agentTool(ctx)
		if err != nil {
			return nil, err
		}
		allTools = append(allTools, agentTool)
		// agent_jobs is the read side of the agent tool's background mode.
		// It is only useful when the agent can actually start agents, so
		// ship it in the same gate rather than as a separate option.
		allTools = append(allTools, c.agentJobsTool())
	}

	if slices.Contains(agent.AllowedTools, tools.AgenticFetchToolName) {
		agenticFetchTool, err := c.agenticFetchTool(ctx, nil)
		if err != nil {
			return nil, err
		}
		allTools = append(allTools, agenticFetchTool)
	}

	// Get the model name for the agent
	modelID := ""
	if modelCfg, ok := c.cfg.Config().Models[agent.Model]; ok {
		if model := c.cfg.Config().GetModel(modelCfg.Provider, modelCfg.Model); model != nil {
			modelID = model.ID
		}
	}

	logFile := primelog.ActiveLogFile()
	if logFile == "" {
		logFile = filepath.Join(c.cfg.Config().Options.DataDirectory, "logs", "prime.log")
	}

	// Build hook runner if PreToolUse hooks are configured.
	var hookRunner *hooks.Runner
	if preToolHooks := c.cfg.Config().Hooks[hooks.EventPreToolUse]; len(preToolHooks) > 0 {
		hookRunner = hooks.NewRunner(preToolHooks, c.cfg.WorkingDir(), c.cfg.WorkingDir())
	}

	allTools = append(
		allTools,
		tools.NewBashTool(c.permissions, c.cfg.WorkingDir(), c.cfg.Config().Options.DataDirectory, c.cfg.Config().Options.Attribution, modelID, c.wakeOnBackgroundJob),
		tools.NewPrimeInfoTool(c.cfg, c.lspManager, c.allSkills, c.activeSkills, c.skillTracker),
		tools.NewPrimeLogsTool(logFile),
		tools.NewSearchInstructionsTool(),
		tools.NewReadInstructionTool(),
		tools.NewJobOutputTool(c.cfg.Config().Options.DataDirectory),
		tools.NewJobKillTool(),
		tools.NewMCPJobTool(c.cfg),
		tools.NewDownloadTool(c.permissions, c.cfg.WorkingDir(), nil),
		tools.NewEditTool(c.lspManager, c.permissions, c.history, c.filetracker, c.cfg.WorkingDir()),
		tools.NewMultiEditTool(c.lspManager, c.permissions, c.history, c.filetracker, c.cfg.WorkingDir()),
		tools.NewFetchTool(c.permissions, c.cfg.WorkingDir(), nil),
		tools.NewGlobTool(c.cfg.WorkingDir(), c.cfg.Config().Tools.Glob),
		tools.NewGrepTool(c.cfg.WorkingDir(), c.cfg.Config().Tools.Grep),
		tools.NewLsTool(c.permissions, c.cfg.WorkingDir(), c.cfg.Config().Tools.Ls),
		tools.NewSourcegraphTool(nil),
		tools.NewTodosTool(c.sessions),
		tools.NewViewTool(c.lspManager, c.permissions, c.filetracker, c.skillTracker, c.cfg.WorkingDir(), c.cfg.Config().Options.SkillsPaths...),
		tools.NewWriteTool(c.lspManager, c.permissions, c.history, c.filetracker, c.cfg.WorkingDir()),
		tools.NewImageGenTool(c.permissions, c.cfg.WorkingDir(), c.cfg.Resolver(), nil, func() []config.ProviderImageModel { return c.cfg.Config().ProviderImageModels() }),
		tools.NewPDFDocumentTool(c.permissions, c.cfg.WorkingDir()),
		tools.NewWordDocumentTool(c.permissions, c.cfg.WorkingDir()),
		tools.NewExcelWorkbookTool(c.permissions, c.cfg.WorkingDir()),
		tools.NewPowerPointPresentationTool(c.permissions, c.cfg.WorkingDir()),
	)

	if slices.Contains(agent.AllowedTools, tools.WebSearchToolName) {
		if _, ok := c.cfg.Config().ProviderWebSearchModel(); ok {
			allTools = append(allTools, tools.NewWebSearchTool(nil, tools.WebSearchOptions{
				Permissions:   c.permissions,
				WorkingDir:    c.cfg.WorkingDir(),
				Resolver:      c.cfg.Resolver(),
				ProviderModel: func() (config.ProviderWebSearchModel, bool) { return c.cfg.Config().ProviderWebSearchModel() },
				SubAgent:      false,
			}))
		}
	}

	// The sudo tool only makes sense on Linux hosts where root commands can
	// actually run; on other platforms the agent keeps using bash alone.
	if runtime.GOOS == "linux" {
		allTools = append(allTools, tools.NewSudoTool(c.permissions, c.cfg.WorkingDir(), c.cfg.Config().Options.DataDirectory))
	}

	// Question tool is interactive-only and not available to sub-agents.
	if !isSubAgent && c.interactive {
		allTools = append(allTools, tools.NewQuestionTool(c.questions))
	}
	if !isSubAgent && c.goals != nil {
		allTools = append(allTools, tools.NewGoalCompleteTool(c.goals, c.sessions))
	}

	// Add LSP tools if user has configured LSPs or auto_lsp is enabled (nil or true).
	if len(c.cfg.Config().LSP) > 0 || c.cfg.Config().Options.AutoLSP == nil || *c.cfg.Config().Options.AutoLSP {
		allTools = append(
			allTools,
			tools.NewDiagnosticsTool(c.lspManager),
			tools.NewReferencesTool(c.lspManager),
			tools.NewLSPRestartTool(c.lspManager),
			tools.NewSymbolsTool(c.lspManager),
			tools.NewDefinitionTool(c.lspManager),
			tools.NewCallHierarchyTool(c.lspManager),
			tools.NewRenameTool(c.lspManager, c.permissions, c.history, c.filetracker),
			tools.NewReplaceSymbolTool(c.lspManager, c.permissions, c.history, c.filetracker),
		)
	}

	if len(c.cfg.Config().MCP) > 0 {
		allTools = append(
			allTools,
			tools.NewListMCPResourcesTool(c.cfg, c.permissions),
			tools.NewReadMCPResourceTool(c.cfg, c.permissions),
		)
	}

	var filteredTools []fantasy.AgentTool
	for _, tool := range allTools {
		if slices.Contains(agent.AllowedTools, tool.Info().Name) {
			filteredTools = append(filteredTools, tool)
		}
	}

	if agent.ID != config.AgentDesigner {
		for _, tool := range tools.GetMCPTools(c.permissions, c.cfg, c.cfg.WorkingDir(), c.wakeOnMCPJob) {
			if agentAllowsMCPTool(agent, tool) {
				filteredTools = append(filteredTools, tool)
			}
		}
	}
	if !isSubAgent && agent.ID != config.AgentDesigner && c.customAgents != nil {
		disabledTools := c.cfg.Config().Options.DisabledTools
		for _, tool := range NewCustomAgentChatTools(c.customAgents) {
			if !slices.Contains(disabledTools, tool.Info().Name) {
				filteredTools = append(filteredTools, tool)
			}
		}
	}
	if c.cfg.Config().Options.SmartTools {
		filteredTools = c.appendSmartSearchTools(filteredTools, agent)
	}
	slices.SortFunc(filteredTools, func(a, b fantasy.AgentTool) int {
		return strings.Compare(a.Info().Name, b.Info().Name)
	})

	filteredTools = append(filteredTools, newReadToolDocumentationTool(), newReadToolResultTool())

	// Wrap tools with hook interception for the top-level agent only.
	// Sub-agents (the `agent` task tool, `agentic_fetch`, etc.) run
	// without hook interception to avoid firing the user's hook N times
	// per delegated turn. The top-level invocation of the sub-agent tool
	// itself is still wrapped from the coder's side.
	filteredTools = wrapToolsWithHooks(filteredTools, hookRunner, isSubAgent)
	filteredTools = wrapToolsWithPlaceholderGuard(filteredTools)
	filteredTools = wrapToolsWithVerifyTracker(filteredTools)

	return filteredTools, nil
}

// appendSmartSearchTools adds the capability-search tools used by tool search
// mode. Each one scans a catalog built from what the agent could actually call
// right now, so a search hit is always a tool the model can use next.
func (c *coordinator) appendSmartSearchTools(allTools []fantasy.AgentTool, agent config.Agent) []fantasy.AgentTool {
	var builtins []fantasy.AgentTool
	var mcpEntries []tools.SmartSearchEntry
	for _, tool := range allTools {
		if external, ok := tool.(*tools.Tool); ok {
			mcpEntries = append(mcpEntries, external.SmartSearchEntry())
		} else if name := tool.Info().Name; !basicTool(name) && !inlineDocumentedTool(name) {
			builtins = append(builtins, tool)
		}
	}
	if slices.Contains(agent.AllowedTools, "search_skills") {
		allTools = append(allTools, tools.NewSearchSkillsTool(c.allSkills, c.cfg.Config().Options.DisabledSkills))
	}
	if slices.Contains(agent.AllowedTools, "search_mcp") {
		allTools = append(allTools, tools.NewSearchMCPTool(mcpEntries))
	}
	if slices.Contains(agent.AllowedTools, "search_tools") {
		allTools = append(allTools, tools.NewSearchToolsTool(tools.SmartSearchEntriesFromTools(builtins)))
	}
	return allTools
}

// agentAllowsMCPTool reports whether an agent may call an MCP tool, applying
// the same AllowedMCP gating that buildTools uses for the tool palette itself.
func agentAllowsMCPTool(agent config.Agent, tool *tools.Tool) bool {
	if !agentAllowsMCPServer(agent, tool.MCP()) {
		return false
	}
	if agent.AllowedMCP == nil {
		return true
	}
	allowed := agent.AllowedMCP[tool.MCP()]
	return len(allowed) == 0 || slices.Contains(allowed, tool.MCPToolName())
}

// TODO: when we support multiple agents we need to change this so that we pass in the agent specific model config
func (c *coordinator) buildAgentModels(ctx context.Context, isSubAgent bool, agent config.Agent) (Model, Model, error) {
	cfg := c.cfg.Config()

	largeModelCfg, ok := cfg.Models[config.SelectedModelTypeLarge]
	if !ok {
		return Model{}, Model{}, errLargeModelNotSelected
	}
	smallModelCfg, ok := cfg.Models[config.SelectedModelTypeSmall]
	if !ok {
		return Model{}, Model{}, errSmallModelNotSelected
	}

	if override := agent.ModelOverride; override != nil {
		// A pinned model replaces both the agent's primary and helper
		// models so the whole agent runs on the selected one.
		largeModelCfg = *override
		smallModelCfg = *override
	} else if agent.Model == config.SelectedModelTypeSmall {
		largeModelCfg = smallModelCfg
	}

	largeProviderCfg, ok := cfg.Providers.Get(largeModelCfg.Provider)
	if !ok {
		return Model{}, Model{}, errLargeModelProviderNotConfigured
	}

	largeProvider, err := c.buildProvider(largeProviderCfg, largeModelCfg, isSubAgent)
	if err != nil {
		return Model{}, Model{}, err
	}

	smallProviderCfg, ok := cfg.Providers.Get(smallModelCfg.Provider)
	if !ok {
		return Model{}, Model{}, errSmallModelProviderNotConfigured
	}

	smallProvider, err := c.buildProvider(smallProviderCfg, smallModelCfg, true)
	if err != nil {
		return Model{}, Model{}, err
	}

	var largeCatwalkModel *catwalk.Model
	var smallCatwalkModel *catwalk.Model

	for _, m := range largeProviderCfg.Models {
		if m.ID == largeModelCfg.Model {
			largeCatwalkModel = &m
		}
	}
	for _, m := range smallProviderCfg.Models {
		if m.ID == smallModelCfg.Model {
			smallCatwalkModel = &m
		}
	}

	if largeCatwalkModel == nil {
		return Model{}, Model{}, errLargeModelNotFound
	}

	if smallCatwalkModel == nil {
		return Model{}, Model{}, errSmallModelNotFound
	}

	largeModelID := largeModelCfg.Model
	smallModelID := smallModelCfg.Model

	if largeModelCfg.Provider == openrouter.Name && isExactoSupported(largeModelID) {
		largeModelID += ":exacto"
	}

	if smallModelCfg.Provider == openrouter.Name && isExactoSupported(smallModelID) {
		smallModelID += ":exacto"
	}

	largeModel, err := largeProvider.LanguageModel(ctx, largeModelID)
	if err != nil {
		return Model{}, Model{}, err
	}
	smallModel, err := smallProvider.LanguageModel(ctx, smallModelID)
	if err != nil {
		return Model{}, Model{}, err
	}

	// Bound each request with the configured timeout so unreachable or hung
	// providers fail instead of blocking a session forever. The wrapper is
	// applied per request, so retries get a fresh budget each attempt.
	timeoutOptions := c.cfg.Config().Options
	largeModel = configuredTimeoutModel(largeModel, timeoutOptions)
	smallModel = configuredTimeoutModel(smallModel, timeoutOptions)
	// Strict OpenAI-compatible endpoints reject the "tool" message role;
	// replay such calls once with tool results as user messages.
	largeModel = newReasoningCompatModel(newToolRoleCompatModel(newToolCallLeakModel(largeModel)))
	smallModel = newReasoningCompatModel(newToolRoleCompatModel(newToolCallLeakModel(smallModel)))

	large := Model{
		Model:      largeModel,
		CatwalkCfg: applyModelOverrides(*largeCatwalkModel, largeModelCfg),
		ModelCfg:   largeModelCfg,
		FlatRate:   largeProviderCfg.FlatRate,
	}
	small := Model{
		Model:      smallModel,
		CatwalkCfg: applyModelOverrides(*smallCatwalkModel, smallModelCfg),
		ModelCfg:   smallModelCfg,
		FlatRate:   smallProviderCfg.FlatRate,
	}

	return large, small, nil
}

// sessionModel resolves the model chosen for a specific chat. Sessions
// without a choice, and choices that can no longer be built (provider
// removed, model gone from the catalog), fall back to the agent's default
// model by returning nil.
func (c *coordinator) sessionModel(ctx context.Context, sessionID string) *Model {
	selected, ok := c.cfg.Config().SessionModels[sessionID]
	if !ok || selected.Provider == "" || selected.Model == "" {
		return nil
	}
	cfg := c.cfg.Config()
	providerCfg, ok := cfg.Providers.Get(selected.Provider)
	if !ok {
		slog.Warn("Session model provider is not configured, using the default model", "provider", selected.Provider, "session_id", sessionID)
		return nil
	}
	provider, err := c.buildProvider(providerCfg, selected, false)
	if err != nil {
		slog.Warn("Failed to build the session model provider, using the default model", "error", err, "session_id", sessionID)
		return nil
	}
	var catalogModel *catwalk.Model
	for _, m := range providerCfg.Models {
		if m.ID == selected.Model {
			catalogModel = &m
		}
	}
	if catalogModel == nil {
		slog.Warn("Session model is missing from the provider catalog, using the default model", "model", selected.Model, "session_id", sessionID)
		return nil
	}
	modelID := selected.Model
	if selected.Provider == openrouter.Name && isExactoSupported(modelID) {
		modelID += ":exacto"
	}
	languageModel, err := provider.LanguageModel(ctx, modelID)
	if err != nil {
		slog.Warn("Failed to build the session model, using the default model", "error", err, "session_id", sessionID)
		return nil
	}
	languageModel = configuredTimeoutModel(languageModel, cfg.Options)
	languageModel = newReasoningCompatModel(newToolRoleCompatModel(newToolCallLeakModel(languageModel)))
	return &Model{
		Model:      languageModel,
		CatwalkCfg: applyModelOverrides(*catalogModel, selected),
		ModelCfg:   selected,
		FlatRate:   providerCfg.FlatRate,
	}
}

func (c *coordinator) buildSelectedModel(ctx context.Context, selected config.SelectedModel, isSubAgent bool) (Model, config.ProviderConfig, error) {
	if selected.Provider == "" || selected.Model == "" {
		return Model{}, config.ProviderConfig{}, errModelProviderNotConfigured
	}
	cfg := c.cfg.Config()
	providerCfg, ok := cfg.Providers.Get(selected.Provider)
	if !ok {
		return Model{}, config.ProviderConfig{}, errModelProviderNotConfigured
	}
	provider, err := c.buildProvider(providerCfg, selected, isSubAgent)
	if err != nil {
		return Model{}, config.ProviderConfig{}, err
	}
	catalogModel := cfg.GetModel(selected.Provider, selected.Model)
	if catalogModel == nil {
		return Model{}, config.ProviderConfig{}, fmt.Errorf("model %q not found in provider %q", selected.Model, selected.Provider)
	}
	modelID := selected.Model
	if selected.Provider == openrouter.Name && isExactoSupported(modelID) {
		modelID += ":exacto"
	}
	languageModel, err := provider.LanguageModel(ctx, modelID)
	if err != nil {
		return Model{}, config.ProviderConfig{}, err
	}
	languageModel = configuredTimeoutModel(languageModel, cfg.Options)
	languageModel = newReasoningCompatModel(newToolRoleCompatModel(newToolCallLeakModel(languageModel)))
	return Model{
		Model:      languageModel,
		CatwalkCfg: applyModelOverrides(*catalogModel, selected),
		ModelCfg:   selected,
		FlatRate:   providerCfg.FlatRate,
	}, providerCfg, nil
}

// applyModelOverrides copies per-selected-model overrides from the config
// onto the catalog model, so agent context-limit and cost calculations use
// the user-tuned values when they are set.
func applyModelOverrides(m catwalk.Model, cfg config.SelectedModel) catwalk.Model {
	if cfg.ContextWindow > 0 {
		m.ContextWindow = cfg.ContextWindow
	}
	if cfg.PriceIn > 0 {
		m.CostPer1MIn = cfg.PriceIn
	}
	if cfg.PriceOut > 0 {
		m.CostPer1MOut = cfg.PriceOut
	}
	return m
}

func (c *coordinator) buildProvider(providerCfg config.ProviderConfig, model config.SelectedModel, isSubAgent bool) (fantasy.Provider, error) {
	return buildProviderForConfig(c.cfg, providerCfg, model, isSubAgent)
}

func (c *coordinator) customAgentsIndexNote(ctx context.Context) string {
	if c.customAgents == nil || c.customAgents.Store() == nil {
		return ""
	}
	agents, err := c.customAgents.Store().ListAgents(ctx)
	if err != nil {
		agents = nil
	}
	workflows, err := c.customAgents.ListWorkflows(ctx)
	if err != nil {
		workflows = nil
	}
	var memSnapshot, soulSnapshot string
	if gm := c.customAgents.GlobalMemory(); gm != nil {
		memSnapshot, soulSnapshot = gm.FormatFrozenSnapshot(ctx)
	}
	return formatHermesRuntimeNote(soulSnapshot, memSnapshot, workflows, agents)
}

func isExactoSupported(modelID string) bool {
	supportedModels := []string{
		"moonshotai/kimi-k2-0905",
		"deepseek/deepseek-v3.1-terminus",
		"z-ai/glm-4.6",
		"openai/gpt-oss-120b",
		"qwen/qwen3-coder",
	}
	return slices.Contains(supportedModels, modelID)
}

// BeginAccepted reserves an accept slot for sessionID on the active
// agent and returns the ownership handle. It is the fire-and-forget
// dispatch path's only way to mark a run as accepted-but-not-yet-active
// so a cancel arriving before the run registers in activeRequests is not
// lost.
func (c *coordinator) BeginAccepted(sessionID string) *AcceptedRun {
	return c.currentAgent().BeginAccepted(sessionID)
}

func (c *coordinator) Cancel(sessionID string) {
	c.currentAgent().Cancel(sessionID)
	for _, agent := range c.cachedSubAgents() {
		agent.Cancel(sessionID)
	}
	c.cancelBackgroundAgents(sessionID)
	stopSessionBackgroundWork(sessionID)
}

// subAgentPrompt builds the system prompt for a configured agent, so a
// sub-agent runs the personality its config describes rather than always the
// task prompt.
func subAgentPrompt(id string, opts ...prompt.Option) (*prompt.Prompt, error) {
	switch id {
	case config.AgentPlan:
		return planPrompt(opts...)
	case config.AgentCode:
		return codePrompt(opts...)
	case config.AgentExplore:
		return explorePrompt(opts...)
	case config.AgentReview:
		return reviewPrompt(opts...)
	default:
		return taskPrompt(opts...)
	}
}

// SubAgent returns a sub-agent for the named configured agent, building and
// caching it on first use. Building wires a provider and two models, so it is
// far too expensive to redo per tool call.
//
// An empty name keeps the historical default (task). An unknown name is an
// error the tool surfaces to the model, so it can retry with a listed agent.
func (c *coordinator) SubAgent(name string) (SessionAgent, error) {
	if name == "" {
		name = config.AgentTask
	}
	// Refuse the main agent even when it is named explicitly. Building one
	// here would hand the model a second coder on an empty context, and that
	// copy could be asked for a third. The roster already omits it, but the
	// model can still send the name, and a tool argument is not a suggestion.
	if name == config.AgentGeneral {
		return nil, fmt.Errorf("agent %q is the main agent and cannot run as a sub-agent", name)
	}
	cfg := c.cfg.Config()
	agentCfg, ok := cfg.Agents[name]
	if !ok {
		return nil, fmt.Errorf("unknown agent %q", name)
	}

	c.subAgentMu.Lock()
	if agent, ok := c.subAgents[name]; ok {
		cachedCfg := agent.Model().ModelCfg
		target, hasTarget := subAgentTargetModel(cfg, agentCfg)
		if cachedCfg.Provider == "" || cachedCfg.Model == "" || !hasTarget || sameSelectedModel(cachedCfg, target) {
			c.subAgentMu.Unlock()
			if err := c.readyWg.Wait(); err != nil {
				return nil, err
			}
			return agent, nil
		}
		delete(c.subAgents, name)
	}
	c.subAgentMu.Unlock()

	prompt, err := subAgentPrompt(name, prompt.WithWorkingDir(c.cfg.WorkingDir()))
	if err != nil {
		return nil, err
	}
	agent, err := c.buildAgent(context.Background(), prompt, agentCfg, true)
	if err != nil {
		return nil, err
	}
	c.subAgentMu.Lock()
	if c.subAgents == nil {
		c.subAgents = make(map[string]SessionAgent)
	}
	c.subAgents[name] = agent
	c.subAgentMu.Unlock()
	if err := c.readyWg.Wait(); err != nil {
		return nil, err
	}
	return agent, nil
}

func subAgentTargetModel(cfg *config.Config, agentCfg config.Agent) (config.SelectedModel, bool) {
	if agentCfg.ModelOverride != nil {
		return *agentCfg.ModelOverride, true
	}
	if cfg == nil {
		return config.SelectedModel{}, false
	}
	targetType := agentCfg.Model
	if targetType == "" {
		targetType = config.SelectedModelTypeLarge
	}
	target, ok := cfg.Models[targetType]
	return target, ok && target.Provider != "" && target.Model != ""
}

func sameSelectedModel(a, b config.SelectedModel) bool {
	return a.Provider == b.Provider &&
		a.Model == b.Model &&
		a.ReasoningMode == b.ReasoningMode &&
		a.ReasoningEffort == b.ReasoningEffort &&
		a.Think == b.Think &&
		a.ContextWindow == b.ContextWindow &&
		a.MaxTokens == b.MaxTokens
}

// SubAgentNames lists the configured agents the agent tool may target, in a
// stable order, so the tool description can show the model what it can pick.
//
// The main agent is deliberately absent. Coder is not a peer that the main
// model calls, it is the main model, so offering it as a target let the model
// spawn itself: each call would build another coder on a fresh context that
// could do the same again, with nothing in the config to bound the depth. The
// roster is the workers; coder owns them.
func (c *coordinator) SubAgentNames() []string {
	cfg := c.cfg.Config()
	if cfg == nil {
		return nil
	}
	names := make([]string, 0, len(cfg.Agents))
	for _, id := range []string{config.AgentCode, config.AgentExplore, config.AgentReview, config.AgentTask, config.AgentPlan} {
		if _, ok := cfg.Agents[id]; ok {
			names = append(names, id)
		}
	}
	return names
}

// SubAgentModel reports the model a sub-agent will run on, so the tool
// description can name the model behind each agent.
func (c *coordinator) SubAgentModel(name string) string {
	cfg := c.cfg.Config()
	if cfg == nil {
		return ""
	}
	agentCfg, ok := cfg.Agents[name]
	if !ok {
		return ""
	}
	selected, ok := subAgentTargetModel(cfg, agentCfg)
	if !ok {
		return ""
	}
	if m := cfg.GetModel(selected.Provider, selected.Model); m != nil && m.Name != "" {
		return m.Name
	}
	return selected.Model
}

// ForgetSubAgents drops the cached sub-agents so the next tool call rebuilds
// them. Used after a model or provider change, which the cached instances
// were built against.
func (c *coordinator) ForgetSubAgents() {
	c.subAgentMu.Lock()
	defer c.subAgentMu.Unlock()
	clear(c.subAgents)
}

func (c *coordinator) CancelAll() {
	c.currentAgent().CancelAll()
	for _, agent := range c.cachedSubAgents() {
		agent.CancelAll()
	}
	c.cancelBackgroundAgents("")
}

func (c *coordinator) ClearQueue(sessionID string) {
	c.currentAgent().ClearQueue(sessionID)
}

func (c *coordinator) IsBusy() bool {
	if c.currentAgent().IsBusy() || c.backgroundAgentsBusy("") {
		return true
	}
	for _, agent := range c.cachedSubAgents() {
		if agent.IsBusy() {
			return true
		}
	}
	return false
}

func (c *coordinator) IsSessionBusy(sessionID string) bool {
	if c.isSessionAgentBusy(sessionID) {
		return true
	}
	return c.backgroundAgentsBusy(sessionID)
}

func (c *coordinator) isSessionAgentBusy(sessionID string) bool {
	if a := c.currentAgent(); a != nil && a.IsSessionBusy(sessionID) {
		return true
	}
	for _, agent := range c.cachedSubAgents() {
		if agent != nil && agent.IsSessionBusy(sessionID) {
			return true
		}
	}
	if job := c.findJobBySessionID(sessionID); job != nil && job.params.Agent != nil && job.params.Agent.IsSessionBusy(sessionID) {
		return true
	}
	return false
}

func (c *coordinator) Model() Model {
	return c.currentAgent().Model()
}

func (c *coordinator) UpdateModels(ctx context.Context) error {
	// A ChatGPT login without its model catalog — the fetch at login
	// failed, or the credentials predate it — would leave the models
	// dialog's ChatGPT section empty. Fill it in lazily; the guard makes
	// this a no-op once the catalog exists.
	c.cfg.RefetchOpenAIChatGPTModels(ctx)

	agent, name := c.activeAgent()
	// Cached sub-agents were built against the old provider and models, so
	// drop them and let the next agent tool call rebuild on the new ones.
	c.ForgetSubAgents()
	return c.updateAgentModels(ctx, agent, name)
}

// updateAgentModels rebuilds the model and tool configuration for the
// given agent from the current config.
func (c *coordinator) updateAgentModels(ctx context.Context, agent SessionAgent, name string) error {
	agentCfg, ok := c.cfg.Config().Agents[name]
	if !ok {
		return fmt.Errorf("%w: %s", errMainAgentNotFound, name)
	}

	// build the models again so we make sure we get the latest config
	large, small, err := c.buildAgentModels(ctx, false, agentCfg)
	if err != nil {
		return err
	}
	agent.SetModels(large, small)

	// Rebuild the system prompt too: tool search mode changes which capability
	// sections the model is told about, and that has to land as soon as the
	// mode is toggled rather than on the next session.
	promptOpts := []prompt.Option{prompt.WithWorkingDir(c.cfg.WorkingDir())}
	var p *prompt.Prompt
	switch name {
	case config.AgentPlan:
		p, err = planPrompt(promptOpts...)
	case config.AgentDesigner:
		p, err = designerPrompt(promptOpts...)
	case config.AgentTask:
		p, err = taskPrompt(promptOpts...)
	default:
		p, err = coderPrompt(promptOpts...)
	}
	if err != nil {
		return err
	}
	systemPrompt, err := p.Build(ctx, large.Model.Provider(), large.Model.Model(), c.cfg)
	if err != nil {
		return err
	}
	agent.SetSystemPrompt(systemPrompt)

	tools, err := c.buildTools(ctx, agentCfg, false)
	if err != nil {
		return err
	}
	agent.SetTools(tools)
	return nil
}

func (c *coordinator) QueuedPrompts(sessionID string) int {
	return c.currentAgent().QueuedPrompts(sessionID)
}

func (c *coordinator) QueuedPromptsList(sessionID string) []string {
	return c.currentAgent().QueuedPromptsList(sessionID)
}

func (c *coordinator) Summarize(ctx context.Context, sessionID string) error {
	agent, agentName := c.activeAgent()
	cfg := c.cfg.Config()
	if agentName == config.AgentGeneral && cfg.IsOrchestratorEnabled(sessionID) {
		plannerSel := cfg.ResolveOrchestratorPlanner(sessionID)
		if catModel := cfg.GetModel(plannerSel.Provider, plannerSel.Model); catModel != nil && catModel.CanReason {
			if !plannerSel.HasExplicitReasoningMode() || plannerSel.EffectiveReasoningMode() == config.ReasoningModeOff {
				plannerSel.ReasoningMode = config.ResolveOrchestratorRoleReasoning("planner", plannerSel, *catModel)
				plannerSel.ReasoningEffort = ""
			}
		}
		plannerModel, plannerProviderCfg, err := c.buildSelectedModel(ctx, plannerSel, false)
		if err != nil {
			return err
		}
		plannerModel = resolveOrchestratorRoleModel("planner", plannerModel)
		if err := c.refreshTokenIfExpired(ctx, plannerProviderCfg); err != nil {
			slog.Error("Failed to refresh OAuth2 token before orchestrator summarize. Proceeding with existing token.", "error", err)
		}
		summarizeCtx := withSummarizeModel(ctx, plannerModel, plannerProviderCfg.SystemPromptPrefix)
		return agent.Summarize(summarizeCtx, sessionID, getProviderOptions(plannerModel, plannerProviderCfg), c.makeAuthRefreshCallback(plannerProviderCfg))
	}

	model := agent.Model()
	if override := c.sessionModel(ctx, sessionID); override != nil {
		model = *override
	}
	providerCfg, ok := cfg.Providers.Get(model.ModelCfg.Provider)
	if !ok {
		return errModelProviderNotConfigured
	}

	if err := c.refreshTokenIfExpired(ctx, providerCfg); err != nil {
		slog.Error("Failed to refresh OAuth2 token before summarize. Proceeding with existing token.", "error", err)
	}

	return agent.Summarize(withSummarizeModel(ctx, model, providerCfg.SystemPromptPrefix), sessionID, getProviderOptions(model, providerCfg), c.makeAuthRefreshCallback(providerCfg))
}

// GenerateTitle generates a session title using the current agent.
func (c *coordinator) GenerateTitle(ctx context.Context, sessionID, prompt string) {
	agent := c.currentAgent()
	if agent == nil {
		return
	}
	agent.GenerateTitle(ctx, sessionID, prompt)
}

// refreshTokenIfExpired proactively refreshes the OAuth token if it has expired.
func (c *coordinator) refreshTokenIfExpired(ctx context.Context, providerCfg config.ProviderConfig) error {
	if providerCfg.OAuthToken == nil || !providerCfg.OAuthToken.IsExpired() {
		return nil
	}
	slog.Debug("Token needs to be refreshed", "provider", providerCfg.ID)
	return c.refreshOAuth2Token(ctx, providerCfg)
}

// retryAfterUnauthorized attempts to refresh credentials after an auth error
// and returns nil if the request should be retried. For OAuth providers whose
// refresh token is revoked, and for Bedrock providers whose AWS SSO session
// has expired, it triggers interactive re-authentication and blocks until the
// user completes it (or the context is cancelled).
func (c *coordinator) retryAfterUnauthorized(ctx context.Context, providerCfg config.ProviderConfig) error {
	switch {
	case providerCfg.ID == primeai.Name:
		primeai.DefaultClient().Session().Invalidate("")
		return nil
	case providerCfg.OAuthToken != nil:
		slog.Debug("Received 401. Refreshing token and retrying", "provider", providerCfg.ID)
		if err := c.refreshOAuth2Token(ctx, providerCfg); err != nil {
			// If the refresh token was revoked, trigger interactive
			// re-auth and wait for the user to complete it.
			var exchangeErr *oauth.TokenExchangeError
			if c.notify != nil && errors.As(err, &exchangeErr) && exchangeErr.IsRefreshTokenRevoked() {
				slog.Info("Refresh token revoked, waiting for re-authentication", "provider", providerCfg.ID)
				c.notify.Publish(pubsub.CreatedEvent, notify.Notification{
					Type:       notify.TypeReAuthenticate,
					ProviderID: providerCfg.ID,
				})
				return c.waitForInteractiveReauth(ctx, providerCfg.ID)
			}
			return err
		}
		return nil
	case providerCfg.AWSAuthRefresh != "":
		return c.refreshAWSCredentials(ctx, providerCfg)
	case strings.Contains(providerCfg.APIKeyTemplate, "$"):
		slog.Debug("Received 401. Refreshing API Key template and retrying", "provider", providerCfg.ID)
		return c.refreshApiKeyTemplate(ctx, providerCfg)
	default:
		return nil
	}
}

// errNoInteractiveAuth is returned by an OnAuthRefresh callback when a
// provider needs interactive re-authentication but no notifier is available
// to drive it (e.g. headless runs). Returning it surfaces the original auth
// error rather than retrying.
var errNoInteractiveAuth = errors.New("interactive authentication unavailable")

// waitForInteractiveReauth blocks until interactive re-authentication for the
// provider completes (signalled via SignalAuthComplete) or the context is
// cancelled, then rebuilds models so the next attempt picks up fresh
// credentials. Returns nil when the caller should retry.
func (c *coordinator) waitForInteractiveReauth(ctx context.Context, providerID string) error {
	waitCtx, waitCancel := context.WithTimeout(ctx, 5*time.Minute)
	defer waitCancel()
	slog.Info("Blocking on WaitForTokenChange", "provider", providerID)
	if waitErr := c.cfg.WaitForTokenChange(waitCtx, providerID); waitErr != nil {
		slog.Info("WaitForTokenChange returned error", "provider", providerID, "error", waitErr)
		return waitErr
	}
	// If the original context was cancelled during the wait, fantasy's retry
	// would fail immediately, so surface the cancellation instead.
	if ctx.Err() != nil {
		slog.Warn("Original context cancelled during auth wait, cannot retry",
			"provider", providerID, "ctx_err", ctx.Err())
		return ctx.Err()
	}
	// Rebuild models so ModelProvider picks up the fresh credentials.
	if updateErr := c.UpdateModels(waitCtx); updateErr != nil {
		slog.Error("Failed to update models after re-authentication", "error", updateErr)
		return updateErr
	}
	slog.Info("Models updated, returning nil to retry", "provider", providerID)
	return nil
}

// isUnauthorized reports whether err is an HTTP 401 from a provider.
func isUnauthorized(err error) bool {
	var providerErr *fantasy.ProviderError
	return errors.As(err, &providerErr) && providerErr.StatusCode == http.StatusUnauthorized
}

// makeAuthRefreshCallback returns an OnAuthRefresh callback for fantasy that
// delegates to the coordinator's existing credential refresh logic. Returns
// nil if no refresh mechanism is configured for the provider.
func (c *coordinator) makeAuthRefreshCallback(providerCfg config.ProviderConfig) func(context.Context, *fantasy.ProviderError) error {
	if providerCfg.ID != primeai.Name &&
		providerCfg.OAuthToken == nil &&
		!strings.Contains(providerCfg.APIKeyTemplate, "$") &&
		providerCfg.AWSAuthRefresh == "" {
		return nil
	}
	return func(ctx context.Context, _ *fantasy.ProviderError) error {
		return c.retryAfterUnauthorized(ctx, providerCfg)
	}
}

func (c *coordinator) refreshOAuth2Token(ctx context.Context, providerCfg config.ProviderConfig) error {
	if err := c.cfg.RefreshOAuthToken(ctx, config.ScopeGlobal, providerCfg.ID); err != nil {
		slog.Error("Failed to refresh OAuth token after 401 error", "provider", providerCfg.ID, "error", err)
		return err
	}
	if err := c.UpdateModels(ctx); err != nil {
		return err
	}
	return nil
}

func (c *coordinator) refreshApiKeyTemplate(ctx context.Context, providerCfg config.ProviderConfig) error {
	newAPIKey, err := c.cfg.Resolve(providerCfg.APIKeyTemplate)
	if err != nil {
		slog.Error("Failed to re-resolve API key after 401 error", "provider", providerCfg.ID, "error", err)
		return err
	}

	providerCfg.APIKey = newAPIKey
	c.cfg.Config().Providers.Set(providerCfg.ID, providerCfg)

	if err := c.UpdateModels(ctx); err != nil {
		return err
	}
	return nil
}

// subAgentParams holds the parameters for running a sub-agent.
type subAgentParams struct {
	inbox          *workerInbox
	Agent          SessionAgent
	SessionID      string
	AgentMessageID string
	ToolCallID     string
	Prompt         string
	SessionTitle   string
	ModelOverride  *Model
	// SessionSetup is an optional callback invoked after session creation
	// but before agent execution, for custom session configuration.
	SessionSetup func(sessionID string)
	Dormant      bool
	AwaitHandoff bool
	Reviewer     string
	ContextFrom         []string
	ContextFiles        []string
	ContextNote         string
	MaxSteps            int
	DisableAutoContinue bool
	GameDev             bool
	StrictVerify        bool
	AgentName           string
}

func (c *coordinator) resolveRunGameDev(ctx context.Context, sessionID string) bool {
	if override, ok := GameDevFromContext(ctx); ok {
		c.teamGameDev.Store(sessionID, override)
		return override
	}
	c.teamGameDev.Delete(sessionID)
	if c.cfg != nil {
		return c.cfg.IsGameDevEnabled(sessionID)
	}
	return false
}

func (c *coordinator) isGameDevEnabled(ctx context.Context, sessionID string) bool {
	if override, ok := GameDevFromContext(ctx); ok {
		return override
	}
	root := sessionID
	if r, err := c.teamRoot(ctx, sessionID); err == nil && r != "" {
		root = r
	}
	if stored, ok := c.teamGameDev.Load(root); ok {
		return stored.(bool)
	}
	if c.cfg != nil {
		return c.cfg.IsGameDevEnabled(root)
	}
	return false
}

func (c *coordinator) resolveRunStrictVerify(ctx context.Context, sessionID string) bool {
	if override, ok := StrictVerifyFromContext(ctx); ok {
		c.teamStrictVerify.Store(sessionID, override)
		return override
	}
	c.teamStrictVerify.Delete(sessionID)
	if c.cfg != nil {
		return c.cfg.IsStrictVerifyEnabled(sessionID)
	}
	return false
}

func (c *coordinator) isStrictVerifyEnabled(ctx context.Context, sessionID string) bool {
	if c == nil {
		return false
	}
	if override, ok := StrictVerifyFromContext(ctx); ok {
		return override
	}
	root := sessionID
	if c.sessions != nil {
		if r, err := c.teamRoot(ctx, sessionID); err == nil && r != "" {
			root = r
		}
	}
	if stored, ok := c.teamStrictVerify.Load(root); ok {
		return stored.(bool)
	}
	if c.cfg != nil {
		return c.cfg.IsStrictVerifyEnabled(root)
	}
	return false
}

func (c *coordinator) runVerifyTrackerFor(rootSessionID string) *runVerifyTracker {
	if c == nil || rootSessionID == "" {
		return nil
	}
	if stored, ok := c.verifyTrackers.Load(rootSessionID); ok {
		if tracker, ok := stored.(*runVerifyTracker); ok {
			return tracker
		}
	}
	return nil
}

// callTopK returns topK for use on fantasy.Call.TopK, suppressing it for
// known custom providers: getProviderOptions already carries top_k for
// them via extra_body, and passing it here too makes Fantasy emit a
// spurious "top_k unsupported" warning for every turn.
func callTopK(providerCfg config.ProviderConfig, topK *int64) *int64 {
	if discover.IsKnownCustomProvider(string(providerCfg.Type)) {
		return nil
	}
	return topK
}

// runSubAgent runs a sub-agent and handles session management and cost accumulation.
// It creates a sub-session, runs the agent with the given prompt, and propagates
// the cost to the parent session.
func (c *coordinator) runSubAgent(ctx context.Context, params subAgentParams) (fantasy.ToolResponse, error) {
	// Create sub-session
	agentToolSessionID := c.sessions.CreateAgentToolSessionID(params.AgentMessageID, params.ToolCallID)
	session, err := c.sessions.CreateTaskSession(ctx, agentToolSessionID, params.SessionID, params.SessionTitle)
	if err != nil {
		return fantasy.ToolResponse{}, fmt.Errorf("create session: %w", err)
	}
	permission.InheritSessionSkipRequests(c.permissions, params.SessionID, session.ID)

	// Call session setup function if provided
	if params.SessionSetup != nil {
		params.SessionSetup(session.ID)
	}

	rootSessionID := params.SessionID
	if root, err := c.teamRoot(ctx, params.SessionID); err == nil && root != "" {
		rootSessionID = root
	}

	// Get model configuration
	model := params.Agent.Model()
	if params.ModelOverride != nil {
		model = *params.ModelOverride
	} else if selected := c.sessionModel(ctx, rootSessionID); selected != nil {
		model = *selected
		params.ModelOverride = selected
	}
	providerCfg, ok := c.cfg.Config().Providers.Get(model.ModelCfg.Provider)
	if !ok {
		return fantasy.ToolResponse{}, errModelProviderNotConfigured
	}
	if tuned, overridden, err := c.teamWorkerModel(ctx, rootSessionID, model, providerCfg); err != nil {
		slog.Warn("Agent keeps its own reasoning level", "session", session.ID, "error", err)
	} else if overridden {
		model = tuned
		params.ModelOverride = &tuned
	}
	maxTokens := callMaxOutputTokens(ctx, c.cfg, model, providerCfg.Type)

	// Run the agent. invokeSubAgent is the shared core of the synchronous
	// and background paths: it runs the agent and surfaces a re-auth
	// notice when one is needed.
	if tracker := c.runVerifyTrackerFor(rootSessionID); tracker != nil {
		ctx = withVerifyTracker(ctx, tracker)
	}
	result, err := c.invokeSubAgent(ctx, params, session.ID, model, maxTokens, providerCfg)
	if err != nil {
		return fantasy.NewTextErrorResponse(fmt.Sprintf("Failed to generate response: %s", err)), nil
	}

	// Update parent session cost on a best-effort basis. A failure here must
	// not discard the sub-agent output that was already produced.
	if err := c.updateParentSessionCost(ctx, session.ID, params.SessionID); err != nil {
		slog.Warn(
			"Failed to update parent session cost",
			"child_session", session.ID,
			"parent_session", params.SessionID,
			"error", err,
		)
	}

	output, err := subAgentOutput(result)
	if err != nil {
		return fantasy.NewTextErrorResponse(err.Error()), nil
	}
	if params.AgentName == config.AgentReview {
		if tracker := c.runVerifyTrackerFor(rootSessionID); tracker != nil {
			tracker.recordReviewResult(output)
		}
	}
	return fantasy.NewTextResponse(output), nil
}

func subAgentOutput(result *fantasy.AgentResult) (string, error) {
	if result != nil {
		reason := result.Response.FinishReason
		if len(result.Steps) > 0 {
			reason = result.Steps[len(result.Steps)-1].FinishReason
		}
		switch reason {
		case fantasy.FinishReasonLength:
			return "", errors.New("Sub-agent reached the response token limit before finishing.")
		case fantasy.FinishReasonContentFilter:
			return "", errors.New("Sub-agent response stopped by a content filter.")
		}
		if text := result.Response.Content.Text(); text != "" {
			return text, nil
		}
	}
	return "", errors.New("Sub-agent completed but produced no text output.")
}

// updateParentSessionCost accumulates the cost from a child session to its parent session.
func (c *coordinator) updateParentSessionCost(ctx context.Context, childSessionID, parentSessionID string) error {
	c.workerCostMu.Lock()
	defer c.workerCostMu.Unlock()
	childSession, err := c.sessions.Get(ctx, childSessionID)
	if err != nil {
		return fmt.Errorf("get child session: %w", err)
	}

	parentSession, err := c.sessions.Get(ctx, parentSessionID)
	if err != nil {
		return fmt.Errorf("get parent session: %w", err)
	}

	parentSession.Cost += childSession.Cost

	if _, err := c.sessions.Save(ctx, parentSession); err != nil {
		return fmt.Errorf("save parent session: %w", err)
	}

	return nil
}

// discoverSkills is a thin fallback wrapper used only when no
// skills.Manager has been threaded through to the coordinator. All
// production call sites (backend.CreateWorkspace, setupLocalWorkspace)
// run discovery in advance and pass the results via the manager;
// reaching this path means a caller bypassed both. It deliberately does
// NOT publish to the package-level broker — there are no subscribers in
// that case, so doing so would be misleading without delivering the
// snapshot anywhere useful.
func discoverSkills(cfg *config.ConfigStore) (allSkills, activeSkills []*skills.Skill) {
	opts := cfg.Config().Options
	var paths, disabled []string
	if opts != nil {
		paths = opts.SkillsPaths
		disabled = opts.DisabledSkills
	}
	var resolver func(string) (string, error)
	if r := cfg.Resolver(); r != nil {
		resolver = r.ResolveValue
	}
	allSkills, activeSkills, states := skills.DiscoverFromConfig(skills.DiscoveryConfig{
		SkillsPaths:    paths,
		DisabledSkills: disabled,
		Resolver:       resolver,
	})
	logDiscoveryStats(states, paths, allSkills, activeSkills, disabled)
	return allSkills, activeSkills
}

// logTurnSkillUsage emits a per-turn diagnostic line showing which skills
// (if any) were loaded during this turn and which looked relevant based on
// a cheap keyword match against the user prompt. The goal is to surface
// "should-have-loaded but didn't" situations for later analysis.
//
// Logged at Info level under component=skills; heavy fields are elided when
// there is nothing interesting to report.
func logTurnSkillUsage(
	sessionID string,
	prompt string,
	activeSkills []*skills.Skill,
	tracker *skills.Tracker,
	before []string,
) {
	if tracker == nil || len(activeSkills) == 0 {
		return
	}

	after := tracker.LoadedNames()

	beforeSet := make(map[string]bool, len(before))
	for _, n := range before {
		beforeSet[n] = true
	}
	var loadedThisTurn []string
	for _, n := range after {
		if !beforeSet[n] {
			loadedThisTurn = append(loadedThisTurn, n)
		}
	}

	slog.Info(
		"Skill turn summary",
		"component", "skills",
		"session_id", sessionID,
		"prompt_len", len(prompt),
		"active_total", len(activeSkills),
		"loaded_total", len(after),
		"loaded_this_turn", loadedThisTurn,
	)
}

// logDiscoveryStats emits a single structured log line summarising skill
// discovery for the current session. It is intentionally low-volume: one
// line per session start. Builtin vs user counts are derived from the
// SkillState.Path — builtin states use the "builtin/" embed prefix.
func logDiscoveryStats(
	states []*skills.SkillState,
	userPaths []string,
	allSkills, activeSkills []*skills.Skill,
	disabled []string,
) {
	var builtinOK, builtinErr, userOK, userErr int
	for _, s := range states {
		isBuiltin := strings.HasPrefix(s.Path, "builtin/")
		switch {
		case isBuiltin && s.State == skills.StateNormal:
			builtinOK++
		case isBuiltin && s.State == skills.StateError:
			builtinErr++
		case !isBuiltin && s.State == skills.StateNormal:
			userOK++
		case !isBuiltin && s.State == skills.StateError:
			userErr++
		}
	}

	activeNames := make([]string, 0, len(activeSkills))
	for _, s := range activeSkills {
		activeNames = append(activeNames, s.Name)
	}

	xml := skills.ToPromptXML(activeSkills)

	slog.Info(
		"Skill discovery complete",
		"component", "skills",
		"builtin_ok", builtinOK,
		"builtin_errors", builtinErr,
		"user_ok", userOK,
		"user_errors", userErr,
		"user_paths", len(userPaths),
		"deduped_total", len(allSkills),
		"active", len(activeSkills),
		"disabled", len(disabled),
		"prompt_bytes", len(xml),
		"prompt_tok_est", skills.ApproxTokenCount(xml),
		"active_names", activeNames,
	)
}
