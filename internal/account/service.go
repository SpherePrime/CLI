package account

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/SpherePrime/CLI/internal/home"
	"github.com/SpherePrime/CLI/vendordeps/pkg/browser"
)

const (
	defaultBaseURL      = "https://vpn.sphereprime.ru"
	defaultTimeout      = 12 * time.Second
	defaultPollInterval = 2 * time.Second
	defaultMaxAttempts  = 150
	restoreMaxAttempts  = 3
	accountFileName     = "prime-account.bin"

	errSessionExpired     = "Сессия истекла. Войдите снова."
	errSessionCheckFailed = "Не удалось проверить сессию. Проверьте подключение и повторите попытку."
	errBrowserOpenFailed  = "Не удалось открыть браузер автоматически. Откройте или скопируйте ссылку вручную."
	errLoginTimeout       = "Время ожидания истекло. Повторите вход."
	errLoginNetwork       = "Ошибка сети при проверке входа. Повторите попытку."
)

type Option func(*Service)

func WithStoragePath(path string) Option {
	return func(s *Service) {
		if strings.TrimSpace(path) != "" {
			s.storagePath = path
		}
	}
}

func WithBaseURL(baseURL string) Option {
	return func(s *Service) {
		if trimmed := strings.TrimRight(strings.TrimSpace(baseURL), "/"); trimmed != "" {
			s.baseURL = trimmed
		}
	}
}

func WithOpenBrowser(fn func(string) error) Option {
	return func(s *Service) {
		if fn != nil {
			s.openBrowser = fn
		}
	}
}

func WithHTTPClient(client *http.Client) Option {
	return func(s *Service) {
		if client != nil {
			s.httpClient = client
		}
	}
}

func WithPollInterval(d time.Duration) Option {
	return func(s *Service) {
		if d > 0 {
			s.pollInterval = d
		}
	}
}

func WithMaxAttempts(n int) Option {
	return func(s *Service) {
		if n > 0 {
			s.maxAttempts = n
		}
	}
}

type Service struct {
	device       string
	denied       bool
	mu           sync.Mutex
	fileMu       sync.Mutex
	restoreMu    sync.Mutex
	storagePath  string
	baseURL      string
	openBrowser  func(string) error
	httpClient   *http.Client
	pollInterval time.Duration
	maxAttempts  int

	state        State
	token        string
	checkedToken string
	flow         uint64
	pollCancel   context.CancelFunc
	wg           sync.WaitGroup
	closed       bool
}

func NewService(opts ...Option) *Service {
	baseURL := strings.TrimRight(strings.TrimSpace(os.Getenv("PRIME_ACCOUNT_URL")), "/")
	if baseURL == "" {
		baseURL = defaultBaseURL
	}

	transport := &http.Transport{
		Proxy:                 http.ProxyFromEnvironment,
		DialContext:           (&net.Dialer{Timeout: 8 * time.Second, KeepAlive: 30 * time.Second}).DialContext,
		TLSHandshakeTimeout:   8 * time.Second,
		ResponseHeaderTimeout: 10 * time.Second,
		IdleConnTimeout:       30 * time.Second,
	}
	svc := &Service{
		device:       currentDevice(),
		baseURL:      baseURL,
		openBrowser:  browser.OpenURL,
		pollInterval: defaultPollInterval,
		maxAttempts:  defaultMaxAttempts,
		httpClient: &http.Client{
			Timeout:   defaultTimeout,
			Transport: transport,
			CheckRedirect: func(*http.Request, []*http.Request) error {
				return http.ErrUseLastResponse
			},
		},
	}
	svc.storagePath = svc.DefaultPath()

	for _, opt := range opts {
		if opt != nil {
			opt(svc)
		}
	}
	return svc
}

func (s *Service) DefaultPath() string {
	return filepath.Join(home.PrimeDataDir(), accountFileName)
}

func (s *Service) Token() string {
	if s == nil {
		return ""
	}
	s.fileMu.Lock()
	defer s.fileMu.Unlock()
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed || s.denied || s.device == "" {
		return ""
	}
	if s.storagePath != "" {
		diskToken, err := loadToken(s.storagePath)
		if err == nil || os.IsNotExist(err) {
			s.token = diskToken
		}
	}
	return s.token
}

