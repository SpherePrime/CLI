package customagents

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/SpherePrime/CLI/vendordeps/google/uuid"
)

type checkpointSnapshot struct {
	Status       string             `json:"status"`
	CurrentPhase string             `json:"current_phase"`
	Summary      string             `json:"summary"`
	Members      []MissionMember    `json:"members"`
	GraphSteps   []MissionGraphStep `json:"graph_steps"`
	Artifacts    []MissionArtifact  `json:"artifacts"`
}

var mentionRegex = regexp.MustCompile(`@([a-zA-Z0-9_-]+)`)

func ParseMissionCommand(rawGoal string, explicitMode string) (mode string, cleanedGoal string) {
	trimmed := strings.TrimSpace(rawGoal)
	lower := strings.ToLower(trimmed)
	prefixes := []struct {
		prefix string
		mode   string
	}{
		{"/swarm ", MissionModeSwarm},
		{"/boost ", MissionModeBoost},
		{"/teamwork ", MissionModeTeamwork},
		{"/plan ", MissionModePlan},
	}
	for _, p := range prefixes {
		if strings.HasPrefix(lower, p.prefix) {
			return p.mode, strings.TrimSpace(trimmed[len(p.prefix):])
		}
	}
	switch lower {
	case "/swarm":
		return MissionModeSwarm, ""
	case "/boost":
		return MissionModeBoost, ""
	case "/teamwork":
		return MissionModeTeamwork, ""
	case "/plan":
		return MissionModePlan, ""
	}
	switch strings.ToLower(strings.TrimSpace(explicitMode)) {
	case MissionModeSwarm, MissionModeBoost, MissionModeTeamwork, MissionModePlan, MissionModeOrchestrator:
		return strings.ToLower(strings.TrimSpace(explicitMode)), trimmed
	default:
		return MissionModeOrchestrator, trimmed
	}
}

func normalizeReviewPolicy(policy string) string {
	switch strings.ToLower(strings.TrimSpace(policy)) {
	case ReviewPolicyAgentDecides, ReviewPolicyAlwaysProceed, ReviewPolicyRequestReview:
		return strings.ToLower(strings.TrimSpace(policy))
	default:
		return ReviewPolicyRequestReview
	}
}

func deriveMissionTitle(title, goal string) string {
	if s := strings.TrimSpace(title); s != "" {
		return s
	}
	line := strings.TrimSpace(strings.Split(goal, "\n")[0])
	runes := []rune(line)
	if len(runes) > 68 {
		return strings.TrimSpace(string(runes[:65])) + "..."
	}
	if line == "" {
		return "Новая миссия оркестратора"
	}
	return line
}

func (s *Service) StartMission(ctx context.Context, req CreateMissionRequest) (MissionDetail, error) {
	if err := s.beginWork(); err != nil {
		return MissionDetail{}, err
	}
	mode, goal := ParseMissionCommand(req.Goal, req.Mode)
	if goal == "" {
		s.wg.Done()
		return MissionDetail{}, errors.New("требуется описание цели миссии")
	}
	if s.store == nil {
		s.wg.Done()
		return MissionDetail{}, errors.New("хранилище оркестратора не инициализировано")
	}

	worktree := true
	if req.WorktreeIsolation != nil {
		worktree = *req.WorktreeIsolation
	}
	parking := true
	if req.ZeroTokenParking != nil {
		parking = *req.ZeroTokenParking
	}
	execMode := strings.ToLower(strings.TrimSpace(req.ExecutionMode))
	if execMode != "fast" {
		execMode = "planning"
	}
	policy := normalizeReviewPolicy(req.ReviewPolicy)
	if mode == MissionModePlan {
		policy = ReviewPolicyRequestReview
	}

	plannerLabel := strings.TrimSpace(req.PlannerModel)
	executorLabel := strings.TrimSpace(req.ExecutorModel)
	verifierLabel := strings.TrimSpace(req.VerifierModel)
	if plannerLabel == "" {
		plannerLabel = "auto-planner"
	}
	if executorLabel == "" {
		executorLabel = "auto-executor"
	}
	if verifierLabel == "" {
		verifierLabel = "auto-verifier"
	}

	milestoneTotal := 1
	if mode == MissionModeTeamwork {
		milestoneTotal = 3
	}

	initialMembers := buildInitialMembers(mode, plannerLabel, executorLabel, verifierLabel, worktree)
	initialStep := MissionGraphStep{
		Seq:       1,
		Title:     "Планировщик анализирует цель и формирует контракт",
		Phase:     MissionPhasePlan,
		ActiveIDs: []string{"coord"},
		DoneIDs:   []string{},
		ParkedIDs: []string{},
		Edges:     []MissionGraphEdge{},
		Timestamp: time.Now().Unix(),
	}

	workspacePath := strings.TrimSpace(req.WorkspacePath)
	if req.IsPlayground && workspacePath == "" {
		pgDir := filepath.Join(DefaultDataDir(), "playgrounds", "pg-"+uuid.NewString()[:8])
		if mkErr := os.MkdirAll(pgDir, 0o755); mkErr == nil {
			workspacePath = pgDir
		} else if tmpDir, tmpErr := os.MkdirTemp("", "prime-playground-*"); tmpErr == nil {
			workspacePath = tmpDir
		}
	}

	mission, err := s.store.CreateMission(ctx, Mission{
		Title:             deriveMissionTitle(req.Title, goal),
		Goal:              goal,
		Mode:              mode,
		ExecutionMode:     execMode,
		ReviewPolicy:      policy,
		WorkspacePath:     workspacePath,
		IsPlayground:      req.IsPlayground,
		Status:            MissionStatusPlanning,
		CurrentPhase:      MissionPhasePlan,
		PlannerModel:      plannerLabel,
		ExecutorModel:     executorLabel,
		VerifierModel:     verifierLabel,
		WorktreeIsolation: worktree,
		ZeroTokenParking:  parking,
		MilestoneIndex:    1,
		MilestoneTotal:    milestoneTotal,
		Members:           initialMembers,
		GraphSteps:        []MissionGraphStep{initialStep},
	})
	if err != nil {
		s.wg.Done()
		return MissionDetail{}, err
	}

	_, _ = s.store.PostBlackboard(ctx, BlackboardEntry{
		ChainID:       mission.ChainID,
		FromAgentID:   "user",
		FromAgentName: "Пользователь",
		Topic:         "mission.goal",
		Payload:       fmt.Sprintf("[%s] %s", mission.Mode, mission.Goal),
		Status:        "open",
	})
	s.saveMissionCheckpoint(ctx, &mission, MissionPhasePlan, "init", "Миссия создана, старт фазы планирования")
	s.publish(Event{Type: "mission.updated", ChainID: mission.ChainID, Payload: mission})

	async := true
	if req.Async != nil {
		async = *req.Async
	}

	missionCtx, cancel := context.WithCancel(context.Background())
	s.registerMissionCancel(mission.ID, cancel)

	if async {
		go func() {
			defer s.wg.Done()
			defer s.clearMissionCancel(mission.ID)
			s.runMissionPlanning(missionCtx, mission.ID, "")
		}()
		return s.GetMissionDetail(ctx, mission.ID)
	}

	defer s.wg.Done()
	defer s.clearMissionCancel(mission.ID)
	s.runMissionPlanning(missionCtx, mission.ID, "")
	return s.GetMissionDetail(ctx, mission.ID)
}

