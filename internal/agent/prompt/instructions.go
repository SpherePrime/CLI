package prompt

import (
	"slices"

	"github.com/SpherePrime/CLI/internal/config"
)

func promptAllowedTools(cfg config.Config, promptName string) []string {
	agentName := map[string]string{
		"coder":   config.AgentGeneral,
		"code":    config.AgentCode,
		"task":    config.AgentTask,
		"plan":    config.AgentPlan,
		"explore": config.AgentExplore,
		"review":  config.AgentReview,
	}[promptName]
	return cfg.Agents[agentName].AllowedTools
}

func instructionToolsAvailable(cfg config.Config, promptName string) bool {
	allowed := promptAllowedTools(cfg, promptName)
	return slices.Contains(allowed, "search_instructions") && slices.Contains(allowed, "read_instruction")
}
