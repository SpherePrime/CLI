package server

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/SpherePrime/CLI/internal/apigen"
	"github.com/SpherePrime/CLI/internal/customagents"
)

func (c *controllerV1) orchestratorMissionEndpoints() []apigen.Endpoint {
	return []apigen.Endpoint{
		apigen.Get("/v1/custom-agents/inbox").Summary("Get orchestrator inbox").Tags("custom-agents").Responds(customagents.InboxSummary{}).Fails(500, 503).Handle(c.handleGetOrchestratorInbox),
		apigen.Get("/v1/custom-agents/missions").Summary("List orchestrator missions").Tags("custom-agents").QueryParam("workspace_path", "Filter by workspace path").QueryParam("limit", "Maximum number of missions").Fails(500, 503).Handle(c.handleGetOrchestratorMissions),
		apigen.Post("/v1/custom-agents/missions").Summary("Create and start orchestrator mission").Tags("custom-agents").Accepts(customagents.CreateMissionRequest{}).Responds(customagents.MissionDetail{}).Status(201).Fails(400, 500, 503).Handle(c.handlePostOrchestratorMission),
		apigen.Get("/v1/custom-agents/missions/{mission_id}/detail").Summary("Get orchestrator mission detail").Tags("custom-agents").PathParam("mission_id", "Mission ID").Responds(customagents.MissionDetail{}).Fails(404, 500, 503).Handle(c.handleGetOrchestratorMission),
		apigen.Delete("/v1/custom-agents/missions/{mission_id}").Summary("Delete orchestrator mission").Tags("custom-agents").PathParam("mission_id", "Mission ID").Fails(404, 500, 503).Handle(c.handleDeleteOrchestratorMission),
		apigen.Post("/v1/custom-agents/missions/{mission_id}/approve").Summary("Approve mission plan or milestone").Tags("custom-agents").PathParam("mission_id", "Mission ID").Accepts(customagents.ApproveMissionRequest{}).Responds(customagents.MissionDetail{}).Fails(400, 404, 500, 503).Handle(c.handlePostOrchestratorMissionApprove),
		apigen.Post("/v1/custom-agents/missions/{mission_id}/changes").Summary("Request changes on mission plan").Tags("custom-agents").PathParam("mission_id", "Mission ID").Accepts(customagents.RequestMissionChangesRequest{}).Responds(customagents.MissionDetail{}).Fails(400, 404, 500, 503).Handle(c.handlePostOrchestratorMissionChanges),
		apigen.Post("/v1/custom-agents/missions/{mission_id}/comments").Summary("Add inline comment to mission artifact").Tags("custom-agents").PathParam("mission_id", "Mission ID").Accepts(customagents.AddArtifactCommentRequest{}).Responds(customagents.ArtifactComment{}).Status(201).Fails(400, 404, 500, 503).Handle(c.handlePostOrchestratorMissionComment),
		apigen.Post("/v1/custom-agents/missions/{mission_id}/message").Summary("Send message to mission board or worker").Tags("custom-agents").PathParam("mission_id", "Mission ID").Accepts(customagents.MissionMessageRequest{}).Responds(customagents.BlackboardEntry{}).Status(201).Fails(400, 404, 500, 503).Handle(c.handlePostOrchestratorMissionMessage),
		apigen.Post("/v1/custom-agents/missions/{mission_id}/cancel").Summary("Cancel active orchestrator mission").Tags("custom-agents").PathParam("mission_id", "Mission ID").Responds(customagents.Mission{}).Fails(404, 500, 503).Handle(c.handlePostOrchestratorMissionCancel),
		apigen.Post("/v1/custom-agents/missions/{mission_id}/promote").Summary("Promote playground mission to workspace").Tags("custom-agents").PathParam("mission_id", "Mission ID").Accepts(customagents.PromoteMissionRequest{}).Responds(customagents.Mission{}).Fails(400, 404, 500, 503).Handle(c.handlePostOrchestratorMissionPromote),
		apigen.Post("/v1/custom-agents/missions/{mission_id}/checkpoints/{seq}/restore").Summary("Restore mission checkpoint").Tags("custom-agents").PathParam("mission_id", "Mission ID").PathParam("seq", "Checkpoint sequence number").Responds(customagents.MissionDetail{}).Fails(400, 404, 500, 503).Handle(c.handlePostOrchestratorMissionRestoreCheckpoint),
	}
}