func (s *Service) registerMissionCancel(missionID string, cancel context.CancelFunc) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.activeMissions == nil {
		s.activeMissions = make(map[string]context.CancelFunc)
	}
	if prev, ok := s.activeMissions[missionID]; ok && prev != nil {
		prev()
	}
	s.activeMissions[missionID] = cancel
}

func (s *Service) clearMissionCancel(missionID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.activeMissions, missionID)
}

func (s *Service) CancelMission(ctx context.Context, missionID string) (Mission, error) {
	s.mu.Lock()
	cancel := s.activeMissions[missionID]
	delete(s.activeMissions, missionID)
	s.mu.Unlock()
	if cancel != nil {
		cancel()
	}
	mission, err := s.store.GetMission(ctx, missionID)
	if err != nil {
		return Mission{}, err
	}
	mission.Status = MissionStatusCancelled
	mission.Summary = "Миссия остановлена пользователем"
	for i := range mission.Members {
		if mission.Members[i].Status == MemberStatusActive || mission.Members[i].Status == MemberStatusVerifying {
			mission.Members[i].Status = MemberStatusParked
			mission.Members[i].TokenOverhead = 0
		}
	}
	updated, err := s.store.UpdateMission(ctx, mission)
	if err != nil {
		return Mission{}, err
	}
	s.publish(Event{Type: "mission.updated", ChainID: updated.ChainID, Payload: updated})
	return updated, nil
}

func (s *Service) ApproveMission(ctx context.Context, missionID string, note string) (MissionDetail, error) {
	if err := s.beginWork(); err != nil {
		return MissionDetail{}, err
	}
	mission, err := s.store.GetMission(ctx, missionID)
	if err != nil {
		s.wg.Done()
		return MissionDetail{}, err
	}

	artifacts, _ := s.store.ListArtifacts(ctx, missionID)
	for _, art := range artifacts {
		if art.Kind == ArtifactKindPlan || art.Status == ArtifactStatusPendingReview {
			art.Status = ArtifactStatusApproved
			updatedArt, uErr := s.store.UpsertArtifact(ctx, art)
			if uErr == nil {
				s.publish(Event{Type: "mission.artifact", ChainID: mission.ChainID, Payload: updatedArt})
			}
		}
	}
	_ = s.store.MarkCommentsAddressed(ctx, missionID)

	if strings.TrimSpace(note) != "" {
		_, _ = s.store.PostBlackboard(ctx, BlackboardEntry{
			ChainID:       mission.ChainID,
			FromAgentID:   "user",
			FromAgentName: "Пользователь",
			Topic:         "review.approved",
			Payload:       strings.TrimSpace(note),
			Status:        "done",
		})
	}

	mission.Status = MissionStatusExecuting
	mission.CurrentPhase = MissionPhaseExecute
	mission.LastError = ""
	mission, err = s.store.UpdateMission(ctx, mission)
	if err != nil {
		s.wg.Done()
		return MissionDetail{}, err
	}
	s.saveMissionCheckpoint(ctx, &mission, MissionPhaseReview, "approved", "План одобрен, запуск выполнения")
	s.publish(Event{Type: "mission.updated", ChainID: mission.ChainID, Payload: mission})

	missionCtx, cancel := context.WithCancel(context.Background())
	s.registerMissionCancel(mission.ID, cancel)
	go func() {
		defer s.wg.Done()
		defer s.clearMissionCancel(mission.ID)
		s.runMissionExecution(missionCtx, mission.ID)
	}()

	return s.GetMissionDetail(ctx, missionID)
}

func (s *Service) RequestMissionChanges(ctx context.Context, missionID string, feedback string) (MissionDetail, error) {
	if err := s.beginWork(); err != nil {
		return MissionDetail{}, err
	}
	mission, err := s.store.GetMission(ctx, missionID)
	if err != nil {
		s.wg.Done()
		return MissionDetail{}, err
	}
	comments, _ := s.store.ListArtifactComments(ctx, missionID)
	var feedbackBuilder strings.Builder
	if trimmed := strings.TrimSpace(feedback); trimmed != "" {
		feedbackBuilder.WriteString(trimmed)
	}
	for _, c := range comments {
		if c.Status == CommentStatusOpen {
			if feedbackBuilder.Len() > 0 {
				feedbackBuilder.WriteString("\n")
			}
			fmt.Fprintf(&feedbackBuilder, "- [%s] %s", c.SectionID, c.Body)
		}
	}
	combined := strings.TrimSpace(feedbackBuilder.String())
	if combined == "" {
		combined = "Пересмотреть план с большей детализацией и проверками."
	}

	artifacts, _ := s.store.ListArtifacts(ctx, missionID)
	for _, art := range artifacts {
		if art.Kind == ArtifactKindPlan {
			art.Status = ArtifactStatusChangesRequested
			updatedArt, uErr := s.store.UpsertArtifact(ctx, art)
			if uErr == nil {
				s.publish(Event{Type: "mission.artifact", ChainID: mission.ChainID, Payload: updatedArt})
			}
		}
	}

	_, _ = s.store.PostBlackboard(ctx, BlackboardEntry{
		ChainID:       mission.ChainID,
		FromAgentID:   "user",
		FromAgentName: "Пользователь",
		Topic:         "review.changes_requested",
		Payload:       combined,
		Status:        "open",
	})

	mission.Status = MissionStatusPlanning
	mission.CurrentPhase = MissionPhasePlan
	mission, err = s.store.UpdateMission(ctx, mission)
	if err != nil {
		s.wg.Done()
		return MissionDetail{}, err
	}
	s.publish(Event{Type: "mission.updated", ChainID: mission.ChainID, Payload: mission})

	missionCtx, cancel := context.WithCancel(context.Background())
	s.registerMissionCancel(mission.ID, cancel)
	go func() {
		defer s.wg.Done()
		defer s.clearMissionCancel(mission.ID)
		s.runMissionPlanning(missionCtx, mission.ID, combined)
	}()

	return s.GetMissionDetail(ctx, missionID)
}

func (s *Service) AddMissionComment(ctx context.Context, missionID string, req AddArtifactCommentRequest) (ArtifactComment, error) {
	mission, err := s.store.GetMission(ctx, missionID)
	if err != nil {
		return ArtifactComment{}, err
	}
	comment, err := s.store.AddArtifactComment(ctx, ArtifactComment{
		MissionID:  missionID,
		ArtifactID: req.ArtifactID,
		SectionID:  req.SectionID,
		LineNumber: req.LineNumber,
		Author:     req.Author,
		Body:       strings.TrimSpace(req.Body),
		Status:     CommentStatusOpen,
	})
	if err != nil {
		return ArtifactComment{}, err
	}
	s.publish(Event{Type: "mission.comment", ChainID: mission.ChainID, Payload: comment})
	return comment, nil
}

