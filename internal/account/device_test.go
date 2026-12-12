package account

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/SpherePrime/CLI/vendordeps/stretchr/testify/require"
)

func TestDeviceHash(t *testing.T) {
	raw := "0123456789abcdef0123456789abcdef"
	hash := deviceHash(raw)
	require.Regexp(t, `^[0-9a-f]{64}$`, hash)
	require.NotContains(t, hash, raw)
	require.Equal(t, hash, deviceHash(" 01234567-89AB-CDEF-0123-456789ABCDEF\n"))
	require.NotEqual(t, hash, deviceHash("1"+raw[1:]))
	for _, id := range []string{"", "uninitialized", strings.Repeat("0", 32), strings.Repeat("x", 32)} {
		require.Empty(t, deviceHash(id))
	}
}

func TestDeviceConflict(t *testing.T) {
	for _, endpoint := range []string{"me", "desktop-auth/"} {
		t.Run(endpoint, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), accountFileName)
			require.NoError(t, saveStoredAccount(path, storedAccount{Token: "previous", Offline: true}))
			var calls atomic.Int32
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if endpoint == "desktop-auth/" && r.URL.Path == "/api/auth/desktop-start" {
					w.WriteHeader(http.StatusOK)
					return
				}
				calls.Add(1)
				if r.Method != "GET" || !strings.HasPrefix(r.URL.Path, "/api/auth/"+endpoint) {
					t.Error("unexpected auth request")
				}
				if got := r.Header.Values("X-Prime-Device"); len(got) != 1 || got[0] != currentDevice() || len(got[0]) != 64 {
					t.Error("invalid device header")
				}
				w.WriteHeader(http.StatusForbidden)
				fmt.Fprint(w, `{"code":"DEVICE_ACCOUNT_CONFLICT","status":"success","token":"foreign"}`)
			}))
			defer server.Close()
			svc := NewService(WithStoragePath(path), WithBaseURL(server.URL), WithOpenBrowser(func(string) error { return nil }), WithPollInterval(time.Millisecond), WithMaxAttempts(2))
			defer svc.Close()
			ctx := context.Background()
			if endpoint == "me" {
				svc.Restore(ctx)
			} else {
				_, err := svc.StartLogin(ctx)
				require.NoError(t, err)
				svc.wg.Wait()
			}
			require.Equal(t, State{Error: errDeviceConflict}, svc.State(ctx))
			require.Empty(t, svc.Token())
			_, err := os.Stat(path)
			require.ErrorIs(t, err, os.ErrNotExist)
			require.Equal(t, int32(1), calls.Load())
		})
	}
}

func TestMissingDeviceFailsClosed(t *testing.T) {
	path := filepath.Join(t.TempDir(), accountFileName)
	require.NoError(t, saveStoredAccount(path, storedAccount{Token: "previous", Offline: true}))
	svc := NewService(WithStoragePath(path), WithOpenBrowser(func(string) error { t.Fatal("unexpected browser"); return nil }))
	defer svc.Close()
	svc.device = ""
	ctx := context.Background()
	require.Empty(t, svc.Token())
	require.Equal(t, State{Error: errDeviceUnavailable}, svc.Restore(ctx))
	state, err := svc.StartLogin(ctx)
	require.Error(t, err)
	require.False(t, state.CanAccessWorkspace())
}

func TestDesktopStartRequiresOK(t *testing.T) {
	for _, code := range []int{201, 204, 302, 403, 500} {
		t.Run(http.StatusText(code), func(t *testing.T) {
			path := filepath.Join(t.TempDir(), accountFileName)
			if code == 403 {
				require.NoError(t, saveStoredAccount(path, storedAccount{Token: "previous"}))
			}
			var calls atomic.Int32
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				calls.Add(1)
				if r.Method != "POST" || r.URL.Path != "/api/auth/desktop-start" {
					t.Error("unexpected request")
				}
				w.Header().Set("Location", "/other")
				w.WriteHeader(code)
				fmt.Fprint(w, `{"code":"DEVICE_ACCOUNT_CONFLICT"}`)
			}))
			defer server.Close()
			svc := NewService(WithStoragePath(path), WithBaseURL(server.URL), WithOpenBrowser(func(string) error { t.Error("unexpected browser"); return nil }))
			defer svc.Close()
			st, err := svc.StartLogin(context.Background())
			require.Error(t, err)
			require.NotEmpty(t, st.Error)
			require.Equal(t, State{Error: st.Error}, st)
			if code == 403 {
				require.Equal(t, errDeviceConflict, st.Error)
			}
			require.Empty(t, svc.Token())
			require.Equal(t, int32(1), calls.Load())
		})
	}
}
