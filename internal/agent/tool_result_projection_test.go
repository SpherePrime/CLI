package agent

import (
	"context"
	"fmt"
	"strings"
	"testing"

	"github.com/SpherePrime/CLI/vendordeps/fantasy"
	"github.com/SpherePrime/CLI/vendordeps/stretchr/testify/require"
)

func TestProjectToolMessagesPreservesLargeSkillViews(t *testing.T) {
	store := agingStore(t)

	var skillBuilder strings.Builder
	for i := range 3500 {
		fmt.Fprintf(&skillBuilder, "skill directive line %d\n", i)
	}
	largeSkill := skillBuilder.String()

	var normalBuilder strings.Builder
	for i := range 1500 {
		fmt.Fprintf(&normalBuilder, "normal file line %d\n", i)
	}
	largeNormal := normalBuilder.String()

	messages := []fantasy.Message{
		{Role: fantasy.MessageRoleUser, Content: []fantasy.MessagePart{fantasy.TextPart{Text: "read skills and files"}}},
		{Role: fantasy.MessageRoleAssistant, Content: []fantasy.MessagePart{
			fantasy.ToolCallPart{ToolCallID: "call-builtin-skill", ToolName: "view", Input: `{"file_path":"prime://skills/prime-designer/SKILL.md"}`},
			fantasy.ToolCallPart{ToolCallID: "call-local-skill", ToolName: "view", Input: `{"file_path":"/Users/dev/.config/prime/skills/custom/SKILL.md"}`},
			fantasy.ToolCallPart{ToolCallID: "call-ref-skill", ToolName: "view", Input: `{"file_path":"skills/custom/references/quality-gate.md"}`},
			fantasy.ToolCallPart{ToolCallID: "call-normal-view", ToolName: "view", Input: `{"file_path":"internal/main.go"}`},
			fantasy.ToolCallPart{ToolCallID: "call-bash", ToolName: "bash", Input: `{"command":"cat big.log"}`},
		}},
		{Role: fantasy.MessageRoleTool, Content: []fantasy.MessagePart{
			fantasy.ToolResultPart{ToolCallID: "call-builtin-skill", Outcome: fantasy.ToolOutcomeSuccess, Output: fantasy.ToolResultOutputContentText{Text: largeSkill}},
			fantasy.ToolResultPart{ToolCallID: "call-local-skill", Outcome: fantasy.ToolOutcomeSuccess, Output: fantasy.ToolResultOutputContentText{Text: largeSkill}},
			fantasy.ToolResultPart{ToolCallID: "call-ref-skill", Outcome: fantasy.ToolOutcomeSuccess, Output: fantasy.ToolResultOutputContentText{Text: largeSkill}},
			fantasy.ToolResultPart{ToolCallID: "call-normal-view", Outcome: fantasy.ToolOutcomeSuccess, Output: fantasy.ToolResultOutputContentText{Text: largeNormal}},
			fantasy.ToolResultPart{ToolCallID: "call-bash", Outcome: fantasy.ToolOutcomeSuccess, Output: fantasy.ToolResultOutputContentText{Text: largeNormal}},
		}},
	}

	projected := projectToolMessages(context.Background(), "scope", store, messages)
	parts := projected[2].Content

	require.Equal(t, largeSkill, parts[0].(fantasy.ToolResultPart).Output.(fantasy.ToolResultOutputContentText).Text)
	require.Equal(t, largeSkill, parts[1].(fantasy.ToolResultPart).Output.(fantasy.ToolResultOutputContentText).Text)
	require.Equal(t, largeSkill, parts[2].(fantasy.ToolResultPart).Output.(fantasy.ToolResultOutputContentText).Text)

	normalViewText := parts[3].(fantasy.ToolResultPart).Output.(fantasy.ToolResultOutputContentText).Text
	require.Contains(t, normalViewText, "result shortened")
	require.Contains(t, normalViewText, readToolResultName)

	bashText := parts[4].(fantasy.ToolResultPart).Output.(fantasy.ToolResultOutputContentText).Text
	require.Contains(t, bashText, "result shortened")
	require.Contains(t, bashText, readToolResultName)
}

func TestProjectToolMessagesBoundsUnknownMCPAndRestoresRaw(t *testing.T) {
	store := agingStore(t)
	raw := "first\r\n" + strings.Repeat("строка ", 1200) + "\r\nlast"
	messages := []fantasy.Message{
		{Role: fantasy.MessageRoleAssistant, Content: []fantasy.MessagePart{fantasy.ToolCallPart{ToolCallID: "c", ToolName: "mcp_docs_list"}}},
		{Role: fantasy.MessageRoleTool, Content: []fantasy.MessagePart{fantasy.ToolResultPart{ToolCallID: "c", Outcome: fantasy.ToolOutcomeUnknown, Output: fantasy.ToolResultOutputContentText{Text: raw}}}},
	}
	projected := projectToolMessages(t.Context(), "scope", store, messages)
	preview := projected[1].Content[0].(fantasy.ToolResultPart).Output.(fantasy.ToolResultOutputContentText).Text
	require.Less(t, len(preview), 4096)
	require.Contains(t, preview, "first")
	require.Contains(t, preview, "last")
	require.NotContains(t, preview, "failure")
	_, rest, ok := strings.Cut(preview, "artifact_id=\"")
	require.True(t, ok)
	id, _, _ := strings.Cut(rest, "\"")
	data, _, _, err := store.Read(t.Context(), "scope", id, 0, len(raw))
	require.NoError(t, err)
	require.Equal(t, raw, string(data))
}

func TestOldDiscoveryResultsCanBeReadOnDemand(t *testing.T) {
	for _, name := range []string{"search_mcp", "search_tools", "search_skills", "read_tool_documentation", "read_tool_result"} {
		var messages []fantasy.Message
		large := strings.Repeat("long output ", 400)
		policy := runtimeHistoryAgingPolicy()
		threshold := policy.KeepTurns + policy.TurnBatch
		store := agingStore(t)
		for i := range threshold - 1 {
			messages = append(messages, agingTurn(i, name, "{}", large)...)
		}
		before := projectToolMessages(t.Context(), "scope", store, messages)
		require.Equal(t, large, resultText(t, before[2]))
		messages = append(messages, agingTurn(threshold-1, name, "{}", large)...)
		projected := projectToolMessages(t.Context(), "scope", store, messages)
		require.Contains(t, resultText(t, projected[2]), "artifact_id=")
		require.Equal(t, large, resultText(t, projected[len(projected)-1]))
	}
}

func TestReadResultDefaultPageIsBounded(t *testing.T) {
	store := agingStore(t)
	raw := strings.Repeat("я", 10000)
	id, err := store.Put(t.Context(), "scope", "c", fantasy.ToolOutcomeSuccess, []byte(raw))
	require.NoError(t, err)
	page, next, total, err := store.Read(t.Context(), "scope", id, 0, 0)
	require.NoError(t, err)
	require.LessOrEqual(t, len(page), 4096)
	require.Equal(t, len(raw), total)
	require.Equal(t, raw[:next], string(page))
}