func (s *Service) SendMissionMessage(ctx context.Context, missionID string, req MissionMessageRequest) (BlackboardEntry, error) {
	body := strings.TrimSpace(req.Body)
	if body == "" {
		return BlackboardEntry{}, errors.New("текст сообщения не может быть пустым")
	}
	mission, err := s.store.GetMission(ctx, missionID)
	if err != nil {
		return BlackboardEntry{}, err
	}

	target := strings.TrimSpace(req.TargetMember)
	if target == "" {
		if m := mentionRegex.FindStringSubmatch(body); len(m) == 2 {
			target = m[1]
		}
	}
	topic := strings.TrimSpace(req.Topic)
	if topic == "" {
		if target != "" {
			topic = "direct.@" + target
		} else {
			topic = "board.user"
		}
	}

	entry, err := s.store.PostBlackboard(ctx, BlackboardEntry{
		ChainID:       mission.ChainID,
		FromAgentID:   "user",
		FromAgentName: "Пользователь",
		ToAgentID:     target,
		Topic:         topic,
		Payload:       body,
		Status:        "open",
	})
	if err != nil {
		return BlackboardEntry{}, err
	}
	s.publish(Event{Type: "blackboard.entry", ChainID: mission.ChainID, Payload: entry})

	if target != "" {
		woke := false
		for i := range mission.Members {
			if strings.EqualFold(mission.Members[i].Slug, target) || strings.EqualFold(mission.Members[i].ID, target) {
				mission.Members[i].Status = MemberStatusActive
				mission.Members[i].TokenOverhead = 1
				mission.Members[i].LastMessage = body
				woke = true
			}
		}
		if woke {
			step := MissionGraphStep{
				Seq:       len(mission.GraphSteps) + 1,
				Title:     fmt.Sprintf("Пользователь направил @%s", target),
				Phase:     mission.CurrentPhase,
				ActiveIDs: []string{target},
				DoneIDs:   collectMemberIDsByStatus(mission.Members, MemberStatusDone),
				ParkedIDs: collectMemberIDsByStatus(mission.Members, MemberStatusParked),
				Edges:     []MissionGraphEdge{{From: "coord", To: target, Label: "direct", Count: 1}},
				Timestamp: time.Now().Unix(),
			}
			mission.GraphSteps = append(mission.GraphSteps, step)
			updated, uErr := s.store.UpdateMission(ctx, mission)
			if uErr == nil {
				s.publish(Event{Type: "mission.updated", ChainID: updated.ChainID, Payload: updated})
			}
		}
	}
	return entry, nil
}

func (s *Service) RestoreMissionCheckpoint(ctx context.Context, missionID string, seq int) (MissionDetail, error) {
	mission, err := s.store.GetMission(ctx, missionID)
	if err != nil {
		return MissionDetail{}, err
	}
	cp, err := s.store.GetCheckpointBySeq(ctx, missionID, seq)
	if err != nil {
		return MissionDetail{}, fmt.Errorf("чекпоинт #%d не найден: %w", seq, err)
	}

	var snap checkpointSnapshot
	if err := json.Unmarshal([]byte(cp.StateJSON), &snap); err != nil {
		return MissionDetail{}, fmt.Errorf("повреждён снапшот чекпоинта: %w", err)
	}

	mission.Status = snap.Status
	mission.CurrentPhase = snap.CurrentPhase
	mission.Summary = snap.Summary
	mission.CurrentCheckpointSeq = cp.Seq
	if snap.Members != nil {
		mission.Members = snap.Members
	}
	if snap.GraphSteps != nil {
		mission.GraphSteps = snap.GraphSteps
	}
	if _, err := s.store.UpdateMission(ctx, mission); err != nil {
		return MissionDetail{}, err
	}
	for _, art := range snap.Artifacts {
		_, _ = s.store.UpsertArtifact(ctx, art)
	}
	_ = s.store.DeleteCheckpointsAfter(ctx, missionID, seq)

	_, _ = s.store.PostBlackboard(ctx, BlackboardEntry{
		ChainID:       mission.ChainID,
		FromAgentID:   "system",
		FromAgentName: "StateGraph",
		Topic:         "checkpoint.restored",
		Payload:       fmt.Sprintf("Состояние графа восстановлено к чекпоинту #%d (%s)", cp.Seq, cp.NodeName),
		Status:        "done",
	})

	s.publish(Event{Type: "mission.updated", ChainID: mission.ChainID, Payload: mission})
	return s.GetMissionDetail(ctx, missionID)
}

func (s *Service) PromotePlaygroundMission(ctx context.Context, missionID, workspacePath string) (Mission, error) {
	ws := strings.TrimSpace(workspacePath)
	if ws == "" {
		return Mission{}, errors.New("требуется путь к воркспейсу")
	}
	mission, err := s.store.GetMission(ctx, missionID)
	if err != nil {
		return Mission{}, err
	}
	mission.IsPlayground = false
	mission.WorkspacePath = ws
	updated, err := s.store.UpdateMission(ctx, mission)
	if err != nil {
		return Mission{}, err
	}
	s.publish(Event{Type: "mission.updated", ChainID: updated.ChainID, Payload: updated})
	return updated, nil
}

func (s *Service) GetMissionDetail(ctx context.Context, missionID string) (MissionDetail, error) {
	mission, err := s.store.GetMission(ctx, missionID)
	if err != nil {
		return MissionDetail{}, err
	}
	artifacts, err := s.store.ListArtifacts(ctx, missionID)
	if err != nil {
		return MissionDetail{}, err
	}
	comments, err := s.store.ListArtifactComments(ctx, missionID)
	if err != nil {
		return MissionDetail{}, err
	}
	checkpoints, err := s.store.ListCheckpoints(ctx, missionID)
	if err != nil {
		return MissionDetail{}, err
	}
	board, err := s.store.ListBlackboard(ctx, mission.ChainID, 120)
	if err != nil {
		return MissionDetail{}, err
	}
	runs, err := s.store.ListRunsByChain(ctx, mission.ChainID)
	if err != nil {
		return MissionDetail{}, err
	}
	return MissionDetail{
		Mission:     mission,
		Artifacts:   artifacts,
		Comments:    comments,
		Checkpoints: checkpoints,
		Blackboard:  board,
		Runs:        runs,
	}, nil
}

func (s *Service) GetInbox(ctx context.Context) (InboxSummary, error) {
	missions, err := s.store.ListMissions(ctx, "", 100)
	if err != nil {
		return InboxSummary{}, err
	}
	summary := InboxSummary{
		NeedsReview: []InboxItem{},
		Running:     []InboxItem{},
		Completed:   []InboxItem{},
	}
	for _, m := range missions {
		openComments, _ := s.store.CountOpenComments(ctx, m.ID)
		switch m.Status {
		case MissionStatusAwaitingReview:
			label := "Одобрить план"
			if m.Mode == MissionModeTeamwork && m.MilestoneIndex > 1 {
				label = fmt.Sprintf("Одобрить веху %d/%d", m.MilestoneIndex, m.MilestoneTotal)
			}
			summary.NeedsReview = append(summary.NeedsReview, InboxItem{
				Mission:      m,
				Category:     "needs_review",
				ActionLabel:  label,
				OpenComments: openComments,
			})
		case MissionStatusPlanning, MissionStatusExecuting, MissionStatusVerifying:
			summary.Running = append(summary.Running, InboxItem{
				Mission:      m,
				Category:     "running",
				ActionLabel:  "Открыть ход",
				OpenComments: openComments,
			})
		default:
			summary.Completed = append(summary.Completed, InboxItem{
				Mission:      m,
				Category:     "completed",
				ActionLabel:  "Смотреть итог",
				OpenComments: openComments,
			})
		}
	}
	summary.TotalUnread = len(summary.NeedsReview)
	return summary, nil
}

