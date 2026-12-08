package customagents

const (
	MissionModeOrchestrator = "orchestrator"
	MissionModeSwarm        = "swarm"
	MissionModeBoost        = "boost"
	MissionModeTeamwork     = "teamwork"
	MissionModePlan         = "plan"

	MissionStatusPlanning       = "planning"
	MissionStatusAwaitingReview = "awaiting_review"
	MissionStatusExecuting      = "executing"
	MissionStatusVerifying      = "verifying"
	MissionStatusCompleted      = "completed"
	MissionStatusFailed         = "failed"
	MissionStatusCancelled      = "cancelled"

	MissionPhasePlan    = "plan"
	MissionPhaseReview  = "review"
	MissionPhaseExecute = "execute"
	MissionPhaseVerify  = "verify"
	MissionPhaseFanIn   = "fan_in"
	MissionPhaseDone    = "done"

	ReviewPolicyRequestReview = "request_review"
	ReviewPolicyAgentDecides  = "agent_decides"
	ReviewPolicyAlwaysProceed = "always_proceed"

	ArtifactKindPlan         = "plan"
	ArtifactKindTasks        = "tasks"
	ArtifactKindDiff         = "diff"
	ArtifactKindWalkthrough  = "walkthrough"
	ArtifactKindVerification = "verification"

	ArtifactStatusDraft            = "draft"
	ArtifactStatusPendingReview    = "pending_review"
	ArtifactStatusApproved         = "approved"
	ArtifactStatusChangesRequested = "changes_requested"

	CommentStatusOpen      = "open"
	CommentStatusAddressed = "addressed"

	MemberStatusActive    = "active"
	MemberStatusVerifying = "verifying"
	MemberStatusParked    = "parked"
	MemberStatusDone      = "done"
	MemberStatusError     = "error"
)

type Mission struct {
	ID                   string             `json:"id"`
	Title                string             `json:"title"`
	Goal                 string             `json:"goal"`
	Mode                 string             `json:"mode"`
	ExecutionMode        string             `json:"execution_mode"`
	ReviewPolicy         string             `json:"review_policy"`
	WorkspacePath        string             `json:"workspace_path"`
	IsPlayground         bool               `json:"is_playground"`
	Status               string             `json:"status"`
	CurrentPhase         string             `json:"current_phase"`
	CurrentCheckpointSeq int                `json:"current_checkpoint_seq"`
	ChainID              string             `json:"chain_id"`
	PlannerModel         string             `json:"planner_model"`
	ExecutorModel        string             `json:"executor_model"`
	VerifierModel        string             `json:"verifier_model"`
	WorktreeIsolation    bool               `json:"worktree_isolation"`
	ZeroTokenParking     bool               `json:"zero_token_parking"`
	Escalations          int                `json:"escalations"`
	MilestoneIndex       int                `json:"milestone_index"`
	MilestoneTotal       int                `json:"milestone_total"`
	Summary              string             `json:"summary"`
	LastError            string             `json:"last_error"`
	Members              []MissionMember    `json:"members"`
	GraphSteps           []MissionGraphStep `json:"graph_steps"`
	CreatedAt            int64              `json:"created_at"`
	UpdatedAt            int64              `json:"updated_at"`
}

type MissionMember struct {
	ID            string `json:"id"`
	Slug          string `json:"slug"`
	Name          string `json:"name"`
	Role          string `json:"role"`
	Model         string `json:"model"`
	Status        string `json:"status"`
	Track         string `json:"track"`
	Worktree      string `json:"worktree,omitempty"`
	TokenOverhead int    `json:"token_overhead"`
	Progress      int    `json:"progress"`
	LastMessage   string `json:"last_message,omitempty"`
}

type MissionGraphEdge struct {
	From  string `json:"from"`
	To    string `json:"to"`
	Label string `json:"label,omitempty"`
	Count int    `json:"count,omitempty"`
}

type MissionGraphStep struct {
	Seq       int                `json:"seq"`
	Title     string             `json:"title"`
	Phase     string             `json:"phase"`
	ActiveIDs []string           `json:"active_ids"`
	DoneIDs   []string           `json:"done_ids"`
	ParkedIDs []string           `json:"parked_ids"`
	Edges     []MissionGraphEdge `json:"edges"`
	Timestamp int64              `json:"timestamp"`
}

