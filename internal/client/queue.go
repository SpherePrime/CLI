package client

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"

	"github.com/SpherePrime/CLI/internal/proto"
)

func (c *Client) QueueEntries(ctx context.Context, workspaceID, sessionID string) ([]proto.QueueEntry, error) {
	return desktopGet[[]proto.QueueEntry](ctx, c, "/workspaces/"+url.PathEscape(workspaceID)+"/agent/sessions/"+url.PathEscape(sessionID)+"/prompts/entries")
}

func (c *Client) RunQueuedNow(ctx context.Context, workspaceID, sessionID, id string) error {
	return c.queueAction(ctx, workspaceID, sessionID, "run-now", map[string]string{"id": id}, http.StatusAccepted)
}

func (c *Client) EditQueuedPrompt(ctx context.Context, workspaceID, sessionID, id, prompt string) error {
	return c.queueAction(ctx, workspaceID, sessionID, "edit", map[string]string{"id": id, "prompt": prompt}, http.StatusNoContent)
}

func (c *Client) queueAction(ctx context.Context, workspaceID, sessionID, action string, body map[string]string, status int) error {
	encoded, err := json.Marshal(body)
	if err != nil {
		return err
	}
	response, err := c.post(ctx, "/workspaces/"+url.PathEscape(workspaceID)+"/agent/sessions/"+url.PathEscape(sessionID)+"/prompts/"+action, nil, bytes.NewReader(encoded), http.Header{"Content-Type": []string{"application/json"}})
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != status {
		return fmt.Errorf("queued prompt %s: status %d", action, response.StatusCode)
	}
	return nil
}
