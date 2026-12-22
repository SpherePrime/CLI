package backend

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/SpherePrime/CLI/internal/agent"
	"github.com/SpherePrime/CLI/internal/agent/notify"
	"github.com/SpherePrime/CLI/internal/config"
	"github.com/SpherePrime/CLI/internal/message"
	"github.com/SpherePrime/CLI/internal/proto"
	"github.com/SpherePrime/CLI/internal/pubsub"
	"github.com/SpherePrime/CLI/internal/shell"
)

// maxResolvedAttachmentBytes matches the attachment size limit of the
// desktop host: a single disk-backed attachment resolves to at most
// 20 MiB.
const maxResolvedAttachmentBytes = 20 << 20

// resolveAttachments loads disk-backed attachment references in place.
// An attachment with content but no file path passes through unchanged;
// an attachment with a file path and no content is read from the
// backend's trusted AttachmentRoot only. References outside the root,
// symlink escapes, missing files and oversized files are rejected.
// With no trusted root configured every file reference is rejected, so
// the ordinary HTTP API can never read arbitrary files this way.
func (b *Backend) resolveAttachments(attachments []proto.Attachment) ([]proto.Attachment, error) {
	resolved := make([]proto.Attachment, len(attachments))
	copy(resolved, attachments)
	if len(resolved) == 0 {
		return resolved, nil
	}
	for i := range resolved {
		attachment := &resolved[i]
		if len(attachment.Content) > 0 || attachment.FilePath == "" {
			if len(attachment.Content) > 0 {
				attachment.MimeType = message.NormalizeAttachmentMIME(attachment.MimeType, attachment.FileName, attachment.FilePath, attachment.Content)
			}
			continue
		}
		path, err := b.trustedAttachmentPath(attachment.FilePath)
		if err != nil {
			return nil, err
		}
		info, err := os.Stat(path)
		if err != nil {
			return nil, fmt.Errorf("attachment file is unavailable: %w", err)
		}
		if !info.Mode().IsRegular() {
			return nil, fmt.Errorf("attachment file is not a regular file")
		}
		if info.Size() > maxResolvedAttachmentBytes {
			return nil, fmt.Errorf("attachment file exceeds %d bytes", maxResolvedAttachmentBytes)
		}
		file, err := os.Open(path)
		if err != nil {
			return nil, fmt.Errorf("attachment file is unavailable: %w", err)
		}
		content, err := io.ReadAll(io.LimitReader(file, maxResolvedAttachmentBytes+1))
		file.Close()
		if err != nil {
			return nil, fmt.Errorf("attachment file could not be read: %w", err)
		}
		if len(content) > maxResolvedAttachmentBytes {
			return nil, fmt.Errorf("attachment file exceeds %d bytes", maxResolvedAttachmentBytes)
		}
		attachment.Content = content
		if attachment.FileName == "" {
			attachment.FileName = filepath.Base(path)
		}
		attachment.MimeType = message.NormalizeAttachmentMIME(attachment.MimeType, attachment.FileName, attachment.FilePath, content)
	}
	return resolved, nil
}

// trustedAttachmentPath verifies that path stays inside the trusted
// attachment root after resolving symlinks, and returns the resolved
// absolute path.
func (b *Backend) trustedAttachmentPath(path string) (string, error) {
	if b.AttachmentRoot == "" {
		return "", errors.New("attachment file references are not accepted")
	}
	root, err := filepath.EvalSymlinks(b.AttachmentRoot)
	if err != nil {
		return "", fmt.Errorf("attachment storage is unavailable: %w", err)
	}
	absolute, err := filepath.Abs(path)
	if err != nil {
		return "", fmt.Errorf("invalid attachment file reference: %w", err)
	}
	resolved, err := filepath.EvalSymlinks(absolute)
	if err != nil {
		return "", fmt.Errorf("attachment file is unavailable: %w", err)
	}
	relative, err := filepath.Rel(root, resolved)
	if err != nil || relative == ".." || strings.HasPrefix(relative, ".."+string(filepath.Separator)) {
		return "", errors.New("attachment file reference leaves the trusted storage")
	}
	return resolved, nil
}

