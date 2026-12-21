package customagents

import (
	"strings"
	"testing"

	"github.com/SpherePrime/CLI/vendordeps/stretchr/testify/require"
)

func TestSwarmPromptsUseEnglishAndPreserveSuppliedData(t *testing.T) {
	goal := "Цель роевого запуска: \"ship safely\"."
	task := "Сделай deployment без изменений в этом тексте."
	output := "Отчёт воркера содержит русский текст и parser.go:42"
	results := []SwarmWorkerResult{{Name: "Custom label", Slug: "worker", Status: RunPassed, Task: task, Output: output}}
	verifierPrompt := buildSwarmVerifierPrompt(goal, "Acceptance criterion", "[PASS] checks", results, "Контекст доски")
	require.Contains(t, verifierPrompt, "Review the combined results from the swarm workers")
	require.Contains(t, verifierPrompt, goal)
	require.Contains(t, verifierPrompt, task)
	require.Contains(t, verifierPrompt, output)
	require.Contains(t, verifierPrompt, "Acceptance criteria, preserved verbatim:")
	require.Contains(t, verifierPrompt, "VERDICT: PASS")
	require.Contains(t, buildSwarmSynthesizerPrompt(goal, results, "Контекст доски"), "Combine the verified results")
	require.Contains(t, buildSwarmSynthesizerPrompt(goal, results, "Контекст доски"), output)
}

func TestInternalAgentPromptsUseEnglishAndPreserveSuppliedData(t *testing.T) {
	task := "  Сохрани точный текст task: \"ship feature\".  \n"
	workerOutput := "Проверено: ошибка в parser.go:42"
	verifierPrompt := buildVerifierPrompt(CustomAgent{
		Name:               "Verifier label",
		Slug:               "strict-verifier",
		AcceptanceCriteria: "Criterion: all checks pass",
	}, task, workerOutput, "[PASS] go test ./...")

	require.Contains(t, verifierPrompt, "Review the result produced by agent")
	require.Contains(t, verifierPrompt, task)
	require.Contains(t, verifierPrompt, workerOutput)
	require.Contains(t, verifierPrompt, "Acceptance criteria:")
	require.Contains(t, verifierPrompt, "Deterministic check report:")
	require.Contains(t, verifierPrompt, "VERDICT: PASS")

	goal := "Сохрани цель без перевода: \"deliver safely\"."
	feedback := "Комментарий ревьюера: keep the API stable."
	missionPrompt := buildMissionPlanPrompt(Mission{Mode: MissionModeOrchestrator, Goal: goal}, feedback)
	require.Contains(t, missionPrompt, "Create a clear implementation plan")
	require.Contains(t, missionPrompt, goal)
	require.Contains(t, missionPrompt, feedback)

	initialPrompt := buildInitialPrompt(CustomAgent{}, task, "+ untouched user data")
	require.Contains(t, initialPrompt, strings.TrimSpace(task))
	require.Contains(t, initialPrompt, "Monitoring changes:")
	require.Contains(t, initialPrompt, "+ untouched user data")
	require.True(t, strings.HasPrefix(initialPrompt, task+"\n\nMonitoring changes:"))
}
