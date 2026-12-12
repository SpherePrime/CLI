package server

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/SpherePrime/CLI/internal/account"
	"github.com/SpherePrime/CLI/internal/agent/primeai"
	"github.com/SpherePrime/CLI/internal/proto"
	"github.com/SpherePrime/CLI/vendordeps/stretchr/testify/require"
)

func TestServerInitializesAccountService(t *testing.T) {
	t.Setenv("PRIME_GLOBAL_DATA", t.TempDir())

	srv := NewServer(nil, "tcp", "127.0.0.1:0")
	require.NotNil(t, srv.Account())
	require.NoError(t, srv.Close())

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	inProc := NewInProcessWithOptions(ctx, nil, "")
	require.NotNil(t, inProc.Account())
	require.NoError(t, inProc.Close())
}

func TestAccountEndpointsFlowAndTokenRedaction(t *testing.T) {
	t.Parallel()

	const rawToken = "tok_never_expose_in_http_json"
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/api/auth/me":
			if r.Header.Get("Authorization") != "Bearer "+rawToken {
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"user": map[string]string{"email": "server@sphereprime.ru"},
			})
		case r.URL.Path == "/api/auth/desktop-start":
			w.WriteHeader(http.StatusOK)
		case strings.HasPrefix(r.URL.Path, "/api/auth/desktop-auth/"):
			_ = json.NewEncoder(w).Encode(map[string]any{
				"status": "success",
				"token":  rawToken,
				"user":   map[string]string{"email": "server@sphereprime.ru"},
			})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer upstream.Close()

	svc := account.NewService(
		testAccountOptions(t.TempDir(), upstream.URL)...,
	)
	defer svc.Close()

	srv := &Server{account: svc}
	srv.installHandler()

	doReq := func(method, path string) (int, string, proto.AccountState) {
		t.Helper()
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(method, path, nil)
		srv.Handler().ServeHTTP(rec, req)
		body := rec.Body.String()
		require.NotContains(t, body, rawToken)
		var st proto.AccountState
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &st))
		return rec.Code, body, st
	}

	code, _, st := doReq(http.MethodGet, "/v1/account")
	require.Equal(t, http.StatusOK, code)
	require.False(t, st.SignedIn)

	code, _, st = doReq(http.MethodPost, "/v1/account/login")
	require.Equal(t, http.StatusOK, code)
	require.True(t, st.Waiting)
	require.Contains(t, st.LoginURL, upstream.URL+"/auth/google?app_hash=desktop_")

	require.Eventually(t, func() bool {
		_, _, cur := doReq(http.MethodGet, "/v1/account")
		return cur.SignedIn
	}, 2*time.Second, 5*time.Millisecond)

	code, _, st = doReq(http.MethodPost, "/v1/account/restore")
	require.Equal(t, http.StatusOK, code)
	require.True(t, st.SignedIn)
	require.Equal(t, "server@sphereprime.ru", st.Email)

	code, _, st = doReq(http.MethodPost, "/v1/account/logout")
	require.Equal(t, http.StatusOK, code)
	require.False(t, st.SignedIn)
	require.False(t, st.HasStoredSession)
	require.Empty(t, st.Email)
}

func TestAccountRestore503PreservesSessionViaHTTP(t *testing.T) {
	t.Parallel()

	failUpstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/auth/desktop-start" {
			w.WriteHeader(http.StatusOK)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/api/auth/desktop-auth/") {
			_ = json.NewEncoder(w).Encode(map[string]any{
				"status": "success",
				"token":  "tok_keep_via_http",
				"user":   map[string]string{"email": "user@sphereprime.ru"},
			})
			return
		}
		w.WriteHeader(http.StatusServiceUnavailable)
	}))
	defer failUpstream.Close()

	svc := account.NewService(testAccountOptions(t.TempDir(), failUpstream.URL)...)
	defer svc.Close()

	srv := &Server{account: svc}
	srv.installHandler()

	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/v1/account/login", nil))
	require.Equal(t, http.StatusOK, rec.Code)

	require.Eventually(t, func() bool {
		r := httptest.NewRecorder()
		srv.Handler().ServeHTTP(r, httptest.NewRequest(http.MethodGet, "/v1/account", nil))
		var st proto.AccountState
		_ = json.Unmarshal(r.Body.Bytes(), &st)
		return st.SignedIn
	}, 2*time.Second, 5*time.Millisecond)

	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/v1/account/restore", nil))
	require.Equal(t, http.StatusOK, rec.Code)
	var restored proto.AccountState
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &restored))
	require.True(t, restored.SignedIn)
	require.True(t, restored.Offline)
	require.True(t, restored.HasStoredSession)
	require.True(t, restored.NetworkError)
	require.Equal(t, "user@sphereprime.ru", restored.Email)
	require.NotContains(t, rec.Body.String(), "tok_keep_via_http")

	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/v1/account/offline", nil))
	require.Equal(t, http.StatusOK, rec.Code)
	var offlineState proto.AccountState
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &offlineState))
	require.True(t, offlineState.Offline)
}

