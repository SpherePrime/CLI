package agent

import (
	"context"

	"github.com/SpherePrime/CLI/internal/message"
	"github.com/SpherePrime/CLI/internal/session"
)

func (a *sessionAgent) compactionDue(model Model, tokens int64) bool {
	if a.disableAutoSummarize {
		return false
	}
	return shouldAutoSummarize(int64(model.CatwalkCfg.ContextWindow), a.compactionPercent(model), tokens)
}

func (a *sessionAgent) compactionPercent(model Model) int {
	percent := model.ModelCfg.AutoSummarizePercent
	if percent <= 0 {
		percent = a.autoSummarizePercent
	}
	return percent
}

func (a *sessionAgent) compactBeforePrompt(model Model, current session.Session, msgs []message.Message, call SessionAgentCall) bool {
	if a.disableAutoSummarize || len(msgs) == 0 || msgs[len(msgs)-1].IsSummaryMessage {
		return false
	}
	tokens := current.ContextTokens
	if tokens <= 0 {
		tokens = current.PromptTokens + current.CompletionTokens
	}
	if tokens <= 0 {
		history, _ := a.prepareSessionPrompt(msgs, model.CatwalkCfg.SupportsImages, preparePromptOptions{hasTodos: true})
		tokens = estimateMessageTokens(history)
		if len(msgs) > 1 {
			tokens += a.estimateBaseContextTokens()
		}
	} else {
		for i := len(msgs) - 1; i >= 0; i-- {
			msg := msgs[i]
			if msg.Role == message.Assistant || msg.IsSummaryMessage {
				break
			}
			tokens += estimateMessageTokens(msg.ToAIMessage())
		}
	}
	tokens += approxTokenCount(message.PromptWithTextAttachments(call.Prompt, call.Attachments))
	for _, att := range call.Attachments {
		if !att.IsText() && att.SupportsFilePart() {
			tokens += estimateMediaTokens(att.EffectiveMIME(), att.FileName, att.Content)
		}
	}
	return a.compactionDue(model, tokens)
}

func (a *sessionAgent) compactRun(ctx context.Context, call SessionAgentCall, model Model, prefix string, orch *orchestratorRuntime) error {
	opts, refresh := call.ProviderOptions, call.OnAuthRefresh
	if orch != nil {
		planner := orch.cfg.Planner
		model, prefix, opts, refresh = planner.Model, planner.SystemPromptPrefix, planner.ProviderOptions, planner.OnAuthRefresh
	}
	return a.compactSession(withSummarizeModel(ctx, model, prefix), call.SessionID, opts, refresh)
}
