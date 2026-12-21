package agent

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/SpherePrime/CLI/internal/message"
	"github.com/SpherePrime/CLI/vendordeps/fantasy"
	"github.com/SpherePrime/CLI/vendordeps/stretchr/testify/require"
)

func TestOldChatCompactsBeforeSendingAndRetainsLatestExchange(t *testing.T) {
	env := testEnv(t)
	ctx := t.Context()
	sess, err := env.sessions.Create(ctx, "Long chat")
	require.NoError(t, err)
	for _, text := range []string{"original task", "recent user request"} {
		_, err = env.messages.Create(ctx, sess.ID, message.CreateMessageParams{Role: message.User, Parts: []message.ContentPart{message.TextContent{Text: text}}})
		require.NoError(t, err)
	}
	sess.PromptTokens = 160000
	_, err = env.sessions.Save(ctx, sess)
	require.NoError(t, err)
	model := &recordingScriptModel{streamFn: func(i int, call fantasy.Call) ([]fantasy.StreamPart, error) {
		if i == 0 {
			return textStopParts("## Objective\nsummary of older work", fantasy.Usage{}), nil
		}
		return textStopParts("answer", fantasy.Usage{}), nil
	}}
	dir := t.TempDir()
	require.NoError(t, appendStepToContextSummary(dir, sess.ID, []fantasy.Message{fantasy.NewUserMessage("stale cache")}))
	sa := newTestAgentWithDataDir(env, dir, model, fastModel{})
	resp, err := sa.Run(ctx, SessionAgentCall{SessionID: sess.ID, Prompt: "new prompt"})
	require.NoError(t, err)
	require.Equal(t, 2, model.callCount())
	require.Equal(t, "answer", resp.Response.Content.Text())
	first := model.callAt(0)
	require.True(t, promptHasText(first.Prompt, "original task"))
	require.False(t, promptHasText(first.Prompt, "stale cache"))
	require.False(t, promptHasText(first.Prompt, "new prompt"))
	require.NotNil(t, first.MaxOutputTokens)
	second := model.callAt(1).Prompt
	for _, text := range []string{"summary of older work", "recent user request", "new prompt"} {
		require.True(t, promptHasText(second, text), text)
	}
	require.False(t, promptHasText(second, "original task"))
	require.False(t, sa.IsSessionBusy(sess.ID))
}

func TestCompactionShrinksOnRejection(t *testing.T) {
	env := testEnv(t)
	ctx := t.Context()
	sess, err := env.sessions.Create(ctx, "Overflow")
	require.NoError(t, err)
	_, err = env.messages.Create(ctx, sess.ID, message.CreateMessageParams{Role: message.User, Parts: []message.ContentPart{message.TextContent{Text: strings.Repeat("x", 18000) + "still needed"}}})
	require.NoError(t, err)
	model := &recordingScriptModel{streamFn: func(i int, call fantasy.Call) ([]fantasy.StreamPart, error) {
		if i == 0 {
			return nil, &fantasy.ProviderError{ContextTooLargeErr: true, StatusCode: 400}
		}
		return textStopParts("## Objective\nsummary", fantasy.Usage{}), nil
	}}
	sa := newTestAgentWithDataDir(env, "", model, fastModel{})
	require.NoError(t, sa.Summarize(ctx, sess.ID, nil, nil))
	require.Equal(t, 2, model.callCount())
	require.True(t, promptHasText(model.callAt(1).Prompt, "still needed"))
	require.Less(t, estimateMessageTokens(model.callAt(1).Prompt), estimateMessageTokens(model.callAt(0).Prompt))
}

func TestCompactionEndsOnTimeoutAndKeepsHistory(t *testing.T) {
	env := testEnv(t)
	sess, err := env.sessions.Create(t.Context(), "Timeout")
	require.NoError(t, err)
	_, err = env.messages.Create(t.Context(), sess.ID, message.CreateMessageParams{Role: message.User, Parts: []message.ContentPart{message.TextContent{Text: "history"}}})
	require.NoError(t, err)
	model := &scriptLanguageModel{streamFn: func(ctx context.Context, _ fantasy.Call) (fantasy.StreamResponse, error) {
		<-ctx.Done()
		return nil, ctx.Err()
	}}
	sa := newTestAgentWithDataDir(env, "", model, fastModel{})
	ctx, cancel := context.WithTimeout(t.Context(), 150*time.Millisecond)
	defer cancel()
	require.ErrorIs(t, sa.Summarize(ctx, sess.ID, nil, nil), context.DeadlineExceeded)
	require.False(t, sa.IsSessionBusy(sess.ID))
	msgs, err := env.messages.List(t.Context(), sess.ID)
	require.NoError(t, err)
	require.Len(t, msgs, 2)
	require.Equal(t, message.FinishReasonError, msgs[1].FinishReason())
	current, err := env.sessions.Get(t.Context(), sess.ID)
	require.NoError(t, err)
	require.Empty(t, current.SummaryMessageID)
}

