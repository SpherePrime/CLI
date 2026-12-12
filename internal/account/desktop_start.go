package account

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
)

var errDesktopStart = errors.New("Не удалось начать вход. Повторите попытку.")

func (s *Service) registerDesktopLogin(ctx context.Context, hash string) error {
	body, err := json.Marshal(map[string]string{"app_hash": hash})
	if err != nil {
		return errDesktopStart
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.baseURL+"/api/auth/desktop-start", bytes.NewReader(body))
	if err != nil {
		return errDesktopStart
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Prime-Device", s.device)
	client := *s.httpClient
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	resp, err := client.Do(req)
	if err != nil {
		return errDesktopStart
	}
	defer resp.Body.Close()
	if isDeviceConflict(resp) {
		return deviceConflict
	}
	if resp.StatusCode != http.StatusOK {
		return errDesktopStart
	}
	return nil
}
