package customagents

import (
	"context"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/SpherePrime/CLI/vendordeps/stretchr/testify/require"
)

type missionStubExecutor struct {
	calls []ExecuteRequest
}

func (m *missionStubExecutor) Execute(_ context.Context, req ExecuteRequest) (ExecuteResult, error) {
	m.calls = append(m.calls, req)
	if req.Agent.Role == RoleVerifier {
		return ExecuteResult{OutputText: "VERDICT: PASS\nВсе критерии выполнены."}, nil
	}
	if req.Agent.Role == RoleOrchestrator {
		return ExecuteResult{
			OutputText: "1. Архитектура StateGraph\nСоздать SQLite-чекпоинты и API.\n\n2. Панель Центра оркестрации\nРеализовать Hive-граф и inline-комментарии.\n\n3. Интеграционные тесты\nПроверить все режимы и регрессии.",
		}, nil
	}
	return ExecuteResult{OutputText: "Трек выполнен успешно: " + req.Agent.Name}, nil
}

type missionStubModels struct{}

func (missionStubModels) ListAvailableModels(_ context.Context) ([]ModelOption, error) {
	return []ModelOption{
		{ProviderID: "anthropic", ModelID: "claude-opus-4.6", Name: "Claude Opus 4.6", Tier: TierFlagship, CanReason: true, ReasoningLevels: []string{"low", "medium", "high"}},
		{ProviderID: "anthropic", ModelID: "claude-sonnet-4.6", Name: "Claude Sonnet 4.6", Tier: TierBalanced, CanReason: true, ReasoningLevels: []string{"low", "medium", "high"}},
	}, nil
}

func waitForMissionStatus(t *testing.T, svc *Service, missionID string, want string) MissionDetail {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		detail, err := svc.GetMissionDetail(t.Context(), missionID)
		require.NoError(t, err)
		if detail.Mission.Status == want {
			return detail
		}
		time.Sleep(25 * time.Millisecond)
	}
	detail, err := svc.GetMissionDetail(t.Context(), missionID)
	require.NoError(t, err)
	require.Equal(t, want, detail.Mission.Status)
	return detail
}

func TestParseMissionCommand(t *testing.T) {
	mode, goal := ParseMissionCommand("/swarm переделать оркестратор", "")
	require.Equal(t, MissionModeSwarm, mode)
	require.Equal(t, "переделать оркестратор", goal)

	mode, goal = ParseMissionCommand("/boost починить гонку", MissionModeOrchestrator)
	require.Equal(t, MissionModeBoost, mode)
	require.Equal(t, "починить гонку", goal)

	mode, goal = ParseMissionCommand("/teamwork большой релиз", "")
	require.Equal(t, MissionModeTeamwork, mode)
	require.Equal(t, "большой релиз", goal)

	mode, goal = ParseMissionCommand("простая задача", MissionModePlan)
	require.Equal(t, MissionModePlan, mode)
	require.Equal(t, "простая задача", goal)
}

