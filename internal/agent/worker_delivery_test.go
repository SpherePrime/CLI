package agent

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/SpherePrime/CLI/internal/message"
	"github.com/SpherePrime/CLI/vendordeps/fantasy"
	"github.com/SpherePrime/CLI/vendordeps/stretchr/testify/require"
)

type deliveryModel struct {
	finishStreamModel
	userTexts    []string
	prompts      []string
	beforeFinish func()
}

func (m *deliveryModel) Stream(ctx context.Context, call fantasy.Call) (fantasy.StreamResponse, error) {
	for _, entry := range call.Prompt {
		if entry.Role != fantasy.MessageRoleUser {
			continue
		}
		for _, part := range entry.Content {
			if text, ok := part.(fantasy.TextPart); ok {
				m.userTexts = append(m.userTexts, text.Text)
			}
		}
	}
	data, err := json.Marshal(call.Prompt)
	if err != nil {
		return nil, err
	}
	m.prompts = append(m.prompts, string(data))
	if len(m.prompts) <= 2 {
		id := fmt.Sprintf("wait-%d", len(m.prompts))
		return func(yield func(fantasy.StreamPart) bool) {
			yield(fantasy.StreamPart{Type: fantasy.StreamPartTypeToolCall, ID: id, ToolCallName: "wait", ToolCallInput: "{}"})
			yield(fantasy.StreamPart{Type: fantasy.StreamPartTypeFinish, FinishReason: fantasy.FinishReasonToolCalls})
		}, nil
	}
	if len(m.prompts) == 3 {
		m.beforeFinish()
	}
	return m.finishStreamModel.Stream(ctx, call)
}

func TestWorkerDeliveryParentRetainsReportAfterNextTool(t *testing.T) {
	env := testEnv(t)
	session, err := env.sessions.Create(t.Context(), "parent")
	require.NoError(t, err)
	model := &deliveryModel{finishStreamModel: finishStreamModel{text: "finished"}, beforeFinish: func() {}}
	var parent SessionAgent
	tool := fantasy.NewAgentTool("wait", "wait", func(ctx context.Context, _ struct{}, call fantasy.ToolCall) (fantasy.ToolResponse, error) {
		if call.ID == "wait-1" {
			_, err := parent.Run(ctx, SessionAgentCall{SessionID: session.ID, HiddenUserMessage: true, Prompt: "Team message from worker code:\nbuild ready"})
			if err != nil {
				return fantasy.ToolResponse{}, err
			}
		}
		return fantasy.NewTextResponse("tool completed"), nil
	})
	parent = testSessionAgent(env, model, &finishStreamModel{text: "title"}, "system", tool)
	_, err = parent.Run(t.Context(), SessionAgentCall{SessionID: session.ID, Prompt: "coordinate"})
	require.NoError(t, err)
	require.Len(t, model.prompts, 3)
	require.NotContains(t, strings.Join(model.userTexts, "\n"), "build ready")
	for _, prompt := range model.prompts[1:] {
		require.Equal(t, 1, strings.Count(prompt, "build ready"))
	}
}

func TestWorkerDeliveryBetweenStepsAndAtFinish(t *testing.T) {
	env := testEnv(t)
	c := newJobCoordinator(t, env)
	parent, err := env.sessions.Create(t.Context(), "parent")
	require.NoError(t, err)
	entered := make(chan struct{}, 2)
	release := make(chan struct{})
	tool := fantasy.NewAgentTool("wait", "wait", func(ctx context.Context, _ struct{}, _ fantasy.ToolCall) (fantasy.ToolResponse, error) {
		entered <- struct{}{}
		select {
		case <-release:
			return fantasy.NewTextResponse("tool completed"), nil
		case <-ctx.Done():
			return fantasy.ToolResponse{}, ctx.Err()
		}
	})
	model := &deliveryModel{finishStreamModel: finishStreamModel{text: "finished"}}
	a := testSessionAgent(env, model, &finishStreamModel{text: "title"}, "system", tool).(*sessionAgent)
	large := a.Model()
	large.ModelCfg.Provider = "job-provider"
	a.largeModel.Set(large)
	a.isSubAgent = true
	job, err := c.startAgentJob(t.Context(), subAgentParams{
		Agent: a, SessionTitle: "Agent Session: code | delivery", SessionID: parent.ID,
		AgentMessageID: "work", ToolCallID: "delivery", Prompt: "initial task",
	}, "code")
	require.NoError(t, err)
	select {
	case <-entered:
	case <-time.After(5 * time.Second):
		t.Fatal(job.snapshot())
	}
	peer, err := c.startAgentJob(t.Context(), subAgentParams{
		Agent: a, SessionTitle: "Agent Session: code | builder", SessionID: parent.ID,
		AgentMessageID: "work", ToolCallID: "builder", Prompt: "build", Dormant: true,
	}, "code")
	require.NoError(t, err)
	_, err = c.SendAgentWorkerMessage(t.Context(), parent.ID, job.id, "first update")
	require.NoError(t, err)
	_, err = c.SendAgentWorkerMessage(t.Context(), peer.sessionID, job.id, "second update")
	require.NoError(t, err)
	waiting, err := json.Marshal(job.worker())
	require.NoError(t, err)
	model.beforeFinish = func() {
		for _, text := range []string{"late update", "last update"} {
			_, sendErr := c.SendAgentWorkerMessage(t.Context(), parent.ID, job.id, text)
			if sendErr != nil {
				t.Error(sendErr)
			}
		}
	}
	close(release)
	require.True(t, job.wait(t.Context(), 5*time.Second))
	status, output := job.snapshot()
	require.Equal(t, "done", status, output)
	require.Len(t, model.prompts, 4)
	require.NotContains(t, strings.Join(model.userTexts, "\n"), "update")
	for _, prompt := range model.prompts[1:] {
		require.Equal(t, 1, strings.Count(prompt, "first update"))
		require.Equal(t, 1, strings.Count(prompt, "second update"))
		require.Contains(t, prompt, "tool completed")
	}
	require.Contains(t, string(waiting), "pending_messages")
	require.Contains(t, string(waiting), "first update")
	final, err := json.Marshal(job.worker())
	require.NoError(t, err)
	require.NotContains(t, string(final), "pending_messages")
	msgs, err := env.messages.List(t.Context(), job.sessionID)
	require.NoError(t, err)
	var users []string
	for _, msg := range msgs {
		if msg.Role == message.User {
			users = append(users, msg.Content().Text)
		}
	}
	require.Len(t, users, 5)
	for i, text := range []string{"first update", "second update", "late update", "last update"} {
		if i == 1 {
			require.Contains(t, users[i+1], "builder (id: "+peer.id)
		} else {
			require.Contains(t, users[i+1], "coordinator [")
		}
		require.Contains(t, users[i+1], text)
		require.Equal(t, 1, strings.Count(model.prompts[3], text))
	}
}