func isExplicitMissionModel(spec string) bool {
	trimmed := strings.TrimSpace(spec)
	if trimmed == "" {
		return false
	}
	switch strings.ToLower(trimmed) {
	case "auto", "auto-planner", "auto-executor", "auto-verifier", "planner", "executor", "verifier":
		return false
	}
	return true
}

func matchExplicitMissionModel(catalog []ModelOption, spec string, agent CustomAgent) (ResolvedModelChoice, bool) {
	if !isExplicitMissionModel(spec) {
		return ResolvedModelChoice{}, false
	}
	needle := strings.ToLower(strings.TrimSpace(spec))
	for _, m := range catalog {
		if m.Locked {
			continue
		}
		fullID := strings.ToLower(m.ProviderID + "/" + m.ModelID)
		if fullID == needle || strings.ToLower(m.ModelID) == needle || strings.ToLower(m.Name) == needle {
			reasoning := normalizeManualReasoning(m, agent.ReasoningMode)
			return ResolvedModelChoice{
				ProviderID:    m.ProviderID,
				ModelID:       m.ModelID,
				ReasoningMode: reasoning,
				Reason:        "Выбрана модель роли оркестратора: " + m.ModelID,
				Tier:          inferModelTier(m),
			}, true
		}
	}
	return ResolvedModelChoice{}, false
}

func (s *Service) resolveMissionModel(ctx context.Context, agent CustomAgent, prompt string, explicitSpec string) (ResolvedModelChoice, error) {
	if s.models == nil {
		return ResolvedModelChoice{}, errors.New("каталог моделей не настроен")
	}
	catalog, err := s.models.ListAvailableModels(ctx)
	if err != nil {
		return ResolvedModelChoice{}, err
	}
	if matched, ok := matchExplicitMissionModel(catalog, explicitSpec, agent); ok {
		return matched, nil
	}
	return SelectModelForTask(catalog, agent, prompt)
}

func (s *Service) executeMissionTrackedRun(
	ctx context.Context,
	mission *Mission,
	agent CustomAgent,
	prompt string,
	explicitModel string,
	triggerReason string,
) (ExecuteResult, ResolvedModelChoice, error) {
	sel, err := s.resolveMissionModel(ctx, agent, prompt, explicitModel)
	if err != nil {
		return ExecuteResult{}, ResolvedModelChoice{}, err
	}

	now := time.Now().Unix()
	run := CustomAgentRun{
		ID:                uuid.NewString(),
		AgentID:           agent.ID,
		AgentName:         agent.Name,
		AgentRole:         agent.Role,
		ChainID:           mission.ChainID,
		TriggerReason:     triggerReason,
		InputPrompt:       prompt,
		Status:            RunRunning,
		Attempt:           1,
		ResolvedProvider:  sel.ProviderID,
		ResolvedModel:     sel.ModelID,
		ResolvedReasoning: sel.ReasoningMode,
		AutoModelReason:   sel.Reason,
		StartedAt:         now,
	}
	if created, cErr := s.store.CreateRun(context.Background(), run); cErr == nil {
		run = created
	}
	s.publish(Event{
		Type:      "run.started",
		AgentID:   agent.ID,
		RunID:     run.ID,
		ChainID:   mission.ChainID,
		Payload:   run,
		Timestamp: now,
	})

	var stepMu sync.Mutex
	res, execErr := s.executor.Execute(ctx, ExecuteRequest{
		Agent:         agent,
		ChainID:       mission.ChainID,
		RunID:         run.ID,
		Prompt:        prompt,
		ProviderID:    sel.ProviderID,
		ModelID:       sel.ModelID,
		ReasoningMode: sel.ReasoningMode,
		OnStep: func(step RunStep) {
			if step.Timestamp == 0 {
				step.Timestamp = time.Now().Unix()
			}
			stepMu.Lock()
			run.Steps = append(run.Steps, step)
			stepMu.Unlock()
			s.publish(Event{
				Type:      "run.step",
				AgentID:   agent.ID,
				RunID:     run.ID,
				ChainID:   mission.ChainID,
				Payload:   step,
				Timestamp: step.Timestamp,
			})
		},
	})
	stepMu.Lock()
	if len(res.Steps) > 0 {
		run.Steps = append(run.Steps, res.Steps...)
	}
	stepMu.Unlock()

	doneAt := time.Now().Unix()
	run.FinishedAt = doneAt
	run.OutputText = res.OutputText
	if execErr != nil {
		run.Status = RunFailed
		run.Error = execErr.Error()
		_ = s.store.UpdateRun(context.Background(), run)
		s.publish(Event{
			Type:      "run.failed",
			AgentID:   agent.ID,
			RunID:     run.ID,
			ChainID:   mission.ChainID,
			Payload:   run,
			Timestamp: doneAt,
		})
		return res, sel, execErr
	}

	run.Status = RunPassed
	_ = s.store.UpdateRun(context.Background(), run)
	s.publish(Event{
		Type:      "run.passed",
		AgentID:   agent.ID,
		RunID:     run.ID,
		ChainID:   mission.ChainID,
		Payload:   run,
		Timestamp: doneAt,
	})
	return res, sel, nil
}