func testAccountOptions(dir, baseURL string) []account.Option {
	return []account.Option{
		account.WithStoragePath(filepath.Join(dir, "prime-account.bin")),
		account.WithBaseURL(baseURL),
		account.WithPollInterval(5 * time.Millisecond),
		account.WithMaxAttempts(20),
		account.WithOpenBrowser(func(string) error { return nil }),
	}
}

func TestAccountLimitsEndpoints(t *testing.T) {
	const rawAcctToken = "tok_acct_limits_secret"
	const rawSessToken = "tok_sess_limits_secret"

	var limitsCalls int
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/api/auth/me":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"user": map[string]string{"email": "limits@sphereprime.ru"},
			})
		case r.URL.Path == "/api/auth/desktop-start":
			w.WriteHeader(http.StatusOK)
		case strings.HasPrefix(r.URL.Path, "/api/auth/desktop-auth/"):
			_ = json.NewEncoder(w).Encode(map[string]any{
				"status": "success",
				"token":  rawAcctToken,
				"user":   map[string]string{"email": "limits@sphereprime.ru"},
			})
		case r.URL.Path == "/api/prime/session":
			require.Equal(t, "Bearer "+rawAcctToken, r.Header.Get("Authorization"))
			_ = json.NewEncoder(w).Encode(map[string]any{
				"token":     rawSessToken,
				"expiresAt": time.Now().Add(10 * time.Minute).UnixMilli(),
			})
		case r.URL.Path == "/api/prime/limits":
			require.Equal(t, "Bearer "+rawSessToken, r.Header.Get("Authorization"))
			limitsCalls++
			pct := 25.0 * float64(limitsCalls)
			_ = json.NewEncoder(w).Encode(map[string]any{
				"planName":           "Pro",
				"cacheWeightPercent": 10,
				"fiveHour": map[string]any{
					"usedTokens":     500 * limitsCalls,
					"limitTokens":    2000,
					"percent":        pct,
					"resetInSeconds": 3600,
				},
				"weekly": map[string]any{
					"usedTokens":     1000,
					"limitTokens":    20000,
					"percent":        5.0,
					"resetInSeconds": 86400,
				},
			})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer upstream.Close()
	t.Setenv("PRIMEAI_URL", upstream.URL)

	svc := account.NewService(testAccountOptions(t.TempDir(), upstream.URL)...)
	defer svc.Close()

	srv := &Server{account: svc}
	srv.installHandler()

	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/v1/account/limits", nil))
	require.Equal(t, http.StatusOK, rec.Code)
	var signedOut proto.PrimeAILimits
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &signedOut))
	require.False(t, signedOut.Available)

	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/v1/account/login", nil))
	require.Equal(t, http.StatusOK, rec.Code)
	require.Eventually(t, func() bool {
		return svc.Token() == rawAcctToken
	}, 2*time.Second, 5*time.Millisecond)

	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/v1/account/limits", nil))
	require.Equal(t, http.StatusOK, rec.Code)
	require.NotContains(t, rec.Body.String(), rawAcctToken)
	require.NotContains(t, rec.Body.String(), rawSessToken)
	var first proto.PrimeAILimits
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &first))
	require.True(t, first.Available)
	require.Equal(t, "Pro", first.PlanName)
	require.NotNil(t, first.FiveHour)
	require.Equal(t, 25.0, first.FiveHour.Percent)

	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/v1/account/limits", nil))
	require.Equal(t, http.StatusOK, rec.Code)
	require.Equal(t, 1, limitsCalls)

	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/v1/account/limits/refresh", nil))
	require.Equal(t, http.StatusOK, rec.Code)
	require.NotContains(t, rec.Body.String(), rawAcctToken)
	require.NotContains(t, rec.Body.String(), rawSessToken)
	var refreshed proto.PrimeAILimits
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &refreshed))
	require.True(t, refreshed.Available)
	require.Equal(t, 50.0, refreshed.FiveHour.Percent)
	require.Equal(t, 2, limitsCalls)
}

