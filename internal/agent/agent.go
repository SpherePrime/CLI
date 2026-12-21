// Package agent is the core orchestration layer for Prime AI agents.
//
// It provides session-based AI agent functionality for managing
// conversations, tool execution, and message handling. It coordinates
// interactions between language models, messages, sessions, and tools while
// handling features like automatic summarization, queuing, and token
// management.
package agent

import (
	"cmp"
	"context"
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/SpherePrime/CLI/internal/agent/hyper"
	"github.com/SpherePrime/CLI/internal/agent/notify"
	"github.com/SpherePrime/CLI/internal/agent/primeai"
	"github.com/SpherePrime/CLI/internal/agent/tools"
	"github.com/SpherePrime/CLI/internal/config"
	"github.com/SpherePrime/CLI/internal/csync"
	"github.com/SpherePrime/CLI/internal/message"
	"github.com/SpherePrime/CLI/internal/pubsub"
	"github.com/SpherePrime/CLI/internal/session"
	"github.com/SpherePrime/CLI/internal/stringext"
	"github.com/SpherePrime/CLI/internal/version"
	"github.com/SpherePrime/CLI/vendordeps/catwalk/pkg/catwalk"
	"github.com/SpherePrime/CLI/vendordeps/dwertyfa288/x/exp/colortone"
	"github.com/SpherePrime/CLI/vendordeps/fantasy"
	"github.com/SpherePrime/CLI/vendordeps/fantasy/providers/anthropic"
	"github.com/SpherePrime/CLI/vendordeps/fantasy/providers/bedrock"
	"github.com/SpherePrime/CLI/vendordeps/fantasy/providers/google"
	"github.com/SpherePrime/CLI/vendordeps/fantasy/providers/openai"
	"github.com/SpherePrime/CLI/vendordeps/fantasy/providers/openrouter"
	"github.com/SpherePrime/CLI/vendordeps/fantasy/providers/vercel"
	"github.com/SpherePrime/CLI/vendordeps/lipgloss/v2"
)

const (
	DefaultSessionName = "Новый чат"

	emptySummaryNudgePrompt = "The previous response produced no summary text. Do not call tools or continue the task. Return only the structured summary text using the required sections."
)

// ErrNothingToSummarize is returned by Summarize when a session already has a
// summary checkpoint and no newer messages have been added since then.
var ErrNothingToSummarize = errors.New("nothing new to summarize since the last summary")

var userAgent = fmt.Sprintf("Prime/%s (https://github.com/SpherePrime/CLI)", version.Version)

//go:embed templates/title.md
var titlePrompt []byte

//go:embed templates/summary.md
var summaryPrompt []byte

// Used to remove <think> tags from generated titles.
var (
	thinkTagRegex       = regexp.MustCompile(`(?s)<think>.*?</think>`)
	orphanThinkTagRegex = regexp.MustCompile(`</?think>`)
)

type SessionAgentCall struct {
	ModelOverride *Model
	inbox         *workerInbox
	queueID       string
	steering      bool
	steeringCalls []SessionAgentCall
	SessionID     string
	// RunID, when non-empty, is the caller-supplied correlator that
	// gets echoed back on the notify.RunComplete event emitted for
	// this turn. It is preserved when the call is enqueued behind a
	// busy session so the queued turn's terminal event is still
	// recognisable to the original caller. Callers that need a
	// reliable completion contract (e.g. `prime run` against a
	// session that may be busy) MUST set it; SessionID alone is
	// ambiguous when concurrent turns share the same session.
	RunID             string
	HiddenUserMessage bool
	Prompt            string
	TeamNote          string
	GoalNote          string
	ContextNote       string
	CustomAgentsNote  string
	KeepTodos         bool
	ProviderOptions   fantasy.ProviderOptions
	Attachments       []message.Attachment
	MaxOutputTokens   int64
	Temperature       *float64
	TopP              *float64
	TopK              *int64
	FrequencyPenalty  *float64
	PresencePenalty   *float64
	MaxSteps          int
	NonInteractive    bool
	// OnComplete, when non-nil, replaces the default RunComplete
	// publish path: the inner Run hands the terminal payload to this
	// callback instead of emitting it on the RunComplete broker. The
	// coordinator uses this hook to coalesce the unauthorized →
	// re-auth → retry chain into a single user-visible terminal
	// event, so non-interactive clients (e.g. `prime run`) don't
	// exit on a stale failed-attempt RunComplete before the
	// successful retry. It is intentionally stripped when queueing
	// a busy-session call (see Run): the originating
	// coordinator.Run has long returned by the time the queued
	// recursion drains, so falling back to the default broker
	// publish keeps the event visible to subscribers.
	OnComplete func(notify.RunComplete)
	// Accepted, when non-nil, is the accept reservation taken by
	// BeginAccepted before the call was dispatched onto a goroutine
	// (the client/server fire-and-forget path). Run consumes it under
	// dispatchMu[SessionID] once the accepted -> (cancel-on-entry |
	// queued | active) transition has been chosen. When nil
	// (in-process / local callers like AppWorkspace), behavior is
	// unchanged and no accept tracking applies.
	Accepted *AcceptedRun
	// acceptSeq carries the accept sequence of the handle that produced
	// this call after it has been enqueued and its Accepted handle
	// stripped. The queue-drain paths compare it against a session's
	// cancel mark so a follow-up queued before a cancel is dropped while
	// one queued after the cancel survives. 0 means untracked (an
	// in-process enqueue with no accept reservation), which the drain
	// paths treat as covered by any present mark, preserving the
	// pre-sequence behavior.
	acceptSeq uint64
	// OnAuthRefresh, when non-nil, is called by fantasy when a stream
	// fails with an authentication error (HTTP 401). The callback should
	// refresh credentials and return nil on success, in which case
	// fantasy retries the stream transparently. Returning an error
	// surfaces the original auth error without retry.
	OnAuthRefresh func(ctx context.Context, err *fantasy.ProviderError) error

	// Orchestrator configures multi-model plan/execute/review execution for
	// this turn when Orchestrator mode is active.
	Orchestrator *OrchestratorCallConfig
	GameDev      bool
	StrictVerify bool
}

type SessionAgent interface {
	Run(context.Context, SessionAgentCall) (*fantasy.AgentResult, error)
	BeginAccepted(sessionID string) *AcceptedRun
	SetModels(large Model, small Model)
	SetTools(tools []fantasy.AgentTool)
	SetSystemPrompt(systemPrompt string)
	Cancel(sessionID string)
	CancelAll()
	IsSessionBusy(sessionID string) bool
	IsBusy() bool
	QueuedPrompts(sessionID string) int
	QueuedPromptsList(sessionID string) []string
	ClearQueue(sessionID string)
	Summarize(context.Context, string, fantasy.ProviderOptions, func(context.Context, *fantasy.ProviderError) error) error
	Model() Model
	GenerateTitle(ctx context.Context, sessionID, userPrompt string)
}

type Model struct {
	Model      fantasy.LanguageModel
	CatwalkCfg catwalk.Model
	ModelCfg   config.SelectedModel
	FlatRate   bool
}

// activeCancel wraps a context.CancelFunc with a unique pointer identity.
// The pointer is used for compare-and-delete in the dispatch completion path:
// when a finishing run's deferred cleanup fires, it must only remove its own
// entry — not a newer run's entry that was installed in the window between
// the explicit Del and the function return.
type activeCancel struct {
	cancel context.CancelFunc
	done   chan struct{}
}

type sessionAgent struct {
	largeModel         *csync.Value[Model]
	smallModel         *csync.Value[Model]
	systemPromptPrefix *csync.Value[string]
	systemPrompt       *csync.Value[string]
	tools              *csync.Value[toolSnapshot]

	isSubAgent           bool
	agent                config.Agent
	sessions             session.Service
	messages             message.Service
	dataDir              string
	artifactStoreOnce    sync.Once
	artifactStore        toolArtifactStore
	artifactStoreErr     error
	prefixHistory        prefixHistory
	preparedViews        *csync.Map[string, preparedContextView]
	contextCalibrations  *csync.Map[string, float64]
	disableAutoSummarize bool
	// autoSummarizePercent is the global default threshold: how full the
	// context window must be before a turn is compacted. A per-model override
	// (ModelCfg.AutoSummarizePercent) takes precedence over it.
	autoSummarizePercent int
	isYolo               bool
	notify               pubsub.Publisher[notify.Notification]
	runComplete          pubsub.Publisher[notify.RunComplete]
	// maxParallelTools bounds concurrent parallel tool calls within one
	// step. Zero takes the fantasy default.
	maxParallelTools int

	messageQueue   *csync.Map[string, []SessionAgentCall]
	activeRequests *csync.Map[string, *activeCancel]

	// dispatchMu holds a per-session mutex that serializes the
	// accepted -> (cancel-on-entry | queued | active) transition in
	// Run against a concurrent Cancel. The lock is held only during
	// the brief handoff (no DB or LLM I/O under the lock).
	dispatchMu *csync.Map[string, *sync.Mutex]
	// acceptedRuns counts dispatched-but-not-yet-active runs per
	// session. A counter > 0 means a dispatched prompt is in flight
	// and has not yet completed the dispatch handoff in Run. Only
	// BeginAccepted increments it; only AcceptedRun.Close decrements
	// it.
	acceptedRuns    *csync.Map[string, int]
	acceptedHandles *csync.Map[string, []*AcceptedRun]
	// cancelMark records, per session, a high-water accept sequence: an
	// accepted handle is canceled by it iff the handle's sequence is at
	// or below the mark. Cancel raises the mark to the latest sequence
	// assigned at cancel time, so a single Cancel covers every prompt
	// accepted-but-not-yet-active then, while a prompt accepted later
	// (higher sequence) is never poisoned. Absent or 0 means no pending
	// cancel. It is only raised by Cancel when acceptedRuns > 0, so an
	// idle Escape never records a mark.
	cancelMark *csync.Map[string, uint64]
	// dispatchMuCreate guards lazy creation of per-session entries in
	// dispatchMu so two goroutines can't race to lock different mutex
	// instances for the same session.
	dispatchMuCreate sync.Mutex
	// acceptedMu serializes increments/decrements of acceptedRuns and
	// the assignment of accept sequence numbers from acceptSeqGen. It
	// is separate from dispatchMu so AcceptedRun.Close (which may run
	// while Run holds dispatchMu for the same session) does not
	// deadlock by re-entering the dispatch lock.
	acceptedMu sync.Mutex
	// acceptSeqGen is the monotonic source of accept sequence numbers.
	// Each BeginAccepted increments it under acceptedMu and stamps the
	// returned handle, so sequences strictly increase in accept order
	// across the agent. Cancel uses its current value as the per-session
	// high-water mark.
	acceptSeqGen uint64
}

type SessionAgentOptions struct {
	LargeModel           Model
	SmallModel           Model
	SystemPromptPrefix   string
	SystemPrompt         string
	IsSubAgent           bool
	Agent                config.Agent
	DisableAutoSummarize bool
	// AutoSummarizePercent is the global default: how full the context window
	// has to be before a turn is compacted. The zero value is not usable:
	// call config.Options.GetAutoSummarizePercent to resolve it. A per-model
	// override (Model.AutoSummarizePercent) takes precedence.
	AutoSummarizePercent int
	IsYolo               bool
	Sessions             session.Service
	Messages             message.Service
	Tools                []fantasy.AgentTool
	Notify               pubsub.Publisher[notify.Notification]
	RunComplete          pubsub.Publisher[notify.RunComplete]
	// MaxParallelTools bounds how many parallel tool calls - and with it
	// sub-agents launched in one message - run at once. Zero takes the
	// config default.
	MaxParallelTools int

	// DataDir is the directory for per-session data files. Used for
	// writing context summary files before summarization.
	DataDir string
}

func NewSessionAgent(
	opts SessionAgentOptions,
) SessionAgent {
	return &sessionAgent{
		largeModel:           csync.NewValue(opts.LargeModel),
		smallModel:           csync.NewValue(opts.SmallModel),
		systemPromptPrefix:   csync.NewValue(opts.SystemPromptPrefix),
		systemPrompt:         csync.NewValue(opts.SystemPrompt),
		isSubAgent:           opts.IsSubAgent,
		agent:                opts.Agent,
		sessions:             opts.Sessions,
		messages:             opts.Messages,
		dataDir:              opts.DataDir,
		disableAutoSummarize: opts.DisableAutoSummarize,
		// An unset threshold would silently disable compaction, so fall
		// back to the global default rather than trusting a zero value.
		autoSummarizePercent: cmp.Or(opts.AutoSummarizePercent, (&config.Options{}).GetAutoSummarizePercent()),
		tools:                csync.NewValue(snapshotTools(opts.Tools, opts.Agent)),
		isYolo:               opts.IsYolo,
		notify:               opts.Notify,
		runComplete:          opts.RunComplete,
		maxParallelTools:     opts.MaxParallelTools,
		messageQueue:         csync.NewMap[string, []SessionAgentCall](),
		activeRequests:       csync.NewMap[string, *activeCancel](),
		dispatchMu:           csync.NewMap[string, *sync.Mutex](),
		acceptedRuns:         csync.NewMap[string, int](),
		acceptedHandles:      csync.NewMap[string, []*AcceptedRun](),
		cancelMark:           csync.NewMap[string, uint64](),
		preparedViews:        csync.NewMap[string, preparedContextView](),
		contextCalibrations:  csync.NewMap[string, float64](),
	}
}

type AcceptedRun struct {
	agent     *sessionAgent
	sessionID string
	seq       uint64
	done      atomic.Bool
	canceled  bool
	ctxCancel context.CancelFunc
}

func (r *AcceptedRun) BindContext(parent context.Context) (context.Context, context.CancelFunc) {
	if parent == nil {
		parent = context.Background()
	}
	if r == nil || r.agent == nil {
		return context.WithCancel(parent)
	}
	ctx, cancel := context.WithCancel(parent)
	r.agent.acceptedMu.Lock()
	alreadyCanceled := r.canceled || r.done.Load()
	if !alreadyCanceled {
		r.ctxCancel = cancel
	}
	r.agent.acceptedMu.Unlock()
	if alreadyCanceled {
		cancel()
	}
	return ctx, cancel
}

func (r *AcceptedRun) cancelContext() {
	if r == nil || r.agent == nil {
		return
	}
	r.agent.acceptedMu.Lock()
	r.canceled = true
	cancel := r.ctxCancel
	r.agent.acceptedMu.Unlock()
	if cancel != nil {
		cancel()
	}
}

func (r *AcceptedRun) Close() {
	if r == nil {
		return
	}
	if !r.done.CompareAndSwap(false, true) {
		return
	}
	r.agent.endAccepted(r.sessionID, r)
}

func (r *AcceptedRun) SessionID() string {
	if r == nil {
		return ""
	}
	return r.sessionID
}

func (a *sessionAgent) BeginAccepted(sessionID string) *AcceptedRun {
	a.acceptedMu.Lock()
	defer a.acceptedMu.Unlock()
	count, _ := a.acceptedRuns.Get(sessionID)
	a.acceptedRuns.Set(sessionID, count+1)
	a.acceptSeqGen++
	handle := &AcceptedRun{agent: a, sessionID: sessionID, seq: a.acceptSeqGen}
	if a.acceptedHandles != nil {
		handles, _ := a.acceptedHandles.Get(sessionID)
		a.acceptedHandles.Set(sessionID, append(handles, handle))
	}
	return handle
}

func (a *sessionAgent) endAccepted(sessionID string, handle *AcceptedRun) {
	a.acceptedMu.Lock()
	defer a.acceptedMu.Unlock()
	if a.acceptedHandles != nil && handle != nil {
		handles, _ := a.acceptedHandles.Get(sessionID)
		kept := handles[:0]
		for _, item := range handles {
			if item != handle {
				kept = append(kept, item)
			}
		}
		if len(kept) == 0 {
			a.acceptedHandles.Del(sessionID)
		} else {
			a.acceptedHandles.Set(sessionID, kept)
		}
	}
	count, ok := a.acceptedRuns.Get(sessionID)
	if !ok || count <= 1 {
		a.acceptedRuns.Del(sessionID)
		a.cancelMark.Del(sessionID)
		return
	}
	a.acceptedRuns.Set(sessionID, count-1)
}

