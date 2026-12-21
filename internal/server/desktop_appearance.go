package server

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"time"

	"github.com/SpherePrime/CLI/internal/agent/primeai"
)

type desktopAppearance struct {
	NewYearMode bool `json:"newYearMode"`
}

func (c *controllerV1) handleGetDesktopAppearance(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, primeai.BaseURL()+"/api/prime/appearance", nil)
	if err != nil {
		jsonError(w, http.StatusBadGateway, "Invalid appearance endpoint")
		return
	}
	req.Header.Set("Cache-Control", "no-cache, no-store")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		jsonError(w, http.StatusBadGateway, "Appearance settings unavailable")
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		jsonError(w, http.StatusBadGateway, "Appearance settings unavailable")
		return
	}
	var payload struct {
		NewYearMode *bool `json:"newYearMode"`
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, resp.Body, 4096))
	if err != nil || json.Unmarshal(body, &payload) != nil || payload.NewYearMode == nil {
		jsonError(w, http.StatusBadGateway, "Invalid appearance response")
		return
	}
	jsonEncode(w, desktopAppearance{NewYearMode: *payload.NewYearMode})
}
