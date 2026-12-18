package tools

import (
	"context"
	"fmt"
	"regexp"
	"slices"
	"strings"

	"github.com/SpherePrime/CLI/internal/skills"
	"github.com/SpherePrime/CLI/vendordeps/fantasy"
)

const SmartSearchDefaultLimit = 3
const smartSearchMaxLimit = 8

// SmartSearchEntry is a catalog entry for tool-search mode.
type SmartSearchEntry struct {
	Kind        string `json:"kind"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Instruction string `json:"instruction"`
}

// SmartSearchHit is a single ranked result from a keyword search.
type SmartSearchHit struct {
	Entry SmartSearchEntry `json:"entry"`
	score int
}

// SearchSkillsParams is the input for the search_skills agent tool.
type SearchSkillsParams struct {
	Query string `json:"query" description:"Keyword or short phrase describing the skill to find"`
	Limit int    `json:"limit,omitempty" description:"Optional maximum number of results to return. Defaults to 3, maximum 8"`
}

// SearchMCPParams is the input for the search_mcp agent tool.
type SearchMCPParams struct {
	Query string `json:"query" description:"Keyword or short phrase describing the MCP tool or server to find"`
	Limit int    `json:"limit,omitempty" description:"Optional maximum number of results to return. Defaults to 3, maximum 8"`
}

// SearchToolsParams is the input for the search_tools agent tool.
type SearchToolsParams struct {
	Query string `json:"query" description:"Keyword or short phrase describing a built-in agent tool to find"`
	Limit int    `json:"limit,omitempty" description:"Optional maximum number of results to return. Defaults to 3, maximum 8"`
}

var smartSearchStopWords = map[string]bool{
	"a": true, "an": true, "the": true, "and": true, "or": true,
	"of": true, "for": true, "with": true, "in": true, "on": true,
	"to": true, "how": true, "what": true, "which": true, "is": true,
	"are": true, "was": true, "were": true, "find": true, "search": true,
	"using": true, "use": true, "by": true, "from": true, "that": true,
	"this": true, "it": true, "you": true, "i": true,
}

var smartSearchTokenPattern = regexp.MustCompile(`[\p{L}\p{N}_-]+`)

// NewSearchSkillsTool returns the search_skills agent tool.
func NewSearchSkillsTool(all []*skills.Skill, disabledSkills []string) fantasy.AgentTool {
	entries := SmartSearchEntriesFromSkills(all, disabledSkills)
	return fantasy.NewAgentTool("search_skills",
		"Find skills by keyword when prior matches do not cover the task. Reuse results across turns. Read each matching SKILL.md with view before acting unless already in context.",
		func(ctx context.Context, params SearchSkillsParams, _ fantasy.ToolCall) (fantasy.ToolResponse, error) {
			return fantasy.NewTextResponse(smartSearchRun(entries, params.Query, params.Limit)), nil
		})
}

// NewSearchMCPTool returns the search_mcp agent tool.
func NewSearchMCPTool(entries []SmartSearchEntry) fantasy.AgentTool {
	return fantasy.NewAgentTool("search_mcp",
		"Find MCP tools by server, capability or exact name. Matching tools become callable with their JSON parameters. Use visible tools directly across turns. Search only for missing capabilities.",
		func(ctx context.Context, params SearchMCPParams, _ fantasy.ToolCall) (fantasy.ToolResponse, error) {
			return smartSearchToolResponse(entries, params.Query, params.Limit), nil
		})
}

// NewSearchToolsTool returns the search_tools agent tool.
func NewSearchToolsTool(entries []SmartSearchEntry) fantasy.AgentTool {
	names := make([]string, 0, len(entries))
	for _, entry := range entries {
		names = append(names, entry.Name)
	}
	slices.Sort(names)
	description := "Find tools by keyword or exact name to load their parameters. Use visible tools directly across turns. Search only for missing capabilities."
	if len(names) > 0 {
		description += " Available: " + strings.Join(names, ", ")
	}
	return fantasy.NewAgentTool("search_tools", description,
		func(ctx context.Context, params SearchToolsParams, _ fantasy.ToolCall) (fantasy.ToolResponse, error) {
			return smartSearchToolResponse(entries, params.Query, params.Limit), nil
		})
}

// SmartSearchEntriesFromSkills converts available skills into searchable catalog entries.
func SmartSearchEntriesFromSkills(all []*skills.Skill, disabled []string) []SmartSearchEntry {
	available := skills.Filter(all, disabled)
	entries := make([]SmartSearchEntry, 0, len(available))
	for _, s := range available {
		if s.DisableModelInvocation {
			continue
		}
		instruction := "Read with view before acting: " + s.SkillFilePath
		entries = append(entries, SmartSearchEntry{
			Kind:        "skill",
			Name:        s.Name,
			Description: s.Description,
			Instruction: instruction,
		})
	}
	return entries
}

// SmartSearchEntriesFromTools converts a slice of fantasy.AgentTool instances
// into searchable catalog entries for tool-search mode.
func SmartSearchEntriesFromTools(all []fantasy.AgentTool) []SmartSearchEntry {
	entries := make([]SmartSearchEntry, 0, len(all))
	for _, tool := range all {
		info := tool.Info()
		if info.Name == "" {
			continue
		}
		entries = append(entries, SmartSearchEntry{
			Kind:        "tool",
			Name:        info.Name,
			Description: info.Description,
			Instruction: fmt.Sprintf("Call %s using its JSON parameters.", info.Name),
		})
	}
	return entries
}

func smartSearchMatches(entries []SmartSearchEntry, query string, limit int) []SmartSearchHit {
	if strings.TrimSpace(query) == "" {
		return nil
	}
	if limit <= 0 {
		limit = SmartSearchDefaultLimit
	}

	limit = min(limit, smartSearchMaxLimit)
	terms := smartSearchTerms(query)
	query = strings.ToLower(strings.TrimSpace(query))
	if len(terms) == 0 {
		if !smartSearchTokenPattern.MatchString(query) {
			return nil
		}
		terms = []string{query}
	}
	var matches []SmartSearchHit
	for _, entry := range entries {
		name := strings.ToLower(entry.Name)
		description := strings.ToLower(entry.Description)
		score := 0
		for _, term := range terms {
			switch {
			case strings.Contains(name, term):
				score += 4
			case strings.Contains(description, term):
				score++
			}
		}
		if name == query {
			score += 5 * len(terms)
		}
		if score > 0 {
			matches = append(matches, SmartSearchHit{Entry: entry, score: score})
		}
	}
	slices.SortStableFunc(matches, func(a, b SmartSearchHit) int {
		if a.score != b.score {
			return b.score - a.score
		}
		return strings.Compare(a.Entry.Name, b.Entry.Name)
	})
	return matches[:min(limit, len(matches))]
}

func smartSearchToolResponse(entries []SmartSearchEntry, query string, limit int) fantasy.ToolResponse {
	var names []string
	matches := smartSearchMatches(entries, query, limit)
	for _, hit := range matches {
		names = append(names, hit.Entry.Name)
	}
	return fantasy.WithResponseMetadata(fantasy.NewTextResponse(formatSmartSearch(matches, query)), struct {
		DiscoveredTools []string `json:"discovered_tools"`
	}{names})
}

func smartSearchRun(entries []SmartSearchEntry, query string, limit int) string {
	return formatSmartSearch(smartSearchMatches(entries, query, limit), query)
}

func formatSmartSearch(matches []SmartSearchHit, query string) string {
	query = strings.TrimSpace(query)
	if query == "" {
		return "No query provided. Provide a keyword or short phrase to search for."
	}
	var sb strings.Builder

	if len(matches) == 0 {
		sb.WriteString("No matches found.\n")
		sb.WriteString("Try a broader keyword, a different noun, or search another category (skills, MCP tools, built-in tools).\n")
		return sb.String()
	}
	for i, hit := range matches {
		fmt.Fprintf(&sb, "\n%d. %s %s\n", i+1, hit.Entry.Kind, hit.Entry.Name)
		if hit.Entry.Description != "" {
			fmt.Fprintf(&sb, "   Description: %s\n", summarizeSmartSearchText(hit.Entry.Description, 160))
		}
		if instruction := hit.Entry.Instruction; instruction != "" {
			if hit.Entry.Kind != "skill" {
				instruction = summarizeSmartSearchText(instruction, 240)
			}
			fmt.Fprintf(&sb, "   How to use: %s\n", instruction)
		}
	}
	return sb.String()
}

func smartSearchTerms(query string) []string {
	query = strings.ToLower(query)
	var terms []string
	for _, token := range smartSearchTokenPattern.FindAllString(query, -1) {
		if token == "-" || len(token) < 2 {
			continue
		}
		if smartSearchStopWords[token] {
			continue
		}
		terms = append(terms, token)
	}
	slices.SortFunc(terms, func(a, b string) int {
		if len(a) == len(b) {
			return strings.Compare(a, b)
		}
		return len(b) - len(a)
	})
	return terms
}

func summarizeSmartSearchText(text string, limit int) string {
	text = strings.Join(strings.Fields(text), " ")
	if limit <= 0 || len(text) <= limit {
		return text
	}
	runes := []rune(text)
	if len(runes) <= limit {
		return text
	}
	return string(runes[:limit]) + "…"
}
