package primeai

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

type LimitsStore struct {
	mu             sync.RWMutex
	cached         *Limits
	cachedTokenSum string
	nextID         uint64
	listeners      map[uint64]func(Limits)
}

func NewLimitsStore() *LimitsStore {
	return &LimitsStore{
		listeners: make(map[uint64]func(Limits)),
	}
}

func tokenDigest(token string) string {
	if token == "" {
		return ""
	}
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

func (s *LimitsStore) Cached() (Limits, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.cached == nil {
		return Limits{}, false
	}
	return cloneLimits(*s.cached), true
}

func (s *LimitsStore) CachedForToken(token string) (Limits, bool) {
	sum := tokenDigest(token)
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.cached == nil {
		return Limits{}, false
	}
	if sum != "" && s.cachedTokenSum != "" && s.cachedTokenSum != sum {
		return Limits{}, false
	}
	return cloneLimits(*s.cached), true
}

func (s *LimitsStore) Set(l Limits) {
	s.setWithDigest("", l)
}

func (s *LimitsStore) SetForToken(token string, l Limits) {
	s.setWithDigest(tokenDigest(token), l)
}

func hasLimitWindows(l Limits) bool {
	return l.FiveHour != nil || l.Weekly != nil
}

func mergeLimits(previous *Limits, next Limits) Limits {
	cp := cloneLimits(next)
	if previous == nil {
		return cp
	}
	if cp.PlanName == "" {
		cp.PlanName = previous.PlanName
	}
	if cp.CacheWeightPercent == 0 && previous.CacheWeightPercent != 0 {
		cp.CacheWeightPercent = previous.CacheWeightPercent
	}
	if cp.FiveHour == nil && previous.FiveHour != nil {
		fh := *previous.FiveHour
		cp.FiveHour = &fh
	}
	if cp.Weekly == nil && previous.Weekly != nil {
		wk := *previous.Weekly
		cp.Weekly = &wk
	}
	return cp
}

func (s *LimitsStore) setWithDigest(digest string, l Limits) {
	if !l.Available || !hasLimitWindows(l) {
		return
	}
	s.mu.Lock()
	sameToken := digest == "" || s.cachedTokenSum == "" || s.cachedTokenSum == digest
	var base *Limits
	if sameToken {
		base = s.cached
	}
	cp := mergeLimits(base, l)
	s.cached = &cp
	if digest != "" {
		s.cachedTokenSum = digest
	}
	listeners := make([]func(Limits), 0, len(s.listeners))
	for _, fn := range s.listeners {
		listeners = append(listeners, fn)
	}
	s.mu.Unlock()

	for _, fn := range listeners {
		fn(cloneLimits(cp))
	}
}

func (s *LimitsStore) Clear() {
	s.mu.Lock()
	s.cached = nil
	s.cachedTokenSum = ""
	s.mu.Unlock()
}

func (s *LimitsStore) Subscribe(fn func(Limits)) func() {
	if fn == nil {
		return func() {}
	}
	s.mu.Lock()
	s.nextID++
	id := s.nextID
	s.listeners[id] = fn
	s.mu.Unlock()
	return func() {
		s.mu.Lock()
		delete(s.listeners, id)
		s.mu.Unlock()
	}
}

var defaultLimitsStore = NewLimitsStore()

func DefaultLimitsStore() *LimitsStore {
	return defaultLimitsStore
}

func CachedLimits() (Limits, bool) {
	return defaultLimitsStore.Cached()
}

func CachedLimitsForToken(token string) (Limits, bool) {
	return defaultLimitsStore.CachedForToken(token)
}

func SetLimits(l Limits) {
	defaultLimitsStore.Set(l)
}

func ClearLimits() {
	defaultLimitsStore.Clear()
}

func SubscribeLimits(fn func(Limits)) func() {
	return defaultLimitsStore.Subscribe(fn)
}

type wireLimitWindow struct {
	UsedTokens      int64           `json:"usedTokens"`
	UsedTokensSnake int64           `json:"used_tokens"`
	LimitTokens     int64           `json:"limitTokens"`
	LimitTokensSnk  int64           `json:"limit_tokens"`
	UsedRequests    int64           `json:"usedRequests"`
	UsedReqSnake    int64           `json:"used_requests"`
	LimitRequests   int64           `json:"limitRequests"`
	LimitReqSnake   int64           `json:"limit_requests"`
	Percent         float64         `json:"percent"`
	ResetAt         json.RawMessage `json:"resetAt"`
	ResetAtSnake    json.RawMessage `json:"reset_at"`
	ResetInSeconds  int64           `json:"resetInSeconds"`
	ResetInSecSnake int64           `json:"reset_in_seconds"`
}

type wireLimitsPayload struct {
	Type                 string           `json:"type,omitempty"`
	PlanName             string           `json:"planName,omitempty"`
	PlanNameSnake        string           `json:"plan_name,omitempty"`
	CacheWeightPercent   int              `json:"cacheWeightPercent"`
	CacheWeightSnake     int              `json:"cache_weight_percent"`
	FiveHour             *wireLimitWindow `json:"fiveHour,omitempty"`
	FiveHourSnake        *wireLimitWindow `json:"five_hour,omitempty"`
	Weekly               *wireLimitWindow `json:"weekly,omitempty"`
	UpdatedAt            string           `json:"updatedAt,omitempty"`
	UpdatedAtSnake       string           `json:"updated_at,omitempty"`
	Limits               *wireLimitsBody  `json:"limits,omitempty"`
	Data                 *wireLimitsBody  `json:"data,omitempty"`
}

type wireLimitsBody struct {
	PlanName           string           `json:"planName,omitempty"`
	PlanNameSnake      string           `json:"plan_name,omitempty"`
	CacheWeightPercent int              `json:"cacheWeightPercent"`
	CacheWeightSnake   int              `json:"cache_weight_percent"`
	FiveHour           *wireLimitWindow `json:"fiveHour,omitempty"`
	FiveHourSnake      *wireLimitWindow `json:"five_hour,omitempty"`
	Weekly             *wireLimitWindow `json:"weekly,omitempty"`
	UpdatedAt          string           `json:"updatedAt,omitempty"`
	UpdatedAtSnake     string           `json:"updated_at,omitempty"`
}

func DecodeLimits(data []byte) (Limits, error) {
	var raw wireLimitsPayload
	if err := json.Unmarshal(data, &raw); err != nil {
		return Limits{}, err
	}
	planName := firstNonEmpty(raw.PlanName, raw.PlanNameSnake)
	cacheWeight := firstNonZeroInt(raw.CacheWeightPercent, raw.CacheWeightSnake)
	fiveHour := firstNonNilWindow(raw.FiveHour, raw.FiveHourSnake)
	weekly := raw.Weekly
	updatedAt := firstNonEmpty(raw.UpdatedAt, raw.UpdatedAtSnake)
	for _, nested := range []*wireLimitsBody{raw.Limits, raw.Data} {
		if nested == nil {
			continue
		}
		if name := firstNonEmpty(nested.PlanName, nested.PlanNameSnake); name != "" {
			planName = name
		}
		if weight := firstNonZeroInt(nested.CacheWeightPercent, nested.CacheWeightSnake); weight != 0 {
			cacheWeight = weight
		}
		if fh := firstNonNilWindow(nested.FiveHour, nested.FiveHourSnake); fh != nil {
			fiveHour = fh
		}
		if nested.Weekly != nil {
			weekly = nested.Weekly
		}
		if ts := firstNonEmpty(nested.UpdatedAt, nested.UpdatedAtSnake); ts != "" {
			updatedAt = ts
		}
	}
	if fiveHour == nil && weekly == nil {
		return Limits{Available: false}, fmt.Errorf("limits payload contains no usage windows")
	}
	if updatedAt == "" {
		updatedAt = time.Now().UTC().Format(time.RFC3339)
	}
	return Limits{
		Available:          true,
		PlanName:           planName,
		CacheWeightPercent: cacheWeight,
		FiveHour:           convertWireWindow(fiveHour),
		Weekly:             convertWireWindow(weekly),
		UpdatedAt:          updatedAt,
	}, nil
}

func firstNonEmpty(a, b string) string {
	if a != "" {
		return a
	}
	return b
}

func firstNonZeroInt(a, b int) int {
	if a != 0 {
		return a
	}
	return b
}

func firstNonZeroInt64(a, b int64) int64 {
	if a != 0 {
		return a
	}
	return b
}

func firstNonNilWindow(a, b *wireLimitWindow) *wireLimitWindow {
	if a != nil {
		return a
	}
	return b
}

func convertWireWindow(w *wireLimitWindow) *LimitWindow {
	if w == nil {
		return nil
	}
	resetAt := parseResetAt(w.ResetAt)
	if resetAt == "" {
		resetAt = parseResetAt(w.ResetAtSnake)
	}
	return &LimitWindow{
		UsedTokens:     firstNonZeroInt64(w.UsedTokens, w.UsedTokensSnake),
		LimitTokens:    firstNonZeroInt64(w.LimitTokens, w.LimitTokensSnk),
		UsedRequests:   firstNonZeroInt64(w.UsedRequests, w.UsedReqSnake),
		LimitRequests:  firstNonZeroInt64(w.LimitRequests, w.LimitReqSnake),
		Percent:        w.Percent,
		ResetAt:        resetAt,
		ResetInSeconds: firstNonZeroInt64(w.ResetInSeconds, w.ResetInSecSnake),
	}
}

func parseResetAt(raw json.RawMessage) string {
	trimmed := strings.TrimSpace(string(raw))
	if trimmed == "" || trimmed == "null" {
		return ""
	}
	var asStr string
	if err := json.Unmarshal(raw, &asStr); err == nil {
		return asStr
	}
	var asNum float64
	if err := json.Unmarshal(raw, &asNum); err == nil && asNum > 0 {
		ms := int64(asNum)
		return time.UnixMilli(ms).UTC().Format(time.RFC3339)
	}
	return strings.Trim(trimmed, `"`)
}

func cloneLimits(l Limits) Limits {
	if l.FiveHour != nil {
		fh := *l.FiveHour
		l.FiveHour = &fh
	}
	if l.Weekly != nil {
		wk := *l.Weekly
		l.Weekly = &wk
	}
	return l
}

func (c *Client) FetchLimits(ctx context.Context) (Limits, error) {
	if strings.TrimSpace(c.accountToken()) == "" {
		return Limits{Available: false}, nil
	}

	resp, err := c.doWithSession(ctx, func(reqCtx context.Context) (*http.Request, error) {
		req, reqErr := http.NewRequestWithContext(reqCtx, http.MethodGet, c.base()+"/api/prime/limits", nil)
		if reqErr != nil {
			return nil, reqErr
		}
		req.Header.Set("Cache-Control", "no-store")
		return req, nil
	})
	if err != nil {
		return Limits{Available: false, Error: sanitizeErrorString(err.Error(), c.accountToken())}, err
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, 256*1024))
	if err != nil {
		return Limits{Available: false, Error: err.Error()}, err
	}
	if resp.StatusCode != http.StatusOK {
		msg := extractErrorMessage(body, "HTTP "+strconv.Itoa(resp.StatusCode))
		err := fmt.Errorf("PrimeAI limits request failed (%d): %s", resp.StatusCode, msg)
		return Limits{Available: false, Error: msg}, err
	}

	limits, err := DecodeLimits(body)
	if err != nil {
		return Limits{Available: false, Error: err.Error()}, err
	}
	if c.limits != nil {
		c.limits.SetForToken(c.accountToken(), limits)
	}
	return limits, nil
}