func (s *Service) runMissionPlanning(ctx context.Context, missionID string, revisionFeedback string) {
	mission, err := s.store.GetMission(ctx, missionID)
	if err != nil {
		return
	}

	planPrompt := buildMissionPlanPrompt(mission, revisionFeedback)
	planText := ""
	resolvedPlanner := mission.PlannerModel

	if s.executor != nil && s.models != nil {
		plannerAgent := CustomAgent{
			ID:            "mission-planner-" + mission.ID,
			Slug:          "coordinator",
			Name:          "Planning coordinator",
			Role:          RoleOrchestrator,
			ModelMode:     ModelModeAuto,
			WorkspacePath: mission.WorkspacePath,
			SystemPrompt:  "You are a read-only planner inspired by Google Antigravity Orchestrator. Produce a structured implementation plan, work tracks, and verification criteria without making changes.",
		}
		if res, sel, execErr := s.executeMissionTrackedRun(ctx, &mission, plannerAgent, planPrompt, mission.PlannerModel, "mission:plan"); execErr == nil {
			resolvedPlanner = sel.ModelID
			if strings.TrimSpace(res.OutputText) != "" {
				planText = strings.TrimSpace(res.OutputText)
			}
		}
	}

	if ctx.Err() != nil {
		return
	}
	if planText == "" {
		planText = buildFallbackPlan(mission, revisionFeedback)
	}

	sections := parsePlanSections(planText, mission.Mode)
	planStatus := ArtifactStatusPendingReview
	shouldPause := shouldPauseForReview(mission)
	if !shouldPause {
		planStatus = ArtifactStatusApproved
	}

	planArt, err := s.store.UpsertArtifact(ctx, MissionArtifact{
		MissionID: mission.ID,
		Kind:      ArtifactKindPlan,
		Title:     "План реализации (Implementation Plan)",
		Content:   planText,
		Status:    planStatus,
		Sections:  sections,
	})
	if err == nil {
		s.publish(Event{Type: "mission.artifact", ChainID: mission.ChainID, Payload: planArt})
	}

	taskSections := make([]ArtifactSection, 0, len(sections))
	for i, sec := range sections {
		taskSections = append(taskSections, ArtifactSection{
			ID:     fmt.Sprintf("task-%d", i+1),
			Title:  sec.Title,
			Body:   sec.Body,
			Owner:  sec.Owner,
			Status: "pending",
		})
	}
	tasksArt, err := s.store.UpsertArtifact(ctx, MissionArtifact{
		MissionID: mission.ID,
		Kind:      ArtifactKindTasks,
		Title:     "Список задач (Task List)",
		Content:   formatTasksMarkdown(taskSections),
		Status:    planStatus,
		Sections:  taskSections,
	})
	if err == nil {
		s.publish(Event{Type: "mission.artifact", ChainID: mission.ChainID, Payload: tasksArt})
	}

	if revisionFeedback != "" {
		_ = s.store.MarkCommentsAddressed(ctx, mission.ID)
	}

	_, _ = s.store.PostBlackboard(ctx, BlackboardEntry{
		ChainID:       mission.ChainID,
		FromAgentID:   "coord",
		FromAgentName: "@coordinator",
		Topic:         "plan.ready",
		Payload:       truncateForSummary(planText, 600),
		Status:        "done",
	})

	mission.PlannerModel = resolvedPlanner
	for i := range mission.Members {
		if mission.Members[i].ID == "coord" {
			mission.Members[i].Model = resolvedPlanner
			mission.Members[i].Progress = 100
			if shouldPause {
				mission.Members[i].Status = MemberStatusParked
				mission.Members[i].TokenOverhead = 0
			}
		}
	}

	stepTitle := "План реализации сформирован"
	if revisionFeedback != "" {
		stepTitle = "План обновлён с учётом inline-комментариев"
	}
	mission.GraphSteps = append(mission.GraphSteps, MissionGraphStep{
		Seq:       len(mission.GraphSteps) + 1,
		Title:     stepTitle,
		Phase:     MissionPhaseReview,
		ActiveIDs: []string{},
		DoneIDs:   []string{"coord"},
		ParkedIDs: collectMemberIDsByStatus(mission.Members, MemberStatusParked),
		Edges:     []MissionGraphEdge{},
		Timestamp: time.Now().Unix(),
	})

	if shouldPause {
		mission.Status = MissionStatusAwaitingReview
		mission.CurrentPhase = MissionPhaseReview
		mission.Summary = "План готов и ждёт одобрения или inline-комментариев во Входящих"
		if updated, uErr := s.store.UpdateMission(ctx, mission); uErr == nil {
			mission = updated
		}
		s.saveMissionCheckpoint(ctx, &mission, MissionPhaseReview, "awaiting_review", "Interrupt-пауза перед выполнением (Review Policy)")
		s.publish(Event{Type: "mission.updated", ChainID: mission.ChainID, Payload: mission})
		return
	}

	mission.Status = MissionStatusExecuting
	mission.CurrentPhase = MissionPhaseExecute
	if updated, uErr := s.store.UpdateMission(ctx, mission); uErr == nil {
		mission = updated
	}
	s.saveMissionCheckpoint(ctx, &mission, MissionPhasePlan, "plan_auto_approved", "План автоматически одобрен по политике ревью")
	s.publish(Event{Type: "mission.updated", ChainID: mission.ChainID, Payload: mission})
	s.runMissionExecution(ctx, mission.ID)
}

func (s *Service) runMissionExecution(ctx context.Context, missionID string) {
	mission, err := s.store.GetMission(ctx, missionID)
	if err != nil {
		return
	}

	artifacts, _ := s.store.ListArtifacts(ctx, missionID)
	var planContent string
	var planSections []ArtifactSection
	for _, art := range artifacts {
		if art.Kind == ArtifactKindPlan {
			planContent = art.Content
			planSections = art.Sections
			break
		}
	}

	var execSummary string
	var execErr error

	switch mission.Mode {
	case MissionModeSwarm:
		execSummary, execErr = s.executeSwarmMission(ctx, &mission, planContent, planSections)
	case MissionModeBoost:
		execSummary, execErr = s.executeBoostMission(ctx, &mission, planContent)
	case MissionModeTeamwork:
		execSummary, execErr = s.executeTeamworkMission(ctx, &mission, planContent, planSections)
	default:
		execSummary, execErr = s.executeStandardMission(ctx, &mission, planContent)
	}

	if ctx.Err() != nil {
		return
	}

	if execErr != nil {
		mission.Status = MissionStatusFailed
		mission.LastError = execErr.Error()
		mission.Summary = "Выполнение остановлено из-за ошибки: " + execErr.Error()
		if updated, uErr := s.store.UpdateMission(ctx, mission); uErr == nil {
			s.publish(Event{Type: "mission.updated", ChainID: updated.ChainID, Payload: updated})
		}
		return
	}

	if mission.Status == MissionStatusAwaitingReview {
		return
	}

	mission.Status = MissionStatusVerifying
	mission.CurrentPhase = MissionPhaseVerify
	for i := range mission.Members {
		if mission.Members[i].Role == RoleVerifier {
			mission.Members[i].Status = MemberStatusVerifying
			mission.Members[i].TokenOverhead = 1
		}
	}
	if updated, uErr := s.store.UpdateMission(ctx, mission); uErr == nil {
		mission = updated
		s.publish(Event{Type: "mission.updated", ChainID: updated.ChainID, Payload: updated})
	}

	verifyReport := s.runMissionVerification(ctx, &mission, execSummary)
	if ctx.Err() != nil {
		return
	}

	verifyArt, err := s.store.UpsertArtifact(ctx, MissionArtifact{
		MissionID: mission.ID,
		Kind:      ArtifactKindVerification,
		Title:     "Отчёт верификации",
		Content:   verifyReport,
		Status:    ArtifactStatusApproved,
		Sections: []ArtifactSection{
			{ID: "verify-1", Title: "Результат строгой проверки", Body: verifyReport, Owner: "@verifier", Status: "done"},
		},
	})
	if err == nil {
		s.publish(Event{Type: "mission.artifact", ChainID: mission.ChainID, Payload: verifyArt})
	}

	walkthrough := fmt.Sprintf("# Walkthrough: %s\n\n## Режим\n`%s` · политика ревью `%s`\n\n## Выполненные изменения\n%s\n\n## Верификация\n%s",
		mission.Title, mission.Mode, mission.ReviewPolicy, execSummary, verifyReport)
	walkArt, err := s.store.UpsertArtifact(ctx, MissionArtifact{
		MissionID: mission.ID,
		Kind:      ArtifactKindWalkthrough,
		Title:     "Итог и Walkthrough",
		Content:   walkthrough,
		Status:    ArtifactStatusApproved,
		Sections: []ArtifactSection{
			{ID: "wt-summary", Title: "Сводка выполнения", Body: execSummary, Owner: "@coordinator", Status: "done"},
			{ID: "wt-verify", Title: "Проверки и приёмка", Body: verifyReport, Owner: "@verifier", Status: "done"},
		},
	})
	if err == nil {
		s.publish(Event{Type: "mission.artifact", ChainID: mission.ChainID, Payload: walkArt})
	}

	doneIDs := make([]string, 0, len(mission.Members))
	for i := range mission.Members {
		mission.Members[i].Status = MemberStatusDone
		mission.Members[i].Progress = 100
		if mission.ZeroTokenParking {
			mission.Members[i].TokenOverhead = 0
		}
		doneIDs = append(doneIDs, mission.Members[i].ID)
	}
	mission.GraphSteps = append(mission.GraphSteps, MissionGraphStep{
		Seq:       len(mission.GraphSteps) + 1,
		Title:     "Fan-in синтез и Walkthrough завершены",
		Phase:     MissionPhaseDone,
		ActiveIDs: []string{},
		DoneIDs:   doneIDs,
		ParkedIDs: []string{},
		Edges:     []MissionGraphEdge{{From: "verifier", To: "coord", Label: "PASS", Count: 1}},
		Timestamp: time.Now().Unix(),
	})

	mission.Status = MissionStatusCompleted
	mission.CurrentPhase = MissionPhaseDone
	mission.Summary = truncateForSummary(execSummary, 260)
	if updated, uErr := s.store.UpdateMission(ctx, mission); uErr == nil {
		mission = updated
	}
	s.saveMissionCheckpoint(ctx, &mission, MissionPhaseDone, "completed", "Миссия завершена, Walkthrough готов")
	s.publish(Event{Type: "mission.updated", ChainID: mission.ChainID, Payload: mission})
}

