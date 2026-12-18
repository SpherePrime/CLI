package client

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/SpherePrime/CLI/vendordeps/stretchr/testify/require"
)

func TestEditQueuedPromptRequest(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost || r.URL.Path != "/v1/workspaces/ws/agent/sessions/session/prompts/edit" || r.Header.Get("Content-Type") != "application/json" {
			t.Errorf("unexpected request: %v", r)
		}
		var body map[string]string
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil || len(body) != 2 || body["prompt"] != "новый\nтекст" {
			t.Errorf("invalid body: %v %v", body, err)
		}
		if body["id"] != "queued" {
			w.WriteHeader(http.StatusConflict)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	defer server.Close()
	client := captureClient(t, server)
	require.NoError(t, client.EditQueuedPrompt(t.Context(), "ws", "session", "queued", "новый\nтекст"))
	require.Error(t, client.EditQueuedPrompt(t.Context(), "ws", "session", "stale", "новый\nтекст"))
}