func TestMissionLifecycleReviewCommentsCheckpointsAndSwarm(t *testing.T) {
	store, err := OpenStore(filepath.Join(t.TempDir(), "custom_agents.db"))
	require.NoError(t, err)
	defer store.Close()
	require.NoError(t, store.EnsureDefaults(t.Context()))

	exec := &missionStubExecutor{}
	svc := NewService(store, exec, missionStubModels{}, nil)
	defer svc.Stop()

	asyncFalse := false
	detail, err := svc.StartMission(t.Context(), CreateMissionRequest{
		Goal:          "/swarm Построить Центр оркестрации",
		WorkspacePath: "/repo/cli",
		ReviewPolicy:  ReviewPolicyRequestReview,
		Async:         &asyncFalse,
	})
	require.NoError(t, err)
	require.Equal(t, MissionModeSwarm, detail.Mission.Mode)
	require.Equal(t, MissionStatusAwaitingReview, detail.Mission.Status)
	require.GreaterOrEqual(t, len(detail.Artifacts), 2)
	require.GreaterOrEqual(t, len(detail.Checkpoints), 2)

	inbox, err := svc.GetInbox(t.Context())
	require.NoError(t, err)
	require.Equal(t, 1, inbox.TotalUnread)
	require.Len(t, inbox.NeedsReview, 1)

	var planArtifact MissionArtifact
	for _, a := range detail.Artifacts {
		if a.Kind == ArtifactKindPlan {
			planArtifact = a
		}
	}
	require.NotEmpty(t, planArtifact.ID)

	cmt, err := svc.AddMissionComment(t.Context(), detail.Mission.ID, AddArtifactCommentRequest{
		ArtifactID: planArtifact.ID,
		SectionID:  "sec-1",
		Body:       "Добавить автоматическую очистку worktree",
	})
	require.NoError(t, err)
	require.Equal(t, CommentStatusOpen, cmt.Status)

	_, err = svc.RequestMissionChanges(t.Context(), detail.Mission.ID, "Учти комментарий по worktree")
	require.NoError(t, err)
	revised := waitForMissionStatus(t, svc, detail.Mission.ID, MissionStatusAwaitingReview)
	require.NotEmpty(t, revised.Comments)
	require.Equal(t, CommentStatusAddressed, revised.Comments[0].Status)

	entry, err := svc.SendMissionMessage(t.Context(), detail.Mission.ID, MissionMessageRequest{
		Body: "@worker-ui проверь светлую тему",
	})
	require.NoError(t, err)
	require.Equal(t, "worker-ui", entry.ToAgentID)

	_, err = svc.ApproveMission(t.Context(), detail.Mission.ID, "План отличный, запускаем")
	require.NoError(t, err)
	completed := waitForMissionStatus(t, svc, detail.Mission.ID, MissionStatusCompleted)
	require.Equal(t, MissionPhaseDone, completed.Mission.CurrentPhase)
	require.NotEmpty(t, completed.Mission.GraphSteps)

	hasWalkthrough := false
	for _, a := range completed.Artifacts {
		if a.Kind == ArtifactKindWalkthrough && strings.Contains(a.Content, "Walkthrough") {
			hasWalkthrough = true
		}
	}
	require.True(t, hasWalkthrough)

	restored, err := svc.RestoreMissionCheckpoint(t.Context(), detail.Mission.ID, 2)
	require.NoError(t, err)
	require.Equal(t, 2, restored.Mission.CurrentCheckpointSeq)
	require.Equal(t, MissionStatusAwaitingReview, restored.Mission.Status)

	pgDetail, err := svc.StartMission(t.Context(), CreateMissionRequest{
		Goal:         "/boost Разобрать гонку SSE",
		IsPlayground: true,
		ReviewPolicy: ReviewPolicyAlwaysProceed,
		Async:        &asyncFalse,
	})
	require.NoError(t, err)
	require.Equal(t, MissionStatusCompleted, pgDetail.Mission.Status)
	require.True(t, pgDetail.Mission.IsPlayground)

	promoted, err := svc.PromotePlaygroundMission(t.Context(), pgDetail.Mission.ID, "/repo/cli")
	require.NoError(t, err)
	require.False(t, promoted.IsPlayground)
	require.Equal(t, "/repo/cli", promoted.WorkspacePath)
}

func TestMissionExplicitModelsAndPlaygroundIsolation(t *testing.T) {
	store, err := OpenStore(filepath.Join(t.TempDir(), "custom_agents.db"))
	require.NoError(t, err)
	defer store.Close()
	require.NoError(t, store.EnsureDefaults(t.Context()))

	exec := &missionStubExecutor{}
	svc := NewService(store, exec, missionStubModels{}, nil)
	defer svc.Stop()

	asyncFalse := false
	detail, err := svc.StartMission(t.Context(), CreateMissionRequest{
		Goal:          "Быстрый изолированный эксперимент",
		IsPlayground:  true,
		ReviewPolicy:  ReviewPolicyAlwaysProceed,
		PlannerModel:  "anthropic/claude-opus-4.6",
		ExecutorModel: "anthropic/claude-sonnet-4.6",
		VerifierModel: "anthropic/claude-opus-4.6",
		Async:         &asyncFalse,
	})
	require.NoError(t, err)
	require.Equal(t, MissionStatusCompleted, detail.Mission.Status)
	require.True(t, detail.Mission.IsPlayground)
	require.NotEmpty(t, detail.Mission.WorkspacePath)
	require.Equal(t, "claude-opus-4.6", detail.Mission.PlannerModel)
	require.Equal(t, "claude-sonnet-4.6", detail.Mission.ExecutorModel)
	require.Equal(t, "claude-opus-4.6", detail.Mission.VerifierModel)
	require.GreaterOrEqual(t, len(detail.Runs), 3)
}