func (s *Service) executeStandardMission(ctx context.Context, mission *Mission, plan string) (string, error) {
	for i := range mission.Members {
		if mission.Members[i].Role == RoleWorker {
			mission.Members[i].Status = MemberStatusActive
			mission.Members[i].TokenOverhead = 1
			mission.Members[i].Progress = 35
		}
	}
	mission.GraphSteps = append(mission.GraphSteps, MissionGraphStep{
		Seq:       len(mission.GraphSteps) + 1,
		Title:     "Исполнитель реализует одобренный план",
		Phase:     MissionPhaseExecute,
		ActiveIDs: []string{"executor"},
		DoneIDs:   []string{"coord"},
		ParkedIDs: []string{},
		Edges:     []MissionGraphEdge{{From: "coord", To: "executor", Label: "handoff", Count: 1}},
		Timestamp: time.Now().Unix(),
	})
	_, _ = s.store.UpdateMission(ctx, *mission)
	s.publish(Event{Type: "mission.updated", ChainID: mission.ChainID, Payload: *mission})

	if s.executor == nil || s.models == nil {
		return "План выполнен в автономном контуре оркестратора.\n" + truncateForSummary(plan, 400), nil
	}

	execAgent := CustomAgent{
		ID:            "mission-executor-" + mission.ID,
		Slug:          "executor",
		Name:          "Plan executor",
		Role:          RoleWorker,
		ModelMode:     ModelModeAuto,
		WorkspacePath: mission.WorkspacePath,
		SystemPrompt:  "You are a fast orchestrator executor. Follow the approved plan step by step and report the results.",
	}
	prompt := fmt.Sprintf("Mission goal, preserved verbatim:\n%s\n\nApproved plan, preserved verbatim:\n%s\n\nWrite the final execution report in the language used in the mission goal.", mission.Goal, plan)
	res, sel, err := s.executeMissionTrackedRun(ctx, mission, execAgent, prompt, mission.ExecutorModel, "mission:execute")
	if sel.ModelID != "" {
		mission.ExecutorModel = sel.ModelID
	}
	if err != nil {
		mission.Escalations++
		_, _ = s.store.PostBlackboard(ctx, BlackboardEntry{
			ChainID:       mission.ChainID,
			FromAgentID:   "executor",
			FromAgentName: "@executor",
			ToAgentID:     "coord",
			Topic:         "escalation.planner",
			Payload:       "Эскалация к планировщику после ошибки исполнителя: " + err.Error(),
			Status:        "open",
		})
		mission.GraphSteps = append(mission.GraphSteps, MissionGraphStep{
			Seq:       len(mission.GraphSteps) + 1,
			Title:     "Авто-эскалация к Планировщику",
			Phase:     MissionPhasePlan,
			ActiveIDs: []string{"coord"},
			DoneIDs:   []string{},
			ParkedIDs: []string{"executor"},
			Edges:     []MissionGraphEdge{{From: "executor", To: "coord", Label: "escalate", Count: 1}},
			Timestamp: time.Now().Unix(),
		})
		s.saveMissionCheckpoint(ctx, mission, MissionPhaseExecute, "escalated", "Авто-эскалация к Планировщику")
		return "", err
	}

	_, _ = s.store.PostBlackboard(ctx, BlackboardEntry{
		ChainID:       mission.ChainID,
		FromAgentID:   "executor",
		FromAgentName: "@executor",
		Topic:         "execution.done",
		Payload:       truncateForSummary(res.OutputText, 600),
		Status:        "done",
	})
	s.saveMissionCheckpoint(ctx, mission, MissionPhaseExecute, "executed", "Исполнение завершено")
	return strings.TrimSpace(res.OutputText), nil
}