// sessionMu returns the per-session dispatch mutex, creating it on first
// use. Creation is guarded so concurrent callers always observe the same
// mutex instance for a given session.
func (a *sessionAgent) sessionMu(sessionID string) *sync.Mutex {
	if mu, ok := a.dispatchMu.Get(sessionID); ok {
		return mu
	}
	a.dispatchMuCreate.Lock()
	defer a.dispatchMuCreate.Unlock()
	if mu, ok := a.dispatchMu.Get(sessionID); ok {
		return mu
	}
	mu := &sync.Mutex{}
	a.dispatchMu.Set(sessionID, mu)
	return mu
}

// enqueueCall appends call to the session's message queue. The
// OnComplete hook is stripped: the caller that supplied it (typically
// coordinator.Run) has its own retry/coalesce scope that ends when it
// returns, so by the time the queue drains nobody is left to consume the
// buffered terminal event. The recursive Run falls back to the default
// broker publish, which is what existing subscribers expect for queued
// turns.
func (a *sessionAgent) enqueueCall(call SessionAgentCall) {
	existing, ok := a.messageQueue.Get(call.SessionID)
	if !ok {
		existing = []SessionAgentCall{}
	}
	queued := call
	if call.Accepted != nil {
		// Preserve the accept sequence after the handle is stripped so
		// the queue-drain paths can tell a follow-up queued before a
		// cancel (covered by the mark) from one queued after it.
		queued.acceptSeq = call.Accepted.seq
	}
	queued.OnComplete = nil
	queued.Accepted = nil
	existing = append(existing, queued)
	a.messageQueue.Set(call.SessionID, existing)
}

// drainQueueForStep partitions the session's queued calls for the current
// streaming step under the per-session dispatch mutex so the filtering is
// atomic against a concurrent Cancel: canceledBySeq requires the caller to
// hold that mutex, and evaluating it here (rather than after unlocking)
// prevents a cancel recorded between the drain and the check from being
// observed inconsistently.
//
// Calls covered by a pending cancel are dropped; the dropped ones that
// carry a RunID are returned in canceledWithRunID so the caller can
// publish their terminal cancelled RunComplete (a caller waiting on that
// RunID, e.g. `prime run`, would otherwise hang). Uncanceled calls without
// a RunID are returned in fold to be folded into the active turn,
// preserving the existing follow-up behavior. Uncanceled calls that carry
// a RunID are left in the queue so each runs as its own turn via the
// recursive run path and publishes its own RunComplete, giving every
// RunID-bearing prompt an explicit lifecycle instead of being silently
// absorbed into another turn. fold is processed by the caller without the
// lock held.
func (a *sessionAgent) drainQueueForStep(sessionID string) (fold, canceledWithRunID []SessionAgentCall) {
	dispatchLock := a.sessionMu(sessionID)
	dispatchLock.Lock()
	defer dispatchLock.Unlock()
	queuedCalls, _ := a.messageQueue.Get(sessionID)
	var keep []SessionAgentCall
	for _, queued := range queuedCalls {
		if a.canceledBySeq(sessionID, queued.acceptSeq) {
			if queued.RunID != "" {
				canceledWithRunID = append(canceledWithRunID, queued)
			}
			continue
		}
		if queued.RunID != "" && !queued.steering {
			keep = append(keep, queued)
			continue
		}
		fold = append(fold, queued)
	}
	if len(keep) == 0 {
		a.messageQueue.Del(sessionID)
	} else {
		a.messageQueue.Set(sessionID, keep)
	}
	return fold, canceledWithRunID
}