func TestCompactionRejectsUnstructuredReply(t *testing.T) {
	env := testEnv(t)
	ctx := t.Context()
	sess, err := env.sessions.Create(ctx, "Invalid")
	require.NoError(t, err)
	_, err = env.messages.Create(ctx, sess.ID, message.CreateMessageParams{Role: message.User, Parts: []message.ContentPart{message.TextContent{Text: "history"}}})
	require.NoError(t, err)
	model := &recordingScriptModel{streamFn: func(i int, call fantasy.Call) ([]fantasy.StreamPart, error) {
		return textStopParts("I will continue now", fantasy.Usage{}), nil
	}}
	sa := newTestAgentWithDataDir(env, "", model, fastModel{})
	require.Error(t, sa.Summarize(ctx, sess.ID, nil, nil))
	require.Equal(t, 2, model.callCount())
	current, err := env.sessions.Get(ctx, sess.ID)
	require.NoError(t, err)
	require.Empty(t, current.SummaryMessageID)
}
func TestCompactionPrecomputesPrefixAndReusesItWithRecentText(t *testing.T) {
	env := testEnv(t)
	ctx := t.Context()
	sess, err := env.sessions.Create(ctx, "Prepare summary")
	require.NoError(t, err)
	_, err = env.messages.Create(ctx, sess.ID, message.CreateMessageParams{Role: message.User, Parts: []message.ContentPart{message.TextContent{Text: "initial request"}}})
	require.NoError(t, err)
	started := make(chan struct{})
	release := make(chan struct{})
	model := &recordingScriptModel{streamFn: func(i int, call fantasy.Call) ([]fantasy.StreamPart, error) {
		switch i {
		case 0:
			return textStopParts("recent answer", fantasy.Usage{InputTokens: 139999, OutputTokens: 20}), nil
		case 1:
			close(started)
			select {
			case <-release:
			case <-ctx.Done():
				return nil, ctx.Err()
			}
			return textStopParts("## Work State\nheld summary", fantasy.Usage{}), nil
		default:
			return textStopParts("done", fantasy.Usage{}), nil
		}
	}}
	sa := newTestAgentWithDataDir(env, "", model, fastModel{})
	defer sa.CancelAll()
	_, err = sa.Run(ctx, SessionAgentCall{SessionID: sess.ID, Prompt: "work"})
	require.NoError(t, err)
	select {
	case <-started:
	case <-time.After(2 * time.Second):
		t.Fatal("background summary did not start")
	}
	require.False(t, sa.IsSessionBusy(sess.ID))
	before, err := env.sessions.Get(ctx, sess.ID)
	require.NoError(t, err)
	require.Empty(t, before.SummaryMessageID)
	close(release)
	_, err = sa.Run(ctx, SessionAgentCall{SessionID: sess.ID, Prompt: "next"})
	require.NoError(t, err)
	require.Equal(t, 3, model.callCount())
	require.False(t, promptHasText(model.callAt(1).Prompt, "recent answer"))
	require.True(t, promptHasText(model.callAt(2).Prompt, "recent answer"))
	require.True(t, promptHasText(model.callAt(2).Prompt, "held summary"))
}

func TestCompactionCancelPreservesPendingPrompt(t *testing.T) {
	env := testEnv(t)
	ctx := t.Context()
	sess, err := env.sessions.Create(ctx, "Cancel summary")
	require.NoError(t, err)
	_, err = env.messages.Create(ctx, sess.ID, message.CreateMessageParams{Role: message.User, Parts: []message.ContentPart{message.TextContent{Text: "old request"}}})
	require.NoError(t, err)
	sess.PromptTokens = 160000
	_, err = env.sessions.Save(ctx, sess)
	require.NoError(t, err)
	var sa *sessionAgent
	model := &scriptLanguageModel{streamFn: func(ctx context.Context, _ fantasy.Call) (fantasy.StreamResponse, error) {
		sa.Cancel(sess.ID)
		return nil, ctx.Err()
	}}
	sa = newTestAgentWithDataDir(env, "", model, fastModel{})
	_, err = sa.Run(ctx, SessionAgentCall{SessionID: sess.ID, Prompt: "keep this prompt"})
	require.ErrorIs(t, err, context.Canceled)
	require.False(t, sa.IsSessionBusy(sess.ID))
	msgs, err := env.messages.List(ctx, sess.ID)
	require.NoError(t, err)
	require.Len(t, msgs, 3)
	require.Equal(t, message.FinishReasonCanceled, msgs[1].FinishReason())
	require.Equal(t, "keep this prompt", msgs[2].Content().Text)
}