// SendMessage validates and accepts a prompt for the workspace's agent,
// then dispatches the run on a goroutine bound to the workspace context
// and returns immediately. It does not wait for the LLM turn to
// complete: the run's lifetime is owned by the workspace, not by the
// caller. Errors from the dispatched run reach observers through the
// agent event channels (a notify.TypeAgentError notification), not
// through this return value.
//
// The agent is initialized lazily: when the workspace has no
// coordinator yet (workspaces are created without one so opening a
// project stays cheap), SendMessage initializes it once on the
// workspace context before dispatching.
//
// SendMessage returns synchronously when the request cannot be accepted:
// ErrWorkspaceNotFound if the workspace is missing, the lazy
// initialization error when the coordinator cannot be created, the
// structural validation errors from agent.ValidateCall (ErrEmptyPrompt,
// ErrSessionMissing) when the prompt or session is missing, and
// ErrWorkspaceClosing if the workspace is being torn down.
func (b *Backend) SendMessage(workspaceID string, msg proto.AgentMessage) error {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return err
	}

	ws.agentInitMu.Lock()
	if ws.Kind != "designer" && ws.mainAgent == config.AgentDesigner {
		ws.agentInitMu.Unlock()
		return fmt.Errorf("%w: designer agent is only available in designer workspaces", ErrAgentNotAllowedForWorkspace)
	}
	if ws.Kind == "designer" && ws.mainAgent == "" {
		ws.mainAgent = config.AgentDesigner
	}
	ws.agentInitMu.Unlock()

	coord := ws.Coordinator()
	if coord == nil {
		if err := b.ensureAgent(ws); err != nil {
			return err
		}
		coord = ws.Coordinator()
		if coord == nil {
			return ErrAgentNotInitialized
		}
	}

	attachments, err := b.resolveAttachments(msg.Attachments)
	if err != nil {
		return err
	}
	if err := agent.ValidateCall(agent.SessionAgentCall{
		SessionID:   msg.SessionID,
		Prompt:      msg.Prompt,
		Attachments: proto.AttachmentsToMessage(attachments),
	}); err != nil {
		return err
	}

	if msg.ReasoningMode != "" {
		normalized, err := config.NormalizeModelReasoningMode(coord.Model().CatwalkCfg, msg.ReasoningMode)
		if err != nil {
			return err
		}
		if msg.ReasoningMode != config.ReasoningModeDefault {
			msg.ReasoningMode = normalized
		}
	}

	ws.runMu.Lock()
	if ws.closing {
		ws.runMu.Unlock()
		return ErrWorkspaceClosing
	}
	if msg.RunID != "" {
		if ws.runStore != nil {
			accepted, err := ws.runStore.Accept(ws.ctx, msg)
			if err != nil || !accepted {
				ws.runMu.Unlock()
				return err
			}
		}
		fingerprint := requestFingerprint(msg)
		if previous, ok := ws.runs[msg.RunID]; ok {
			ws.runMu.Unlock()
			if previous.fingerprint != fingerprint {
				return ErrRunConflict
			}
			return nil
		}
		if ws.runs == nil {
			ws.runs = make(map[string]registeredRun)
		}
		ws.runs[msg.RunID] = registeredRun{fingerprint: fingerprint, record: proto.RunRecord{RunID: msg.RunID, SessionID: msg.SessionID, Status: "running", AcceptedAt: time.Now().UTC()}}
	}
	accept := coord.BeginAccepted(msg.SessionID)
	watchCompletions := msg.RunID != "" && ws.RunCompletions() != nil
	if watchCompletions {
		ws.runWG.Add(2)
	} else {
		ws.runWG.Add(1)
	}
	ws.runMu.Unlock()

	var agentDone chan struct{}
	if watchCompletions {
		agentDone = make(chan struct{})
		watchCtx, stop := context.WithCancel(ws.ctx)
		completions := ws.RunCompletions().Subscribe(watchCtx)
		go func() {
			defer ws.runWG.Done()
			defer stop()
			for {
				select {
				case event, ok := <-completions:
					if !ok {
						return
					}
					if event.Payload.RunID == msg.RunID {
						ws.finishRun(event.Payload)
						return
					}
				case <-agentDone:
					for {
						select {
						case event, ok := <-completions:
							if !ok {
								return
							}
							if event.Payload.RunID == msg.RunID {
								ws.finishRun(event.Payload)
								return
							}
						default:
							return
						}
					}
				}
			}
		}()
	}

	msg.Attachments = attachments
	go func() {
		defer ws.runWG.Done()
		ctx := agent.WithRunCompleteMarker(ws.ctx)
		b.runAgent(ctx, ws, coord, msg, accept)
		if agentDone != nil && !agent.RunQueued(ctx) {
			close(agentDone)
		}
	}()
	return nil
}

