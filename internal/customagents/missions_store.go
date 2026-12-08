package customagents

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/SpherePrime/CLI/vendordeps/google/uuid"
)

func migrateMissions(conn *sql.DB) error {
	stmts := []string{
		`CREATE TABLE IF NOT EXISTS orchestrator_missions (
			id TEXT PRIMARY KEY,
			title TEXT NOT NULL,
			goal TEXT NOT NULL,
			mode TEXT NOT NULL DEFAULT 'orchestrator',
			execution_mode TEXT NOT NULL DEFAULT 'planning',
			review_policy TEXT NOT NULL DEFAULT 'request_review',
			workspace_path TEXT NOT NULL DEFAULT '',
			is_playground INTEGER NOT NULL DEFAULT 0,
			status TEXT NOT NULL DEFAULT 'planning',
			current_phase TEXT NOT NULL DEFAULT 'plan',
			current_checkpoint_seq INTEGER NOT NULL DEFAULT 0,
			chain_id TEXT NOT NULL DEFAULT '',
			planner_model TEXT NOT NULL DEFAULT '',
			executor_model TEXT NOT NULL DEFAULT '',
			verifier_model TEXT NOT NULL DEFAULT '',
			worktree_isolation INTEGER NOT NULL DEFAULT 1,
			zero_token_parking INTEGER NOT NULL DEFAULT 1,
			escalations INTEGER NOT NULL DEFAULT 0,
			milestone_index INTEGER NOT NULL DEFAULT 1,
			milestone_total INTEGER NOT NULL DEFAULT 1,
			summary TEXT NOT NULL DEFAULT '',
			last_error TEXT NOT NULL DEFAULT '',
			members_json TEXT NOT NULL DEFAULT '[]',
			graph_steps_json TEXT NOT NULL DEFAULT '[]',
			created_at INTEGER NOT NULL DEFAULT 0,
			updated_at INTEGER NOT NULL DEFAULT 0
		);`,
		`CREATE TABLE IF NOT EXISTS orchestrator_artifacts (
			id TEXT PRIMARY KEY,
			mission_id TEXT NOT NULL,
			kind TEXT NOT NULL,
			title TEXT NOT NULL,
			content TEXT NOT NULL DEFAULT '',
			status TEXT NOT NULL DEFAULT 'draft',
			sections_json TEXT NOT NULL DEFAULT '[]',
			created_at INTEGER NOT NULL DEFAULT 0,
			updated_at INTEGER NOT NULL DEFAULT 0
		);`,
		`CREATE TABLE IF NOT EXISTS orchestrator_comments (
			id TEXT PRIMARY KEY,
			mission_id TEXT NOT NULL,
			artifact_id TEXT NOT NULL,
			section_id TEXT NOT NULL DEFAULT '',
			line_number INTEGER NOT NULL DEFAULT 0,
			author TEXT NOT NULL DEFAULT 'user',
			body TEXT NOT NULL,
			status TEXT NOT NULL DEFAULT 'open',
			created_at INTEGER NOT NULL DEFAULT 0
		);`,
		`CREATE TABLE IF NOT EXISTS orchestrator_checkpoints (
			id TEXT PRIMARY KEY,
			mission_id TEXT NOT NULL,
			seq INTEGER NOT NULL,
			phase TEXT NOT NULL DEFAULT '',
			node_name TEXT NOT NULL DEFAULT '',
			summary TEXT NOT NULL DEFAULT '',
			state_json TEXT NOT NULL DEFAULT '{}',
			created_at INTEGER NOT NULL DEFAULT 0
		);`,
		`CREATE INDEX IF NOT EXISTS idx_orchestrator_missions_updated ON orchestrator_missions(updated_at DESC);`,
		`CREATE INDEX IF NOT EXISTS idx_orchestrator_missions_workspace ON orchestrator_missions(workspace_path, updated_at DESC);`,
		`CREATE INDEX IF NOT EXISTS idx_orchestrator_artifacts_mission ON orchestrator_artifacts(mission_id, created_at ASC);`,
		`CREATE INDEX IF NOT EXISTS idx_orchestrator_comments_mission ON orchestrator_comments(mission_id, created_at ASC);`,
		`CREATE INDEX IF NOT EXISTS idx_orchestrator_checkpoints_mission ON orchestrator_checkpoints(mission_id, seq ASC);`,
	}
	for _, stmt := range stmts {
		if _, err := conn.Exec(stmt); err != nil {
			return fmt.Errorf("migrate missions schema: %w", err)
		}
	}
	return nil
}

