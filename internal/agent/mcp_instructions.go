package agent

import (
	"github.com/SpherePrime/CLI/internal/agent/tools/mcp"
	"github.com/SpherePrime/CLI/internal/config"
)

type mcpInstruction struct {
	Server string
	Text   string
}

func connectedMCPInstructions(states map[string]mcp.ClientInfo, agent config.Agent) []mcpInstruction {
	var instructions []mcpInstruction
	for name, server := range states {
		if !agentAllowsMCPServer(agent, name) {
			continue
		}
		if server.State != mcp.StateConnected || server.Client == nil {
			continue
		}
		result := server.Client.InitializeResult()
		if result == nil || result.Instructions == "" {
			continue
		}
		instructions = append(instructions, mcpInstruction{Server: name, Text: result.Instructions})
	}
	return instructions
}
