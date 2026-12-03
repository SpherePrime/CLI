package agent

import (
	"context"
	"errors"

	"github.com/SpherePrime/CLI/internal/agent/tools/mcp"
	"github.com/SpherePrime/CLI/internal/message"
	"github.com/SpherePrime/CLI/vendordeps/fantasy"
)

const (
	ContextSystemPrompt    = "system_prompt"
	ContextMCPInstructions = "mcp_instructions"
	ContextTools           = "tools"
	ContextMCPTools        = "mcp_tools"
	ContextSummary         = "summary"
	ContextUserMessages    = "user_messages"
	ContextAssistant       = "assistant_messages"
	ContextReasoning       = "reasoning"
	ContextToolCalls       = "tool_calls"
	ContextToolResults     = "tool_results"
	ContextAttachments     = "attachments"
)

var contextCategoryOrder = []string{
	ContextSystemPrompt,
	ContextMCPInstructions,
	ContextTools,
	ContextMCPTools,
	ContextSummary,
	ContextUserMessages,
	ContextAssistant,
	ContextReasoning,
	ContextToolCalls,
	ContextToolResults,
	ContextAttachments,
}

type ContextCategory struct {
	Key    string
	Tokens int64
	Items  int
}

type ContextBreakdown struct {
	Categories           []ContextCategory
	EstimatedTotal       int64
	ReportedTotal        int64
	ContextWindow        int64
	AutoSummarizePercent int
	EstimatedUsage       bool
	Calibrated           bool
}

type ContextReporter interface {
	ContextBreakdown(ctx context.Context, sessionID string) (ContextBreakdown, error)
}

func (c *coordinator) ContextBreakdown(ctx context.Context, sessionID string) (ContextBreakdown, error) {
	reporter, ok := c.currentAgent().(ContextReporter)
	if !ok {
		return ContextBreakdown{}, errors.New("context breakdown is not available")
	}
	breakdown, err := reporter.ContextBreakdown(ctx, sessionID)
	if err != nil {
		return ContextBreakdown{}, err
	}
	if model := c.sessionModel(ctx, sessionID); model != nil {
		breakdown.ContextWindow = model.CatwalkCfg.ContextWindow
		if model.ModelCfg.AutoSummarizePercent > 0 {
			breakdown.AutoSummarizePercent = model.ModelCfg.AutoSummarizePercent
		}
	}
	return breakdown, nil
}

func (a *sessionAgent) ContextBreakdown(ctx context.Context, sessionID string) (ContextBreakdown, error) {
	totals := map[string]*ContextCategory{}
	add := func(key string, tokens int64) {
		if tokens <= 0 {
			return
		}
		category, ok := totals[key]
		if !ok {
			category = &ContextCategory{Key: key}
			totals[key] = category
		}
		category.Tokens += tokens
		category.Items++
	}

	view, hasView := a.preparedContext(sessionID)
	a.addBaseContextCategories(add, !hasView)
	if hasView {
		addPreparedToolDefinitions(view, add)
	}

	currentSession, err := a.sessions.Get(ctx, sessionID)
	if err != nil {
		return ContextBreakdown{}, err
	}
	if hasView {
		addPreparedMessages(view, add)
	} else {
		msgs, err := a.getSessionMessages(ctx, currentSession)
		if err != nil {
			return ContextBreakdown{}, err
		}
		for index, msg := range msgs {
			if index == 0 && currentSession.SummaryMessageID != "" && msg.ID == currentSession.SummaryMessageID {
				add(ContextSummary, approxTokenCount(msg.Content().Text))
				continue
			}
			addMessageParts(msg, add)
		}
	}

	var reportedTotal int64
	if !currentSession.EstimatedUsage && currentSession.PromptTokens > 0 {
		reportedTotal = currentSession.PromptTokens + currentSession.CompletionTokens
	}
	breakdown := ContextBreakdown{
		ReportedTotal:  reportedTotal,
		EstimatedUsage: currentSession.EstimatedUsage,
	}
	largeModel := a.largeModel.Get()
	breakdown.ContextWindow = int64(largeModel.CatwalkCfg.ContextWindow)
	breakdown.AutoSummarizePercent = a.autoSummarizePercent
	if largeModel.ModelCfg.AutoSummarizePercent > 0 {
		breakdown.AutoSummarizePercent = largeModel.ModelCfg.AutoSummarizePercent
	}
	for _, key := range contextCategoryOrder {
		if category, ok := totals[key]; ok {
			breakdown.Categories = append(breakdown.Categories, *category)
			breakdown.EstimatedTotal += category.Tokens
		}
	}
	if ratio, ok := a.contextCalibration(sessionID); ok && hasView {
		breakdown.Categories, breakdown.EstimatedTotal = calibrateContextCategories(breakdown.Categories, ratio)
		breakdown.Calibrated = true
	}
	return breakdown, nil
}

func (a *sessionAgent) addBaseContextCategories(add func(string, int64), includeTools bool) {
	var systemTokens int64
	if a.systemPrompt != nil {
		systemTokens += approxTokenCount(a.systemPrompt.Get())
	}
	if a.systemPromptPrefix != nil {
		systemTokens += approxTokenCount(a.systemPromptPrefix.Get())
	}
	add(ContextSystemPrompt, systemTokens)
	var all []fantasy.AgentTool
	if a.tools != nil {
		all = a.tools.Copy()
	}
	catalog := buildMCPCatalog(all, a.agent, mcp.GetStates())
	if catalog.prompt != "" {
		add(ContextMCPInstructions, approxTokenCount(catalog.prompt))
	}
	if includeTools {
		var view preparedContextView
		for _, tool := range presentMCPTools(smartToolSelection(all, nil)).Visible {
			if definition, _, err := compactToolDefinition(tool); err == nil {
				view.Definitions = append(view.Definitions, definition)
			}
		}
		addPreparedToolDefinitions(view, add)
	}
}

func (a *sessionAgent) estimateBaseContextTokens() int64 {
	var total int64
	a.addBaseContextCategories(func(_ string, tokens int64) {
		total += tokens
	}, true)
	return total
}

func addMessageParts(msg message.Message, add func(string, int64)) {
	textKey := ContextAssistant
	if msg.Role == message.User {
		textKey = ContextUserMessages
	}
	for _, part := range msg.Parts {
		switch p := part.(type) {
		case message.TextContent:
			add(textKey, approxTokenCount(p.Text))
		case message.ReasoningContent:
			add(ContextReasoning, approxTokenCount(p.Thinking))
		case message.ToolCall:
			add(ContextToolCalls, estimateToolCallTokens(p.Name, p.Input))
		case message.ToolResult:
			add(ContextToolResults, approxTokenCount(p.Content))
			if p.Data != "" {
				add(ContextAttachments, estimateBase64MediaTokens(p.MIMEType, "", p.Data))
			}
		case message.BinaryContent:
			add(ContextAttachments, estimateMediaTokens(p.MIMEType, p.Path, p.Data))
		case message.ImageURLContent:
			add(ContextAttachments, approxTokenCount(p.URL))
		}
	}
}