func (s *Service) denySession(flow uint64, message string) State {
	s.fileMu.Lock()
	defer s.fileMu.Unlock()
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.closed && s.flow == flow {
		s.denied = deleteToken(s.storagePath) != nil
		s.token = ""
		s.checkedToken = ""
		s.state = State{Error: message}
	}
	return s.state
}

func (s *Service) Restore(ctx context.Context) State {
	if ctx == nil {
		ctx = context.Background()
	}

	s.restoreMu.Lock()
	defer s.restoreMu.Unlock()

	s.mu.Lock()
	if s.closed || s.state.Waiting || s.denied {
		snapshot := s.state
		s.mu.Unlock()
		return snapshot
	}
	flow := s.flow
	storagePath := s.storagePath
	baseURL := s.baseURL
	s.mu.Unlock()

	s.fileMu.Lock()
	acc, loadErr := loadStoredAccount(storagePath)
	s.fileMu.Unlock()

	if loadErr != nil {
		if !os.IsNotExist(loadErr) {
			s.fileMu.Lock()
			s.mu.Lock()
			if !s.closed && s.flow == flow && !s.state.Waiting {
				_ = deleteToken(storagePath)
				s.token = ""
				s.checkedToken = ""
				s.state = State{SignedIn: false}
			}
			snapshot := s.state
			s.mu.Unlock()
			s.fileMu.Unlock()
			return snapshot
		}
		s.mu.Lock()
		if !s.closed && s.flow == flow && !s.state.Waiting {
			s.token = ""
			s.checkedToken = ""
			if s.state.Offline && !s.state.HasStoredSession {
				s.state = State{Offline: true}
			} else {
				s.state = State{SignedIn: false}
			}
		}
		snapshot := s.state
		s.mu.Unlock()
		return snapshot
	}

	token := acc.Token
	if token == "" {
		s.mu.Lock()
		if !s.closed && s.flow == flow && !s.state.Waiting {
			s.token = ""
			s.checkedToken = ""
			s.state = State{
				SignedIn: false,
				Offline:  acc.Offline,
			}
		}
		snapshot := s.state
		s.mu.Unlock()
		return snapshot
	}

	s.mu.Lock()
	if s.closed || s.flow != flow || s.state.Waiting {
		snapshot := s.state
		s.mu.Unlock()
		return snapshot
	}
	s.state.Checking = true
	s.state.HasStoredSession = true
	s.state.Error = ""
	s.state.NetworkError = false
	s.mu.Unlock()

	if s.device == "" {
		return s.denySession(flow, errDeviceUnavailable)
	}
	email, statusCode, reqErr := s.fetchMeWithRetry(ctx, baseURL, token)

	if isTransientSessionCheckFailure(statusCode, reqErr) {
		slog.Warn("Account session restore failed, continuing in offline fallback", "status_code", statusCode, "error", reqErr)
		s.mu.Lock()
		if !s.closed && s.flow == flow {
			s.token = token
			s.checkedToken = token
			s.state = State{
				SignedIn:         true,
				Offline:          true,
				Email:            acc.Email,
				HasStoredSession: true,
				NetworkError:     true,
				Error:            formatSessionCheckError(statusCode, reqErr),
			}
		}
		snapshot := s.state
		s.mu.Unlock()
		return snapshot
	}

	if statusCode == http.StatusUnauthorized || statusCode == http.StatusForbidden {
		message := errSessionExpired
		if errors.Is(reqErr, deviceConflict) {
			message = errDeviceConflict
		}
		return s.denySession(flow, message)
	}

	if email == "" {
		email = acc.Email
	}
	s.fileMu.Lock()
	defer s.fileMu.Unlock()
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed || s.flow != flow {
		return s.state
	}
	if storagePath != "" && (email != acc.Email || acc.Offline) {
		_ = saveStoredAccount(storagePath, storedAccount{
			Token:   token,
			Email:   email,
			Offline: false,
		})
	}
	s.token = token
	s.checkedToken = token
	s.state = State{
		SignedIn:         true,
		Offline:          false,
		Email:            email,
		HasStoredSession: true,
	}
	return s.state
}

