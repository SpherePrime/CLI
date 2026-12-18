package server

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/SpherePrime/CLI/internal/agent"
)

func (c *controllerV1) handleQueueEntries(w http.ResponseWriter, r *http.Request) {
	entries, err := c.backend.QueueEntries(r.PathValue("id"), r.PathValue("sid"))
	if err != nil {
		c.handleError(w, r, err)
		return
	}
	jsonEncode(w, entries)
}

func (c *controllerV1) handleEditQueuedPrompt(w http.ResponseWriter, r *http.Request) {
	var request struct {
		ID     string `json:"id"`
		Prompt string `json:"prompt"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&request); err != nil || strings.TrimSpace(request.ID) == "" || strings.TrimSpace(request.Prompt) == "" {
		jsonError(w, http.StatusBadRequest, "queued prompt id and text are required")
		return
	}
	err := c.backend.EditQueuedPrompt(r.PathValue("id"), r.PathValue("sid"), request.ID, request.Prompt)
	if errors.Is(err, agent.ErrQueuedPromptMissing) {
		jsonError(w, http.StatusConflict, err.Error())
		return
	}
	if err != nil {
		c.handleError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (c *controllerV1) handleRunQueuedNow(w http.ResponseWriter, r *http.Request) {
	var request struct {
		ID string `json:"id"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&request); err != nil || request.ID == "" {
		jsonError(w, http.StatusBadRequest, "queued prompt id is required")
		return
	}
	err := c.backend.RunQueuedNow(r.PathValue("id"), r.PathValue("sid"), request.ID)
	if errors.Is(err, agent.ErrQueuedPromptMissing) {
		jsonError(w, http.StatusConflict, err.Error())
		return
	}
	if err != nil {
		c.handleError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusAccepted)
}