func FetchLimits(ctx context.Context) (Limits, error) {
	return DefaultClient().FetchLimits(ctx)
}

var (
	tokenLimitsClientMu      sync.Mutex
	tokenLimitsClientBaseURL string
	tokenLimitsClientDigest  string
	tokenLimitsClient        *Client
)

func FetchLimitsWithToken(ctx context.Context, accountToken string) (Limits, error) {
	token := strings.TrimSpace(accountToken)
	if token == "" {
		return Limits{Available: false}, nil
	}
	base := BaseURL()
	digest := tokenDigest(token)
	tokenLimitsClientMu.Lock()
	if tokenLimitsClient == nil || tokenLimitsClientBaseURL != base || tokenLimitsClientDigest != digest {
		tokenLimitsClient = NewClient(
			func() string { return token },
			WithBaseURL(func() string { return base }),
			WithLimitsStore(defaultLimitsStore),
		)
		tokenLimitsClientBaseURL = base
		tokenLimitsClientDigest = digest
	}
	client := tokenLimitsClient
	tokenLimitsClientMu.Unlock()
	return client.FetchLimits(ctx)
}

func sanitizeErrorString(msg, secret string) string {
	if secret != "" {
		msg = strings.ReplaceAll(msg, secret, "[redacted]")
	}
	return msg
}