func (s *Service) State(ctx context.Context) State {
	if ctx == nil {
		ctx = context.Background()
	}

	s.mu.Lock()
	snapshot := s.state
	curToken := s.token
	checkedToken := s.checkedToken
	storagePath := s.storagePath
	flow := s.flow
	closed := s.closed || s.denied
	s.mu.Unlock()

	if closed {
		return snapshot
	}

	if snapshot.SignedIn {
		s.fileMu.Lock()
		acc, err := loadStoredAccount(storagePath)
		s.fileMu.Unlock()
		if err != nil || acc.Token == "" {
			s.mu.Lock()
			if !s.closed && s.flow == flow && s.state.SignedIn {
				s.token = ""
				s.checkedToken = ""
				s.state = State{
					SignedIn: false,
					Offline:  err == nil && acc.Offline,
				}
			}
			snapshot = s.state
			s.mu.Unlock()
			return snapshot
		}
		if acc.Token != curToken {
			return s.Restore(ctx)
		}
		return snapshot
	}

	if !snapshot.Waiting && !snapshot.Checking {
		s.fileMu.Lock()
		acc, err := loadStoredAccount(storagePath)
		s.fileMu.Unlock()
		if err == nil && acc.Token != "" {
			if acc.Token != checkedToken {
				return s.Restore(ctx)
			}
			return snapshot
		}
		if err == nil && acc.Offline && !snapshot.Offline {
			s.mu.Lock()
			if !s.closed && s.flow == flow && !s.state.SignedIn && !s.state.Waiting && !s.state.Checking {
				s.state.Offline = true
				s.state.Error = ""
				s.state.NetworkError = false
			}
			snapshot = s.state
			s.mu.Unlock()
			return snapshot
		}
		if os.IsNotExist(err) && (snapshot.HasStoredSession || snapshot.Offline) {
			s.mu.Lock()
			if !s.closed && s.flow == flow && !s.state.SignedIn && !s.state.Waiting && !s.state.Checking {
				s.token = ""
				s.checkedToken = ""
				s.state = State{SignedIn: false}
			}
			snapshot = s.state
			s.mu.Unlock()
		}
	}

	return snapshot
}

func (s *Service) StartLogin(ctx context.Context) (State, error) {
	rawHash := make([]byte, 32)
	if _, err := rand.Read(rawHash); err != nil {
		return s.State(ctx), err
	}
	hash := "desktop_" + hex.EncodeToString(rawHash)

	pollCtx, pollCancel := context.WithCancel(context.Background())

	s.mu.Lock()
	if s.closed {
		snapshot := s.state
		s.mu.Unlock()
		pollCancel()
		return snapshot, errors.New("account service closed")
	}
	s.flow++
	flow := s.flow
	if s.pollCancel != nil {
		s.pollCancel()
	}
	if s.device == "" {
		s.mu.Unlock()
		pollCancel()
		return s.denySession(flow, errDeviceUnavailable), errors.New(errDeviceUnavailable)
	}
	s.pollCancel = pollCancel
	s.token = ""
	s.checkedToken = ""
	loginURL := s.baseURL + "/auth/google?app_hash=" + hash
	s.state = State{Waiting: true}
	s.mu.Unlock()

	if ctx == nil {
		ctx = context.Background()
	}
	startCtx, cancelStart := context.WithCancel(ctx)
	stop := context.AfterFunc(pollCtx, cancelStart)
	startErr := s.registerDesktopLogin(startCtx, hash)
	stop()
	cancelStart()
	if errors.Is(startErr, deviceConflict) {
		pollCancel()
		return s.denySession(flow, errDeviceConflict), startErr
	}

	s.mu.Lock()
	if s.closed || s.flow != flow {
		snapshot := s.state
		s.mu.Unlock()
		pollCancel()
		return snapshot, context.Canceled
	}
	if startErr != nil || ctx.Err() != nil {
		if startErr == nil {
			startErr = errDesktopStart
		}
		s.state = State{Error: startErr.Error()}
		s.pollCancel = nil
		snapshot := s.state
		s.mu.Unlock()
		pollCancel()
		return snapshot, startErr
	}
	s.state.LoginURL = loginURL
	openBrowser := s.openBrowser
	s.mu.Unlock()

	var browserErr error
	if openBrowser != nil {
		browserErr = openBrowser(loginURL)
	}

	s.mu.Lock()
	if s.closed {
		snapshot := s.state
		s.mu.Unlock()
		pollCancel()
		return snapshot, errors.New("account service closed")
	}
	if s.flow != flow {
		snapshot := s.state
		s.mu.Unlock()
		pollCancel()
		return snapshot, nil
	}
	if browserErr != nil {
		s.state.Error = errBrowserOpenFailed
	}
	snapshot := s.state
	s.wg.Add(1)
	go s.poll(pollCtx, hash, flow)
	s.mu.Unlock()

	return snapshot, nil
}

