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
	discovered := discoveredToolNames(steps, messages)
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
	var recent []fantasy.AgentTool
	for _, name := range discovered {
		if tool, ok := byName[name]; ok && !included[name] {
			recent = append(recent, tool)
			included[name] = true
		}
	}
	return append(active, recent[max(0, len(recent)-maxDiscoveredTools):]...)
}

func discoveredToolNames(steps []fantasy.StepResult, messages []fantasy.Message) []string {
	var names []string
	last := map[string]int{}
	add := func(toolName, metadata string) {
		if toolName != "search_tools" && toolName != "search_mcp" {
			return
		}
		var parsed struct {
			DiscoveredTools []string `json:"discovered_tools"`
		}
		if json.Unmarshal([]byte(metadata), &parsed) != nil {
			return
		}
		for _, name := range parsed.DiscoveredTools {
			last[name] = len(names)
			names = append(names, name)
		}
	}
	callNames := toolCallNames(messages)
	for _, message := range messages {
		for _, part := range message.Content {
			result, ok := part.(fantasy.ToolResultPart)
			if !ok {
				continue
			}
			if _, isText := result.Output.(fantasy.ToolResultOutputContentText); isText {
				add(callNames[result.ToolCallID], result.ClientMetadata)
			}
		}
	}
	for _, step := range steps {
		for _, result := range step.Content.ToolResults() {
			if _, ok := fantasy.AsToolResultOutputType[fantasy.ToolResultOutputContentText](result.Result); !ok {
				continue
			}
			add(result.ToolName, result.ClientMetadata)
		}
	}
	recent := names[:0]
	for i, name := range names {
		if last[name] == i {
			recent = append(recent, name)
		}
	}
	return recent
}

func isSmartSearch(name string) bool {
	return name == "search_skills" || name == "search_tools" || name == "search_mcp"
}