// ensureAgent initializes the workspace's coder agent on the workspace
// context when no coordinator exists yet. It serializes concurrent
// callers so the initialization runs once; a later caller that finds a
// coordinator already present returns without repeating the work.
// Workspaces without a backing configuration (test stubs) keep the
// ErrAgentNotInitialized contract.
func (b *Backend) ensureAgent(ws *Workspace) error {
	ws.agentInitMu.Lock()
	defer ws.agentInitMu.Unlock()
	ws.runMu.Lock()
	closing := ws.closing
	ws.runMu.Unlock()
	if closing {
		return ErrWorkspaceClosing
	}
	if ws.Kind != "designer" && ws.mainAgent == config.AgentDesigner {
		return fmt.Errorf("%w: designer agent is only available in designer workspaces", ErrAgentNotAllowedForWorkspace)
	}
	if ws.Kind == "designer" && ws.mainAgent == "" {
		ws.mainAgent = config.AgentDesigner
	}
	if ws.Coordinator() != nil {
		return nil
	}
	if ws.Cfg == nil {
		return ErrAgentNotInitialized
	}
	return initializeAgent(ws.ctx, ws, true)
}

func initializeAgent(ctx context.Context, ws *Workspace, interactive bool) error {
	return ws.InitCoderAgentWithMain(ctx, interactive, ws.mainAgent)
}

// runAgent executes an accepted agent run for the workspace. It owns the
// accept reservation (releasing it on return) and the runWG ticket added
// by SendMessage. The run is bound to the workspace context so its
// lifetime is independent of any client's HTTP request.
//
// On a non-cancel error it surfaces the failure to observers via a
// notify.TypeAgentError notification (lossy, best-effort). That alone is
// not a reliable terminal signal: the agent-event fan-in uses lossy
// subscribers, so a `prime run` caller blocking on its RunID could hang
// if the event is dropped. To guarantee termination, when msg.RunID is
// non-empty and the coordinator did not already publish the run's
// authoritative terminal RunComplete (e.g. the error was returned before
// sessionAgent.Run executed, such as a readyWg or UpdateModels failure),
// runAgent emits an errored RunComplete on the must-deliver
// runCompletions broker so the waiter observes a deterministic terminal
// event. context.Canceled is expected (sessionAgent.Run already
// publishes the cancelled terminal marker) and produces no error
// terminal event.
//
// When msg.RunID is non-empty it is attached to the context via
// agent.WithRunID so the coordinator can stamp the terminal
// notify.RunComplete event with that correlator. A run-complete marker
// is also attached so the coordinator can report whether it published
// the terminal event, letting runAgent avoid a duplicate fallback.
func (b *Backend) runAgent(ctx context.Context, ws *Workspace, coord agent.Coordinator, msg proto.AgentMessage, accept *agent.AcceptedRun) {
	defer accept.Close()

	ctx = agent.WithReasoningMode(ctx, msg.ReasoningMode)
	if msg.GameDev != nil {
		ctx = agent.WithGameDev(ctx, *msg.GameDev)
	}
	if msg.StrictVerify != nil {
		ctx = agent.WithStrictVerify(ctx, *msg.StrictVerify)
	}
	if msg.HiddenUserMessage {
		ctx = message.WithHiddenUserMessage(ctx)
	}
	if msg.RunID != "" {
		ctx = agent.WithRunID(ctx, msg.RunID)
	}

	_, err := coord.RunAccepted(ctx, accept, msg.SessionID, msg.Prompt, proto.AttachmentsToMessage(msg.Attachments)...)
	if errors.Is(err, context.Canceled) && msg.RunID != "" && !agent.RunCompletePublished(ctx) {
		ws.finishRun(notify.RunComplete{SessionID: msg.SessionID, RunID: msg.RunID, Cancelled: true})
	}
	if err == nil || errors.Is(err, context.Canceled) {
		return
	}

	ws.AgentNotifications().Publish(pubsub.CreatedEvent, notify.Notification{
		SessionID: msg.SessionID,
		RunID:     msg.RunID,
		Type:      notify.TypeAgentError,
		Message:   err.Error(),
	})

	// Reliable terminal fallback. Only needed when a RunID waiter
	// exists and the coordinator has not already emitted the run's
	// terminal RunComplete; otherwise this would be a duplicate.
	if msg.RunID == "" || agent.RunCompletePublished(ctx) {
		return
	}
	if rc := ws.RunCompletions(); rc != nil {
		rc.PublishMustDeliver(ctx, pubsub.UpdatedEvent, notify.RunComplete{
			SessionID: msg.SessionID,
			RunID:     msg.RunID,
			Error:     err.Error(),
		})
	}
}