func (s *Service) EnableOfflineMode(ctx context.Context) State {
	s.mu.Lock()
	if s.closed || s.denied || s.device == "" {
		snapshot := s.state
		s.mu.Unlock()
		return snapshot
	}
	s.flow++
	flow := s.flow
	if s.pollCancel != nil {
		s.pollCancel()
		s.pollCancel = nil
	}
	storagePath := s.storagePath
	token := s.token
	email := s.state.Email
	s.state = State{
		SignedIn:         token != "",
		Offline:          true,
		Email:            email,
		HasStoredSession: token != "",
	}
	snapshot := s.state
	s.mu.Unlock()

	if storagePath != "" {
		s.fileMu.Lock()
		if existing, err := loadStoredAccount(storagePath); err == nil {
			if existing.Token != "" {
				token = existing.Token
			}
			if existing.Email != "" {
				email = existing.Email
			}
		}
		_ = saveStoredAccount(storagePath, storedAccount{
			Token:   token,
			Email:   email,
			Offline: true,
		})
		s.mu.Lock()
		if !s.closed && s.flow == flow {
			s.token = token
			s.state.SignedIn = token != ""
			s.state.HasStoredSession = token != ""
			s.state.Email = email
			s.state.Offline = true
			snapshot = s.state
		}
		s.mu.Unlock()
		s.fileMu.Unlock()
	}

	return snapshot
}

func (s *Service) CancelOrLogout(ctx context.Context) State {
	s.mu.Lock()
	s.flow++
	if s.pollCancel != nil {
		s.pollCancel()
		s.pollCancel = nil
	}
	s.token = ""
	s.checkedToken = ""
	s.state = State{}
	storagePath := s.storagePath
	snapshot := s.state
	s.mu.Unlock()

	s.fileMu.Lock()
	s.mu.Lock()
	shouldDelete := !s.state.SignedIn && !s.state.Waiting
	s.mu.Unlock()
	if shouldDelete {
		_ = deleteToken(storagePath)
	}
	s.fileMu.Unlock()

	return snapshot
}

func (s *Service) Close() {
	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		return
	}
	s.closed = true
	s.flow++
	if s.pollCancel != nil {
		s.pollCancel()
		s.pollCancel = nil
	}
	s.mu.Unlock()
	s.wg.Wait()
}

func (s *Service) poll(ctx context.Context, hash string, flow uint64) {
	defer s.wg.Done()

	for attempt := 0; attempt < s.maxAttempts; attempt++ {
		timer := time.NewTimer(s.pollInterval)
		select {
		case <-ctx.Done():
			timer.Stop()
			return
		case <-timer.C:
		}

		s.mu.Lock()
		active := !s.closed && s.flow == flow
		baseURL := s.baseURL
		storagePath := s.storagePath
		s.mu.Unlock()
		if !active {
			return
		}

		req, err := http.NewRequestWithContext(ctx, http.MethodGet, baseURL+"/api/auth/desktop-auth/"+hash, nil)
		if err != nil {
			s.setPollError(flow, errLoginNetwork)
			return
		}
		req.Header.Set("Cache-Control", "no-store")
		req.Header.Set("X-Prime-Device", s.device)

		resp, err := s.httpClient.Do(req)
		if err != nil {
			if ctx.Err() != nil {
				return
			}
			s.setPollError(flow, errLoginNetwork)
			return
		}

		if resp.StatusCode >= 500 {
			_ = resp.Body.Close()
			s.setPollError(flow, fmt.Sprintf("Сервер входа недоступен (HTTP %d). Повторите попытку.", resp.StatusCode))
			return
		}
		if resp.StatusCode >= 300 && resp.StatusCode < 400 {
			_ = resp.Body.Close()
			s.setPollError(flow, errLoginNetwork)
			return
		}

		if resp.StatusCode == http.StatusForbidden || resp.StatusCode == http.StatusUnauthorized {
			message := errSessionExpired
			if isDeviceConflict(resp) {
				message = errDeviceConflict
			}
			resp.Body.Close()
			s.denySession(flow, message)
			return
		}
		var payload desktopAuthResponse
		err = json.NewDecoder(resp.Body).Decode(&payload)
		_ = resp.Body.Close()

		s.mu.Lock()
		stillActive := !s.closed && s.flow == flow
		s.mu.Unlock()
		if !stillActive {
			return
		}

		if resp.StatusCode >= 200 && resp.StatusCode < 300 && err == nil && payload.Status == "success" && payload.Token != "" {
			email := payload.User.Email
			if email == "" {
				email = payload.Email
			}

			s.fileMu.Lock()
			s.mu.Lock()
			if s.closed || s.flow != flow {
				s.mu.Unlock()
				s.fileMu.Unlock()
				return
			}
			if err := saveStoredAccount(storagePath, storedAccount{
				Token:   payload.Token,
				Email:   email,
				Offline: false,
			}); err != nil {
				s.state.Error = fmt.Sprintf("Не удалось сохранить сессию: %v", err)
				s.state.Waiting = false
				s.mu.Unlock()
				s.fileMu.Unlock()
				return
			}
			s.denied = false
			s.token = payload.Token
			s.checkedToken = payload.Token
			s.state = State{
				SignedIn:         true,
				Offline:          false,
				Email:            email,
				HasStoredSession: true,
			}
			s.mu.Unlock()
			s.fileMu.Unlock()
			return
		}
	}

	s.setPollError(flow, errLoginTimeout)
}