func (c *controllerV1) handleGetOrchestratorInbox(w http.ResponseWriter, r *http.Request) {
	svc := c.customAgentsService()
	if svc == nil {
		jsonError(w, http.StatusServiceUnavailable, "orchestrator service unavailable")
		return
	}
	inbox, err := svc.GetInbox(r.Context())
	if err != nil {
		jsonError(w, http.StatusInternalServerError, err.Error())
		return
	}
	jsonEncodeStatus(w, http.StatusOK, inbox)
}

func (c *controllerV1) handleGetOrchestratorMissions(w http.ResponseWriter, r *http.Request) {
	svc := c.customAgentsService()
	if svc == nil {
		jsonError(w, http.StatusServiceUnavailable, "orchestrator service unavailable")
		return
	}
	workspacePath := strings.TrimSpace(r.URL.Query().Get("workspace_path"))
	limit := 100
	if raw := strings.TrimSpace(r.URL.Query().Get("limit")); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil && parsed > 0 {
			limit = parsed
		}
	}
	missions, err := svc.Store().ListMissions(r.Context(), workspacePath, limit)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, err.Error())
		return
	}
	jsonEncodeStatus(w, http.StatusOK, map[string]any{"missions": missions})
}

func (c *controllerV1) handlePostOrchestratorMission(w http.ResponseWriter, r *http.Request) {
	svc := c.customAgentsService()
	if svc == nil {
		jsonError(w, http.StatusServiceUnavailable, "orchestrator service unavailable")
		return
	}
	var req customagents.CreateMissionRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		jsonError(w, http.StatusBadRequest, "invalid mission payload")
		return
	}
	detail, err := svc.StartMission(c.customAgentServerContext(), req)
	if err != nil {
		jsonError(w, http.StatusBadRequest, err.Error())
		return
	}
	jsonEncodeStatus(w, http.StatusCreated, detail)
}

func (c *controllerV1) handleGetOrchestratorMission(w http.ResponseWriter, r *http.Request) {
	svc := c.customAgentsService()
	if svc == nil {
		jsonError(w, http.StatusServiceUnavailable, "orchestrator service unavailable")
		return
	}
	missionID := strings.TrimSpace(r.PathValue("mission_id"))
	detail, err := svc.GetMissionDetail(r.Context(), missionID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			jsonError(w, http.StatusNotFound, "mission not found")
			return
		}
		jsonError(w, http.StatusInternalServerError, err.Error())
		return
	}
	jsonEncodeStatus(w, http.StatusOK, detail)
}

func (c *controllerV1) handleDeleteOrchestratorMission(w http.ResponseWriter, r *http.Request) {
	svc := c.customAgentsService()
	if svc == nil {
		jsonError(w, http.StatusServiceUnavailable, "orchestrator service unavailable")
		return
	}
	missionID := strings.TrimSpace(r.PathValue("mission_id"))
	if _, err := svc.Store().GetMission(r.Context(), missionID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			jsonError(w, http.StatusNotFound, "mission not found")
			return
		}
		jsonError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if err := svc.Store().DeleteMission(r.Context(), missionID); err != nil {
		jsonError(w, http.StatusInternalServerError, err.Error())
		return
	}
	jsonEncodeStatus(w, http.StatusOK, map[string]any{"deleted": true, "id": missionID})
}

func (c *controllerV1) handlePostOrchestratorMissionApprove(w http.ResponseWriter, r *http.Request) {
	svc := c.customAgentsService()
	if svc == nil {
		jsonError(w, http.StatusServiceUnavailable, "orchestrator service unavailable")
		return
	}
	missionID := strings.TrimSpace(r.PathValue("mission_id"))
	var req customagents.ApproveMissionRequest
	_ = json.NewDecoder(r.Body).Decode(&req)
	detail, err := svc.ApproveMission(c.customAgentServerContext(), missionID, req.Note)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			jsonError(w, http.StatusNotFound, "mission not found")
			return
		}
		jsonError(w, http.StatusBadRequest, err.Error())
		return
	}
	jsonEncodeStatus(w, http.StatusOK, detail)
}