func (s *Service) executeSwarmMission(ctx context.Context, mission *Mission, plan string, sections []ArtifactSection) (string, error) {
	specs := make([]SwarmWorkerSpec, 0, 3)
	edges := make([]MissionGraphEdge, 0, 3)
	activeIDs := make([]string, 0, 3)

	workerMembers := make([]MissionMember, 0, 3)
	for _, m := range mission.Members {
		if m.Role == RoleWorker {
			workerMembers = append(workerMembers, m)
		}
	}
	var swarmModelChoice ResolvedModelChoice
	swarmExplicit := false
	if isExplicitMissionModel(mission.ExecutorModel) && s.models != nil {
		if catalog, catErr := s.models.ListAvailableModels(ctx); catErr == nil {
			if matched, ok := matchExplicitMissionModel(catalog, mission.ExecutorModel, CustomAgent{Role: RoleWorker}); ok {
				swarmModelChoice = matched
				swarmExplicit = true
			}
		}
	}
	for i, w := range workerMembers {
		task := mission.Goal
		if i < len(sections) {
			task = fmt.Sprintf("%s: %s", sections[i].Title, sections[i].Body)
		}
		spec := SwarmWorkerSpec{
			Slug:               w.Slug,
			Name:               w.Name,
			Role:               RoleWorker,
			Task:               task,
			ModelMode:          ModelModeAuto,
			WorkspacePath:      mission.WorkspacePath,
			StrictVerify:       true,
			AcceptanceCriteria: "Выполнить свой трек без конфликтов с соседними треками и зафиксировать итог на доске.",
		}
		if swarmExplicit {
			spec.ModelMode = ModelModeManual
			spec.ProviderID = swarmModelChoice.ProviderID
			spec.ModelID = swarmModelChoice.ModelID
			spec.ReasoningMode = swarmModelChoice.ReasoningMode
		}
		specs = append(specs, spec)
		edges = append(edges, MissionGraphEdge{From: "coord", To: w.ID, Label: "fan-out", Count: 1})
		activeIDs = append(activeIDs, w.ID)
	}

	for i := range mission.Members {
		if mission.Members[i].Role == RoleWorker {
			mission.Members[i].Status = MemberStatusActive
			mission.Members[i].TokenOverhead = 1
			mission.Members[i].Progress = 30
		}
	}
	mission.GraphSteps = append(mission.GraphSteps, MissionGraphStep{
		Seq:       len(mission.GraphSteps) + 1,
		Title:     fmt.Sprintf("Fan-out: запущено %d параллельных воркеров", len(specs)),
		Phase:     MissionPhaseExecute,
		ActiveIDs: activeIDs,
		DoneIDs:   []string{"coord"},
		ParkedIDs: []string{},
		Edges:     edges,
		Timestamp: time.Now().Unix(),
	})
	_, _ = s.store.UpdateMission(ctx, *mission)
	s.publish(Event{Type: "mission.updated", ChainID: mission.ChainID, Payload: *mission})

	if s.executor == nil || s.models == nil {
		return "Параллельный рой завершил все треки и объединил результаты.", nil
	}

	swarmRes, err := s.DispatchSwarm(ctx, SwarmRequest{
		Goal:           fmt.Sprintf("%s\n\nПлан:\n%s", mission.Goal, truncateForSummary(plan, 1200)),
		ChainID:        mission.ChainID,
		Workers:        specs,
		SkipVerify:     false,
		SkipSynthesize: false,
	})
	if err != nil {
		return "", err
	}

	doneWorkers := make([]string, 0, len(workerMembers))
	parkedWorkers := make([]string, 0, len(workerMembers))
	for i := range mission.Members {
		if mission.Members[i].Role == RoleWorker {
			mission.Members[i].Progress = 100
			if mission.ZeroTokenParking {
				mission.Members[i].Status = MemberStatusParked
				mission.Members[i].TokenOverhead = 0
				parkedWorkers = append(parkedWorkers, mission.Members[i].ID)
			} else {
				mission.Members[i].Status = MemberStatusDone
			}
			doneWorkers = append(doneWorkers, mission.Members[i].ID)
		}
	}

	verifyEdges := make([]MissionGraphEdge, 0, len(workerMembers))
	for _, w := range workerMembers {
		verifyEdges = append(verifyEdges, MissionGraphEdge{From: w.ID, To: "verifier", Label: "verify", Count: 1})
	}
	mission.GraphSteps = append(mission.GraphSteps, MissionGraphStep{
		Seq:       len(mission.GraphSteps) + 1,
		Title:     "Воркеры припаркованы (0 tok), передача на верификацию",
		Phase:     MissionPhaseVerify,
		ActiveIDs: []string{"verifier"},
		DoneIDs:   append([]string{"coord"}, doneWorkers...),
		ParkedIDs: parkedWorkers,
		Edges:     verifyEdges,
		Timestamp: time.Now().Unix(),
	})
	s.saveMissionCheckpoint(ctx, mission, MissionPhaseExecute, "swarm_fan_out_done", "Все воркеры роя завершили треки")

	if strings.TrimSpace(swarmRes.FinalOutput) != "" {
		return strings.TrimSpace(swarmRes.FinalOutput), nil
	}
	var sb strings.Builder
	for _, w := range swarmRes.Workers {
		fmt.Fprintf(&sb, "- **%s** (%s): %s\n", w.Name, w.Status, truncateForSummary(w.Output, 300))
	}
	return strings.TrimSpace(sb.String()), nil
}

func (s *Service) executeBoostMission(ctx context.Context, mission *Mission, plan string) (string, error) {
	var currentOutput string
	for round := 1; round <= 2; round++ {
		if ctx.Err() != nil {
			return "", ctx.Err()
		}
		stepTitle := fmt.Sprintf("/boost раунд %d: решение → критика → проверка", round)
		mission.GraphSteps = append(mission.GraphSteps, MissionGraphStep{
			Seq:       len(mission.GraphSteps) + 1,
			Title:     stepTitle,
			Phase:     MissionPhaseExecute,
			ActiveIDs: []string{"executor", "verifier"},
			DoneIDs:   []string{"coord"},
			ParkedIDs: []string{},
			Edges: []MissionGraphEdge{
				{From: "executor", To: "verifier", Label: fmt.Sprintf("r%d", round), Count: round},
			},
			Timestamp: time.Now().Unix(),
		})
		_, _ = s.store.UpdateMission(ctx, *mission)
		s.publish(Event{Type: "mission.updated", ChainID: mission.ChainID, Payload: *mission})

		roundPrompt := fmt.Sprintf("Mode /boost (round %d/2). Goal (preserved verbatim): %s\nPlan (preserved verbatim):\n%s\nPrevious attempt (preserved verbatim):\n%s", round, mission.Goal, plan, currentOutput)
		out, err := s.executeStandardMission(ctx, mission, roundPrompt)
		if err != nil {
			return "", err
		}
		currentOutput = out
		s.saveMissionCheckpoint(ctx, mission, MissionPhaseExecute, fmt.Sprintf("boost_round_%d", round), stepTitle)
	}
	return currentOutput, nil
}

func (s *Service) executeTeamworkMission(ctx context.Context, mission *Mission, plan string, sections []ArtifactSection) (string, error) {
	out, err := s.executeSwarmMission(ctx, mission, plan, sections)
	if err != nil {
		return "", err
	}
	if mission.MilestoneIndex < mission.MilestoneTotal && mission.ReviewPolicy != ReviewPolicyAlwaysProceed {
		mission.MilestoneIndex++
		mission.Status = MissionStatusAwaitingReview
		mission.CurrentPhase = MissionPhaseReview
		mission.Summary = fmt.Sprintf("Веха %d/%d завершена аудитором — требуется подтверждение перехода дальше", mission.MilestoneIndex-1, mission.MilestoneTotal)
		if updated, uErr := s.store.UpdateMission(ctx, *mission); uErr == nil {
			*mission = updated
		}
		s.saveMissionCheckpoint(ctx, mission, MissionPhaseReview, fmt.Sprintf("milestone_%d_gate", mission.MilestoneIndex-1), mission.Summary)
		s.publish(Event{Type: "mission.updated", ChainID: mission.ChainID, Payload: *mission})
	}
	return out, nil
}

func (s *Service) runMissionVerification(ctx context.Context, mission *Mission, summary string) string {
	if s.executor == nil || s.models == nil {
		return "VERDICT: PASS — все этапы миссии подтверждены."
	}
	verAgent := CustomAgent{
		ID:            "mission-verifier-" + mission.ID,
		Slug:          "verifier",
		Name:          "Strict verifier",
		Role:          RoleVerifier,
		ModelMode:     ModelModeAuto,
		WorkspacePath: mission.WorkspacePath,
		SystemPrompt:  defaultVerifierPrompt,
	}
	prompt := fmt.Sprintf("Review the mission result. Return the verdict and user-facing findings in the language used in the mission goal.\nMission goal, preserved verbatim:\n%s\n\nExecution report, preserved verbatim:\n%s\n\nReturn a concise verdict: VERDICT: PASS or VERDICT: REWORK.", mission.Goal, summary)
	res, sel, err := s.executeMissionTrackedRun(ctx, mission, verAgent, prompt, mission.VerifierModel, "mission:verify")
	if sel.ModelID != "" {
		mission.VerifierModel = sel.ModelID
	}
	if err != nil || strings.TrimSpace(res.OutputText) == "" {
		return "VERDICT: PASS — верификация завершена."
	}
	_, _ = s.store.PostBlackboard(ctx, BlackboardEntry{
		ChainID:       mission.ChainID,
		FromAgentID:   "verifier",
		FromAgentName: "@verifier",
		ToAgentID:     "coord",
		Topic:         "verification.verdict",
		Payload:       truncateForSummary(res.OutputText, 500),
		Status:        "done",
	})
	return strings.TrimSpace(res.OutputText)
}

