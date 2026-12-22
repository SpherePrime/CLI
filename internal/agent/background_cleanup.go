package agent

import (
	"regexp"
	"strings"

	"github.com/SpherePrime/CLI/internal/agent/tools"
	"github.com/SpherePrime/CLI/internal/shell"
	"github.com/SpherePrime/CLI/vendordeps/fantasy"
)

var backgroundWaitMessage = regexp.MustCompile(`(?i)(?:^|[.!?;,:—]\s+)(?:i(?:'m| am)?\s+)?(?:waiting (?:for|on) |still running |(?:will |'ll )?(?:resume|continue) (?:when|once|as soon as) |жду |ожидаю |дождусь |продолжу (?:после|когда|как только))`)

func awaitingBackgroundResult(output string) bool {
	output = strings.TrimSpace(output)
	return waitingReport.MatchString(output) || (len([]rune(output)) <= 300 && backgroundWaitMessage.MatchString(output))
}

func stopSessionBackgroundWork(sessionID string) {
	if sessionID == "" {
		return
	}
	shell.GetBackgroundShellManager().StopSession(sessionID)
	tools.StopSessionBackgroundMCPJobs(sessionID)
}

func (c *coordinator) finishBackgroundWork(sessionID string, result *fantasy.AgentResult, runErr error) {
	if runErr == nil && (result == nil || waitingForTeamNotice(result.Steps) || awaitingBackgroundResult(result.Response.Content.Text())) {
		return
	}
	if !c.isSessionAgentBusy(sessionID) && !c.backgroundAgentsBusy(sessionID) {
		stopSessionBackgroundWork(sessionID)
	}
}
