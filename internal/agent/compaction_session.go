package agent

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/SpherePrime/CLI/internal/message"
	"github.com/SpherePrime/CLI/vendordeps/fantasy"
)

type compactionFailure struct{ cause error }

func (e *compactionFailure) Error() string { return e.cause.Error() }
func (e *compactionFailure) Unwrap() error { return e.cause }

type overflowCompactionKey struct{}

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

	if err := a.compactSession(genCtx, sessionID, opts, onAuthRefresh); err != nil {
		return err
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

func (a *sessionAgent) compactSession(ctx context.Context, sessionID string, opts fantasy.ProviderOptions, onAuthRefresh func(context.Context, *fantasy.ProviderError) error) (err error) {
	ctx, cancel := context.WithTimeout(ctx, compactionTimeout)
	defer cancel()
	defer func() {
		if err != nil && !errors.Is(err, ErrNothingToSummarize) {
			err = &compactionFailure{err}
		}
	}()
	summaryModel, systemPromptPrefix, ok := summarizeModelFromContext(ctx)
	if !ok {
		summaryModel = a.largeModel.Get()
		systemPromptPrefix = a.systemPromptPrefix.Get()
	}
	currentSession, err := a.sessions.Get(ctx, sessionID)
	if err != nil {
		return fmt.Errorf("failed to get session: %w", err)
	}
	msgs, err := a.getSessionMessages(ctx, currentSession)
	if err != nil {
		return err
	}
	if len(msgs) == 1 && msgs[0].IsSummaryMessage {
		return ErrNothingToSummarize
	}
	if len(msgs) == 0 {
		return nil
	}

	compacted := currentSession.SummaryMessageID != "" && msgs[0].ID == currentSession.SummaryMessageID
	history, _ := a.prepareSessionPrompt(msgs, summaryModel.CatwalkCfg.SupportsImages, preparePromptOptions{hasTodos: true})
	history = sanitizeMessagesForModel(history, collectHistoryAssistantModels(msgs), summaryModel)
	if len(history) == 0 {
		return ErrNothingToSummarize
	}
	prompt := buildSummaryPromptWithOptions(currentSession.Todos, compacted)
	summaryMessage, err := a.messages.Create(ctx, sessionID, message.CreateMessageParams{
		Role:             message.Assistant,
		Model:            summaryModel.ModelCfg.Model,
		Provider:         summaryModel.ModelCfg.Provider,
		IsSummaryMessage: true,
	})
	if err != nil {
		return err
	}

	defer func() {
		if err == nil {
			return
		}
		cleanup, stop := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer stop()
		summaryMessage.ResetStreamedContent()
		reason := message.FinishReasonError
		if errors.Is(err, context.Canceled) {
			reason = message.FinishReasonCanceled
		}
		summaryMessage.AddFinish(reason, "Summarization Error", err.Error())
		if updateErr := a.messages.Update(cleanup, summaryMessage); updateErr != nil {
			err = errors.Join(err, updateErr)
		}
	}()
	request := summaryRequest{
		model:     summaryModel,
		prefix:    systemPromptPrefix,
		sessionID: sessionID,
		opts:      opts,
		refresh:   onAuthRefresh,
		prompt:    prompt,
	}
	resp, text := a.useSummary(ctx, request, currentSession, msgs)
	if resp == nil && ctx.Err() == nil {
		store, _ := a.toolArtifactStore()
		history = projectToolMessages(ctx, a.toolScope(sessionID), store, history)
		resp, text, err = request.generate(ctx, history, compacted)
	}
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if err != nil {
		return err
	}
	cleanup, stop := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer stop()
	summaryMessage.AppendContent(text)
	summaryMessage.AddFinish(message.FinishReasonEndTurn, "", "")
	if err = a.messages.Update(cleanup, summaryMessage); err != nil {
		return err
	}
	currentSession, err = a.sessions.Get(cleanup, sessionID)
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

	if a.preparedViews != nil {
		a.preparedViews.Del(sessionID)
	}
	if a.contextCalibrations != nil {
		a.contextCalibrations.Del(sessionID)
	}
	summaryTokens := approxTokenCount(summaryMessage.Content().Text)
	basePromptTokens := a.estimateBaseContextTokens()
	currentSession.SummaryMessageID = summaryMessage.ID
	currentSession.PromptTokens = basePromptTokens
	currentSession.CompletionTokens = summaryTokens
	currentSession.ContextTokens = basePromptTokens + summaryTokens
	currentSession.EstimatedUsage = true
	_, err = a.sessions.Save(cleanup, currentSession)
	if err != nil {
		return err
	}
	if a.dataDir != "" {
		deleteSessionContextSummary(a.dataDir, sessionID)
	}

	return nil
}
