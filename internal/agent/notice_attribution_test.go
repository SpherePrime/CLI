package agent

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/SpherePrime/CLI/vendordeps/fantasy"
	"github.com/SpherePrime/CLI/vendordeps/stretchr/testify/require"
)

type noticeModel struct {
	finishStreamModel
	prompt fantasy.Prompt
}

func (m *noticeModel) Stream(ctx context.Context, call fantasy.Call) (fantasy.StreamResponse, error) {
	m.prompt = call.Prompt
	return m.finishStreamModel.Stream(ctx, call)
}

func TestNoticeAttributionAcrossTurns(t *testing.T) {
	env := testEnv(t)
	session, err := env.sessions.Create(t.Context(), "parent")
	require.NoError(t, err)
	model := &noticeModel{finishStreamModel: finishStreamModel{text: "done"}}
	a := testSessionAgent(env, model, &finishStreamModel{text: "title"}, "system")
	user := "Team message from worker code: real user input"
	for _, prompt := range []string{user, "Automatic team notice with new results from your agents: tariff check", "Background job finished: build check", "continue"} {
		_, err := a.Run(t.Context(), SessionAgentCall{SessionID: session.ID, Prompt: prompt, HiddenUserMessage: strings.Contains(prompt, "check")})
		require.NoError(t, err)
		var inputs []string
		for i, entry := range model.prompt {
			for _, part := range entry.Content {
				if text, ok := part.(fantasy.TextPart); ok && entry.Role == fantasy.MessageRoleUser {
					inputs = append(inputs, text.Text)
				}
				if result, ok := part.(fantasy.ToolResultPart); ok {
					require.Equal(t, fantasy.MessageRoleTool, entry.Role)
					require.Equal(t, fantasy.MessageRoleAssistant, model.prompt[i-1].Role)
					require.Equal(t, model.prompt[i-1].Content[0].(fantasy.ToolCallPart).ToolCallID, result.ToolCallID)
				}
			}
		}
		require.Contains(t, inputs, user)
		require.NotContains(t, strings.Join(inputs, "\n"), "check")
	}
	for _, history := range []fantasy.Prompt{model.prompt, sanitizeToolMessages(model.prompt)} {
		data, err := json.Marshal(history)
		require.NoError(t, err)
		for _, report := range []string{"tariff check", "build check"} {
			require.Equal(t, 1, strings.Count(string(data), report))
			for _, entry := range history {
				if entry.Role == fantasy.MessageRoleUser || entry.Role == fantasy.MessageRoleSystem {
					encoded, err := json.Marshal(entry)
					require.NoError(t, err)
					require.NotContains(t, string(encoded), report)
				}
			}
		}
	}
}
