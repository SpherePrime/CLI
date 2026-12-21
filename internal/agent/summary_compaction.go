package agent

import (
	"cmp"
	"fmt"
	"strings"

	"github.com/SpherePrime/CLI/vendordeps/fantasy"
)

const (
	transcriptOutputsClipped = 1
	transcriptOutputsRemoved = 2
	transcriptUserOnly       = 3
	transcriptOmitted        = 4
	transcriptClipChars      = 2000
)

var transcriptLevels = []int{0, transcriptOutputsClipped, transcriptOutputsRemoved, transcriptUserOnly, transcriptOmitted}

func summaryTranscriptBudget(model Model, systemPromptPrefix, promptText string) int64 {
	contextWindow := int64(model.CatwalkCfg.ContextWindow)
	if contextWindow <= 0 {
		contextWindow = 200_000
	}
	reserve := int64(model.CatwalkCfg.DefaultMaxTokens)
	if reserve <= 0 {
		reserve = 8192
	}
	if reserve > 32_000 {
		reserve = 32_000
	}
	overhead := int64(len(summaryPrompt)) + approxTokenCount(systemPromptPrefix) + approxTokenCount(promptText)
	budget := contextWindow*8/10 - reserve - overhead
	if budget < 2000 {
		budget = 2000
	}
	return budget
}

// fitSummaryTranscript keeps the history verbatim when it fits the summary
// model's budget and otherwise sends a flattened, progressively shortened
// transcript (oldest exchanges lose detail first; the newest exchange is kept).
func fitSummaryTranscript(messages []fantasy.Message, budget int64, preserve int) []fantasy.Message {
	if budget <= 0 || estimateMessageTokens(messages) <= budget {
		return messages
	}

	var lead []fantasy.Message
	rest := messages
	for len(rest) > 0 && rest[0].Role == fantasy.MessageRoleSystem {
		lead = append(lead, rest[0])
		rest = rest[1:]
	}
	if preserve > len(rest) {
		preserve = len(rest)
	}
	if preserve > 0 {
		lead = append(lead, rest[:preserve]...)
		rest = rest[preserve:]
	}
	if len(rest) == 0 {
		return messages
	}

	var groups [][]fantasy.Message
	for _, msg := range rest {
		if msg.Role == fantasy.MessageRoleUser || len(groups) == 0 {
			groups = append(groups, nil)
		}
		groups[len(groups)-1] = append(groups[len(groups)-1], msg)
	}

	renders := make([][]string, 0, len(groups))
	for _, group := range groups {
		levels := make([]string, len(transcriptLevels))
		for i, level := range transcriptLevels {
			var lines []string
			for _, msg := range group {
				if line := flattenTranscriptMessage(msg, level); line != "" {
					lines = append(lines, line)
				}
			}
			levels[i] = strings.Join(lines, "\n")
		}
		if levels[0] != "" {
			renders = append(renders, levels)
		}
	}
	if len(renders) == 0 {
		return messages
	}

	note := func(omitted int) string {
		if omitted == 0 {
			return ""
		}
		word := "exchanges"
		if omitted == 1 {
			word = "exchange"
		}
		return fmt.Sprintf("[%d older %s omitted]\n\n", omitted, word)
	}
	size := func(text string) int64 {
		if text == "" {
			return 0
		}
		return approxTokenCount(text) + 1
	}

	room := budget - estimateMessageTokens(lead) - approxTokenCount(note(len(renders)))
	levels := make([]int, len(renders))
	var total int64
	for _, levelsForGroup := range renders {
		total += size(levelsForGroup[0])
	}
	newest := len(renders) - 1
	for levelIndex := 1; levelIndex < len(transcriptLevels) && total > room; levelIndex++ {
		for i := range renders {
			if total <= room {
				break
			}
			next := renders[i][levelIndex]
			if i == newest && next == "" {
				continue
			}
			total += size(next) - size(renders[i][levels[i]])
			levels[i] = levelIndex
		}
	}

	omitted := 0
	parts := make([]string, 0, len(renders))
	for i, render := range renders {
		text := render[levels[i]]
		if text == "" {
			omitted++
			continue
		}
		parts = append(parts, text)
	}
	for total > room && len(parts) > 1 {
		total -= size(parts[0]) + approxTokenCount(note(len(renders)))
		parts = parts[1:]
		omitted++
	}
	text := strings.Join(parts, "\n\n")

	out := make([]fantasy.Message, 0, len(lead)+1)
	out = append(out, lead...)
	out = append(out, fantasy.NewUserMessage(note(omitted)+text))
	return out
}

