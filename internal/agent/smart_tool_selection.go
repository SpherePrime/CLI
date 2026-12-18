package agent

import (
	"encoding/json"
	"slices"
	"strings"

	"github.com/SpherePrime/CLI/vendordeps/fantasy"
)

const maxDiscoveredTools = 12

func smartToolSelection(all []fantasy.AgentTool, steps []fantasy.StepResult, messages ...fantasy.Message) []fantasy.AgentTool {
	smart, searchMCP, searchTools := false, false, false
	for _, tool := range all {
		name := tool.Info().Name
		smart = smart || isSmartSearch(name)
		searchMCP = searchMCP || name == "search_mcp"
		searchTools = searchTools || name == "search_tools"
	}
	if !smart {
		return all
	}
	byName := make(map[string]fantasy.AgentTool, len(all))
	var active []fantasy.AgentTool
	for _, tool := range all {
		name := tool.Info().Name
		byName[name] = tool
		_, external := mcpIdentity(tool)
		canDiscover := (external && searchMCP) || (!external && searchTools)
		if !canDiscover || basicTool(name) || inlineDocumentedTool(name) {
			active = append(active, tool)
		}
	}
	slices.SortFunc(active, func(a, b fantasy.AgentTool) int {
		return strings.Compare(a.Info().Name, b.Info().Name)
	})
	included := make(map[string]bool, len(active))
	for _, tool := range active {
		included[tool.Info().Name] = true
	}
	for _, name := range discoveredToolNames(steps, messages, byName, included) {
		active = append(active, byName[name])
	}
	return active
}

func discoveredToolNames(steps []fantasy.StepResult, messages []fantasy.Message, available map[string]fantasy.AgentTool, included map[string]bool) []string {
	var names []string
	lastUse := map[string]int{}
	sequence := 0
	add := func(toolName, metadata string, output fantasy.ToolResultOutputContent) {
		if output == nil || output.GetType() == fantasy.ToolResultContentTypeError {
			return
		}
		if toolName != "search_tools" && toolName != "search_mcp" {
			if _, known := lastUse[toolName]; known {
				sequence++
				lastUse[toolName] = sequence
			}
			return
		}
		if output.GetType() != fantasy.ToolResultContentTypeText {
			return
		}
		var parsed struct {
			DiscoveredTools []string `json:"discovered_tools"`
		}
		if json.Unmarshal([]byte(metadata), &parsed) != nil {
			return
		}
		for _, name := range parsed.DiscoveredTools {
			if available[name] == nil || included[name] {
				continue
			}
			if _, known := lastUse[name]; !known {
				names = append(names, name)
			}
			sequence++
			lastUse[name] = sequence
		}
	}
	callNames := toolCallNames(messages)
	seen := make(map[string]bool)
	for _, message := range messages {
		for _, part := range message.Content {
			result, ok := part.(fantasy.ToolResultPart)
			if !ok {
				continue
			}
			if name, known := callNames[result.ToolCallID]; known {
				seen[result.ToolCallID] = true
				add(name, result.ClientMetadata, result.Output)
			}
		}
	}
	for _, step := range steps {
		for _, result := range step.Content.ToolResults() {
			if seen[result.ToolCallID] && result.ToolCallID != "" {
				continue
			}
			add(result.ToolName, result.ClientMetadata, result.Result)
		}
	}
	if len(names) <= maxDiscoveredTools {
		return names
	}
	recent := slices.Clone(names)
	slices.SortFunc(recent, func(a, b string) int { return lastUse[b] - lastUse[a] })
	cutoff := lastUse[recent[maxDiscoveredTools-1]]
	return slices.DeleteFunc(names, func(name string) bool { return lastUse[name] < cutoff })
}

func isSmartSearch(name string) bool {
	return name == "search_skills" || name == "search_tools" || name == "search_mcp"
}
