package agent

import (
	"fmt"
	"maps"
	"slices"
	"strings"

	"github.com/SpherePrime/CLI/internal/agent/tools/mcp"
	"github.com/SpherePrime/CLI/internal/config"
	"github.com/SpherePrime/CLI/vendordeps/fantasy"
)

type toolSnapshot struct {
	tools   []fantasy.AgentTool
	catalog mcpCatalog
}

func snapshotTools(tools []fantasy.AgentTool, agent config.Agent) toolSnapshot {
	return toolSnapshot{
		tools:   slices.Clone(tools),
		catalog: buildMCPCatalog(tools, agent, mcp.GetStates()),
	}
}

type mcpCatalog struct {
	prompt       string
	instructions map[string]string
}

func buildMCPCatalog(all []fantasy.AgentTool, agent config.Agent, states map[string]mcp.ClientInfo) mcpCatalog {
	if agent.ID == config.AgentDesigner {
		return mcpCatalog{}
	}
	smart, resources := false, false
	servers := map[string][]string{}
	for _, tool := range all {
		if external, ok := mcpIdentity(tool); ok {
			name := external.MCP()
			if agentAllowsMCPServer(agent, name) {
				servers[name] = append(servers[name], external.MCPToolName())
			}
			continue
		}
		switch tool.Info().Name {
		case "search_mcp":
			smart = true
		case "list_mcp_resources":
			resources = true
		}
	}
	if resources {
		for name, state := range states {
			if state.State == mcp.StateConnected && state.Counts.Resources > 0 && agentAllowsMCPServer(agent, name) && len(servers[name]) == 0 {
				servers[name] = nil
			}
		}
	}
	if len(servers) == 0 {
		return mcpCatalog{}
	}
	catalog := mcpCatalog{instructions: map[string]string{}}
	for _, instruction := range connectedMCPInstructions(states, agent) {
		if _, ok := servers[instruction.Server]; ok {
			catalog.instructions["mcp:"+instruction.Server] = instruction.Text
		}
	}
	var b strings.Builder
	b.WriteString("\n\n<mcp-servers>")
	if smart {
		b.WriteString("\nReuse visible tools. Use search_mcp only for missing tools. Examples are partial.")
	}
	if len(catalog.instructions) > 0 {
		b.WriteString(" For servers marked *, read instructions via read_tool_documentation with tool_name=mcp:<server> before first use.")
	}
	for _, name := range slices.Sorted(maps.Keys(servers)) {
		names := servers[name]
		slices.Sort(names)
		fmt.Fprintf(&b, "\n- %s", name)
		if _, ok := catalog.instructions["mcp:"+name]; ok {
			b.WriteByte('*')
		}
		if len(names) == 0 {
			b.WriteString(" (resources)")
			continue
		}
		fmt.Fprintf(&b, " (%d)", len(names))
		if smart {
			examples := strings.Join(names[:min(3, len(names))], ", ")
			fmt.Fprintf(&b, ": %s", groupSummary(examples, 80))
		}
	}
	b.WriteString("\n</mcp-servers>")
	catalog.prompt = b.String()
	return catalog
}

func (catalog mcpCatalog) addDocuments(scope string, documents map[string]toolDocument) {
	for name, content := range catalog.instructions {
		documents[name] = toolDocument{Name: name, Identity: name, Text: content, Revision: documentRevision(scope, content)}
	}
}
