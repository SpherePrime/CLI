package agent

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"time"

	"github.com/SpherePrime/CLI/vendordeps/google/uuid"
)

var ErrQueuedPromptMissing = errors.New("queued prompt is no longer available")
var ErrQueueControlUnsupported = errors.New("agent does not support queue control")

var workingContextTail = regexp.MustCompile(`(?s)\n\n<working-context>\n(?:Task goal:|Constraints:|Acceptance criteria:|Source:).*\n</working-context>$`)

func splitQueuedPrompt(prompt string) (string, string) {
	if start := workingContextTail.FindStringIndex(prompt); start != nil {
		return prompt[:start[0]], prompt[start[0]:]
	}
	return prompt, ""
}

type QueuedPrompt struct {
	ID          string `json:"id"`
	Prompt      string `json:"prompt"`
	Attachments int    `json:"attachments"`
	Steering    bool   `json:"steering"`
}

type QueueController interface {
	QueueEntries(string) []QueuedPrompt
	EditQueuedPrompt(string, string, string) error
	RunQueuedNow(context.Context, string, string) (<-chan struct{}, error)
}

func (a *sessionAgent) QueueEntries(sessionID string) []QueuedPrompt {
	mu := a.sessionMu(sessionID)
	mu.Lock()
	defer mu.Unlock()
	stored, _ := a.messageQueue.Get(sessionID)
	calls := append([]SessionAgentCall(nil), stored...)
	entries := make([]QueuedPrompt, 0, len(calls))
	for i := range calls {
		if calls[i].HiddenUserMessage {
			continue
		}
		if calls[i].queueID == "" {
			calls[i].queueID = uuid.NewString()
		}
		visible, _ := splitQueuedPrompt(calls[i].Prompt)
		entries = append(entries, QueuedPrompt{ID: calls[i].queueID, Prompt: visible, Attachments: len(calls[i].Attachments), Steering: calls[i].steering})
	}
	if len(calls) > 0 {
		a.messageQueue.Set(sessionID, calls)
	}
	return entries
}

func (a *sessionAgent) EditQueuedPrompt(sessionID, id, prompt string) error {
	visible, _ := splitQueuedPrompt(prompt)
	if strings.TrimSpace(visible) == "" {
		return ErrEmptyPrompt
	}
	mu := a.sessionMu(sessionID)
	mu.Lock()
	defer mu.Unlock()
	calls, _ := a.messageQueue.Get(sessionID)
	for i, call := range calls {
		if id != "" && call.queueID == id && !call.HiddenUserMessage && !call.steering {
			updated := append([]SessionAgentCall(nil), calls...)
			_, contextTail := splitQueuedPrompt(call.Prompt)
			updated[i].Prompt = visible + contextTail
			a.messageQueue.Set(sessionID, updated)
			return nil
		}
	}
	return ErrQueuedPromptMissing
}

func (c *coordinator) EditQueuedPrompt(sessionID, id, prompt string) error {
	control, ok := c.currentAgent().(QueueController)
	if !ok {
		return ErrQueueControlUnsupported
	}
	return control.EditQueuedPrompt(sessionID, id, prompt)
}

func (a *sessionAgent) RunQueuedNow(ctx context.Context, sessionID, id string) (<-chan struct{}, error) {
	mu := a.sessionMu(sessionID)
	mu.Lock()
	calls, _ := a.messageQueue.Get(sessionID)
	index := -1
	for i := range calls {
		if calls[i].queueID == id && id != "" && !calls[i].HiddenUserMessage && !calls[i].steering {
			index = i
			break
		}
	}
	if index < 0 {
		mu.Unlock()
		return nil, ErrQueuedPromptMissing
	}
	selected := calls[index]
	selected.steering = true
	promoted := make([]SessionAgentCall, 0, len(calls))
	promoted = append(promoted, selected)
	promoted = append(promoted, calls[:index]...)
	promoted = append(promoted, calls[index+1:]...)
	a.messageQueue.Set(sessionID, promoted)
	mu.Unlock()
	done := make(chan struct{})
	go func() {
		defer close(done)
		ticker := time.NewTicker(10 * time.Millisecond)
		defer ticker.Stop()
		for {
			if ctx.Err() != nil {
				return
			}
			mu.Lock()
			pending, _ := a.messageQueue.Get(sessionID)
			index := -1
			for i := range pending {
				if pending[i].queueID == id {
					index = i
					break
				}
			}
			if index < 0 {
				mu.Unlock()
				return
			}
			if !a.IsSessionBusy(sessionID) {
				next := pending[index]
				rest := append([]SessionAgentCall{}, pending[:index]...)
				rest = append(rest, pending[index+1:]...)
				a.messageQueue.Set(sessionID, rest)
				next.Accepted = a.BeginAccepted(sessionID)
				mu.Unlock()
				_, _ = a.Run(ctx, next)
				return
			}
			mu.Unlock()
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
			}
		}
	}()
	return done, nil
}

func (c *coordinator) QueueEntries(sessionID string) []QueuedPrompt {
	if control, ok := c.currentAgent().(QueueController); ok {
		return control.QueueEntries(sessionID)
	}
	return []QueuedPrompt{}
}

func (c *coordinator) RunQueuedNow(ctx context.Context, sessionID, id string) (<-chan struct{}, error) {
	control, ok := c.currentAgent().(QueueController)
	if !ok {
		return nil, ErrQueueControlUnsupported
	}
	return control.RunQueuedNow(ctx, sessionID, id)
}