func flattenTranscriptMessage(msg fantasy.Message, level int) string {
	if msg.Role == fantasy.MessageRoleSystem || level >= transcriptOmitted {
		return ""
	}
	if level >= transcriptUserOnly && msg.Role != fantasy.MessageRoleUser {
		return ""
	}
	role := "Assistant"
	if msg.Role == fantasy.MessageRoleUser {
		role = "User"
	}
	var lines []string
	for _, part := range msg.Content {
		switch p := part.(type) {
		case fantasy.TextPart:
			lines = appendTextTranscriptLine(lines, role, p.Text, level)
		case *fantasy.TextPart:
			if p != nil {
				lines = appendTextTranscriptLine(lines, role, p.Text, level)
			}
		case fantasy.ReasoningPart, *fantasy.ReasoningPart:
			continue
		case fantasy.FilePart:
			if level < transcriptUserOnly {
				lines = append(lines, fmt.Sprintf("[%s omitted]", cmp.Or(p.MediaType, "media")))
			}
		case *fantasy.FilePart:
			if p != nil && level < transcriptUserOnly {
				lines = append(lines, fmt.Sprintf("[%s omitted]", cmp.Or(p.MediaType, "media")))
			}
		case fantasy.ToolCallPart:
			if level >= transcriptUserOnly {
				continue
			}
			input := p.Input
			if level >= transcriptOutputsRemoved {
				input = clipTranscriptText(input)
			}
			lines = append(lines, fmt.Sprintf("[Assistant tool call]: %s(%s)", p.ToolName, input))
		case *fantasy.ToolCallPart:
			if p == nil || level >= transcriptUserOnly {
				continue
			}
			input := p.Input
			if level >= transcriptOutputsRemoved {
				input = clipTranscriptText(input)
			}
			lines = append(lines, fmt.Sprintf("[Assistant tool call]: %s(%s)", p.ToolName, input))
		case fantasy.ToolResultPart:
			lines = appendToolResultTranscriptLines(lines, p, level)
		case *fantasy.ToolResultPart:
			if p != nil {
				lines = appendToolResultTranscriptLines(lines, *p, level)
			}
		}
	}
	return strings.Join(lines, "\n")
}

func appendTextTranscriptLine(lines []string, role, text string, level int) []string {
	if text == "" {
		return lines
	}
	if level >= transcriptUserOnly {
		text = clipTranscriptText(text)
	}
	return append(lines, fmt.Sprintf("[%s]: %s", role, text))
}

func appendToolResultTranscriptLines(lines []string, part fantasy.ToolResultPart, level int) []string {
	if level >= transcriptUserOnly {
		return lines
	}
	label := "Tool result"
	output := ""
	switch out := part.Output.(type) {
	case fantasy.ToolResultOutputContentText:
		output = out.Text
	case fantasy.ToolResultOutputContentError:
		label = "Tool error"
		if out.Error != nil {
			output = out.Error.Error()
		}
	case fantasy.ToolResultOutputContentMedia:
		output = out.Text
		if out.MediaType != "" {
			if output != "" {
				output += "\n"
			}
			output += fmt.Sprintf("[%s omitted]", out.MediaType)
		}
	}
	if level >= transcriptOutputsRemoved {
		return append(lines, fmt.Sprintf("[%s omitted]", label))
	}
	if level >= transcriptOutputsClipped {
		output = clipTranscriptText(output)
	}
	return append(lines, fmt.Sprintf("[%s]: %s", label, output))
}

func clipTranscriptText(value string) string {
	runes := []rune(value)
	if len(runes) <= transcriptClipChars {
		return value
	}
	half := transcriptClipChars / 2
	omitted := len(runes) - transcriptClipChars
	return fmt.Sprintf("%s\n[… %d characters omitted …]\n%s", string(runes[:half]), omitted, string(runes[len(runes)-half:]))
}