func (c *controllerV1) handlePostOrchestratorMissionChanges(w http.ResponseWriter, r *http.Request) {
	svc := c.customAgentsService()
	if svc == nil {
		jsonError(w, http.StatusServiceUnavailable, "orchestrator service unavailable")
		return
	}
	missionID := strings.TrimSpace(r.PathValue("mission_id"))
	var req customagents.RequestMissionChangesRequest
	_ = json.NewDecoder(r.Body).Decode(&req)
	detail, err := svc.RequestMissionChanges(c.customAgentServerContext(), missionID, req.Feedback)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			jsonError(w, http.StatusNotFound, "mission not found")
			return
		}
		jsonError(w, http.StatusBadRequest, err.Error())
		return
	}
	jsonEncodeStatus(w, http.StatusOK, detail)
}

func (c *controllerV1) handlePostOrchestratorMissionComment(w http.ResponseWriter, r *http.Request) {
	svc := c.customAgentsService()
	if svc == nil {
		jsonError(w, http.StatusServiceUnavailable, "orchestrator service unavailable")
		return
	}
	missionID := strings.TrimSpace(r.PathValue("mission_id"))
	var req customagents.AddArtifactCommentRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		jsonError(w, http.StatusBadRequest, "invalid comment payload")
		return
	}
	cmt, err := svc.AddMissionComment(r.Context(), missionID, req)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			jsonError(w, http.StatusNotFound, "mission not found")
			return
		}
		jsonError(w, http.StatusBadRequest, err.Error())
		return
	}
	jsonEncodeStatus(w, http.StatusCreated, cmt)
}

func (c *controllerV1) handlePostOrchestratorMissionMessage(w http.ResponseWriter, r *http.Request) {
	svc := c.customAgentsService()
	if svc == nil {
		jsonError(w, http.StatusServiceUnavailable, "orchestrator service unavailable")
		return
	}
	missionID := strings.TrimSpace(r.PathValue("mission_id"))
	var req customagents.MissionMessageRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		jsonError(w, http.StatusBadRequest, "invalid message payload")
		return
	}
	entry, err := svc.SendMissionMessage(r.Context(), missionID, req)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			jsonError(w, http.StatusNotFound, "mission not found")
			return
		}
		jsonError(w, http.StatusBadRequest, err.Error())
		return
	}
	jsonEncodeStatus(w, http.StatusCreated, entry)
}

func (c *controllerV1) handlePostOrchestratorMissionCancel(w http.ResponseWriter, r *http.Request) {
	svc := c.customAgentsService()
	if svc == nil {
		jsonError(w, http.StatusServiceUnavailable, "orchestrator service unavailable")
		return
	}
	missionID := strings.TrimSpace(r.PathValue("mission_id"))
	m, err := svc.CancelMission(r.Context(), missionID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			jsonError(w, http.StatusNotFound, "mission not found")
			return
		}
		jsonError(w, http.StatusInternalServerError, err.Error())
		return
	}
	jsonEncodeStatus(w, http.StatusOK, m)
}

func (c *controllerV1) handlePostOrchestratorMissionPromote(w http.ResponseWriter, r *http.Request) {
	svc := c.customAgentsService()
	if svc == nil {
		jsonError(w, http.StatusServiceUnavailable, "orchestrator service unavailable")
		return
	}
	missionID := strings.TrimSpace(r.PathValue("mission_id"))
	var req customagents.PromoteMissionRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		jsonError(w, http.StatusBadRequest, "invalid promote payload")
		return
	}
	m, err := svc.PromotePlaygroundMission(r.Context(), missionID, req.WorkspacePath)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			jsonError(w, http.StatusNotFound, "mission not found")
			return
		}
		jsonError(w, http.StatusBadRequest, err.Error())
		return
	}
	jsonEncodeStatus(w, http.StatusOK, m)
}

func (c *controllerV1) handlePostOrchestratorMissionRestoreCheckpoint(w http.ResponseWriter, r *http.Request) {
	svc := c.customAgentsService()
	if svc == nil {
		jsonError(w, http.StatusServiceUnavailable, "orchestrator service unavailable")
		return
	}
	missionID := strings.TrimSpace(r.PathValue("mission_id"))
	seq, err := strconv.Atoi(strings.TrimSpace(r.PathValue("seq")))
	if err != nil || seq <= 0 {
		jsonError(w, http.StatusBadRequest, "invalid checkpoint seq")
		return
	}
	detail, err := svc.RestoreMissionCheckpoint(r.Context(), missionID, seq)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			jsonError(w, http.StatusNotFound, "checkpoint not found")
			return
		}
		jsonError(w, http.StatusBadRequest, err.Error())
		return
	}
	jsonEncodeStatus(w, http.StatusOK, detail)
}