func TestAccountLimitsUnavailableUpstreamDoesNotCrash(t *testing.T) {
	const rawAcctToken = "tok_acct_unavailable"
	authSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/api/auth/me":
			_ = json.NewEncoder(w).Encode(map[string]any{"user": map[string]string{"email": "u@sphereprime.ru"}})
		case r.URL.Path == "/api/auth/desktop-start":
			w.WriteHeader(http.StatusOK)
		case strings.HasPrefix(r.URL.Path, "/api/auth/desktop-auth/"):
			_ = json.NewEncoder(w).Encode(map[string]any{
				"status": "success",
				"token":  rawAcctToken,
				"user":   map[string]string{"email": "u@sphereprime.ru"},
			})
		}
	}))
	defer authSrv.Close()
	t.Setenv("PRIMEAI_URL", "http://127.0.0.1:1")

	svc := account.NewService(testAccountOptions(t.TempDir(), authSrv.URL)...)
	defer svc.Close()

	srv := &Server{account: svc}
	srv.installHandler()

	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/v1/account/login", nil))
	require.Equal(t, http.StatusOK, rec.Code)
	require.Eventually(t, func() bool {
		return svc.Token() == rawAcctToken
	}, 2*time.Second, 5*time.Millisecond)

	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/v1/account/limits/refresh", nil))
	require.Equal(t, http.StatusOK, rec.Code)
	require.NotContains(t, rec.Body.String(), rawAcctToken)
	var lim proto.PrimeAILimits
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &lim))
	require.False(t, lim.Available)
	require.NotEmpty(t, lim.Error)
}

func TestAccountLimitsRefreshPreservesCachedOnTransientError(t *testing.T) {
	primeai.ClearLimits()
	t.Cleanup(primeai.ClearLimits)

	const rawAcctToken = "tok_acct_preserve_cache"
	var failLimits bool
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/api/auth/me":
			_ = json.NewEncoder(w).Encode(map[string]any{"user": map[string]string{"email": "keep@sphereprime.ru"}})
		case r.URL.Path == "/api/auth/desktop-start":
			w.WriteHeader(http.StatusOK)
		case strings.HasPrefix(r.URL.Path, "/api/auth/desktop-auth/"):
			_ = json.NewEncoder(w).Encode(map[string]any{
				"status": "success",
				"token":  rawAcctToken,
				"user":   map[string]string{"email": "keep@sphereprime.ru"},
			})
		case r.URL.Path == "/api/prime/session":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"token":     "sess_keep",
				"expiresAt": time.Now().Add(10 * time.Minute).UnixMilli(),
			})
		case r.URL.Path == "/api/prime/limits":
			if failLimits {
				w.WriteHeader(http.StatusServiceUnavailable)
				_, _ = w.Write([]byte(`{"error":"temporary upstream error"}`))
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"planName": "Pro",
				"fiveHour": map[string]any{"usedTokens": 1000, "limitTokens": 4000, "percent": 25.0},
				"weekly":   map[string]any{"usedTokens": 5000, "limitTokens": 50000, "percent": 10.0},
			})
		}
	}))
	defer upstream.Close()
	t.Setenv("PRIMEAI_URL", upstream.URL)

	svc := account.NewService(testAccountOptions(t.TempDir(), upstream.URL)...)
	defer svc.Close()

	srv := &Server{account: svc}
	srv.installHandler()

	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/v1/account/login", nil))
	require.Equal(t, http.StatusOK, rec.Code)
	require.Eventually(t, func() bool { return svc.Token() == rawAcctToken }, 2*time.Second, 5*time.Millisecond)

	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/v1/account/limits", nil))
	require.Equal(t, http.StatusOK, rec.Code)

	failLimits = true
	rec = httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/v1/account/limits/refresh", nil))
	require.Equal(t, http.StatusOK, rec.Code)

	var kept proto.PrimeAILimits
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &kept))
	require.True(t, kept.Available)
	require.NotNil(t, kept.FiveHour)
	require.Equal(t, 25.0, kept.FiveHour.Percent)
	require.NotEmpty(t, kept.Error)
}
