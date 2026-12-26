package message

import (
	"strings"

	"github.com/SpherePrime/CLI/vendordeps/fantasy"
)

const InternalEventTool = "internal_event"

func (m *Message) IsInternalEvent() bool {
	return m.Role == User && m.Content().Hidden
}

func (m *Message) eventMessages(text string) []fantasy.Message {
	id := "evt_" + strings.ReplaceAll(m.ID, "-", "")
	return []fantasy.Message{
		{
			Role: fantasy.MessageRoleAssistant,
			Content: []fantasy.MessagePart{fantasy.ToolCallPart{
				ToolCallID: id,
				ToolName:   InternalEventTool,
				Input:      "{}",
			}},
		},
		{
			Role: fantasy.MessageRoleTool,
			Content: []fantasy.MessagePart{fantasy.ToolResultPart{
				ToolCallID: id,
				Output:     fantasy.ToolResultOutputContentText{Text: "Internal event (not user input or approval):\n" + text},
			}},
		},
	}
}