// GetAgentInfo returns the agent's model and busy status.
func (b *Backend) GetAgentInfo(workspaceID string) (proto.AgentInfo, error) {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return proto.AgentInfo{}, err
	}

	var agentInfo proto.AgentInfo
	if coord := ws.Coordinator(); coord != nil {
		m := coord.Model()
		agentInfo = proto.AgentInfo{
			Model:    m.CatwalkCfg,
			ModelCfg: m.ModelCfg,
			IsBusy:   coord.IsBusy(),
			IsReady:  true,
		}
	}
	return agentInfo, nil
}

// InitAgent initializes the coder agent for the workspace.
func (b *Backend) InitAgent(ctx context.Context, workspaceID string, interactive bool) error {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return err
	}

	ws.agentInitMu.Lock()
	defer ws.agentInitMu.Unlock()
	ws.runMu.Lock()
	closing := ws.closing
	ws.runMu.Unlock()
	if closing {
		return ErrWorkspaceClosing
	}
	if ws.Kind != "designer" && ws.mainAgent == config.AgentDesigner {
		return fmt.Errorf("%w: designer agent is only available in designer workspaces", ErrAgentNotAllowedForWorkspace)
	}
	if ws.Kind == "designer" && ws.mainAgent == "" {
		ws.mainAgent = config.AgentDesigner
	}
	if ws.Coordinator() != nil {
		return ws.UpdateAgentModel(ctx)
	}
	lifecycle := ws.ctx
	if lifecycle == nil {
		lifecycle = context.Background()
	}
	return initializeAgent(lifecycle, ws, interactive)
}

// UpdateAgent reloads the agent model configuration.
func (b *Backend) UpdateAgent(ctx context.Context, workspaceID string) error {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return err
	}

	return ws.UpdateAgentModel(ctx)
}

func validateWorkspaceAgent(ws *Workspace, agentID string) error {
	if agentID == config.AgentDesigner && ws.Kind != "designer" {
		return fmt.Errorf("%w: designer agent is only available in designer workspaces", ErrAgentNotAllowedForWorkspace)
	}
	if ws.Kind == "designer" && agentID != config.AgentDesigner {
		return fmt.Errorf("%w: designer workspace only supports designer agent", ErrAgentNotAllowedForWorkspace)
	}
	return nil
}

