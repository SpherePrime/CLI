package agent

import (
	"fmt"
	"strings"
	"testing"

	"github.com/SpherePrime/CLI/vendordeps/fantasy"
	"github.com/SpherePrime/CLI/vendordeps/stretchr/testify/require"
)

func TestFitSummaryTranscriptKeepsSmallHistoryVerbatim(t *testing.T) {
	t.Parallel()

	msgs := []fantasy.Message{
		fantasy.NewSystemMessage("sys"),
		fantasy.NewUserMessage("hello"),
		{Role: fantasy.MessageRoleAssistant, Content: []fantasy.MessagePart{fantasy.TextPart{Text: "hi"}}},
	}
	out := fitSummaryTranscript(msgs, 100_000, 0)
	require.Equal(t, len(msgs), len(out))
	require.Equal(t, "hello", transcriptText(out[1]))
}

func TestFitSummaryTranscriptShortensOldestExchangesFirst(t *testing.T) {
	t.Parallel()

	longOutput := strings.Repeat("output line\n", 2000)
	msgs := []fantasy.Message{fantasy.NewSystemMessage("sys")}
	for i := 0; i < 6; i++ {
		msgs = append(msgs,
			fantasy.NewUserMessage(fmt.Sprintf("request %d", i)),
			fantasy.Message{
				Role: fantasy.MessageRoleAssistant,
				Content: []fantasy.MessagePart{
					fantasy.ReasoningPart{Text: "secret reasoning"},
					fantasy.ToolCallPart{ToolCallID: fmt.Sprintf("call_%d", i), ToolName: "bash", Input: `{"command":"ls"}`},
				},
			},
			fantasy.Message{
				Role: fantasy.MessageRoleTool,
				Content: []fantasy.MessagePart{
					fantasy.ToolResultPart{ToolCallID: fmt.Sprintf("call_%d", i), Output: fantasy.ToolResultOutputContentText{Text: longOutput}},
				},
			},
		)
	}

	budget := int64(1200)
	out := fitSummaryTranscript(msgs, budget, 0)
	require.Len(t, out, 2)
	require.Equal(t, fantasy.MessageRoleSystem, out[0].Role)
	require.Equal(t, fantasy.MessageRoleUser, out[1].Role)

	text := transcriptText(out[1])
	require.NotContains(t, text, "secret reasoning")
	require.Contains(t, text, "request 5", "newest exchange must be kept")
	require.Contains(t, text, "[Tool result omitted]", "old tool outputs are dropped before newer detail")
	require.LessOrEqual(t, estimateMessageTokens(out), budget, "compacted transcript must fit the budget")
	require.Less(t, estimateMessageTokens(out), estimateMessageTokens(msgs))

	small := fitSummaryTranscript(msgs, 25, 0)
	require.Len(t, small, 2)
	require.Contains(t, transcriptText(small[1]), "older")
	require.Contains(t, transcriptText(small[1]), "request 5")
	require.LessOrEqual(t, estimateMessageTokens(small), int64(25))
}

func TestFitSummaryTranscriptPreservesCompactedLead(t *testing.T) {
	t.Parallel()

	lead := fantasy.NewUserMessage("previous summary checkpoint")
	msgs := []fantasy.Message{lead}
	for i := 0; i < 4; i++ {
		msgs = append(msgs, fantasy.NewUserMessage(strings.Repeat("detail ", 500)))
	}

	out := fitSummaryTranscript(msgs, 800, 1)
	require.GreaterOrEqual(t, len(out), 2)
	require.Equal(t, "previous summary checkpoint", transcriptText(out[0]))
	require.Equal(t, fantasy.MessageRoleUser, out[1].Role)
}

func TestClipTranscriptTextPreservesRunes(t *testing.T) {
	t.Parallel()

	value := strings.Repeat("я", transcriptClipChars+10)
	clipped := clipTranscriptText(value)
	require.Contains(t, clipped, "characters omitted")
	require.True(t, strings.HasPrefix(clipped, strings.Repeat("я", transcriptClipChars/2)))
}

func transcriptText(msg fantasy.Message) string {
	var b strings.Builder
	for _, part := range msg.Content {
		if tp, ok := fantasy.AsMessagePart[fantasy.TextPart](part); ok {
			b.WriteString(tp.Text)
		}
	}
	return b.String()
}