// publishCanceledQueueDrops emits a terminal cancelled RunComplete for
// every dropped queued call that carries a RunID. A queued prompt removed
// from the queue without ever running — covered by a pending cancel, or
// cleared by Cancel/ClearQueue — would otherwise leave a caller blocked on
// that RunID: `prime run` ignores live message events and exits only on a
// RunComplete whose RunID matches. Calls without a RunID had no such waiter
// and are dropped silently as before. A detached, bounded context keeps the
// must-deliver publish alive even when the run context that triggered the
// drop is already canceled.
func (a *sessionAgent) publishCanceledQueueDrops(drops []SessionAgentCall) {
	var hasRunID bool
	for _, d := range drops {
		if d.RunID != "" || len(d.steeringCalls) > 0 {
			hasRunID = true
			break
		}
	}
	if !hasRunID {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	for _, d := range drops {
		complete := notify.RunComplete{
			SessionID: d.SessionID,
			RunID:     d.RunID,
			Cancelled: true,
		}
		if d.RunID != "" {
			a.publishRunComplete(ctx, d, complete)
		}
		a.publishSteeringComplete(ctx, d.steeringCalls, complete)
	}
}

// clearQueueAndNotify removes all queued prompts for the session and
// publishes a terminal cancelled RunComplete for any that carried a RunID,
// so callers waiting on those RunIDs (e.g. `prime run`) are not left
// hanging when their queued prompt is discarded without running.
func (a *sessionAgent) clearQueueAndNotify(sessionID string) {
	queued, ok := a.messageQueue.Get(sessionID)
	a.messageQueue.Del(sessionID)
	if !ok {
		return
	}
	a.publishCanceledQueueDrops(queued)
}

// clearPendingCancel removes any pending-cancel mark for sessionID. It
// takes the per-session dispatch lock so it is ordered against Cancel
// and the dispatch handoff.
func (a *sessionAgent) clearPendingCancel(sessionID string) {
	mu := a.sessionMu(sessionID)
	mu.Lock()
	defer mu.Unlock()
	a.cancelMark.Del(sessionID)
}

// canceledBySeq reports whether an accepted handle or queued call with
// the given accept sequence is covered by a pending cancel for the
// session. Callers must hold the session's dispatch mutex. A tracked
// sequence (seq > 0) is covered only when it is at or below the cancel
// high-water mark, so a prompt accepted after the cancel (higher seq) is
// never poisoned. An untracked sequence (seq == 0, an in-process enqueue
// with no accept reservation) is covered whenever any mark is present,
// preserving the pre-sequence behavior. The mark is not consumed: it
// stays so every sibling handle it covers observes the same cancel, and
// a later handle (higher seq) ignores it regardless.
func (a *sessionAgent) canceledBySeq(sessionID string, seq uint64) bool {
	mark, ok := a.cancelMark.Get(sessionID)
	if !ok || mark == 0 {
		return false
	}
	return seq == 0 || seq <= mark
}

// persistCanceledTurn writes the user/assistant records for a turn that
// was canceled before (or just as) streaming would have produced them.
// It creates the user message only when it was not already created by an
// earlier createUserMessage call (userMsgCreated), then writes an
// assistant message with FinishReasonCanceled. Both writes use
// context.WithoutCancel(ctx) so workspace shutdown (which cancels the run
// context) can't drop them.
func (a *sessionAgent) persistCanceledTurn(ctx context.Context, call SessionAgentCall, userMsgCreated bool) error {
	writeCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	if !userMsgCreated {
		call.Attachments = a.materializeSessionAttachments(call.SessionID, call.Attachments)
		if _, err := a.createUserMessage(writeCtx, call); err != nil {
			return err
		}
	}
	largeModel := a.largeModel.Get()
	assistant, err := a.messages.Create(writeCtx, call.SessionID, message.CreateMessageParams{
		Role:     message.Assistant,
		Parts:    []message.ContentPart{},
		Model:    largeModel.ModelCfg.Model,
		Provider: largeModel.ModelCfg.Provider,
	})
	if err != nil {
		return err
	}
	assistant.AddFinish(message.FinishReasonCanceled, "User canceled request", "")
	return a.messages.Update(writeCtx, assistant)
}

func (a *sessionAgent) reconcileOrphanedToolCalls(ctx context.Context, assistant *message.Message, canceled bool) error {
	if assistant == nil {
		return nil
	}
	toolCalls := assistant.ToolCalls()
	if len(toolCalls) == 0 {
		return nil
	}
	msgs, err := a.messages.List(ctx, assistant.SessionID)
	if err != nil {
		return err
	}
	existingResults := make(map[string]bool)
	for _, msg := range msgs {
		if msg.Role != message.Tool {
			continue
		}
		for _, tr := range msg.ToolResults() {
			existingResults[tr.ToolCallID] = true
		}
	}
	updatedAssistant := false
	for _, tc := range toolCalls {
		if !tc.Finished {
			tc.Finished = true
			if strings.TrimSpace(tc.Input) == "" {
				tc.Input = "{}"
			}
			assistant.AddToolCall(tc)
			updatedAssistant = true
		}
		if existingResults[tc.ID] {
			continue
		}
		content := "There was an error while executing the tool"
		if canceled {
			content = "Error: user cancelled assistant tool calling"
		}
		if _, err := a.messages.Create(ctx, assistant.SessionID, message.CreateMessageParams{
			Role: message.Tool,
			Parts: []message.ContentPart{
				message.ToolResult{
					ToolCallID: tc.ID,
					Name:       tc.Name,
					Content:    content,
					IsError:    true,
				},
			},
		}); err != nil {
			return err
		}
		existingResults[tc.ID] = true
	}
	if updatedAssistant {
		assistant.FinishThinking()
		if err := a.messages.Update(ctx, *assistant); err != nil {
			return err
		}
	}
	return nil
}

// publishRunComplete emits the authoritative terminal event for a turn.
// It honors the per-call OnComplete hook when set (so the coordinator can
// coalesce retries) and otherwise falls back to the RunComplete broker.
// ctx is used only for the bounded-blocking must-deliver publish; the
// terminal payload is supplied by the caller. This is the single emit path
// shared by the streaming defer and the cancel-on-entry early return so a
// caller waiting on RunComplete (e.g. `prime run` with a RunID) always
// observes exactly one terminal event regardless of which Run branch ends
// the turn.
func (a *sessionAgent) publishRunComplete(ctx context.Context, call SessionAgentCall, complete notify.RunComplete) {
	if call.OnComplete != nil {
		call.OnComplete(complete)
		return
	}
	if a.runComplete == nil {
		return
	}
	a.runComplete.PublishMustDeliver(ctx, pubsub.UpdatedEvent, complete)
}

// ValidateCall performs the cheap structural validation that
// sessionAgent.Run requires before a call can be dispatched: a call must
// carry either a non-empty prompt or a text attachment, and it must name a
// session. It is exported so callers that accept a run before dispatching it
// (e.g. backend.SendMessage) can apply the same checks and keep the error
// contract consistent.
func ValidateCall(call SessionAgentCall) error {
	if call.Prompt == "" && !message.ContainsTextAttachment(call.Attachments) && !message.ContainsDocumentAttachment(call.Attachments) {
		return ErrEmptyPrompt
	}
	if call.SessionID == "" {
		return ErrSessionMissing
	}
	return nil
}

func (a *sessionAgent) Run(ctx context.Context, call SessionAgentCall) (result *fantasy.AgentResult, retErr error) {
	if call.inbox != nil && len(call.inbox.initial) > 0 && !call.HiddenUserMessage {
		call.Prompt = call.inbox.initial[0]
		call.inbox.initial = call.inbox.initial[1:]
	}
	earlySteering := call.steeringCalls
	steeringCancelled := false
	defer func() {
		if len(earlySteering) == 0 {
			return
		}
		complete := notify.RunComplete{SessionID: call.SessionID, Cancelled: steeringCancelled || ctx.Err() != nil || errors.Is(retErr, context.Canceled)}
		if retErr != nil {
			complete.Error = retErr.Error()
		}
		completionCtx, completionCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer completionCancel()
		a.publishSteeringComplete(completionCtx, earlySteering, complete)
	}()
	if err := ValidateCall(call); err != nil {
		return nil, err
	}

	// genCtx/cancel are the run context and its cancel func, created under
	// the per-session dispatch mutex below so a concurrent Cancel can observe
	// the activeRequests entry before the assistant message exists.
	var (
		genCtx         context.Context
		cancel         context.CancelFunc
		userMsgCreated bool
	)

	// Serialize the dispatch decision (cancel-on-entry | queued | active)
	// against a concurrent Cancel. Cancel takes the same per-session lock, so
	// every cancel observes at least one of: a cancel mark, an activeRequests
	// entry, or a messageQueue entry it then clears. Holding the lock across
	// the busy check and the active registration also makes them atomic, so
	// two concurrent in-process callers — a burst of channel events, or a
	// channel event racing a typed prompt — cannot both pass the busy check
	// and start two runs on the same session.
	sessMu := a.sessionMu(call.SessionID)
	sessMu.Lock()

	if call.Accepted != nil && a.canceledBySeq(call.SessionID, call.Accepted.seq) {
		steeringCancelled = true
		// Cancel-on-entry: a cancel arrived while this accepted run was
		// dispatched but not yet active, and this handle's accept sequence
		// is at or below the session's cancel mark. The mark is left in
		// place so sibling handles it also covers observe the same cancel;
		// release the accept reservation, drop the lock, and persist a
		// canceled turn without entering Stream.
		//
		// This path returns before the streaming defer that publishes
		// RunComplete is installed, so emit the terminal event explicitly.
		// Without it, a caller waiting on RunComplete for this RunID (e.g.
		// `prime run`, which ignores message events and blocks on
		// RunComplete) would hang on an immediately-canceled accepted run.
		call.Accepted.Close()
		sessMu.Unlock()
		complete := notify.RunComplete{
			SessionID: call.SessionID,
			RunID:     call.RunID,
			Cancelled: true,
		}
		if err := a.persistCanceledTurn(ctx, call, false); err != nil {
			complete.Error = err.Error()
			a.publishRunComplete(ctx, call, complete)
			return nil, err
		}
		a.publishRunComplete(ctx, call, complete)
		return nil, nil
	}

	if a.IsSessionBusy(call.SessionID) {
		// Busy: an earlier prompt is active. Queue this call so it is
		// folded into (or sequenced after) the active turn, and release any
		// accept reservation. A Cancel arriving after this point sees the
		// active entry and clears the queue.
		//
		// enqueueCall strips OnComplete: the caller that supplied the hook
		// (typically coordinator.Run) has its own retry/coalesce scope that
		// ends when it returns, so by the time the queue drains nobody is
		// left to consume the buffered terminal event. The queued turn falls
		// back to the default broker publish, which is what existing
		// subscribers expect.
		a.enqueueCall(call)
		markRunAccepted(ctx)
		earlySteering = nil
		if call.Accepted != nil {
			call.Accepted.Close()
		}
		sessMu.Unlock()
		return nil, nil
	}

	// Idle: become the active run. Register the cancel func before dropping
	// the lock so a Cancel that arrives between here and assistant creation
	// is not lost.
	runCtx := context.WithValue(ctx, tools.SessionIDContextKey, call.SessionID)
	genCtx, cancel = context.WithCancel(runCtx)
	ac := &activeCancel{cancel: cancel, done: make(chan struct{})}
	defer close(ac.done)
	a.activeRequests.Set(call.SessionID, ac)
	if call.Accepted != nil {
		call.Accepted.Close()
	}
	sessMu.Unlock()

	defer cancel()
	// Conditional cleanup: only remove our entry if it hasn't been replaced
	// by a newer run. Without this guard, the deferred Del fires after a
	// concurrent run registers in the completion window, silently wiping
	// the new run's cancel and breaking cancellation.
	defer a.activeRequests.CompareAndDelete(call.SessionID, ac)

	// Copy mutable fields under lock to avoid races with SetTools/SetModels.
	initialTools := a.tools.Get()
	agentTools := initialTools.tools
	if call.GoalNote == "" {
		agentTools = withoutGoalTools(agentTools)
	}
	var orch *orchestratorRuntime
	if call.Orchestrator != nil && call.Orchestrator.Enabled {
		orch = newOrchestratorRuntime(*call.Orchestrator)
	}
	largeModel := a.largeModel.Get()
	if call.ModelOverride != nil {
		largeModel = *call.ModelOverride
	}
	if orch != nil {
		largeModel = orch.cfg.Planner.Model
	}
	basePrompt := a.systemPrompt.Get()
	var promptPolicies string
	promptPrefix := a.systemPromptPrefix.Get()
	if a.agent.ID != config.AgentDesigner {
		if orch == nil {
			promptPolicies += visualCheckBlock(!a.isSubAgent && largeModel.CatwalkCfg.SupportsImages)
			promptPolicies += reviewPolicyBlock(!a.isSubAgent && hasAgentTool(agentTools), coordinatorReasoningMode(ctx, largeModel.ModelCfg))
			promptPolicies += verificationProtocolBlock(a.agent.ID, call.StrictVerify, coordinatorReasoningMode(ctx, largeModel.ModelCfg), !a.isSubAgent && hasAgentTool(agentTools))
			promptPolicies += gameDevPromptBlockForSession(a.agent.ID, call.GameDev, !a.isSubAgent && hasAgentTool(agentTools), call.StrictVerify)
			if call.GameDev {
				promptPolicies += gameDevBlenderBlock(a.agent.ID, config.DetectBlenderEnvironment(), hasMCPToolPrefix(agentTools, "mcp_blender_"))
				promptPolicies += gameDevUnrealBlock(a.agent.ID, hasMCPToolPrefix(agentTools, "mcp_unreal_"))
			}
		}
	}

	systemPrompt := basePrompt + initialTools.catalog.prompt + promptPolicies
	agent := fantasy.NewAgent(
		largeModel.Model,
		fantasy.WithSystemPrompt(systemPrompt),
		fantasy.WithTools(agentTools...),
		fantasy.WithUserAgent(userAgent),
		fantasy.WithRepairToolCall(repairToolCall),
		fantasy.WithMaxParallelTools(a.maxParallelTools),
	)

	sessionLock := sync.Mutex{}
	currentSession, err := a.sessions.Get(ctx, call.SessionID)
	if err != nil {
		return nil, fmt.Errorf("failed to get session: %w", err)
	}

	msgs, err := a.getSessionMessages(ctx, currentSession)
	if err != nil {
		return nil, fmt.Errorf("failed to get session messages: %w", err)
	}

	needsTitle := !hasUserTextMessage(msgs) || IsDefaultSessionTitle(currentSession.Title)

	if len(currentSession.Todos) > 0 && !call.KeepTodos {
		currentSession.Todos = nil
		if _, err := a.sessions.Save(ctx, currentSession); err != nil {
			return nil, fmt.Errorf("failed to clear todos for new task: %w", err)
		}
	}

	call.Attachments = a.materializeSessionAttachments(call.SessionID, call.Attachments)

	// Add the user message to the session.
	_, err = a.createUserMessage(ctx, call)
	if err != nil {
		return nil, err
	}
	userMsgCreated = true
	markRunAccepted(ctx)

	if needsTitle {
		titleCtx, cancelTitle := context.WithTimeout(genCtx, 30*time.Second)
		a.GenerateTitle(titleCtx, call.SessionID, call.Prompt)
		cancelTitle()
		if genCtx.Err() != nil {
			if persistErr := a.persistCanceledTurn(ctx, call, userMsgCreated); persistErr != nil {
				steeringCancelled = true
				return nil, persistErr
			}
			complete := notify.RunComplete{
				SessionID: call.SessionID,
				RunID:     call.RunID,
				Cancelled: true,
			}
			a.publishRunComplete(ctx, call, complete)
			a.publishSteeringComplete(ctx, call.steeringCalls, complete)
			earlySteering = nil
			return nil, nil
		}
	}

	// Add the session to the context. The run context (genCtx) and its
	// cancel func were already created and registered under the dispatch
	// mutex above for both the accepted and in-process paths.
	ctx = context.WithValue(ctx, tools.SessionIDContextKey, call.SessionID)
	// skipRunComplete is set just before the queued-recursion path so
	// the outer Run doesn't publish a RunComplete that would race
	// with — and be superseded by — the recursive call's own
	// RunComplete (each queued user prompt is its own turn and
	// publishes exactly one terminal event).
	var skipRunComplete bool
	// currentAssistant is declared here so the deferred RunComplete
	// publish below can capture the pointer that PrepareStep will
	// later (re)assign for each streaming step. The final assistant
	// message of the turn is the value reachable through this
	// pointer when the defer runs.
	var currentAssistant *message.Message
	steeringCalls := call.steeringCalls
	earlySteering = nil
	// Drain any debounced message updates before returning. message.Service
	// already flushes synchronously on terminal updates, but a defer here
	// guarantees the contract at every Run exit (success, error, panic
	// recovery upstream) without callers needing to know.
	//
	// After the flush completes — meaning all per-message
	// Publish(UpdatedEvent) calls have fired and been buffered into
	// every subscriber's channel — publish the authoritative
	// RunComplete event for this turn. The flush-then-publish order
	// gives well-behaved clients the best chance of seeing the final
	// message event before RunComplete; the embedded Text field
	// reconciles for clients that observe the events out of order
	// (the pubsub broker fan-in does not serialize publishes from
	// different upstream brokers).
	defer func() {
		// Use a context detached from the run context: workspace
		// shutdown cancels ctx before this goroutine returns, but the
		// buffered streaming deltas must still land before the DB is
		// closed. A short timeout bounds the flush.
		flushCtx, flushCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer flushCancel()
		if flushErr := a.messages.FlushAll(flushCtx); flushErr != nil {
			slog.Error("Failed to flush pending message updates after run", "error", flushErr)
		}
		if skipRunComplete {
			return
		}
		a.activeRequests.CompareAndDelete(call.SessionID, ac)
		cancel()
		complete := notify.RunComplete{SessionID: call.SessionID, RunID: call.RunID}
		if currentAssistant != nil {
			complete.MessageID = currentAssistant.ID
			complete.Text = currentAssistant.Content().String()
		}
		if retErr != nil {
			complete.Error = retErr.Error()
			complete.Cancelled = errors.Is(retErr, context.Canceled)
		} else if ctx.Err() != nil {
			complete.Cancelled = true
		}
		// Prefer the per-call hook when supplied so the coordinator
		// can coalesce retries (e.g. unauthorized → re-auth → retry)
		// into a single user-visible terminal event. The fallback
		// must-deliver publish applies bounded-blocking semantics to
		// the authoritative terminal event so a momentarily-full
		// subscriber channel can't silently drop it and hang
		// non-interactive clients waiting on RunComplete.
		a.publishRunComplete(ctx, call, complete)
		a.publishSteeringComplete(ctx, steeringCalls, complete)
	}()

	history, files := a.prepareSessionPrompt(msgs, largeModel.CatwalkCfg.SupportsImages, preparePromptOptions{
		hasTodos:  len(currentSession.Todos) > 0,
		compacted: currentSession.SummaryMessageID != "",
	}, call.Attachments...)
	var historyAssistantModels []modelIdentity
	if orch != nil {
		historyAssistantModels = collectHistoryAssistantModels(msgs)
	}

	startTime := time.Now()
	a.eventPromptSent(call.SessionID)

	var stepMessages []fantasy.Message
	var stepToolTokens int64
	var shouldSummarize bool
	var stoppedForRepeatedCalls bool
	currentStepModel := largeModel
	var currentStepPhase OrchestratorPhase
	searchRecovery := emptySearchRecovery{}
	sanitizedToolCalls := make(map[string]bool)
	// Don't send MaxOutputTokens if 0 — some providers (e.g. LM Studio) reject it
	var maxOutputTokens *int64
	if orch == nil && call.MaxOutputTokens > 0 {
		maxOutputTokens = &call.MaxOutputTokens
	}
	stopWhen := []fantasy.StopCondition{
		func(_ []fantasy.StepResult) bool {
			if a.disableAutoSummarize {
				return false
			}
			sessionLock.Lock()
			activeModel := currentStepModel
			sessionLock.Unlock()
			tokens := currentSession.ContextTokens
			if tokens <= 0 {
				tokens = currentSession.CompletionTokens + currentSession.PromptTokens
			}
			shouldTriggerForModel := func(m Model) bool {
				cw := int64(m.CatwalkCfg.ContextWindow)
				if cw <= 0 {
					return false
				}
				percent := a.autoSummarizePercent
				if m.ModelCfg.AutoSummarizePercent > 0 {
					percent = m.ModelCfg.AutoSummarizePercent
				}
				return shouldAutoSummarize(cw, percent, tokens)
			}
			if shouldTriggerForModel(activeModel) {
				shouldSummarize = true
				return true
			}
			if orch != nil {
				nextModel := orch.currentRoleConfig().Model
				if shouldTriggerForModel(nextModel) {
					shouldSummarize = true
					return true
				}
			}
			return false
		},
		func(steps []fantasy.StepResult) bool {
			stoppedForRepeatedCalls = hasPollingCalls(steps) || (!hasRepeatedEmptySearches(steps) && hasRepeatedToolCalls(steps, loopDetectionWindowSize, loopDetectionMaxRepeats))
			return stoppedForRepeatedCalls
		},
	}
	if call.MaxSteps > 0 {
		stopWhen = append(stopWhen, fantasy.StepCountIs(call.MaxSteps))
	}

	var continueAfterStop func([]fantasy.StepResult, []fantasy.Message) (bool, []fantasy.Message)
	if orch != nil {
		continueAfterStop = orch.continueAfterStop
	}
	onAuthRefresh := call.OnAuthRefresh
	if orch != nil && (call.OnAuthRefresh != nil || orch.cfg.Planner.OnAuthRefresh != nil || orch.cfg.Executor.OnAuthRefresh != nil) {
		onAuthRefresh = func(refreshCtx context.Context, providerErr *fantasy.ProviderError) error {
			roleCfg := orch.currentRoleConfig()
			if roleCfg.OnAuthRefresh != nil {
				return roleCfg.OnAuthRefresh(refreshCtx, providerErr)
			}
			if call.OnAuthRefresh != nil {
				return call.OnAuthRefresh(refreshCtx, providerErr)
			}
			return nil
		}
	}

	var workerMessages []stepInsertion
	result, err = agent.Stream(genCtx, fantasy.AgentStreamCall{
		Prompt:            message.PromptWithTextAttachments(call.Prompt, call.Attachments),
		Files:             files,
		Messages:          history,
		Headers:           sessionHeaders(call.SessionID),
		ProviderOptions:   call.ProviderOptions,
		MaxOutputTokens:   maxOutputTokens,
		TopP:              call.TopP,
		Temperature:       call.Temperature,
		PresencePenalty:   call.PresencePenalty,
		TopK:              call.TopK,
		FrequencyPenalty:  call.FrequencyPenalty,
		ContinueAfterStop: continueAfterStop,
		PrepareStep: func(callContext context.Context, options fantasy.PrepareStepFunctionOptions) (_ context.Context, prepared fantasy.PrepareStepResult, err error) {
			prepared.Messages = slices.Clone(options.Messages)
			for i := range prepared.Messages {
				prepared.Messages[i].ProviderOptions = nil
			}

			if call.inbox != nil {
				if err = a.deliverWorkerMessages(callContext, &call, &workerMessages, len(prepared.Messages)); err != nil {
					return callContext, prepared, err
				}
			}

			// Drain queued follow-up prompts for this step. Calls covered
			// by a cancel recorded while they sat in the queue are dropped:
			// a cancel that arrived after a prompt was queued must not let
			// it run as part of this step. Coverage is per-call by accept
			// sequence so a follow-up queued after the cancel (higher seq)
			// is not dropped. A dropped prompt carrying a RunID still gets
			// its terminal cancelled RunComplete so a caller waiting on it
			// does not hang. Uncanceled prompts without a RunID are folded
			// into this turn; uncanceled prompts with a RunID are left
			// queued so each runs as its own turn (with its own
			// RunComplete) via the recursive run path below.
			fold, canceledRunIDs := a.drainQueueForStep(call.SessionID)
			a.publishCanceledQueueDrops(canceledRunIDs)
			steeringCalls = append(steeringCalls, fold...)
			hasNewSteering := false
			for _, queued := range fold {
				if queued.steering {
					hasNewSteering = true
				}
				queued.Attachments = a.materializeSessionAttachments(call.SessionID, queued.Attachments)
				userMessage, createErr := a.createUserMessage(callContext, queued)
				if createErr != nil {
					return callContext, prepared, createErr
				}
				parts := filterAIMessageParts(userMessage.ToAIMessage(), largeModel.CatwalkCfg.SupportsImages)
				if queued.HiddenUserMessage && strings.HasPrefix(queued.Prompt, workerReportPrefix) {
					workerMessages = append(workerMessages, stepInsertion{position: len(options.Messages), messages: parts})
				} else {
					prepared.Messages = append(prepared.Messages, parts...)
				}
			}
			for _, insertion := range slices.Backward(workerMessages) {
				prepared.Messages = slices.Insert(prepared.Messages, insertion.position, insertion.messages...)
			}
			if orch != nil && hasNewSteering {
				orch.onSteeringMessage()
			}

			activeModel := largeModel
			var stepPhase OrchestratorPhase
			activePromptPrefix := promptPrefix

			// Use latest tools (updated by SetTools when MCP tools change).
			snapshot := a.tools.Get()
			baseTools := snapshot.tools
			catalog := snapshot.catalog
			stepBasePrompt := systemPrompt
			if catalog.prompt != initialTools.catalog.prompt {
				stepBasePrompt = basePrompt + catalog.prompt + promptPolicies
				if orch == nil {
					if systemPrompt != "" && len(prepared.Messages) > 0 && prepared.Messages[0].Role == fantasy.MessageRoleSystem {
						prepared.Messages = prepared.Messages[1:]
					}
					if stepBasePrompt != "" {
						prepared.Messages = append([]fantasy.Message{fantasy.NewSystemMessage(stepBasePrompt)}, prepared.Messages...)
					}
				}
			}
			if call.GoalNote == "" {
				baseTools = withoutGoalTools(baseTools)
			}
			if orch != nil {
				stepPhase = orch.currentPhase()
				roleCfg := orch.currentRoleConfig()
				activeModel = roleCfg.Model
				if roleCfg.SystemPromptPrefix != "" || orch.cfg.Planner.SystemPromptPrefix != "" || orch.cfg.Executor.SystemPromptPrefix != "" {
					activePromptPrefix = roleCfg.SystemPromptPrefix
				}
				prepared.Model = activeModel.Model
				optsCopy := roleCfg.ProviderOptions
				if optsCopy == nil {
					optsCopy = fantasy.ProviderOptions{}
				}
				prepared.ProviderOptions = &optsCopy
				if roleCfg.MaxOutputTokens > 0 {
					mot := roleCfg.MaxOutputTokens
					prepared.MaxOutputTokens = &mot
				}
				prepared.OverrideSampling = true
				prepared.Temperature = roleCfg.Temperature
				prepared.TopP = roleCfg.TopP
				prepared.TopK = roleCfg.TopK
				prepared.FrequencyPenalty = roleCfg.FrequencyPenalty
				prepared.PresencePenalty = roleCfg.PresencePenalty
				prepared.Messages = orch.sanitizeMessages(prepared.Messages, historyAssistantModels, activeModel)
				if a.agent.ID != config.AgentDesigner {
					stepBasePrompt += visualCheckBlock(!a.isSubAgent && activeModel.CatwalkCfg.SupportsImages)
				}
				prepared.Messages = setOrchestratorSystemPrompt(prepared.Messages, stepBasePrompt, orch.phaseSystemPrompt())
				prepared.Tools = orch.filterTools(baseTools)
				prepared.BeforeToolCall = orch.beforeToolCallGate()
			} else {
				prepared.Tools = baseTools
			}

			searchRecovery.prepare(options.Steps, &prepared)
			selectedTools := smartToolSelection(prepared.Tools, options.Steps, prepared.Messages...)
			presentation := presentMCPTools(selectedTools)
			if presentation.CallTool != nil {
				prepared.Tools = append(prepared.Tools, presentation.CallTool)
			}
			if len(presentation.Visible) < len(prepared.Tools) {
				for _, tool := range presentation.Visible {
					prepared.ActiveTools = append(prepared.ActiveTools, tool.Info().Name)
				}
			}

			scope := a.toolScope(call.SessionID)
			documents, documentErr := buildToolDocuments(scope, selectedTools)
			if documentErr != nil {
				return callContext, prepared, documentErr
			}
			catalog.addDocuments(scope, documents)
			definitions := make([]fantasy.Tool, 0, len(presentation.Visible))
			for _, tool := range presentation.Visible {
				definition, _, definitionErr := compactToolDefinition(tool)
				if definitionErr != nil {
					return callContext, prepared, definitionErr
				}
				definitions = append(definitions, definition)
			}
			if len(definitions) > 0 {
				if ft, ok := definitions[len(definitions)-1].(fantasy.FunctionTool); ok && len(ft.ProviderOptions) == 0 {
					ft.ProviderOptions = a.getCacheControlOptions()
					definitions[len(definitions)-1] = ft
				}
			}
			prepared.ToolDefinitions = definitions

			if hasSteeringCall(steeringCalls) {
				prepared.Messages = withSteeringInstruction(prepared.Messages)
			}
			prepared.Messages = withTeamNote(prepared.Messages, call.TeamNote)
			prepared.Messages = withGoalNote(prepared.Messages, call.GoalNote)
			prepared.Messages = withContextNote(prepared.Messages, call.ContextNote)
			if !a.isSubAgent && a.agent.ID != config.AgentDesigner {
				prepared.Messages = withCustomAgentsNote(prepared.Messages, call.CustomAgentsNote)
			}

			prepared.Messages = a.workaroundProviderMediaLimitations(prepared.Messages, activeModel)

			lastSystemRoleInx := 0
			systemMessageUpdated := false
			for i, msg := range prepared.Messages {
				// Only add cache control to the last message.
				if msg.Role == fantasy.MessageRoleSystem {
					lastSystemRoleInx = i
				} else if !systemMessageUpdated {
					prepared.Messages[lastSystemRoleInx].ProviderOptions = a.getCacheControlOptions()
					systemMessageUpdated = true
				}
				// Than add cache control to the last 2 messages.
				if i > len(prepared.Messages)-3 {
					prepared.Messages[i].ProviderOptions = a.getCacheControlOptions()
				}
			}

			if activePromptPrefix != "" {
				prepared.Messages = append([]fantasy.Message{fantasy.NewSystemMessage(activePromptPrefix)}, prepared.Messages...)
			}

			store, storeErr := a.toolArtifactStore()
			if storeErr != nil {
				store = nil
			}
			prepared.Messages = projectToolMessages(callContext, scope, store, prepared.Messages)
			a.prefixHistory.observe(slog.Default(), call.SessionID, definitions, prepared.Messages)
			callContext = withToolDocumentation(callContext, scope, documents)
			callContext = withToolArtifacts(callContext, store, scope)

			sessionLock.Lock()
			stepMessages = cloneFantasyMessages(prepared.Messages)
			stepToolTokens = estimateToolDefinitionsTokens(definitions)
			currentStepModel = activeModel
			currentStepPhase = stepPhase
			sessionLock.Unlock()
			a.recordPreparedContext(call.SessionID, definitions, prepared.Messages)

			initialParts := []message.ContentPart{}
			if stepPhase != "" {
				initialParts = append(initialParts, message.OrchestratorStepMeta{Phase: string(stepPhase)})
			}
			var assistantMsg message.Message
			assistantMsg, err = a.messages.Create(callContext, call.SessionID, message.CreateMessageParams{
				Role:     message.Assistant,
				Parts:    initialParts,
				Model:    activeModel.ModelCfg.Model,
				Provider: activeModel.ModelCfg.Provider,
			})
			if err != nil {
				return callContext, prepared, err
			}
			callContext = context.WithValue(callContext, tools.MessageIDContextKey, assistantMsg.ID)
			callContext = context.WithValue(callContext, tools.SupportsImagesContextKey, activeModel.CatwalkCfg.SupportsImages)
			callContext = context.WithValue(callContext, tools.ModelNameContextKey, activeModel.CatwalkCfg.Name)
			currentAssistant = &assistantMsg
			return callContext, prepared, err
		},
		OnReasoningStart: func(id string, reasoning fantasy.ReasoningContent) error {
			currentAssistant.AppendReasoningContent(reasoning.Text)
			return a.messages.Update(genCtx, *currentAssistant)
		},
		OnReasoningDelta: func(id string, text string) error {
			currentAssistant.AppendReasoningContent(text)
			return a.messages.Update(genCtx, *currentAssistant)
		},
		OnReasoningEnd: func(id string, reasoning fantasy.ReasoningContent) error {
			// handle anthropic signature
			if anthropicData, ok := reasoning.ProviderMetadata[anthropic.Name]; ok {
				if reasoning, ok := anthropicData.(*anthropic.ReasoningOptionMetadata); ok {
					currentAssistant.AppendReasoningSignature(reasoning.Signature)
				}
			}
			if googleData, ok := reasoning.ProviderMetadata[google.Name]; ok {
				if reasoning, ok := googleData.(*google.ReasoningMetadata); ok {
					currentAssistant.AppendThoughtSignature(reasoning.Signature, reasoning.ToolID)
				}
			}
			if openaiData, ok := reasoning.ProviderMetadata[openai.Name]; ok {
				if reasoning, ok := openaiData.(*openai.ResponsesReasoningMetadata); ok {
					currentAssistant.SetReasoningResponsesData(reasoning)
				}
			}
			currentAssistant.FinishThinking()
			return a.messages.Update(genCtx, *currentAssistant)
		},
		OnTextDelta: func(id string, text string) error {
			// Strip leading newline from initial text content. This is is
			// particularly important in non-interactive mode where leading
			// newlines are very visible.
			if !hasVisibleAssistantContent(currentAssistant.Parts) {
				text = strings.TrimPrefix(text, "\n")
			}

			currentAssistant.AppendContent(text)
			return a.messages.Update(genCtx, *currentAssistant)
		},
		OnToolInputStart: func(id string, toolName string) error {
			toolCall := message.ToolCall{
				ID:               id,
				Name:             toolName,
				ProviderExecuted: false,
				Finished:         false,
			}
			currentAssistant.AddToolCall(toolCall)
			// Use parent ctx instead of genCtx to ensure the update succeeds
			// even if the request is canceled mid-stream
			return a.messages.Update(ctx, *currentAssistant)
		},
		OnRetry: func(err *fantasy.ProviderError, delay time.Duration) {
			slog.Warn("Provider request failed, retrying", providerRetryLogFields(err, delay)...)
			// Reset streamed content so the retried response doesn't
			// concatenate with partial content from the failed attempt.
			// On the final attempt (no more retries), any partial content
			// stays in the message as useful context beneath the error.
			currentAssistant.ResetStreamedContent()
			if updateErr := a.messages.Update(genCtx, *currentAssistant); updateErr != nil {
				slog.Error("Failed to reset message on retry", "error", updateErr)
			}
			if a.notify != nil && !call.NonInteractive {
				reason := ""
				if err != nil {
					reason = err.Error()
				}
				a.notify.Publish(pubsub.CreatedEvent, notify.Notification{
					SessionID: call.SessionID,
					Type:      notify.TypeProviderRetry,
					RunID:     RunIDFromContext(ctx),
					Message:   reason,
				})
			}
		},
		OnAuthRefresh: onAuthRefresh,
		ModelProvider: func() fantasy.LanguageModel {
			if orch != nil {
				return orch.currentRoleConfig().Model.Model
			}
			m := a.largeModel.Get()
			if call.ModelOverride != nil {
				m = *call.ModelOverride
			}
			slog.Info("ModelProvider called",
				"provider", m.ModelCfg.Provider,
				"model", m.ModelCfg.Model)
			return m.Model
		},
		OnToolCall: func(tc fantasy.ToolCallContent) error {
			input, wasSanitized := sanitizeToolInput(tc.ToolName, tc.ToolCallID, tc.Input)
			if wasSanitized {
				sanitizedToolCalls[tc.ToolCallID] = true
			}
			toolCall := message.ToolCall{
				ID:               tc.ToolCallID,
				Name:             tc.ToolName,
				Input:            input,
				ProviderExecuted: false,
				Finished:         true,
			}
			currentAssistant.AddToolCall(toolCall)
			// Use parent ctx instead of genCtx to ensure the update succeeds
			// even if the request is canceled mid-stream
			return a.messages.Update(ctx, *currentAssistant)
		},
		OnToolResult: func(result fantasy.ToolResultContent) error {
			toolResult := a.convertToToolResult(result)
			if sanitizedToolCalls[result.ToolCallID] {
				toolResult.Content = "Tool call failed: arguments were not valid JSON. Please check your tool call format and try again."
				toolResult.IsError = true
			}
			// Use parent ctx instead of genCtx to ensure the message is created
			// even if the request is canceled mid-stream
			_, createMsgErr := a.messages.Create(ctx, currentAssistant.SessionID, message.CreateMessageParams{
				Role: message.Tool,
				Parts: []message.ContentPart{
					toolResult,
				},
			})
			return createMsgErr
		},
		OnStepFinish: func(stepResult fantasy.StepResult) error {
			for _, w := range stepResult.Warnings {
				slog.Warn("Provider warning", "type", w.Type, "message", w.Message)
			}
			finishReason := message.FinishReasonUnknown
			switch stepResult.FinishReason {
			case fantasy.FinishReasonLength:
				finishReason = message.FinishReasonMaxTokens
			case fantasy.FinishReasonStop:
				finishReason = message.FinishReasonEndTurn
			case fantasy.FinishReasonToolCalls:
				finishReason = message.FinishReasonToolUse
			case fantasy.FinishReasonContentFilter:
				// Provider safety classifier stopped the model
				// (Anthropic stop_reason=refusal, OpenAI content_filter).
				// The TUI owns the display copy; we only persist the
				// reason so the UI can show a REFUSED banner.
				finishReason = message.FinishReasonContentFilter
				slog.Warn(
					"Provider content filter stopped the model",
					"session_id", call.SessionID,
					"finish_reason", string(stepResult.FinishReason),
				)
			}
			// If a tool result halted the turn (e.g. a hook halt or a
			// permission denial), the step ends on FinishReasonToolCalls but
			// the model will not be called again. Treat it as the end of the
			// turn so the UI can render the assistant footer.
			if finishReason == message.FinishReasonToolUse {
				for _, tr := range stepResult.Content.ToolResults() {
					if tr.StopTurn {
						finishReason = message.FinishReasonEndTurn
						break
					}
				}
			}
			currentAssistant.AddFinish(finishReason, "", "")
			currentAssistant.PrismModelID, currentAssistant.PrismModelName = extractPrismModel(stepResult.ProviderMetadata)
			currentAssistant.PrismHypercreditSavings, currentAssistant.PrismDollarSavings = extractPrismSavings(stepResult.ProviderMetadata)
			sessionLock.Lock()
			defer sessionLock.Unlock()
			stepModel := currentStepModel
			stepPhase := currentStepPhase

			updatedSession, getSessionErr := a.sessions.Get(ctx, call.SessionID)
			if getSessionErr != nil {
				return getSessionErr
			}
			usage, estimated := fallbackStepUsage(stepMessages, stepResult)
			promptTokens := promptTokensFromUsage(usage)
			if estimated {
				usage.InputTokens += stepToolTokens
				usage.TotalTokens += stepToolTokens
			} else if promptTokens > 0 {
				slog.Info("Prompt cache usage", "session_id", call.SessionID,
					"input_tokens", promptTokens, "cached_tokens", usage.CacheReadTokens,
					"cached_percent", float64(usage.CacheReadTokens)*100/float64(promptTokens))
				a.recordContextCalibration(call.SessionID, usage, stepMessages, stepToolTokens)
			}
			a.updateSessionUsage(stepModel, &updatedSession, usage, a.openrouterCost(stepResult.ProviderMetadata), estimated)
			if promptTokens == 0 {
				estimatedInput := estimateMessageTokens(stepMessages) + stepToolTokens
				updatedSession.ContextTokens = estimatedInput + usage.OutputTokens
				updatedSession.PromptTokens = estimatedInput
				updatedSession.EstimatedUsage = true
			} else {
				updatedSession.ContextTokens = contextTokensFromUsage(usage)
			}
			extractHyperCredits(stepResult.ProviderMetadata)
			_, sessionErr := a.sessions.Save(ctx, updatedSession)
			if sessionErr != nil {
				return sessionErr
			}
			currentSession = updatedSession
			if orch != nil {
				orch.onStepFinish(stepPhase, stepModel, stepResult, sanitizedToolCalls)
			}
			if a.dataDir != "" {
				if stepErr := appendStepToContextSummary(a.dataDir, call.SessionID, stepResult.Messages); stepErr != nil {
					slog.Warn("Failed to append step to context summary file", "error", stepErr, "session_id", call.SessionID)
				}
			}
			return a.messages.Update(genCtx, *currentAssistant)
		},
		StopWhen: stopWhen,
	})

	a.eventPromptResponded(call.SessionID, time.Since(startTime).Truncate(time.Second))

	if err == nil && stoppedForRepeatedCalls && !shouldSummarize {
		err = errors.New("Stopped repeated tool calls without progress. The task is not complete; change the approach before continuing.")
	}

	if err == nil && !shouldSummarize && currentAssistant != nil && assistantHasNoOutput(*currentAssistant) {
		finishReason := currentAssistant.FinishReason()
		emptyTurn := false
		if result != nil && len(result.Steps) > 0 {
			lastStep := result.Steps[len(result.Steps)-1]
			if stepHasNoOutput(lastStep.Content) {
				emptyTurn = isEmptyTurnFinishReason(lastStep.FinishReason)
			}
		} else if result != nil {
			emptyTurn = isEmptyTurnFinishReason(result.Response.FinishReason)
		} else {
			emptyTurn = finishReason == message.FinishReasonEndTurn || finishReason == message.FinishReasonUnknown || finishReason == ""
		}
		if emptyTurn {
			slog.Warn(
				"Provider ended turn with empty response",
				"session_id", call.SessionID,
				"finish_reason", string(finishReason),
			)
			err = &fantasy.ProviderError{
				Title:          "Empty Response",
				Message:        "Provider ended the turn with an empty response",
				TransientError: true,
			}
		}
	}

	if err != nil {
		sessionLock.Lock()
		errModel := currentStepModel
		sessionLock.Unlock()
		isHyper := errModel.ModelCfg.Provider == hyper.Name
		isPrimeAI := errModel.ModelCfg.Provider == primeai.Name
		isCancelErr := errors.Is(err, context.Canceled)
		slog.Info("Agent stream returned error",
			"error", err.Error(),
			"error_type", fmt.Sprintf("%T", err),
			"is_hyper", isHyper,
			"is_cancel", isCancelErr)
		if currentAssistant == nil {
			// Cancel-before-assistant-creation window: the run was
			// canceled after activeRequests.Set but before PrepareStep
			// created the assistant message. Without this, the turn
			// would return with no FinishReasonCanceled marker and no
			// user-visible record. The user message was already created
			// above, so persistCanceledTurn only writes the assistant
			// record.
			if isCancelErr {
				if persistErr := a.persistCanceledTurn(ctx, call, userMsgCreated); persistErr != nil {
					return nil, persistErr
				}
			}
			return result, err
		}
		// Persist final state with a context detached from the run
		// context. The run context (ctx) is derived from the
		// workspace context, which workspace shutdown cancels before
		// agent goroutines finish; using ctx here would drop the
		// final assistant state. WithoutCancel keeps the values
		// (e.g. session ID) while ignoring cancellation, and a short
		// timeout bounds the cleanup writes.
		cleanupCtx, cleanupCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer cleanupCancel()
		// Ensure we finish thinking on error to close the reasoning state.
		currentAssistant.FinishThinking()
		if reconcileErr := a.reconcileOrphanedToolCalls(cleanupCtx, currentAssistant, isCancelErr); reconcileErr != nil {
			return nil, reconcileErr
		}
		var fantasyErr *fantasy.Error
		var providerErr *fantasy.ProviderError
		var requestTimedOutErr *requestTimeoutError
		const defaultTitle = "Provider Error"
		linkStyle := lipgloss.NewStyle().Foreground(colortone.Guac).Underline(true)
		if isCancelErr {
			currentAssistant.AddFinish(message.FinishReasonCanceled, "User canceled request", "")
		} else if errors.As(err, &requestTimedOutErr) {
			// Checked before the provider branches so a deadline our own
			// request timeout imposed is never reported as a provider error.
			currentAssistant.AddFinish(message.FinishReasonError, "Request timed out", requestTimedOutErr.userMessage())
		} else if isHyper && errors.As(err, &providerErr) && providerErr.StatusCode == http.StatusUnauthorized {
			currentAssistant.AddFinish(message.FinishReasonError, "Unauthorized", `Please re-authenticate with Hyper. You can also run "prime auth" to re-authenticate.`)
		} else if isPrimeAI && errors.As(err, &providerErr) && providerErr.StatusCode == http.StatusUnauthorized {
			currentAssistant.AddFinish(message.FinishReasonError, "Unauthorized", "Please sign in again with your Prime account.")
		} else if errors.As(err, &providerErr) {
			if providerErr.Message == "The requested model is not supported." {
				url := "https://github.com/settings/copilot/features"
				link := linkStyle.Hyperlink(url, "id=copilot").Render(url)
				currentAssistant.AddFinish(
					message.FinishReasonError,
					"Copilot model not enabled",
					fmt.Sprintf("%q is not enabled in Copilot. Go to the following page to enable it. Then, wait 5 minutes before trying again. %s", errModel.CatwalkCfg.Name, link),
				)
			} else {
				currentAssistant.AddFinish(message.FinishReasonError, cmp.Or(stringext.Capitalize(providerErr.Title), defaultTitle), providerErr.Message)
			}
		} else if errors.As(err, &fantasyErr) {
			currentAssistant.AddFinish(message.FinishReasonError, cmp.Or(stringext.Capitalize(fantasyErr.Title), defaultTitle), fantasyErr.Message)
		} else if fantasy.IsTransportError(err) {
			wrapped := fantasy.NewTransportError(err)
			currentAssistant.AddFinish(message.FinishReasonError, stringext.Capitalize(wrapped.Title), wrapped.Message)
		} else {
			currentAssistant.AddFinish(message.FinishReasonError, defaultTitle, err.Error())
		}
		// Note: we use the cleanup context here because the genCtx has been
		// cancelled.
		updateErr := a.messages.Update(cleanupCtx, *currentAssistant)
		if updateErr != nil {
			return nil, updateErr
		}
		return nil, err
	}

	if currentAssistant != nil && len(currentAssistant.ToolCalls()) > 0 {
		cleanupCtx, cleanupCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		reconcileErr := a.reconcileOrphanedToolCalls(cleanupCtx, currentAssistant, false)
		cleanupCancel()
		if reconcileErr != nil {
			return nil, reconcileErr
		}
	}

	if shouldSummarize {
		a.activeRequests.CompareAndDelete(call.SessionID, ac)
		summarizeCtx := genCtx
		summarizeOpts := call.ProviderOptions
		summarizeAuthRefresh := call.OnAuthRefresh
		if orch != nil {
			summarizeCtx = withSummarizeModel(genCtx, orch.cfg.Planner.Model, orch.cfg.Planner.SystemPromptPrefix)
			summarizeOpts = orch.cfg.Planner.ProviderOptions
			summarizeAuthRefresh = orch.cfg.Planner.OnAuthRefresh
		}
		if summarizeErr := a.Summarize(summarizeCtx, call.SessionID, summarizeOpts, summarizeAuthRefresh); summarizeErr != nil {
			return nil, summarizeErr
		}
		if currentAssistant != nil && len(currentAssistant.ToolCalls()) > 0 {
			qmu := a.sessionMu(call.SessionID)
			qmu.Lock()
			existing, ok := a.messageQueue.Get(call.SessionID)
			if !ok {
				existing = []SessionAgentCall{}
			}
			call.Prompt = fmt.Sprintf("The previous session was interrupted because it got too long, the initial user request was: `%s`", call.Prompt)
			call.KeepTodos = true
			call.steeringCalls = steeringCalls
			existing = append(existing, call)
			a.messageQueue.Set(call.SessionID, existing)
			qmu.Unlock()
		}
	}

	a.activeRequests.CompareAndDelete(call.SessionID, ac)
	cancel()

	// Send notification that agent has finished its turn (skip for
	// nested/non-interactive sessions).
	if !call.NonInteractive && a.notify != nil {
		a.notify.Publish(pubsub.CreatedEvent, notify.Notification{
			SessionID:    call.SessionID,
			SessionTitle: currentSession.Title,
			Type:         notify.TypeAgentFinished,
		})
	}

	// Hand off to the next queued prompt (if any) under dispatchMu so
	// the transition from this finished run to the queued run is atomic
	// against a concurrent Cancel. activeRequests for this session was
	// just deleted above, so without the lock there is a window in
	// which the session looks idle and a cancel becomes a no-op that
	// fails to stop the queued prompt. Holding the lock lets us observe
	// a pending cancel recorded against the session and drop the queue
	// instead of running it, and (for the recursion) hand a fresh
	// accept reservation to the dequeued call so acceptedRuns stays > 0
	// across the recursive Run's own dispatch handoff — keeping the
	// session observable to Cancel for the entire transition and
	// closing the dequeue -> re-register window.
	mu := a.sessionMu(call.SessionID)
	mu.Lock()
	queuedMessages, _ := a.messageQueue.Get(call.SessionID)
	if mark, ok := a.cancelMark.Get(call.SessionID); ok && mark > 0 && len(queuedMessages) > 0 {
		// A cancel was recorded for this session (e.g. it arrived while
		// this run was active and follow-ups had been queued). Drop the
		// queued prompts it covers (accept sequence at or below the
		// mark, or untracked); keep any queued after the cancel (higher
		// sequence) so they still run.
		var kept []SessionAgentCall
		var canceledRunIDDrops []SessionAgentCall
		for _, q := range queuedMessages {
			if q.acceptSeq == 0 || q.acceptSeq <= mark {
				if q.RunID != "" {
					canceledRunIDDrops = append(canceledRunIDDrops, q)
				}
				continue
			}
			kept = append(kept, q)
		}
		queuedMessages = kept
		a.messageQueue.Set(call.SessionID, kept)
		// A dropped prompt carrying a RunID must still publish its
		// terminal cancelled RunComplete so a caller waiting on that
		// RunID does not hang.
		a.publishCanceledQueueDrops(canceledRunIDDrops)
	}
	if len(queuedMessages) == 0 {
		// No queued work. Clear the cancel mark only when no accepted
		// run remains in flight that it might still cover; otherwise a
		// sibling prompt (sequence at or below the mark) waiting to
		// enter Run would lose its cancellation. When accepted runs are
		// gone, this also clears a stale mark so it can't catch a
		// future run.
		a.messageQueue.Del(call.SessionID)
		a.acceptedMu.Lock()
		inFlight, _ := a.acceptedRuns.Get(call.SessionID)
		a.acceptedMu.Unlock()
		if inFlight == 0 {
			a.cancelMark.Del(call.SessionID)
		}
		mu.Unlock()
		return result, err
	}
	// There are queued messages, restart the loop. Suppress the outer
	// defer's emit: it would otherwise observe the recursive Run's retErr
	// (named-return clobbering through the return below) against this
	// turn's MessageID/Text and publish a mixed, racing event.
	skipRunComplete = true
	// Decide whether this turn still owes its own terminal RunComplete.
	// Each submitted prompt with a RunID has its own lifecycle, so a turn
	// that is finished and handing off to a *different* queued prompt must
	// publish its own RunComplete here — leaving it to the recursive turn
	// (which carries a different RunID) would hang a caller waiting on
	// this turn's RunID. The exception is the summarize-continuation path,
	// which re-queues this same call (same RunID) to resume after a
	// summary; in that case the eventual terminal turn for this RunID
	// publishes, so publishing now would double-emit.
	outerOwesRunComplete := call.RunID != ""
	if outerOwesRunComplete {
		for _, q := range queuedMessages {
			if q.RunID == call.RunID {
				outerOwesRunComplete = false
				break
			}
		}
	}
	firstQueuedMessage := queuedMessages[0]
	a.messageQueue.Set(call.SessionID, queuedMessages[1:])
	// Reserve a fresh accept for the dequeued prompt before dropping the
	// lock so acceptedRuns > 0 across the handoff into the recursive
	// Run. This closes the window between this dequeue and the recursive
	// Run registering its activeRequests entry: a cancel arriving in
	// that window now records a pending cancel (acceptedRuns > 0) that
	// the recursive Run's accepted path observes as cancel-on-entry.
	firstQueuedMessage.Accepted = a.BeginAccepted(call.SessionID)
	mu.Unlock()
	steeringComplete := notify.RunComplete{SessionID: call.SessionID}
	if currentAssistant != nil {
		steeringComplete.MessageID = currentAssistant.ID
		steeringComplete.Text = currentAssistant.Content().String()
	}
	steeringComplete.Cancelled = ctx.Err() != nil || errors.Is(err, context.Canceled)
	if outerOwesRunComplete || call.RunID == "" {
		a.publishSteeringComplete(ctx, steeringCalls, steeringComplete)
	}
	if outerOwesRunComplete {
		complete := notify.RunComplete{SessionID: call.SessionID, RunID: call.RunID}
		if currentAssistant != nil {
			complete.MessageID = currentAssistant.ID
			complete.Text = currentAssistant.Content().String()
		}
		if ctx.Err() != nil || errors.Is(err, context.Canceled) {
			complete.Cancelled = true
		}
		a.publishRunComplete(ctx, call, complete)
	}
	return a.Run(ctx, firstQueuedMessage)
}

func (a *sessionAgent) Summarize(ctx context.Context, sessionID string, opts fantasy.ProviderOptions, onAuthRefresh func(context.Context, *fantasy.ProviderError) error) error {
	sessMu := a.sessionMu(sessionID)
	sessMu.Lock()
	if a.IsSessionBusy(sessionID) {
		sessMu.Unlock()
		return ErrSessionBusy
	}
	genCtx, cancel := context.WithCancel(ctx)
	ac := &activeCancel{cancel: cancel, done: make(chan struct{})}
	a.activeRequests.Set(sessionID, ac)
	sessMu.Unlock()

	defer close(ac.done)
	defer a.activeRequests.CompareAndDelete(sessionID, ac)
	defer cancel()
	defer func() {
		flushCtx, flushCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer flushCancel()
		if flushErr := a.messages.FlushAll(flushCtx); flushErr != nil {
			slog.Error("Failed to flush pending message updates after summarize", "error", flushErr)
		}
	}()

	summaryModel := a.largeModel.Get()
	systemPromptPrefix := a.systemPromptPrefix.Get()
	_, _, hasSummaryOverride := summarizeModelFromContext(ctx)
	if overrideModel, overridePrefix, ok := summarizeModelFromContext(ctx); ok {
		summaryModel = overrideModel
		systemPromptPrefix = overridePrefix
	}

	currentSession, err := a.sessions.Get(ctx, sessionID)
	if err != nil {
		return fmt.Errorf("failed to get session: %w", err)
	}
	msgs, err := a.getSessionMessages(ctx, currentSession)
	if err != nil {
		return err
	}
	if currentSession.SummaryMessageID != "" && len(msgs) <= 1 {
		return ErrNothingToSummarize
	}
	if len(msgs) == 0 {
		return nil
	}

	compacted := currentSession.SummaryMessageID != ""
	aiMsgs, _ := a.prepareSessionPrompt(msgs, summaryModel.CatwalkCfg.SupportsImages, preparePromptOptions{
		hasTodos:  len(currentSession.Todos) > 0,
		compacted: compacted,
	})

	appendTodosToContextSummary(a.dataDir, sessionID, currentSession.Todos)
	summaryMsgs := readSessionContextSummaryMessages(a.dataDir, sessionID, aiMsgs)
	preserveSummaryLead := 0
	if compacted && len(msgs) > 0 && msgs[0].ID == currentSession.SummaryMessageID {
		if fileSummary, readErr := readSessionContextSummary(a.dataDir, sessionID); readErr == nil && fileSummary != "" {
			summaryMsgs = append(msgs[0].ToAIMessage(), summaryMsgs...)
			preserveSummaryLead = 1
		}
	}
	summaryMsgs = sanitizeMessagesForModel(summaryMsgs, collectHistoryAssistantModels(msgs), summaryModel)
	summaryPromptText := buildSummaryPromptWithOptions(currentSession.Todos, compacted)
	summaryMsgs = fitSummaryTranscript(summaryMsgs, summaryTranscriptBudget(summaryModel, systemPromptPrefix, summaryPromptText), preserveSummaryLead)

	agent := fantasy.NewAgent(
		summaryModel.Model,
		fantasy.WithSystemPrompt(string(summaryPrompt)),
		fantasy.WithUserAgent(userAgent),
	)
	summaryMessage, err := a.messages.Create(ctx, sessionID, message.CreateMessageParams{
		Role:             message.Assistant,
		Model:            summaryModel.ModelCfg.Model,
		Provider:         summaryModel.ModelCfg.Provider,
		IsSummaryMessage: true,
	})
	if err != nil {
		return err
	}

	streamSummarize := func(promptText string) (*fantasy.AgentResult, error) {
		return agent.Stream(genCtx, fantasy.AgentStreamCall{
			Prompt:          promptText,
			Messages:        summaryMsgs,
			Headers:         sessionHeaders(sessionID),
			ProviderOptions: opts,
			OnAuthRefresh:   onAuthRefresh,
			ModelProvider: func() fantasy.LanguageModel {
				if hasSummaryOverride {
					return summaryModel.Model
				}
				return a.largeModel.Get().Model
			},
			PrepareStep: func(callContext context.Context, options fantasy.PrepareStepFunctionOptions) (_ context.Context, prepared fantasy.PrepareStepResult, err error) {
				prepared.Messages = options.Messages
				if systemPromptPrefix != "" {
					prepared.Messages = append([]fantasy.Message{fantasy.NewSystemMessage(systemPromptPrefix)}, prepared.Messages...)
				}
				return callContext, prepared, nil
			},
			OnReasoningDelta: func(id string, text string) error {
				summaryMessage.AppendReasoningContent(text)
				return a.messages.Update(genCtx, summaryMessage)
			},
			OnReasoningEnd: func(id string, reasoning fantasy.ReasoningContent) error {
				// Handle anthropic signature.
				if anthropicData, ok := reasoning.ProviderMetadata["anthropic"]; ok {
					if signature, ok := anthropicData.(*anthropic.ReasoningOptionMetadata); ok && signature.Signature != "" {
						summaryMessage.AppendReasoningSignature(signature.Signature)
					}
				}
				summaryMessage.FinishThinking()
				return a.messages.Update(genCtx, summaryMessage)
			},
			OnTextDelta: func(id, text string) error {
				summaryMessage.AppendContent(text)
				return a.messages.Update(genCtx, summaryMessage)
			},
		})
	}

	resp, err := streamSummarize(summaryPromptText)
	if err == nil && strings.TrimSpace(summaryMessage.Content().Text) == "" {
		slog.Warn("Summarization produced empty summary text, retrying with explicit nudge", "session_id", sessionID)
		summaryMessage.ResetStreamedContent()
		if updateErr := a.messages.Update(genCtx, summaryMessage); updateErr != nil {
			slog.Warn("Failed to reset summary message before retry", "error", updateErr, "session_id", sessionID)
		}
		resp, err = streamSummarize(emptySummaryNudgePrompt)
	}
	if err != nil {
		isCancelErr := errors.Is(err, context.Canceled)
		if isCancelErr {
			// User cancelled summarize we need to remove the summary message.
			deleteErr := a.messages.Delete(ctx, summaryMessage.ID)
			return deleteErr
		}
		// Mark the summary message as finished with an error so the UI
		// stops spinning.
		summaryMessage.FinishThinking()
		summaryMessage.AddFinish(message.FinishReasonError, "Summarization Error", err.Error())
		if updateErr := a.messages.Update(ctx, summaryMessage); updateErr != nil {
			return updateErr
		}
		return err
	}

	if strings.TrimSpace(summaryMessage.Content().Text) == "" {
		emptyErr := errors.New("model returned an empty summary")
		summaryMessage.FinishThinking()
		summaryMessage.AddFinish(message.FinishReasonError, "Summarization Error", "Model returned an empty summary")
		if updateErr := a.messages.Update(ctx, summaryMessage); updateErr != nil {
			return updateErr
		}
		return emptyErr
	}

	summaryMessage.AddFinish(message.FinishReasonEndTurn, "", "")
	err = a.messages.Update(genCtx, summaryMessage)
	if err != nil {
		return err
	}

	var openrouterCost *float64
	for _, step := range resp.Steps {
		stepCost := a.openrouterCost(step.ProviderMetadata)
		if stepCost != nil {
			newCost := *stepCost
			if openrouterCost != nil {
				newCost += *openrouterCost
			}
			openrouterCost = &newCost
		}
		extractHyperCredits(step.ProviderMetadata)
	}

	a.updateSessionUsage(summaryModel, &currentSession, resp.TotalUsage, openrouterCost, false)

	// Just in case, get just the last usage info.
	usage := resp.Response.Usage
	if a.preparedViews != nil {
		a.preparedViews.Del(sessionID)
	}
	if a.contextCalibrations != nil {
		a.contextCalibrations.Del(sessionID)
	}
	summaryTokens := approxTokenCount(summaryMessage.Content().Text)
	if summaryTokens == 0 {
		summaryTokens = summaryCompletionTokens(usage, summaryMessage)
	}
	basePromptTokens := a.estimateBaseContextTokens()
	currentSession.SummaryMessageID = summaryMessage.ID
	currentSession.PromptTokens = basePromptTokens
	currentSession.CompletionTokens = summaryTokens
	currentSession.ContextTokens = basePromptTokens + summaryTokens
	currentSession.EstimatedUsage = true
	_, err = a.sessions.Save(genCtx, currentSession)
	if err != nil {
		return err
	}
	if a.dataDir != "" {
		deleteSessionContextSummary(a.dataDir, sessionID)
	}

	sessMu.Lock()
	a.activeRequests.CompareAndDelete(sessionID, ac)
	cancel()

	queuedMessages, ok := a.messageQueue.Get(sessionID)
	if !ok || len(queuedMessages) == 0 {
		sessMu.Unlock()
		return nil
	}
	firstQueuedMessage := queuedMessages[0]
	if len(queuedMessages) == 1 {
		a.messageQueue.Del(sessionID)
	} else {
		a.messageQueue.Set(sessionID, queuedMessages[1:])
	}
	firstQueuedMessage.Accepted = a.BeginAccepted(sessionID)
	sessMu.Unlock()
	_, qErr := a.Run(ctx, firstQueuedMessage)
	return qErr
}

func (a *sessionAgent) getCacheControlOptions() fantasy.ProviderOptions {
	if t, _ := strconv.ParseBool(os.Getenv("PRIME_DISABLE_ANTHROPIC_CACHE")); t {
		return fantasy.ProviderOptions{}
	}
	return fantasy.ProviderOptions{
		anthropic.Name: &anthropic.ProviderCacheControlOptions{
			CacheControl: anthropic.CacheControl{Type: "ephemeral"},
		},
		bedrock.Name: &anthropic.ProviderCacheControlOptions{
			CacheControl: anthropic.CacheControl{Type: "ephemeral"},
		},
		vercel.Name: &anthropic.ProviderCacheControlOptions{
			CacheControl: anthropic.CacheControl{Type: "ephemeral"},
		},
	}
}

// sessionHeaders returns the HTTP headers we use for cache affinity on
// every LLM request for a given session.
//
// We use the session hash is used instead of the raw UUID so the header
// value is deterministic and opaque.
func sessionHeaders(sessionID string) map[string]string {
	hash := session.HashID(sessionID)
	return map[string]string{
		"x-session-id":       hash,
		"x-session-affinity": hash,
	}
}

func (a *sessionAgent) createUserMessage(ctx context.Context, call SessionAgentCall) (message.Message, error) {
	parts := []message.ContentPart{message.TextContent{Text: call.Prompt, Hidden: call.HiddenUserMessage}}
	var attachmentParts []message.ContentPart
	for _, attachment := range call.Attachments {
		attachmentParts = append(attachmentParts, message.BinaryContent{Path: attachment.FilePath, MIMEType: attachment.MimeType, Data: attachment.Content})
	}
	parts = append(parts, attachmentParts...)
	msg, err := a.messages.Create(ctx, call.SessionID, message.CreateMessageParams{
		Role:  message.User,
		Parts: parts,
	})
	if err != nil {
		return message.Message{}, fmt.Errorf("failed to create user message: %w", err)
	}
	return msg, nil
}

type preparePromptOptions struct {
	hasTodos  bool
	compacted bool
}

func (a *sessionAgent) preparePrompt(msgs []message.Message, supportsImages bool, attachments ...message.Attachment) ([]fantasy.Message, []fantasy.FilePart) {
	return a.prepareSessionPrompt(msgs, supportsImages, preparePromptOptions{}, attachments...)
}

func (a *sessionAgent) prepareSessionPrompt(msgs []message.Message, supportsImages bool, opts preparePromptOptions, attachments ...message.Attachment) ([]fantasy.Message, []fantasy.FilePart) {
	var history []fantasy.Message
	if !a.isSubAgent && !opts.hasTodos && a.agent.ID != config.AgentDesigner {
		history = append(history, fantasy.NewUserMessage(
			fmt.Sprintf(
				"<system_reminder>%s</system_reminder>",
				`Your todo list is currently empty. DO NOT mention this to the user because they are already aware. If you are working on tasks that would benefit from a todo list please use the todos tool to create one. If not, please feel free to ignore. Again do not mention this message to the user.`,
			),
		))
	}
	if !a.isSubAgent && opts.compacted {
		history = append(history, fantasy.NewUserMessage(
			fmt.Sprintf(
				"<system_reminder>%s</system_reminder>",
				`This session is being continued from a previous conversation that ran out of context. The conversation history before this point was compacted into the summary below. All system prompt instructions, workspace rules, and tool protocols remain in full effect. Continue the conversation from where it left off without asking the user any further questions. Resume directly — do not acknowledge the summary, do not recap what was happening, and do not preface with "I'll continue" or similar. Continue working seamlessly without mentioning this reminder to the user.`,
			),
		))
	}
	// Collect all tool call IDs present in assistant messages, then index
	// every tool result by its call ID. Tool results are re-emitted right
	// after the assistant message that requested them instead of at their
	// stored position: messages can be written to a session concurrently
	// (e.g. resuming while a tool is still running), which interleaves
	// user messages between a tool call and its result. LLM APIs require
	// every tool call to be followed by its results before any other
	// message, and strict-adjacency providers (e.g. Kimi, DeepSeek) reject
	// the request otherwise, permanently locking the session.
	knownToolCallIDs := make(map[string]struct{})
	for _, m := range msgs {
		if m.Role != message.Assistant {
			continue
		}
		for _, tc := range m.ToolCalls() {
			knownToolCallIDs[tc.ID] = struct{}{}
		}
	}
	toolResultsByCall := make(map[string][]fantasy.MessagePart)
	for _, m := range msgs {
		if m.Role != message.Tool {
			continue
		}
		for _, aiMsg := range m.ToAIMessage() {
			for _, part := range aiMsg.Content {
				tr, ok := fantasy.AsMessagePart[fantasy.ToolResultPart](part)
				if !ok {
					// Tool-role ToAIMessage only emits ToolResultParts today;
					// log so unexpected parts do not vanish silently.
					slog.Warn(
						"Dropping unexpected non-tool-result part from tool message",
						"part_type", fmt.Sprintf("%T", part),
					)
					continue
				}
				if _, known := knownToolCallIDs[tr.ToolCallID]; !known {
					slog.Warn(
						"Dropping orphaned tool result with no matching tool call",
						"tool_call_id", tr.ToolCallID,
					)
					continue
				}
				toolResultsByCall[tr.ToolCallID] = append(toolResultsByCall[tr.ToolCallID], part)
			}
		}
	}

	var extraImages map[string][]fantasy.FilePart
	if supportsImages {
		extraImages = extraToolImages(msgs)
	}
	for _, m := range msgs {
		if len(m.Parts) == 0 {
			continue
		}
		// Assistant message without content or tool calls (cancelled before it returned anything).
		if m.Role == message.Assistant && len(m.ToolCalls()) == 0 && m.Content().Text == "" && m.ReasoningContent().String() == "" {
			continue
		}
		// Tool results are emitted right after their assistant message.
		if m.Role == message.Tool {
			continue
		}
		aiMsgs := filterAIMessageParts(m.ToAIMessage(), supportsImages)
		history = append(history, aiMsgs...)

		if m.Role == message.Assistant && len(m.ToolCalls()) > 0 {
			history = append(history, toolResultsForCalls(m, toolResultsByCall))
			if imagesMessage, ok := extraImagesMessage(m.ToolCalls(), extraImages); ok {
				history = append(history, imagesMessage)
			}
		}
	}

	var files []fantasy.FilePart
	for _, attachment := range attachments {
		if attachment.IsText() || !attachment.SupportsFilePart() {
			continue
		}
		if attachment.IsPDF() && !supportsImages {
			continue
		}
		files = append(files, fantasy.FilePart{
			Filename:  attachment.FileName,
			Data:      attachment.Content,
			MediaType: attachment.EffectiveMIME(),
		})
	}

	return history, files
}

func filterAIMessageParts(msgs []fantasy.Message, supportsImages bool) []fantasy.Message {
	if supportsImages {
		return msgs
	}
	filtered := make([]fantasy.Message, len(msgs))
	for i, msg := range msgs {
		msgCopy := msg
		kept := make([]fantasy.MessagePart, 0, len(msg.Content))
		for _, part := range msg.Content {
			if fp, ok := fantasy.AsMessagePart[fantasy.FilePart](part); ok && message.IsPDFMIME(fp.MediaType) {
				continue
			}
			kept = append(kept, part)
		}
		msgCopy.Content = kept
		filtered[i] = msgCopy
	}
	return filtered
}

func sanitizeAttachmentFileName(name, fallbackExt string) string {
	base := filepath.Base(strings.TrimSpace(name))
	if base == "" || base == "." || base == string(filepath.Separator) {
		base = "document"
	}
	cleaned := strings.Map(func(r rune) rune {
		if r < 32 || r == 127 || strings.ContainsRune(`<>:"/\|?*`, r) {
			return '_'
		}
		return r
	}, base)
	cleaned = strings.Trim(strings.TrimSpace(cleaned), ".")
	if cleaned == "" {
		cleaned = "document"
	}
	if fallbackExt != "" && !strings.EqualFold(filepath.Ext(cleaned), fallbackExt) {
		cleaned += fallbackExt
	}
	if len([]rune(cleaned)) > 160 {
		ext := filepath.Ext(cleaned)
		stem := strings.TrimSuffix(cleaned, ext)
		runes := []rune(stem)
		maxStem := max(160-len([]rune(ext)), 1)
		if len(runes) > maxStem {
			runes = runes[:maxStem]
		}
		cleaned = string(runes) + ext
	}
	return cleaned
}

func writeUniqueAttachmentFile(dir, fileName string, data []byte) (string, error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	ext := filepath.Ext(fileName)
	stem := strings.TrimSuffix(fileName, ext)
	for index := range 10000 {
		candidateName := fileName
		if index > 0 {
			candidateName = fmt.Sprintf("%s_%d%s", stem, index, ext)
		}
		targetPath := filepath.Join(dir, candidateName)
		file, err := os.OpenFile(targetPath, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
		if errors.Is(err, os.ErrExist) {
			continue
		}
		if err != nil {
			return "", err
		}
		_, writeErr := file.Write(data)
		closeErr := file.Close()
		if writeErr != nil {
			_ = os.Remove(targetPath)
			return "", writeErr
		}
		if closeErr != nil {
			_ = os.Remove(targetPath)
			return "", closeErr
		}
		return targetPath, nil
	}
	return "", fmt.Errorf("could not allocate unique filename for %s", fileName)
}

func (a *sessionAgent) materializeSessionAttachments(sessionID string, attachments []message.Attachment) []message.Attachment {
	if len(attachments) == 0 {
		return attachments
	}
	out := make([]message.Attachment, len(attachments))
	copy(out, attachments)
	baseRoot := filepath.Join(os.TempDir(), "prime-session-attachments")
	if a.dataDir != "" {
		baseRoot = filepath.Join(a.dataDir, "session-attachments")
	}
	safeSession := sanitizeSessionIDForFile(sessionID)
	if safeSession == "" {
		safeSession = "default"
	}
	sessionDir := filepath.Join(baseRoot, safeSession)
	for i := range out {
		att := &out[i]
		att.MimeType = message.NormalizeAttachmentMIME(att.MimeType, att.FileName, att.FilePath, att.Content)
		if att.IsImage() || len(att.Content) == 0 {
			continue
		}
		fallbackExt := ""
		if att.IsDocument() {
			fallbackExt = att.DocumentExtension()
		}
		baseName := att.DisplayName()
		if strings.TrimSpace(att.FileName) == "" && fallbackExt != "" && strings.EqualFold(filepath.Ext(baseName), ".bin") {
			baseName = strings.TrimSuffix(baseName, filepath.Ext(baseName))
		}
		safeName := sanitizeAttachmentFileName(baseName, fallbackExt)
		if att.FileName == "" {
			att.FileName = safeName
		}
		if writtenPath, err := writeUniqueAttachmentFile(sessionDir, safeName, att.Content); err == nil {
			att.FilePath = writtenPath
		} else {
			slog.Warn("Failed to materialize session attachment to disk", "file_name", safeName, "error", err)
		}
	}
	return out
}

const maxContextSummaryBytes = 256 << 10

func sanitizeSessionIDForFile(sessionID string) string {
	return strings.Map(func(r rune) rune {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '-' || r == '_' {
			return r
		}
		return '_'
	}, sessionID)
}

func contextSummaryFilePath(dataDir, sessionID string) string {
	safeID := sanitizeSessionIDForFile(sessionID)
	return filepath.Join(dataDir, "summaries", safeID+".md")
}

func appendStepToContextSummary(dataDir, sessionID string, msgs []fantasy.Message) error {
	if dataDir == "" || len(msgs) == 0 {
		return nil
	}
	summaryDir := filepath.Join(dataDir, "summaries")
	if err := os.MkdirAll(summaryDir, 0o755); err != nil {
		return err
	}
	filePath := contextSummaryFilePath(dataDir, sessionID)

	existing, err := os.ReadFile(filePath)
	if err != nil && !os.IsNotExist(err) {
		return err
	}

	var sb strings.Builder
	if len(existing) == 0 {
		sb.WriteString("# Conversation Context Summary\n\n")
		sb.WriteString("## Key Conversation Points\n\n")
	}

	for _, m := range msgs {
		roleLabel := string(m.Role)
		for _, part := range m.Content {
			if p, ok := fantasy.AsMessagePart[fantasy.TextPart](part); ok && p.Text != "" {
				sb.WriteString(fmt.Sprintf("- **%s**: %s\n\n", roleLabel, truncateString(p.Text, maxContextSummaryBytes/4)))
				continue
			}
			if p, ok := fantasy.AsMessagePart[fantasy.ToolCallPart](part); ok {
				sb.WriteString(fmt.Sprintf("- **%s (tool call)**: %s\n  Input: %s\n\n", roleLabel, p.ToolName, truncateString(p.Input, maxContextSummaryBytes/8)))
				continue
			}
			if p, ok := fantasy.AsMessagePart[fantasy.ToolResultPart](part); ok {
				outputText := fmt.Sprintf("%v", p.Output)
				if textOut, ok2 := fantasy.AsToolResultOutputType[fantasy.ToolResultOutputContentText](p.Output); ok2 {
					outputText = textOut.Text
				}
				sb.WriteString(fmt.Sprintf("- **%s (tool result)**: %s\n  Output: %s\n\n", roleLabel, p.ToolCallID, truncateString(outputText, maxContextSummaryBytes/8)))
			}
		}
	}

	data := append(existing, []byte(sb.String())...)
	if len(data) > maxContextSummaryBytes {
		data = data[len(data)-maxContextSummaryBytes:]
	}

	return os.WriteFile(filePath, data, 0o644)
}

func truncateString(s string, maxBytes int) string {
	if len(s) <= maxBytes {
		return s
	}
	return s[:maxBytes] + "...(truncated)"
}

func readSessionContextSummary(dataDir, sessionID string) (string, error) {
	if dataDir == "" {
		return "", fmt.Errorf("dataDir is empty")
	}
	filePath := contextSummaryFilePath(dataDir, sessionID)
	data, err := os.ReadFile(filePath)
	if err != nil {
		return "", err
	}
	return string(data), nil
}

func readSessionContextSummaryMessages(dataDir, sessionID string, fallback []fantasy.Message) []fantasy.Message {
	summary, err := readSessionContextSummary(dataDir, sessionID)
	if err != nil || summary == "" {
		return fallback
	}
	return []fantasy.Message{
		fantasy.NewUserMessage(summary),
	}
}

func deleteSessionContextSummary(dataDir, sessionID string) {
	if dataDir == "" {
		return
	}
	filePath := contextSummaryFilePath(dataDir, sessionID)
	os.Remove(filePath)
}

func appendTodosToContextSummary(dataDir, sessionID string, todos []session.Todo) {
	if dataDir == "" || len(todos) == 0 {
		return
	}
	summaryDir := filepath.Join(dataDir, "summaries")
	if err := os.MkdirAll(summaryDir, 0o755); err != nil {
		slog.Warn("Failed to create summaries dir for todos", "error", err)
		return
	}
	filePath := contextSummaryFilePath(dataDir, sessionID)

	var sb strings.Builder
	sb.WriteString("\n## Current Todo List at Context Compaction\n\n")
	for _, t := range todos {
		fmt.Fprintf(&sb, "- [%s] %s\n", t.Status, t.Content)
	}
	sb.WriteString("\nRecreate this todo list with the `todos` tool in the new context and continue from these statuses.\n")

	f, err := os.OpenFile(filePath, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		slog.Warn("Failed to append todos to context summary", "error", err)
		return
	}
	defer f.Close()
	if _, err := f.WriteString(sb.String()); err != nil {
		slog.Warn("Failed to append todos to context summary", "error", err)
	}
}

// toolResultsForCalls builds the tool message that must immediately follow
// an assistant message with tool calls. LLM APIs require every tool call to
// be followed by its results before any other message; strict-adjacency
// providers reject the request otherwise. Results are taken from
// toolResultsByCall and consumed, so a result stored in a message that also
// holds results for calls of other assistant messages is emitted exactly
// once, next to the assistant that requested it. Tool calls without any
// stored result (e.g. an interrupted session) receive a synthetic error
// response so the conversation keeps working.
func toolResultsForCalls(m message.Message, toolResultsByCall map[string][]fantasy.MessagePart) fantasy.Message {
	content := make([]fantasy.MessagePart, 0, len(m.ToolCalls()))
	for _, tc := range m.ToolCalls() {
		parts := toolResultsByCall[tc.ID]
		delete(toolResultsByCall, tc.ID)
		if len(parts) > 0 {
			content = append(content, parts...)
			continue
		}
		slog.Warn(
			"Injecting synthetic tool result for orphaned tool call",
			"tool_call_id", tc.ID,
			"tool_name", tc.Name,
		)
		content = append(content, fantasy.ToolResultPart{
			ToolCallID: tc.ID,
			Output: fantasy.ToolResultOutputContentError{
				Error: errors.New("tool call was interrupted and did not produce a result, you may retry this call if the result is still needed"),
			},
		})
	}
	return fantasy.Message{
		Role:    fantasy.MessageRoleTool,
		Content: content,
	}
}

func (a *sessionAgent) getSessionMessages(ctx context.Context, session session.Session) ([]message.Message, error) {
	// Read only the tail a compacted session actually sends. The full
	// transcript can be tens of megabytes on the single shared connection.
	msgs, err := a.messages.ListFromSummary(ctx, session.ID, session.SummaryMessageID)
	if err != nil {
		return nil, fmt.Errorf("failed to list messages: %w", err)
	}

	if session.SummaryMessageID != "" {
		summaryMsgIndex := -1
		for i, msg := range msgs {
			if msg.ID == session.SummaryMessageID {
				summaryMsgIndex = i
				break
			}
		}
		if summaryMsgIndex != -1 {
			msgs = msgs[summaryMsgIndex:]
			msgs[0].Role = message.User
		}
	}
	filtered := make([]message.Message, 0, len(msgs))
	for _, msg := range msgs {
		if msg.IsSummaryMessage && msg.ID != session.SummaryMessageID {
			continue
		}
		filtered = append(filtered, msg)
	}
	return filtered, nil
}

// hasUserTextMessage reports whether any user message in msgs contains
// text content (as opposed to only shell commands or other non-text parts).
func hasUserTextMessage(msgs []message.Message) bool {
	for _, msg := range msgs {
		if msg.Role != message.User {
			continue
		}
		for _, part := range msg.Parts {
			if tc, ok := part.(message.TextContent); ok && tc.Text != "" {
				return true
			}
		}
	}
	return false
}

// GenerateTitle generates a session title based on the initial prompt.
func (a *sessionAgent) GenerateTitle(ctx context.Context, sessionID string, userPrompt string) {
	userPrompt, _, _ = strings.Cut(userPrompt, "<working-context>")
	if strings.TrimSpace(userPrompt) == "" {
		return
	}

	fallbackTitle := promptSessionTitle(userPrompt)
	fallbackCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	initialSession, err := a.sessions.Get(fallbackCtx, sessionID)
	if err != nil {
		slog.Error("Failed to read session before generating title", "error", err)
		return
	}
	if !IsDefaultSessionTitle(initialSession.Title) {
		return
	}
	if err := a.sessions.Rename(fallbackCtx, sessionID, fallbackTitle); err != nil {
		slog.Error("Failed to save fallback session title", "error", err)
		return
	}

	largeModel := a.largeModel.Get()
	systemPromptPrefix := a.systemPromptPrefix.Get()

	newAgent := func(m fantasy.LanguageModel, p []byte, tok int64) fantasy.Agent {
		return fantasy.NewAgent(
			m,
			fantasy.WithSystemPrompt(string(p)+"\n /no_think"),
			fantasy.WithMaxOutputTokens(tok),
			fantasy.WithUserAgent(userAgent),
		)
	}

	streamCall := fantasy.AgentStreamCall{
		Prompt:  fmt.Sprintf("Generate a concise title for the following session:\n\n<session>\n%s\n</session>\n <think>\n\n</think>", userPrompt),
		Headers: sessionHeaders(sessionID),
		PrepareStep: func(callCtx context.Context, opts fantasy.PrepareStepFunctionOptions) (_ context.Context, prepared fantasy.PrepareStepResult, err error) {
			prepared.Messages = opts.Messages
			if systemPromptPrefix != "" {
				prepared.Messages = append([]fantasy.Message{
					fantasy.NewSystemMessage(systemPromptPrefix),
				}, prepared.Messages...)
			}
			return callCtx, prepared, nil
		},
	}

	type modelAttempt struct {
		name  string
		model Model
	}
	attempts := []modelAttempt{
		{"large", largeModel},
	}

	var resp *fantasy.AgentResult
	var model Model
	var success bool
	for _, attempt := range attempts {
		tok := int64(96)
		if attempt.model.CatwalkCfg.CanReason {
			tok = attempt.model.CatwalkCfg.DefaultMaxTokens
		}
		agent := newAgent(attempt.model.Model, titlePrompt, tok)
		resp, err = agent.Stream(ctx, streamCall)
		if err == nil && resp.Response.FinishReason != fantasy.FinishReasonLength {
			model = attempt.model
			slog.Debug("Generated title with " + attempt.name + " model")
			success = true
			break
		}
		if err != nil {
			if !titleFallbackWorthwhile(err) {
				// The failure belongs to the provider or the account, not to
				// this model. The other model shares the key and the rate
				// limit, so stop instead of spending four more requests
				// (fantasy already retried this one three times) and another
				// half-minute of waiting to fail identically.
				slog.Error("Error generating title with "+attempt.name+" model; not trying the next model", "err", err)
				break
			}
			slog.Error("Error generating title with "+attempt.name+" model; trying next", "err", err)
		} else {
			slog.Error("Title generation hit token limit with " + attempt.name + " model; trying next")
		}
	}
	if !success {
		return
	}

	title := parseGeneratedTitle(resp.Response.Content.Text())
	if title == "" {
		title = fallbackTitle
	}

	// Calculate usage and cost.
	var openrouterCost *float64
	for _, step := range resp.Steps {
		stepCost := a.openrouterCost(step.ProviderMetadata)
		if stepCost != nil {
			newCost := *stepCost
			if openrouterCost != nil {
				newCost += *openrouterCost
			}
			openrouterCost = &newCost
		}
		extractHyperCredits(step.ProviderMetadata)
	}

	modelConfig := model.CatwalkCfg
	cost := modelConfig.CostPer1MInCached/1e6*float64(resp.TotalUsage.CacheCreationTokens) +
		modelConfig.CostPer1MOutCached/1e6*float64(resp.TotalUsage.CacheReadTokens) +
		modelConfig.CostPer1MIn/1e6*float64(resp.TotalUsage.InputTokens) +
		modelConfig.CostPer1MOut/1e6*float64(resp.TotalUsage.OutputTokens)

	// Use override cost if available (e.g., from OpenRouter).
	if openrouterCost != nil {
		cost = *openrouterCost
	}

	// Skip cost accumulation
	if model.FlatRate {
		cost = 0
	}

	currentSession, getErr := a.sessions.Get(ctx, sessionID)
	if getErr != nil {
		slog.Error("Failed to read session before saving title", "error", getErr)
		return
	}
	if currentSession.Title != fallbackTitle {
		title = currentSession.Title
	}
	if saveErr := a.sessions.UpdateTitleAndUsage(ctx, sessionID, title, 0, 0, cost); saveErr != nil {
		slog.Error("Failed to save session title and usage", "error", saveErr)
		return
	}
}

func parseGeneratedTitle(raw string) string {
	cleaned := thinkTagRegex.ReplaceAllString(raw, "")
	cleaned = orphanThinkTagRegex.ReplaceAllString(cleaned, "")
	cleaned = strings.TrimSpace(cleaned)
	if cleaned == "" {
		return ""
	}
	var payload struct {
		Title string `json:"title"`
	}
	if err := json.Unmarshal([]byte(cleaned), &payload); err == nil && strings.TrimSpace(payload.Title) != "" {
		return strings.TrimSpace(strings.ReplaceAll(payload.Title, "\n", " "))
	}
	if start := strings.IndexByte(cleaned, '{'); start >= 0 {
		if end := strings.LastIndexByte(cleaned, '}'); end > start {
			if err := json.Unmarshal([]byte(cleaned[start:end+1]), &payload); err == nil && strings.TrimSpace(payload.Title) != "" {
				return strings.TrimSpace(strings.ReplaceAll(payload.Title, "\n", " "))
			}
		}
	}
	return strings.TrimSpace(strings.ReplaceAll(cleaned, "\n", " "))
}

// titleFallbackWorthwhile reports whether a title-generation failure on one
// model is worth retrying on another.
//
// The fallback exists for model-specific problems: a model that is missing,
// not served here, or too slow to finish a 40-token answer. Failures that
// belong to the provider or the account are identical for every model behind
// the same key, so a second attempt only repeats them — and each attempt is
// already four requests, because fantasy retries transient errors three times
// with a 5s/10s/20s backoff. Under a rate limit that is eight requests and
// over a minute of waiting spent producing no title.
func titleFallbackWorthwhile(err error) bool {
	if err == nil {
		return true
	}

	var providerErr *fantasy.ProviderError
	if !errors.As(err, &providerErr) {
		// Not a provider error at all: a transport failure or a canceled
		// context. A different model gets a fresh connection, which is
		// exactly what the fallback is for.
		return true
	}

	// An oversized prompt fails the same way on every model.
	if providerErr.IsContextTooLarge() {
		return false
	}

	switch providerErr.StatusCode {
	case http.StatusUnauthorized, // bad or expired key
		http.StatusForbidden, // key valid, model not entitled
		http.StatusPaymentRequired,
		http.StatusTooManyRequests: // the rate limit is per key, not per model
		return false
	}

	return true
}

func (a *sessionAgent) openrouterCost(metadata fantasy.ProviderMetadata) *float64 {
	openrouterMetadata, ok := metadata[openrouter.Name]
	if !ok {
		return nil
	}

	opts, ok := openrouterMetadata.(*openrouter.ProviderMetadata)
	if !ok {
		return nil
	}
	return &opts.Usage.Cost
}

// extractHyperCredits reads usage.remaining.hypercredits from OpenAI
// provider metadata and stores it for the next FetchCredits call.
func extractHyperCredits(metadata fantasy.ProviderMetadata) {
	openaiMeta, ok := metadata[openai.Name]
	if !ok {
		return
	}
	pm, ok := openaiMeta.(*openai.ProviderMetadata)
	if !ok {
		return
	}
	var remaining struct {
		Hypercredits float64 `json:"hypercredits"`
	}
	if pm.ExtraField("remaining", &remaining) && remaining.Hypercredits > 0 {
		hyper.SetBalance(int(math.Round(remaining.Hypercredits)))
	}
}

// extractPrismModel returns the ID and name of the model that actually
// served the turn, as reported by the Hyper Prism model router headers,
// or empty strings when the turn was not routed through a Prism model.
func extractPrismModel(metadata fantasy.ProviderMetadata) (modelID, modelName string) {
	openaiMeta, ok := metadata[openai.Name]
	if !ok {
		return "", ""
	}
	pm, ok := openaiMeta.(*openai.ProviderMetadata)
	if !ok {
		return "", ""
	}
	_ = pm.ExtraField(hyper.PrismModelIDField, &modelID)
	_ = pm.ExtraField(hyper.PrismModelNameField, &modelName)
	return modelID, modelName
}

// extractPrismSavings returns the hypercredit and dollar savings from
// routing the turn through the Hyper Prism model router, as reported by
// its savings trailers, or nil when not reported or malformed.
func extractPrismSavings(metadata fantasy.ProviderMetadata) (hypercredits, dollars *float64) {
	openaiMeta, ok := metadata[openai.Name]
	if !ok {
		return nil, nil
	}
	pm, ok := openaiMeta.(*openai.ProviderMetadata)
	if !ok {
		return nil, nil
	}
	return extraFieldFloat(pm, hyper.PrismHypercreditSavingsField), extraFieldFloat(pm, hyper.PrismDollarSavingsField)
}

func extraFieldFloat(pm *openai.ProviderMetadata, key string) *float64 {
	var value string
	if !pm.ExtraField(key, &value) {
		return nil
	}
	parsed, err := strconv.ParseFloat(value, 64)
	if err != nil {
		slog.Warn("Could not parse Prism savings", "key", key, "value", value, "error", err)
		return nil
	}
	return &parsed
}

func (a *sessionAgent) updateSessionUsage(model Model, session *session.Session, usage fantasy.Usage, overrideCost *float64, estimated bool) {
	if !usageIsZero(usage) {
		session.EstimatedUsage = estimated
	}

	modelConfig := model.CatwalkCfg
	cost := modelConfig.CostPer1MInCached/1e6*float64(usage.CacheCreationTokens) +
		modelConfig.CostPer1MOutCached/1e6*float64(usage.CacheReadTokens) +
		modelConfig.CostPer1MIn/1e6*float64(usage.InputTokens) +
		modelConfig.CostPer1MOut/1e6*float64(usage.OutputTokens)

	if !estimated {
		a.eventTokensUsed(session.ID, model, usage, cost)
	}

	if estimated {
		cost = 0
	} else {
		// Use override cost if available (e.g., from OpenRouter).
		if overrideCost != nil {
			cost = *overrideCost
		}

		// Skip cost accumulation
		if model.FlatRate {
			cost = 0
		}
	}

	session.Cost += cost
	updateSessionTokenCounters(session, usage)
}

func updateSessionTokenCounters(session *session.Session, usage fantasy.Usage) {
	if usage.OutputTokens != 0 {
		session.CompletionTokens = usage.OutputTokens
	}
	if promptTokens := promptTokensFromUsage(usage); promptTokens != 0 {
		session.PromptTokens = promptTokens
	}
}

func summaryCompletionTokens(usage fantasy.Usage, summaryMessage message.Message) int64 {
	if usage.OutputTokens != 0 {
		return usage.OutputTokens
	}
	return approxTokenCount(summaryMessage.Content().Text) + approxTokenCount(summaryMessage.ReasoningContent().String())
}

func (a *sessionAgent) Cancel(sessionID string) {
	// Serialize against the dispatch handoff in Run so the accepted ->
	// (cancel-on-entry | queued | active) transition is atomic against
	// this cancel. Every cancel observes at least one of: an active
	// request, an accepted run (recorded as a pending cancel), or a
	// queue entry it then clears. If none of those hold, an idle Escape
	// is a true no-op and must not poison the next prompt.
	mu := a.sessionMu(sessionID)
	mu.Lock()
	defer mu.Unlock()

	// Cancel regular requests. Don't use Take() here - we need the entry to
	// remain in activeRequests so IsBusy() returns true until the goroutine
	// fully completes (including error handling that may access the DB).
	// The defer in processRequest will clean up the entry.
	//
	// Summarize registers under the same sessionID key (see Summarize), so
	// this also stops an in-flight compaction.
	if ac, ok := a.activeRequests.Get(sessionID); ok && ac != nil {
		slog.Debug("Request cancellation initiated", "session_id", sessionID)
		ac.cancel()
	}

	// Record a pending cancel only when a dispatched-but-not-yet-active
	// run exists. This catches runs still in the goroutine scheduler or
	// about to enter Run's busy-queue branch, while leaving an idle
	// session untouched. Active and accepted are not mutually exclusive:
	// when a run is active and a follow-up has been accepted, both the
	// cancel above and this pending record fire.
	//
	// Raise the session's cancel mark to the latest accept sequence
	// assigned so far. Every prompt currently accepted-but-not-yet-
	// active has a sequence at or below that value, so one cancel covers
	// all of them; a prompt accepted after this cancel gets a strictly
	// higher sequence and is never poisoned. Using max keeps repeated
	// cancels idempotent while the same prompts are in flight and lets a
	// later cancel extend coverage to prompts accepted since.
	a.acceptedMu.Lock()
	count, ok := a.acceptedRuns.Get(sessionID)
	mark := a.acceptSeqGen
	var handles []*AcceptedRun
	if a.acceptedHandles != nil {
		existingHandles, _ := a.acceptedHandles.Get(sessionID)
		handles = append([]*AcceptedRun(nil), existingHandles...)
		for _, item := range handles {
			item.canceled = true
		}
	}
	a.acceptedMu.Unlock()
	for _, item := range handles {
		item.cancelContext()
	}
	if ok && count > 0 {
		slog.Debug("Recording cancel mark for accepted runs", "session_id", sessionID, "count", count, "mark", mark)
		existing, _ := a.cancelMark.Get(sessionID)
		a.cancelMark.Set(sessionID, max(existing, mark))
	}

	a.clearQueueAndNotify(sessionID)
}

func (a *sessionAgent) ClearQueue(sessionID string) {
	mu := a.sessionMu(sessionID)
	mu.Lock()
	queued, _ := a.messageQueue.Get(sessionID)
	var internalCalls, userCalls []SessionAgentCall
	for _, call := range queued {
		if call.HiddenUserMessage {
			internalCalls = append(internalCalls, call)
		} else {
			userCalls = append(userCalls, call)
		}
	}
	if len(internalCalls) == 0 {
		a.messageQueue.Del(sessionID)
	} else {
		a.messageQueue.Set(sessionID, internalCalls)
	}
	mu.Unlock()
	a.publishCanceledQueueDrops(userCalls)
}

func (a *sessionAgent) CancelAll() {
	sessionIDs := make(map[string]struct{})
	for sid := range a.activeRequests.Seq2() {
		sessionIDs[sid] = struct{}{}
	}
	a.acceptedMu.Lock()
	for sid, count := range a.acceptedRuns.Seq2() {
		if count > 0 {
			sessionIDs[sid] = struct{}{}
		}
	}
	a.acceptedMu.Unlock()
	for sid := range a.messageQueue.Seq2() {
		sessionIDs[sid] = struct{}{}
	}
	if len(sessionIDs) == 0 {
		return
	}
	for sid := range sessionIDs {
		a.Cancel(sid)
	}

	timeout := time.After(5 * time.Second)
	for a.IsBusy() {
		select {
		case <-timeout:
			return
		default:
			time.Sleep(200 * time.Millisecond)
		}
	}
}

func (a *sessionAgent) IsBusy() bool {
	var busy bool
	for ac := range a.activeRequests.Seq() {
		if ac != nil {
			busy = true
			break
		}
	}
	return busy
}

func (a *sessionAgent) IsSessionBusy(sessionID string) bool {
	_, busy := a.activeRequests.Get(sessionID)
	return busy
}

func (a *sessionAgent) QueuedPrompts(sessionID string) int {
	l, _ := a.messageQueue.Get(sessionID)
	count := 0
	for _, call := range l {
		if !call.HiddenUserMessage {
			count++
		}
	}
	return count
}

func (a *sessionAgent) QueuedPromptsList(sessionID string) []string {
	l, ok := a.messageQueue.Get(sessionID)
	if !ok {
		return nil
	}
	prompts := make([]string, 0, len(l))
	for _, call := range l {
		if !call.HiddenUserMessage {
			prompts = append(prompts, call.Prompt)
		}
	}
	return prompts
}

func (a *sessionAgent) SetModels(large Model, small Model) {
	a.largeModel.Set(large)
	a.smallModel.Set(small)
}

func (a *sessionAgent) SetTools(tools []fantasy.AgentTool) {
	a.tools.Set(snapshotTools(tools, a.agent))
}

func (a *sessionAgent) SetSystemPrompt(systemPrompt string) {
	a.systemPrompt.Set(systemPrompt)
}

func (a *sessionAgent) Model() Model {
	return a.largeModel.Get()
}

// convertToToolResult converts a fantasy tool result to a message tool result.
func (a *sessionAgent) convertToToolResult(result fantasy.ToolResultContent) message.ToolResult {
	baseResult := message.ToolResult{
		Outcome:       result.Outcome,
		Documentation: result.Documentation,
		ToolCallID:    result.ToolCallID,
		Name:          result.ToolName,
		Metadata:      result.ClientMetadata,
	}

	switch result.Result.GetType() {
	case fantasy.ToolResultContentTypeText:
		if r, ok := fantasy.AsToolResultOutputType[fantasy.ToolResultOutputContentText](result.Result); ok {
			baseResult.Content = r.Text
		}
	case fantasy.ToolResultContentTypeError:
		if r, ok := fantasy.AsToolResultOutputType[fantasy.ToolResultOutputContentError](result.Result); ok {
			baseResult.Content = r.Error.Error()
			baseResult.IsError = true
		}
	case fantasy.ToolResultContentTypeMedia:
		if r, ok := fantasy.AsToolResultOutputType[fantasy.ToolResultOutputContentMedia](result.Result); ok {
			if !stringext.IsValidBase64(r.Data) {
				slog.Warn(
					"Tool returned media with invalid base64 data, discarding image",
					"tool", result.ToolName,
					"tool_call_id", result.ToolCallID,
				)
				baseResult.Content = "Tool returned image data with invalid encoding"
				baseResult.IsError = true
			} else {
				content := r.Text
				if content == "" {
					content = fmt.Sprintf("Loaded %s content", r.MediaType)
				}
				baseResult.Content = content
				baseResult.Data = r.Data
				baseResult.MIMEType = r.MediaType
				for _, image := range result.ClientImages {
					encoded := base64.StdEncoding.EncodeToString(image.Data)
					if !stringext.IsValidBase64(encoded) {
						continue
					}
					baseResult.Images = append(baseResult.Images, message.ToolResultImage{
						Data:     encoded,
						MIMEType: image.MediaType,
						Path:     image.Path,
					})
				}
				// A single-image response keeps Data as the only slot, so the
				// gallery would show the same picture twice otherwise.
				if len(baseResult.Images) == 1 {
					baseResult.Images = nil
				}
			}
		}
	}

	return baseResult
}

// workaroundProviderMediaLimitations converts media content in tool results to
// user messages for providers that don't natively support images in tool results.
//
// Problem: OpenAI, Google, OpenRouter, and other OpenAI-compatible providers
// don't support sending images/media in tool result messages - they only accept
// text in tool results. However, they DO support images in user messages.
//
// If we send media in tool results to these providers, the API returns an error.
//
// Solution: For these providers, we:
//  1. Replace the media in the tool result with a text placeholder
//  2. Inject a user message immediately after with the image as a file attachment
//  3. This maintains the tool execution flow while working around API limitations
//
// Anthropic and Bedrock support images natively in tool results, so we skip
// this workaround for them.
//
// Example transformation:
//
//	BEFORE: [tool result: image data]
//	AFTER:  [tool result: "Image loaded - see attached"], [user: image attachment]
func (a *sessionAgent) workaroundProviderMediaLimitations(messages []fantasy.Message, largeModel Model) []fantasy.Message {
	providerSupportsMedia := largeModel.ModelCfg.Provider == string(catwalk.InferenceProviderAnthropic) ||
		largeModel.ModelCfg.Provider == string(catwalk.InferenceProviderBedrock) ||
		largeModel.ModelCfg.Provider == string(catwalk.InferenceProviderBedrockEurope)

	if providerSupportsMedia {
		return messages
	}

	supportsImages := largeModel.CatwalkCfg.SupportsImages

	convertedMessages := make([]fantasy.Message, 0, len(messages))

	for _, msg := range messages {
		if msg.Role != fantasy.MessageRoleTool {
			convertedMessages = append(convertedMessages, msg)
			continue
		}

		textParts := make([]fantasy.MessagePart, 0, len(msg.Content))
		var mediaFiles []fantasy.FilePart

		for _, part := range msg.Content {
			toolResult, ok := fantasy.AsMessagePart[fantasy.ToolResultPart](part)
			if !ok {
				textParts = append(textParts, part)
				continue
			}

			if media, ok := fantasy.AsToolResultOutputType[fantasy.ToolResultOutputContentMedia](toolResult.Output); ok {
				if !supportsImages {
					// Model cannot process images. Replace with a text
					// placeholder and skip creating a synthetic user
					// message with FilePart, which would brick the
					// session on text-only models.
					textParts = append(textParts, fantasy.ToolResultPart{
						ToolCallID: toolResult.ToolCallID,
						Output: fantasy.ToolResultOutputContentText{
							Text: "[Image/media content not supported by this model]",
						},
						ProviderOptions: toolResult.ProviderOptions,
					})
					continue
				}

				decoded, err := base64.StdEncoding.DecodeString(media.Data)
				if err != nil {
					slog.Warn("Failed to decode media data", "error", err)
					textParts = append(textParts, part)
					continue
				}

				mediaFiles = append(mediaFiles, fantasy.FilePart{
					Data:      decoded,
					MediaType: media.MediaType,
					Filename:  fmt.Sprintf("tool-result-%s", toolResult.ToolCallID),
				})

				textParts = append(textParts, fantasy.ToolResultPart{
					ToolCallID: toolResult.ToolCallID,
					Output: fantasy.ToolResultOutputContentText{
						Text: "[Image/media content loaded - see attached file]",
					},
					ProviderOptions: toolResult.ProviderOptions,
				})
			} else {
				textParts = append(textParts, part)
			}
		}

		convertedMessages = append(convertedMessages, fantasy.Message{
			Role:    fantasy.MessageRoleTool,
			Content: textParts,
		})

		if len(mediaFiles) > 0 {
			convertedMessages = append(convertedMessages, fantasy.NewUserMessage(
				"Here is the media content from the tool result:",
				mediaFiles...,
			))
		}
	}

	return convertedMessages
}

// buildSummaryPrompt constructs the prompt text for session summarization.
func buildSummaryPrompt(todos []session.Todo) string {
	return buildSummaryPromptWithOptions(todos, false)
}

func buildSummaryPromptWithOptions(todos []session.Todo, compacted bool) string {
	var sb strings.Builder
	if compacted {
		sb.WriteString("The first message above is an existing summary checkpoint of earlier conversation history, followed by newer messages. Update and consolidate that checkpoint to incorporate the newer conversation turns. DO NOT execute any Next Steps, DO NOT continue the task, and DO NOT call tools. Return ONLY the updated Markdown summary text.")
	} else {
		sb.WriteString("Provide a detailed summary of our conversation above. DO NOT execute any Next Steps, DO NOT continue the task, and DO NOT call tools. Return ONLY the Markdown summary text.")
	}
	if len(todos) > 0 {
		sb.WriteString("\n\n## Current Todo List\n\n")
		for _, t := range todos {
			fmt.Fprintf(&sb, "- [%s] %s\n", t.Status, t.Content)
		}
		sb.WriteString("\nInclude these tasks and their statuses in your summary. ")
		sb.WriteString("Instruct the resuming assistant to use the `todos` tool to continue tracking progress on these tasks.")
	}
	return sb.String()
}

func assistantHasNoOutput(msg message.Message) bool {
	if len(msg.ToolCalls()) > 0 {
		return false
	}
	if len(msg.BinaryContent()) > 0 || len(msg.ImageURLContent()) > 0 {
		return false
	}
	for _, part := range msg.Parts {
		if tc, ok := part.(message.TextContent); ok && strings.TrimSpace(tc.Text) != "" {
			return false
		}
	}
	return true
}

func stepHasNoOutput(content fantasy.ResponseContent) bool {
	for _, c := range content {
		switch c.GetType() {
		case fantasy.ContentTypeText:
			if tc, ok := fantasy.AsContentType[fantasy.TextContent](c); ok && strings.TrimSpace(tc.Text) != "" {
				return false
			}
		case fantasy.ContentTypeToolCall, fantasy.ContentTypeToolResult, fantasy.ContentTypeFile, fantasy.ContentTypeSource:
			return false
		}
	}
	return true
}

func isEmptyTurnFinishReason(reason fantasy.FinishReason) bool {
	switch reason {
	case fantasy.FinishReasonStop, fantasy.FinishReasonUnknown, fantasy.FinishReasonOther, "":
		return true
	default:
		return false
	}
}

func providerRetryLogFields(err *fantasy.ProviderError, delay time.Duration) []any {
	fields := []any{
		"retry_delay", delay.String(),
	}
	if err == nil {
		return fields
	}
	fields = append(fields, "status_code", err.StatusCode)
	if err.Title != "" {
		fields = append(fields, "title", err.Title)
	}
	if err.Message != "" {
		fields = append(fields, "message", err.Message)
	}
	return fields
}

// sanitizeToolInput validates tool call JSON from the provider.
// Malformed input is replaced with an empty object to prevent
// stuck conversations from truncated or malformed model output.
// The second return value indicates whether sanitization occurred.
func sanitizeToolInput(toolName, toolCallID, input string) (string, bool) {
	if !json.Valid([]byte(input)) {
		slog.Warn(
			"Malformed tool call JSON from provider, replacing with empty object",
			"tool", toolName,
			"id", toolCallID,
			"input_len", len(input),
		)
		return "{}", true
	}
	return input, false
}

func hasVisibleAssistantContent(parts []message.ContentPart) bool {
	for _, part := range parts {
		if _, isMeta := part.(message.OrchestratorStepMeta); isMeta {
			continue
		}
		return true
	}
	return false
}