// SetMainAgent switches the workspace's active agent (coder or plan). It
// is rejected while the agent is running so a switch can never strand a
// run's queued prompts on the previous agent — the same protection the
// TUI gives itself with its busy check before toggling input mode.
func (b *Backend) SetMainAgent(workspaceID, agentID string) error {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return err
	}

	ws.agentInitMu.Lock()
	defer ws.agentInitMu.Unlock()
	if err := validateWorkspaceAgent(ws, agentID); err != nil {
		return err
	}
	coord := ws.Coordinator()
	if coord == nil {
		if ws.Cfg == nil {
			return ErrAgentNotInitialized
		}
		if agentID != config.AgentGeneral && agentID != config.AgentPlan && agentID != config.AgentTask && agentID != config.AgentDesigner {
			return fmt.Errorf("main agent not found: %s", agentID)
		}
		if _, ok := ws.Cfg.Config().Agents[agentID]; !ok {
			return fmt.Errorf("main agent not configured: %s", agentID)
		}
		ws.mainAgent = agentID
		return nil
	}

	if coord.IsBusy() {
		return ErrAgentBusy
	}

	if err := coord.SetMainAgent(agentID); err != nil {
		return err
	}
	ws.mainAgent = agentID
	return nil
}

// CancelSession cancels an ongoing agent operation for the given
// session.
func (b *Backend) CancelSession(workspaceID, sessionID string) error {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return err
	}

	if coord := ws.Coordinator(); coord != nil {
		coord.Cancel(sessionID)
	}
	return nil
}

// SummarizeSession triggers a session summarization.
func (b *Backend) SummarizeSession(ctx context.Context, workspaceID, sessionID string) error {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return err
	}

	if err := b.ensureAgent(ws); err != nil {
		return err
	}

	coord := ws.Coordinator()
	if coord == nil {
		return ErrAgentNotInitialized
	}
	return coord.Summarize(ctx, sessionID)
}

// QueuedPrompts returns the number of queued prompts for the session.
func (b *Backend) QueuedPrompts(workspaceID, sessionID string) (int, error) {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return 0, err
	}

	coord := ws.Coordinator()
	if coord == nil {
		return 0, nil
	}

	return coord.QueuedPrompts(sessionID), nil
}

// ClearQueue clears the prompt queue for the session.
func (b *Backend) ClearQueue(workspaceID, sessionID string) error {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return err
	}

	if coord := ws.Coordinator(); coord != nil {
		coord.ClearQueue(sessionID)
	}
	return nil
}

// QueuedPromptsList returns the list of queued prompt strings for a
// session.
func (b *Backend) QueuedPromptsList(workspaceID, sessionID string) ([]string, error) {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return nil, err
	}

	coord := ws.Coordinator()
	if coord == nil {
		return nil, nil
	}

	return coord.QueuedPromptsList(sessionID), nil
}

// GetDefaultSmallModel returns the default small model for a provider.
func (b *Backend) GetDefaultSmallModel(workspaceID, providerID string) (config.SelectedModel, error) {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return config.SelectedModel{}, err
	}

	return ws.GetDefaultSmallModel(providerID), nil
}

// RunShellCommand runs a shell command in the workspace directory and
// persists the command + output as a user message in the session.
func (b *Backend) RunShellCommand(ctx context.Context, workspaceID string, req proto.ShellCommandRequest) (proto.ShellCommandResponse, error) {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return proto.ShellCommandResponse{}, err
	}
	if ws.Cfg != nil && ws.Cfg.Config().Options.IsRemoteWorkspace() {
		return proto.ShellCommandResponse{}, errors.New("local shell execution is disabled for SSH workspaces; use the remote project terminal or SSH tools")
	}

	// Oversized output spills into the workspace data directory. Tests
	// build workspaces without a config store; those fall back to the
	// system temp directory.
	var dataDir string
	if ws.Cfg != nil {
		dataDir = ws.Cfg.Config().Options.DataDirectory
	}

	var persist shell.PersistFunc
	if req.SessionID != "" {
		persist = func(cmd, output string, exitCode int) error {
			return shell.PersistOutput(ctx, ws.Messages, req.SessionID, cmd, output, exitCode, dataDir)
		}
	}

	result, err := shell.RunAndPersist(ctx, shell.RunOptions{
		Command:   req.Command,
		Cwd:       ws.Path,
		Env:       append(os.Environ(), ws.Env...),
		TermWidth: req.TermWidth,
	}, persist)
	if err != nil {
		return proto.ShellCommandResponse{}, err
	}

	return proto.ShellCommandResponse{
		Output:   result.Output,
		ExitCode: result.ExitCode,
	}, nil
}