func (s *Store) CreateMission(ctx context.Context, m Mission) (Mission, error) {
	now := time.Now().Unix()
	if m.ID == "" {
		m.ID = "mission-" + uuid.NewString()
	}
	if m.ChainID == "" {
		m.ChainID = "chain-" + uuid.NewString()
	}
	if m.Mode == "" {
		m.Mode = MissionModeOrchestrator
	}
	if m.ExecutionMode == "" {
		m.ExecutionMode = "planning"
	}
	if m.ReviewPolicy == "" {
		m.ReviewPolicy = ReviewPolicyRequestReview
	}
	if m.Status == "" {
		m.Status = MissionStatusPlanning
	}
	if m.CurrentPhase == "" {
		m.CurrentPhase = MissionPhasePlan
	}
	if m.MilestoneIndex <= 0 {
		m.MilestoneIndex = 1
	}
	if m.MilestoneTotal <= 0 {
		m.MilestoneTotal = 1
	}
	if m.Members == nil {
		m.Members = []MissionMember{}
	}
	if m.GraphSteps == nil {
		m.GraphSteps = []MissionGraphStep{}
	}
	m.CreatedAt = now
	m.UpdatedAt = now

	membersRaw, err := json.Marshal(m.Members)
	if err != nil {
		return Mission{}, err
	}
	stepsRaw, err := json.Marshal(m.GraphSteps)
	if err != nil {
		return Mission{}, err
	}

	_, err = s.db.ExecContext(ctx, `
		INSERT INTO orchestrator_missions (
			id, title, goal, mode, execution_mode, review_policy, workspace_path,
			is_playground, status, current_phase, current_checkpoint_seq, chain_id,
			planner_model, executor_model, verifier_model, worktree_isolation, zero_token_parking,
			escalations, milestone_index, milestone_total, summary, last_error,
			members_json, graph_steps_json, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		m.ID, m.Title, m.Goal, m.Mode, m.ExecutionMode, m.ReviewPolicy, m.WorkspacePath,
		boolToInt(m.IsPlayground), m.Status, m.CurrentPhase, m.CurrentCheckpointSeq, m.ChainID,
		m.PlannerModel, m.ExecutorModel, m.VerifierModel, boolToInt(m.WorktreeIsolation), boolToInt(m.ZeroTokenParking),
		m.Escalations, m.MilestoneIndex, m.MilestoneTotal, m.Summary, m.LastError,
		string(membersRaw), string(stepsRaw), m.CreatedAt, m.UpdatedAt,
	)
	if err != nil {
		return Mission{}, fmt.Errorf("insert mission: %w", err)
	}
	return m, nil
}

func (s *Store) UpdateMission(ctx context.Context, m Mission) (Mission, error) {
	m.UpdatedAt = time.Now().Unix()
	if m.Members == nil {
		m.Members = []MissionMember{}
	}
	if m.GraphSteps == nil {
		m.GraphSteps = []MissionGraphStep{}
	}
	membersRaw, err := json.Marshal(m.Members)
	if err != nil {
		return Mission{}, err
	}
	stepsRaw, err := json.Marshal(m.GraphSteps)
	if err != nil {
		return Mission{}, err
	}
	res, err := s.db.ExecContext(ctx, `
		UPDATE orchestrator_missions SET
			title = ?, goal = ?, mode = ?, execution_mode = ?, review_policy = ?,
			workspace_path = ?, is_playground = ?, status = ?, current_phase = ?,
			current_checkpoint_seq = ?, planner_model = ?, executor_model = ?, verifier_model = ?,
			worktree_isolation = ?, zero_token_parking = ?, escalations = ?,
			milestone_index = ?, milestone_total = ?, summary = ?, last_error = ?,
			members_json = ?, graph_steps_json = ?, updated_at = ?
		WHERE id = ?`,
		m.Title, m.Goal, m.Mode, m.ExecutionMode, m.ReviewPolicy,
		m.WorkspacePath, boolToInt(m.IsPlayground), m.Status, m.CurrentPhase,
		m.CurrentCheckpointSeq, m.PlannerModel, m.ExecutorModel, m.VerifierModel,
		boolToInt(m.WorktreeIsolation), boolToInt(m.ZeroTokenParking), m.Escalations,
		m.MilestoneIndex, m.MilestoneTotal, m.Summary, m.LastError,
		string(membersRaw), string(stepsRaw), m.UpdatedAt, m.ID,
	)
	if err != nil {
		return Mission{}, fmt.Errorf("update mission: %w", err)
	}
	rows, _ := res.RowsAffected()
	if rows == 0 {
		return Mission{}, sql.ErrNoRows
	}
	return m, nil
}

func scanMission(scanner interface{ Scan(dest ...any) error }) (Mission, error) {
	var (
		m                                 Mission
		isPlayground, worktree, parking   int
		membersRaw, stepsRaw              string
	)
	if err := scanner.Scan(
		&m.ID, &m.Title, &m.Goal, &m.Mode, &m.ExecutionMode, &m.ReviewPolicy, &m.WorkspacePath,
		&isPlayground, &m.Status, &m.CurrentPhase, &m.CurrentCheckpointSeq, &m.ChainID,
		&m.PlannerModel, &m.ExecutorModel, &m.VerifierModel, &worktree, &parking,
		&m.Escalations, &m.MilestoneIndex, &m.MilestoneTotal, &m.Summary, &m.LastError,
		&membersRaw, &stepsRaw, &m.CreatedAt, &m.UpdatedAt,
	); err != nil {
		return Mission{}, err
	}
	m.IsPlayground = isPlayground != 0
	m.WorktreeIsolation = worktree != 0
	m.ZeroTokenParking = parking != 0
	if membersRaw != "" {
		_ = json.Unmarshal([]byte(membersRaw), &m.Members)
	}
	if m.Members == nil {
		m.Members = []MissionMember{}
	}
	if stepsRaw != "" {
		_ = json.Unmarshal([]byte(stepsRaw), &m.GraphSteps)
	}
	if m.GraphSteps == nil {
		m.GraphSteps = []MissionGraphStep{}
	}
	return m, nil
}

const selectMissionColumns = `
	id, title, goal, mode, execution_mode, review_policy, workspace_path,
	is_playground, status, current_phase, current_checkpoint_seq, chain_id,
	planner_model, executor_model, verifier_model, worktree_isolation, zero_token_parking,
	escalations, milestone_index, milestone_total, summary, last_error,
	members_json, graph_steps_json, created_at, updated_at
`

func (s *Store) GetMission(ctx context.Context, id string) (Mission, error) {
	row := s.db.QueryRowContext(ctx, `SELECT `+selectMissionColumns+` FROM orchestrator_missions WHERE id = ?`, id)
	return scanMission(row)
}

func (s *Store) ListMissions(ctx context.Context, workspacePath string, limit int) ([]Mission, error) {
	if limit <= 0 || limit > 200 {
		limit = 100
	}
	var (
		rows *sql.Rows
		err  error
	)
	if strings.TrimSpace(workspacePath) != "" {
		rows, err = s.db.QueryContext(ctx,
			`SELECT `+selectMissionColumns+` FROM orchestrator_missions WHERE workspace_path = ? ORDER BY updated_at DESC LIMIT ?`,
			workspacePath, limit,
		)
	} else {
		rows, err = s.db.QueryContext(ctx,
			`SELECT `+selectMissionColumns+` FROM orchestrator_missions ORDER BY updated_at DESC LIMIT ?`,
			limit,
		)
	}
	if err != nil {
		return nil, fmt.Errorf("list missions: %w", err)
	}
	defer rows.Close()

	out := []Mission{}
	for rows.Next() {
		m, scanErr := scanMission(rows)
		if scanErr != nil {
			return nil, scanErr
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

func (s *Store) DeleteMission(ctx context.Context, id string) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	for _, query := range []string{
		`DELETE FROM orchestrator_comments WHERE mission_id = ?`,
		`DELETE FROM orchestrator_artifacts WHERE mission_id = ?`,
		`DELETE FROM orchestrator_checkpoints WHERE mission_id = ?`,
		`DELETE FROM orchestrator_missions WHERE id = ?`,
	} {
		if _, err := tx.ExecContext(ctx, query, id); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (s *Store) UpsertArtifact(ctx context.Context, art MissionArtifact) (MissionArtifact, error) {
	now := time.Now().Unix()
	if art.Sections == nil {
		art.Sections = []ArtifactSection{}
	}
	if art.Status == "" {
		art.Status = ArtifactStatusDraft
	}
	sectionsRaw, err := json.Marshal(art.Sections)
	if err != nil {
		return MissionArtifact{}, err
	}

	if art.ID == "" {
		var existingID string
		err := s.db.QueryRowContext(ctx,
			`SELECT id FROM orchestrator_artifacts WHERE mission_id = ? AND kind = ? LIMIT 1`,
			art.MissionID, art.Kind,
		).Scan(&existingID)
		if err == nil && existingID != "" {
			art.ID = existingID
		} else {
			art.ID = "art-" + uuid.NewString()
		}
	}

	var count int
	if err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM orchestrator_artifacts WHERE id = ?`, art.ID).Scan(&count); err != nil {
		return MissionArtifact{}, err
	}
	if count > 0 {
		art.UpdatedAt = now
		_, err = s.db.ExecContext(ctx, `
			UPDATE orchestrator_artifacts
			SET title = ?, content = ?, status = ?, sections_json = ?, updated_at = ?
			WHERE id = ?`,
			art.Title, art.Content, art.Status, string(sectionsRaw), art.UpdatedAt, art.ID,
		)
		if err != nil {
			return MissionArtifact{}, err
		}
		return art, nil
	}

	art.CreatedAt = now
	art.UpdatedAt = now
	_, err = s.db.ExecContext(ctx, `
		INSERT INTO orchestrator_artifacts (
			id, mission_id, kind, title, content, status, sections_json, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		art.ID, art.MissionID, art.Kind, art.Title, art.Content, art.Status, string(sectionsRaw), art.CreatedAt, art.UpdatedAt,
	)
	if err != nil {
		return MissionArtifact{}, err
	}
	return art, nil
}

func (s *Store) ListArtifacts(ctx context.Context, missionID string) ([]MissionArtifact, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, mission_id, kind, title, content, status, sections_json, created_at, updated_at
		FROM orchestrator_artifacts
		WHERE mission_id = ?
		ORDER BY created_at ASC`, missionID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []MissionArtifact{}
	for rows.Next() {
		var (
			art         MissionArtifact
			sectionsRaw string
		)
		if err := rows.Scan(
			&art.ID, &art.MissionID, &art.Kind, &art.Title, &art.Content, &art.Status, &sectionsRaw, &art.CreatedAt, &art.UpdatedAt,
		); err != nil {
			return nil, err
		}
		if sectionsRaw != "" {
			_ = json.Unmarshal([]byte(sectionsRaw), &art.Sections)
		}
		if art.Sections == nil {
			art.Sections = []ArtifactSection{}
		}
		out = append(out, art)
	}
	return out, rows.Err()
}

func (s *Store) AddArtifactComment(ctx context.Context, comment ArtifactComment) (ArtifactComment, error) {
	if strings.TrimSpace(comment.Body) == "" {
		return ArtifactComment{}, errors.New("comment body is required")
	}
	if comment.ID == "" {
		comment.ID = "cmt-" + uuid.NewString()
	}
	if comment.Author == "" {
		comment.Author = "user"
	}
	if comment.Status == "" {
		comment.Status = CommentStatusOpen
	}
	comment.CreatedAt = time.Now().Unix()

	_, err := s.db.ExecContext(ctx, `
		INSERT INTO orchestrator_comments (
			id, mission_id, artifact_id, section_id, line_number, author, body, status, created_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		comment.ID, comment.MissionID, comment.ArtifactID, comment.SectionID,
		comment.LineNumber, comment.Author, comment.Body, comment.Status, comment.CreatedAt,
	)
	if err != nil {
		return ArtifactComment{}, err
	}
	return comment, nil
}

func (s *Store) ListArtifactComments(ctx context.Context, missionID string) ([]ArtifactComment, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, mission_id, artifact_id, section_id, line_number, author, body, status, created_at
		FROM orchestrator_comments
		WHERE mission_id = ?
		ORDER BY created_at ASC`, missionID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []ArtifactComment{}
	for rows.Next() {
		var c ArtifactComment
		if err := rows.Scan(
			&c.ID, &c.MissionID, &c.ArtifactID, &c.SectionID, &c.LineNumber, &c.Author, &c.Body, &c.Status, &c.CreatedAt,
		); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

func (s *Store) MarkCommentsAddressed(ctx context.Context, missionID string) error {
	_, err := s.db.ExecContext(ctx,
		`UPDATE orchestrator_comments SET status = ? WHERE mission_id = ? AND status = ?`,
		CommentStatusAddressed, missionID, CommentStatusOpen,
	)
	return err
}

func (s *Store) CountOpenComments(ctx context.Context, missionID string) (int, error) {
	var count int
	err := s.db.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM orchestrator_comments WHERE mission_id = ? AND status = ?`,
		missionID, CommentStatusOpen,
	).Scan(&count)
	return count, err
}

func (s *Store) AddCheckpoint(ctx context.Context, cp MissionCheckpoint) (MissionCheckpoint, error) {
	if cp.ID == "" {
		cp.ID = "cp-" + uuid.NewString()
	}
	if cp.Seq <= 0 {
		var maxSeq int
		_ = s.db.QueryRowContext(ctx, `SELECT COALESCE(MAX(seq), 0) FROM orchestrator_checkpoints WHERE mission_id = ?`, cp.MissionID).Scan(&maxSeq)
		cp.Seq = maxSeq + 1
	}
	if cp.StateJSON == "" {
		cp.StateJSON = "{}"
	}
	cp.CreatedAt = time.Now().Unix()

	_, err := s.db.ExecContext(ctx, `
		INSERT INTO orchestrator_checkpoints (
			id, mission_id, seq, phase, node_name, summary, state_json, created_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		cp.ID, cp.MissionID, cp.Seq, cp.Phase, cp.NodeName, cp.Summary, cp.StateJSON, cp.CreatedAt,
	)
	if err != nil {
		return MissionCheckpoint{}, err
	}
	return cp, nil
}

func (s *Store) ListCheckpoints(ctx context.Context, missionID string) ([]MissionCheckpoint, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, mission_id, seq, phase, node_name, summary, state_json, created_at
		FROM orchestrator_checkpoints
		WHERE mission_id = ?
		ORDER BY seq ASC`, missionID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []MissionCheckpoint{}
	for rows.Next() {
		var cp MissionCheckpoint
		if err := rows.Scan(&cp.ID, &cp.MissionID, &cp.Seq, &cp.Phase, &cp.NodeName, &cp.Summary, &cp.StateJSON, &cp.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, cp)
	}
	return out, rows.Err()
}

func (s *Store) GetCheckpointBySeq(ctx context.Context, missionID string, seq int) (MissionCheckpoint, error) {
	var cp MissionCheckpoint
	err := s.db.QueryRowContext(ctx, `
		SELECT id, mission_id, seq, phase, node_name, summary, state_json, created_at
		FROM orchestrator_checkpoints
		WHERE mission_id = ? AND seq = ?
		LIMIT 1`, missionID, seq,
	).Scan(&cp.ID, &cp.MissionID, &cp.Seq, &cp.Phase, &cp.NodeName, &cp.Summary, &cp.StateJSON, &cp.CreatedAt)
	return cp, err
}

func (s *Store) DeleteCheckpointsAfter(ctx context.Context, missionID string, seq int) error {
	_, err := s.db.ExecContext(ctx,
		`DELETE FROM orchestrator_checkpoints WHERE mission_id = ? AND seq > ?`,
		missionID, seq,
	)
	return err
}

func (s *Store) ListRunsByChain(ctx context.Context, chainID string) ([]CustomAgentRun, error) {
	if strings.TrimSpace(chainID) == "" {
		return []CustomAgentRun{}, nil
	}
	all, err := s.ListRuns(ctx, "", 200)
	if err != nil {
		return nil, err
	}
	out := make([]CustomAgentRun, 0)
	for _, run := range all {
		if run.ChainID == chainID {
			out = append(out, run)
		}
	}
	return out, nil
}