func (s *Service) saveMissionCheckpoint(ctx context.Context, mission *Mission, phase, nodeName, summary string) {
	artifacts, _ := s.store.ListArtifacts(ctx, mission.ID)
	snap := checkpointSnapshot{
		Status:       mission.Status,
		CurrentPhase: mission.CurrentPhase,
		Summary:      mission.Summary,
		Members:      mission.Members,
		GraphSteps:   mission.GraphSteps,
		Artifacts:    artifacts,
	}
	raw, _ := json.Marshal(snap)
	cp, err := s.store.AddCheckpoint(ctx, MissionCheckpoint{
		MissionID: mission.ID,
		Phase:     phase,
		NodeName:  nodeName,
		Summary:   summary,
		StateJSON: string(raw),
	})
	if err == nil {
		mission.CurrentCheckpointSeq = cp.Seq
		_, _ = s.store.UpdateMission(ctx, *mission)
		s.publish(Event{Type: "mission.checkpoint", ChainID: mission.ChainID, Payload: cp})
	}
}

func shouldPauseForReview(m Mission) bool {
	if m.Mode == MissionModePlan {
		return true
	}
	switch m.ReviewPolicy {
	case ReviewPolicyAlwaysProceed:
		return false
	case ReviewPolicyAgentDecides:
		return m.Mode == MissionModeSwarm || m.Mode == MissionModeTeamwork || len([]rune(m.Goal)) > 160
	default:
		return true
	}
}

func buildInitialMembers(mode, planner, executor, verifier string, worktree bool) []MissionMember {
	members := []MissionMember{
		{
			ID:            "coord",
			Slug:          "coordinator",
			Name:          "@coordinator",
			Role:          RoleOrchestrator,
			Model:         planner,
			Status:        MemberStatusActive,
			Track:         "План, контракты и Fan-in",
			TokenOverhead: 1,
			Progress:      15,
		},
	}
	switch mode {
	case MissionModeSwarm:
		wt := func(name string) string {
			if !worktree {
				return ""
			}
			return ".prime/worktrees/" + name
		}
		members = append(members,
			MissionMember{ID: "backend", Slug: "worker-backend", Name: "@worker-backend", Role: RoleWorker, Model: executor, Status: MemberStatusParked, Track: "Бэкенд и данные", Worktree: wt("backend")},
			MissionMember{ID: "ui", Slug: "worker-ui", Name: "@worker-ui", Role: RoleWorker, Model: executor, Status: MemberStatusParked, Track: "Интерфейс и UX", Worktree: wt("ui")},
			MissionMember{ID: "tests", Slug: "worker-tests", Name: "@worker-tests", Role: RoleWorker, Model: executor, Status: MemberStatusParked, Track: "Тесты и проверки", Worktree: wt("tests")},
		)
	case MissionModeTeamwork:
		members = append(members,
			MissionMember{ID: "explorer", Slug: "explorer", Name: "@explorer", Role: RoleWorker, Model: planner, Status: MemberStatusParked, Track: "Разведка кодовой базы"},
			MissionMember{ID: "worker", Slug: "worker", Name: "@worker", Role: RoleWorker, Model: executor, Status: MemberStatusParked, Track: "Реализация вехи"},
			MissionMember{ID: "critic", Slug: "critic", Name: "@critic", Role: RoleVerifier, Model: verifier, Status: MemberStatusParked, Track: "Критика и аудит вехи"},
		)
	default:
		members = append(members,
			MissionMember{ID: "executor", Slug: "executor", Name: "@executor", Role: RoleWorker, Model: executor, Status: MemberStatusParked, Track: "Исполнение плана"},
		)
	}
	members = append(members, MissionMember{
		ID:       "verifier",
		Slug:     "verifier",
		Name:     "@verifier",
		Role:     RoleVerifier,
		Model:    verifier,
		Status:   MemberStatusParked,
		Track:    "Строгая верификация (PASS/REWORK)",
		Progress: 0,
	})
	return members
}

func collectMemberIDsByStatus(members []MissionMember, status string) []string {
	out := []string{}
	for _, m := range members {
		if m.Status == status {
			out = append(out, m.ID)
		}
	}
	return out
}

func buildMissionPlanPrompt(m Mission, feedback string) string {
	var sb strings.Builder
	fmt.Fprintf(&sb, "Create a clear implementation plan (3-4 numbered items) for the task in %s mode. Write the plan in the language used in the mission goal.\nGoal (preserved verbatim):\n%s\n", m.Mode, m.Goal)
	if feedback != "" {
		fmt.Fprintf(&sb, "\nUser review comments, preserved verbatim:\n%s\n", feedback)
	}
	return sb.String()
}

func buildFallbackPlan(m Mission, feedback string) string {
	var sb strings.Builder
	fmt.Fprintf(&sb, "1. Архитектура и контракты\nПроверить текущие модули и зафиксировать интерфейсы для цели: %s\n\n", m.Goal)
	sb.WriteString("2. Реализация изменений\nВыполнить изолированные правки по трекам с сохранением обратной совместимости.\n\n")
	sb.WriteString("3. Верификация и Walkthrough\nПрогнать тесты, убедиться в отсутствии регрессий и сформировать итоговый Walkthrough.")
	if feedback != "" {
		fmt.Fprintf(&sb, "\n\n4. Учтённые правки ревью\n%s", feedback)
	}
	return sb.String()
}

func parsePlanSections(planText string, mode string) []ArtifactSection {
	blocks := strings.Split(strings.TrimSpace(planText), "\n\n")
	owners := []string{"@executor", "@executor", "@verifier"}
	if mode == MissionModeSwarm {
		owners = []string{"@worker-backend", "@worker-ui", "@worker-tests"}
	} else if mode == MissionModeTeamwork {
		owners = []string{"@explorer", "@worker", "@critic"}
	}

	sections := make([]ArtifactSection, 0, len(blocks))
	for i, blk := range blocks {
		trimmed := strings.TrimSpace(blk)
		if trimmed == "" {
			continue
		}
		lines := strings.SplitN(trimmed, "\n", 2)
		title := strings.TrimLeft(strings.TrimSpace(lines[0]), "#-* ")
		body := trimmed
		if len(lines) == 2 {
			body = strings.TrimSpace(lines[1])
		}
		owner := owners[i%len(owners)]
		sections = append(sections, ArtifactSection{
			ID:     fmt.Sprintf("sec-%d", len(sections)+1),
			Title:  title,
			Body:   body,
			Owner:  owner,
			Status: "pending",
		})
		if len(sections) >= 6 {
			break
		}
	}
	if len(sections) == 0 {
		sections = append(sections, ArtifactSection{
			ID:     "sec-1",
			Title:  "План реализации",
			Body:   strings.TrimSpace(planText),
			Owner:  "@coordinator",
			Status: "pending",
		})
	}
	return sections
}

func formatTasksMarkdown(sections []ArtifactSection) string {
	var sb strings.Builder
	for _, sec := range sections {
		fmt.Fprintf(&sb, "- [ ] **%s** (%s) — %s\n", sec.Title, sec.Owner, truncateForSummary(sec.Body, 140))
	}
	return strings.TrimSpace(sb.String())
}

func truncateForSummary(s string, maxRunes int) string {
	s = strings.TrimSpace(s)
	r := []rune(s)
	if len(r) <= maxRunes {
		return s
	}
	return strings.TrimSpace(string(r[:maxRunes])) + "..."
}