type ArtifactSection struct {
	ID     string `json:"id"`
	Title  string `json:"title"`
	Body   string `json:"body"`
	Owner  string `json:"owner,omitempty"`
	Status string `json:"status,omitempty"`
}

type MissionArtifact struct {
	ID        string            `json:"id"`
	MissionID string            `json:"mission_id"`
	Kind      string            `json:"kind"`
	Title     string            `json:"title"`
	Content   string            `json:"content"`
	Status    string            `json:"status"`
	Sections  []ArtifactSection `json:"sections"`
	CreatedAt int64             `json:"created_at"`
	UpdatedAt int64             `json:"updated_at"`
}

type ArtifactComment struct {
	ID         string `json:"id"`
	MissionID  string `json:"mission_id"`
	ArtifactID string `json:"artifact_id"`
	SectionID  string `json:"section_id"`
	LineNumber int    `json:"line_number,omitempty"`
	Author     string `json:"author"`
	Body       string `json:"body"`
	Status     string `json:"status"`
	CreatedAt  int64  `json:"created_at"`
}

type MissionCheckpoint struct {
	ID        string `json:"id"`
	MissionID string `json:"mission_id"`
	Seq       int    `json:"seq"`
	Phase     string `json:"phase"`
	NodeName  string `json:"node_name"`
	Summary   string `json:"summary"`
	StateJSON string `json:"state_json"`
	CreatedAt int64  `json:"created_at"`
}

type MissionDetail struct {
	Mission     Mission             `json:"mission"`
	Artifacts   []MissionArtifact   `json:"artifacts"`
	Comments    []ArtifactComment   `json:"comments"`
	Checkpoints []MissionCheckpoint `json:"checkpoints"`
	Blackboard  []BlackboardEntry   `json:"blackboard"`
	Runs        []CustomAgentRun    `json:"runs"`
}

type InboxItem struct {
	Mission      Mission `json:"mission"`
	Category     string  `json:"category"`
	ActionLabel  string  `json:"action_label"`
	OpenComments int     `json:"open_comments"`
}

type InboxSummary struct {
	NeedsReview []InboxItem `json:"needs_review"`
	Running     []InboxItem `json:"running"`
	Completed   []InboxItem `json:"completed"`
	TotalUnread int         `json:"total_unread"`
}

type CreateMissionRequest struct {
	Title             string `json:"title,omitempty"`
	Goal              string `json:"goal"`
	Mode              string `json:"mode,omitempty"`
	ExecutionMode     string `json:"execution_mode,omitempty"`
	ReviewPolicy      string `json:"review_policy,omitempty"`
	WorkspacePath     string `json:"workspace_path,omitempty"`
	IsPlayground      bool   `json:"is_playground,omitempty"`
	PlannerModel      string `json:"planner_model,omitempty"`
	ExecutorModel     string `json:"executor_model,omitempty"`
	VerifierModel     string `json:"verifier_model,omitempty"`
	WorktreeIsolation *bool  `json:"worktree_isolation,omitempty"`
	ZeroTokenParking  *bool  `json:"zero_token_parking,omitempty"`
	Async             *bool  `json:"async,omitempty"`
}

type ApproveMissionRequest struct {
	Note string `json:"note,omitempty"`
}

type RequestMissionChangesRequest struct {
	Feedback string `json:"feedback,omitempty"`
}

type AddArtifactCommentRequest struct {
	ArtifactID string `json:"artifact_id"`
	SectionID  string `json:"section_id,omitempty"`
	LineNumber int    `json:"line_number,omitempty"`
	Author     string `json:"author,omitempty"`
	Body       string `json:"body"`
}

type MissionMessageRequest struct {
	Body         string `json:"body"`
	TargetMember string `json:"target_member,omitempty"`
	Topic        string `json:"topic,omitempty"`
}

type PromoteMissionRequest struct {
	WorkspacePath string `json:"workspace_path"`
}