func (s *Service) setPollError(flow uint64, message string) {
	s.mu.Lock()
	if !s.closed && s.flow == flow {
		s.state.Error = message
		s.state.Waiting = false
	}
	s.mu.Unlock()
}

func isTransientSessionCheckFailure(statusCode int, reqErr error) bool {
	if statusCode == http.StatusForbidden || statusCode == http.StatusUnauthorized {
		return false
	}
	if reqErr != nil {
		return true
	}
	return statusCode < 200 || statusCode >= 300
}

func formatSessionCheckError(statusCode int, reqErr error) string {
	if statusCode >= 300 {
		return fmt.Sprintf("%s (HTTP %d)", errSessionCheckFailed, statusCode)
	}
	if errors.Is(reqErr, context.DeadlineExceeded) {
		return errSessionCheckFailed + " (таймаут ожидания ответа)"
	}
	return errSessionCheckFailed
}

func (s *Service) fetchMeWithRetry(ctx context.Context, baseURL, token string) (string, int, error) {
	delays := []time.Duration{150 * time.Millisecond, 350 * time.Millisecond}
	var email string
	var statusCode int
	var reqErr error
	for attempt := 0; attempt < restoreMaxAttempts; attempt++ {
		email, statusCode, reqErr = s.fetchMe(ctx, baseURL, token)
		if !isTransientSessionCheckFailure(statusCode, reqErr) {
			return email, statusCode, reqErr
		}
		if ctx.Err() != nil || attempt >= restoreMaxAttempts-1 {
			break
		}
		if reqErr != nil && s.httpClient != nil {
			s.httpClient.CloseIdleConnections()
		}
		timer := time.NewTimer(delays[attempt])
		select {
		case <-ctx.Done():
			timer.Stop()
			return email, statusCode, ctx.Err()
		case <-timer.C:
		}
	}
	return email, statusCode, reqErr
}

func (s *Service) fetchMe(ctx context.Context, baseURL, token string) (string, int, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, baseURL+"/api/auth/me", nil)
	if err != nil {
		return "", 0, err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("X-Prime-Device", s.device)

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return "", 0, err
	}
	defer resp.Body.Close()
	if isDeviceConflict(resp) {
		return "", resp.StatusCode, deviceConflict
	}

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", resp.StatusCode, nil
	}

	var payload meResponse
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return "", resp.StatusCode, err
	}
	email := payload.User.Email
	if email == "" {
		email = payload.Email
	}
	return email, resp.StatusCode, nil
}

type meResponse struct {
	User struct {
		Email string `json:"email"`
	} `json:"user"`
	Email string `json:"email"`
}

type desktopAuthResponse struct {
	Status string `json:"status"`
	Token  string `json:"token"`
	User   struct {
		Email string `json:"email"`
	} `json:"user"`
	Email string `json:"email"`
}

var deviceConflict = errors.New(errDeviceConflict)

func isDeviceConflict(resp *http.Response) bool {
	var body struct {
		Code string `json:"code"`
	}
	return resp.StatusCode == http.StatusForbidden && json.NewDecoder(resp.Body).Decode(&body) == nil && body.Code == "DEVICE_ACCOUNT_CONFLICT"
}
