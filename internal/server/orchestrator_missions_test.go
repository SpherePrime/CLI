package server

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"github.com/SpherePrime/CLI/internal/customagents"
	"github.com/SpherePrime/CLI/vendordeps/stretchr/testify/require"
)

func TestOrchestratorMissionsHTTPFlow(t *testing.T) {
	store, err := customagents.OpenStore(filepath.Join(t.TempDir(), "missions.db"))
	require.NoError(t, err)
	defer store.Close()
	require.NoError(t, store.EnsureDefaults(t.Context()))

	svc := customagents.NewService(store, nil, nil, nil)
	defer svc.Stop()

	srv := &Server{
		customAgents:   svc,
		customAgentCtx: t.Context(),
	}
	ctrl := &controllerV1{server: srv}
	mux := http.NewServeMux()
	for _, ep := range ctrl.customAgentEndpoints() {
		mux.HandleFunc(ep.Method()+" "+ep.Path(), ep.Handler())
	}

	asyncFalse := false
	createBody, _ := json.Marshal(customagents.CreateMissionRequest{
		Goal:          "/swarm Реализовать Центр оркестрации",
		WorkspacePath: "/repo/cli",
		ReviewPolicy:  customagents.ReviewPolicyRequestReview,
		Async:         &asyncFalse,
	})
	wCreate := httptest.NewRecorder()
	mux.ServeHTTP(wCreate, httptest.NewRequest(http.MethodPost, "/v1/custom-agents/missions", bytes.NewReader(createBody)))
	require.Equal(t, http.StatusCreated, wCreate.Code)

	var created customagents.MissionDetail
	require.NoError(t, json.Unmarshal(wCreate.Body.Bytes(), &created))
	require.Equal(t, customagents.MissionModeSwarm, created.Mission.Mode)
	require.Equal(t, customagents.MissionStatusAwaitingReview, created.Mission.Status)

	wInbox := httptest.NewRecorder()
	mux.ServeHTTP(wInbox, httptest.NewRequest(http.MethodGet, "/v1/custom-agents/inbox", nil))
	require.Equal(t, http.StatusOK, wInbox.Code)
	var inbox customagents.InboxSummary
	require.NoError(t, json.Unmarshal(wInbox.Body.Bytes(), &inbox))
	require.Equal(t, 1, inbox.TotalUnread)

	wList := httptest.NewRecorder()
	mux.ServeHTTP(wList, httptest.NewRequest(http.MethodGet, "/v1/custom-agents/missions", nil))
	require.Equal(t, http.StatusOK, wList.Code)

	commentBody, _ := json.Marshal(customagents.AddArtifactCommentRequest{
		ArtifactID: created.Artifacts[0].ID,
		SectionID:  "sec-1",
		Body:       "Убрать дублирующие кнопки",
	})
	wComment := httptest.NewRecorder()
	mux.ServeHTTP(wComment, httptest.NewRequest(http.MethodPost, "/v1/custom-agents/missions/"+created.Mission.ID+"/comments", bytes.NewReader(commentBody)))
	require.Equal(t, http.StatusCreated, wComment.Code)

	msgBody, _ := json.Marshal(customagents.MissionMessageRequest{
		Body: "@worker-ui проверь контраст",
	})
	wMsg := httptest.NewRecorder()
	mux.ServeHTTP(wMsg, httptest.NewRequest(http.MethodPost, "/v1/custom-agents/missions/"+created.Mission.ID+"/message", bytes.NewReader(msgBody)))
	require.Equal(t, http.StatusCreated, wMsg.Code)

	wRestore := httptest.NewRecorder()
	mux.ServeHTTP(wRestore, httptest.NewRequest(http.MethodPost, "/v1/custom-agents/missions/"+created.Mission.ID+"/checkpoints/1/restore", nil))
	require.Equal(t, http.StatusOK, wRestore.Code)

	wDel := httptest.NewRecorder()
	mux.ServeHTTP(wDel, httptest.NewRequest(http.MethodDelete, "/v1/custom-agents/missions/"+created.Mission.ID, nil))
	require.Equal(t, http.StatusOK, wDel.Code)
}
