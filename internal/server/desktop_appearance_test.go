package server

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/SpherePrime/CLI/vendordeps/stretchr/testify/require"
)

func TestDesktopAppearancePublicAndFresh(t *testing.T) {
	var calls atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet || r.RequestURI != "/api/prime/appearance" || r.Header.Get("Authorization") != "" || r.Header.Get("Cookie") != "" {
			t.Error("unexpected upstream request or credentials")
		}
		fmt.Fprintf(w, `{"newYearMode":%t,"extra":1}`, calls.Add(1) == 1)
	}))
	defer upstream.Close()
	t.Setenv("PRIMEAI_URL", upstream.URL)
	srv := &Server{}
	srv.installHandler()
	for _, want := range []string{`{"newYearMode":true}`, `{"newYearMode":false}`} {
		req := httptest.NewRequest(http.MethodGet, "/v1/desktop/appearance?token=private", nil)
		req.Header.Set("Authorization", "Bearer private")
		req.Header.Set("Cookie", "session=private")
		res := httptest.NewRecorder()
		srv.Handler().ServeHTTP(res, req)
		require.Equal(t, http.StatusOK, res.Code)
		require.Equal(t, "no-store", res.Header().Get("Cache-Control"))
		require.JSONEq(t, want, res.Body.String())
	}
}

func TestDesktopAppearanceErrors(t *testing.T) {
	for _, tc := range []struct {
		name   string
		status int
		body   string
	}{
		{"unavailable", 503, `{"newYearMode":false}`},
		{"missing", 200, `{}`},
		{"null", 200, `{"newYearMode":null}`},
		{"wrong type", 200, `{"newYearMode":"false"}`},
		{"broken", 200, `{"newYearMode":false}oops`},
		{"timeout", 0, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if tc.status == 0 {
					select {
					case <-r.Context().Done():
					case <-time.After(5 * time.Second):
						t.Error("upstream request not canceled")
					}
					return
				}
				w.WriteHeader(tc.status)
				fmt.Fprint(w, tc.body)
			}))
			defer upstream.Close()
			t.Setenv("PRIMEAI_URL", upstream.URL)
			srv := &Server{}
			srv.installHandler()
			res := httptest.NewRecorder()
			srv.Handler().ServeHTTP(res, httptest.NewRequest(http.MethodGet, "/v1/desktop/appearance", nil))
			require.Equal(t, http.StatusBadGateway, res.Code)
			require.Equal(t, "no-store", res.Header().Get("Cache-Control"))
			require.NotContains(t, res.Body.String(), "newYearMode")
		})
	}
}
