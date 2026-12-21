package agent

import (
	"context"
	"strings"
	"time"

	"github.com/SpherePrime/CLI/internal/message"
	"github.com/SpherePrime/CLI/internal/session"
	"github.com/SpherePrime/CLI/vendordeps/fantasy"
)

const compactionTimeout = 4 * time.Minute

type pendingSummary struct {
	checkpoint, anchor string
	model              modelIdentity
	cancel             context.CancelFunc
	done               chan struct{}
	result             *fantasy.AgentResult
	text               string
	failures           int
}

func (a *sessionAgent) prepareSummary(ctx context.Context, call SessionAgentCall, current session.Session, model Model, prefix, anchor string, history []fantasy.Message, cycleStart int64) {
	if a.disableAutoSummarize || current.EstimatedUsage || current.PromptTokens <= 0 || ctx.Err() != nil {
		return
	}
	window := int64(model.CatwalkCfg.ContextWindow)
	if window <= 0 {
		return
	}
	threshold := window * int64(a.compactionPercent(model)) / 100
	if cycleStart >= threshold || current.ContextTokens < threshold-min(60000, (threshold-cycleStart)/2) {
		return
	}
	id := current.ID
	failures := 0
	if previous, ok := a.pendingSummaries.Get(id); ok {
		if previous.checkpoint == current.SummaryMessageID && previous.model == modelIdentityOf(model) {
			select {
			case <-previous.done:
				if previous.result != nil || previous.failures >= 2 {
					return
				}
				failures = previous.failures
			default:
				return
			}
		}
		previous.cancel()
	}
	for len(history) > 0 && history[0].Role == fantasy.MessageRoleSystem {
		history = history[1:]
	}
	if len(history) == 0 {
		return
	}
	request := summaryRequest{
		model:      model,
		prefix:     prefix,
		sessionID:  id,
		opts:       call.ProviderOptions,
		refresh:    call.OnAuthRefresh,
		prompt:     buildSummaryPromptWithOptions(current.Todos, current.SummaryMessageID != ""),
		background: true,
	}
	background, cancel := context.WithTimeout(context.Background(), compactionTimeout)
	pending := &pendingSummary{
		checkpoint: current.SummaryMessageID,
		anchor:     anchor,
		model:      modelIdentityOf(model),
		cancel:     cancel,
		done:       make(chan struct{}),
		failures:   failures,
	}
	a.pendingSummaries.Set(id, pending)
	if ctx.Err() != nil {
		a.dropSummary(id)
		return
	}
	go func() {
		defer close(pending.done)
		defer cancel()
		result, text, err := request.generate(background, history, current.SummaryMessageID != "")
		if err != nil {
			pending.failures++
			return
		}
		pending.text = text
		pending.result = &fantasy.AgentResult{TotalUsage: result.TotalUsage}
		for _, step := range result.Steps {
			pending.result.Steps = append(pending.result.Steps, fantasy.StepResult{ProviderMetadata: step.ProviderMetadata})
		}
	}()
	time.AfterFunc(30*time.Minute, func() { a.pendingSummaries.CompareAndDelete(id, pending) })
}

func (a *sessionAgent) dropSummary(id string) {
	if a.pendingSummaries == nil {
		return
	}
	if pending, ok := a.pendingSummaries.Take(id); ok {
		pending.cancel()
	}
}

func (a *sessionAgent) useSummary(ctx context.Context, request summaryRequest, current session.Session, msgs []message.Message) (*fantasy.AgentResult, string) {
	pending, ok := a.pendingSummaries.Take(current.ID)
	if !ok {
		return nil, ""
	}
	defer pending.cancel()
	if current.SummaryMessageID != pending.checkpoint || pending.model != modelIdentityOf(request.model) {
		return nil, ""
	}
	start := -1
	for i, msg := range msgs {
		if msg.ID == pending.anchor {
			start = i
			break
		}
	}
	if start < 0 {
		return nil, ""
	}
	limit := summaryTranscriptBudget(request.model, request.prefix, request.prompt) * 2 / 5
	var lines []string
	for _, msg := range msgs[start:] {
		for _, item := range msg.ToAIMessage() {
			line := flattenTranscriptMessage(item, 0)
			if line == "" {
				continue
			}
			limit -= approxTokenCount(line) + 1
			if limit < 0 {
				return nil, ""
			}
			lines = append(lines, line)
		}
	}
	select {
	case <-ctx.Done():
		return nil, ""
	case <-pending.done:
		if pending.result == nil {
			return nil, ""
		}
		return pending.result, withRecentContext(pending.text, strings.Join(lines, "\n\n"))
	}
}

func withRecentContext(text, recent string) string {
	if recent == "" {
		return text
	}
	return "<conversation-checkpoint>\n<summary>\n" + text + "\n</summary>\n<recent-context>\n" + recent + "\n</recent-context>\n</conversation-checkpoint>"
}
