package agent

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/SpherePrime/CLI/internal/agent/primeai"
	"github.com/SpherePrime/CLI/vendordeps/fantasy"
	"github.com/SpherePrime/CLI/vendordeps/stretchr/testify/require"
)

func TestPrimeAIWaitForLongHistory(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/prime/session" {
			fmt.Fprintf(w, `{"token":"test","expiresAt":%d}`, time.Now().Add(time.Hour).UnixMilli())
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		for range 10 {
			fmt.Fprint(w, ": keepalive\n\n")
			w.(http.Flusher).Flush()
			time.Sleep(40 * time.Millisecond)
		}
		fmt.Fprint(w, "event: text\ndata: {\"delta\":\"answer\"}\n\nevent: done\ndata: {}\n\n")
	}))
	defer server.Close()
	provider, err := primeai.NewProvider(primeai.WithProviderBaseURL(server.URL), primeai.WithProviderAccountToken(func() string { return "test" }))
	require.NoError(t, err)
	model, err := provider.LanguageModel(t.Context(), "test")
	require.NoError(t, err)
	parts, err := newRequestTimeoutModel(model, 200*time.Millisecond).Stream(t.Context(), fantasy.Call{Prompt: fantasy.Prompt{fantasy.NewUserMessage("hello")}})
	require.NoError(t, err)
	var answer string
	for part := range parts {
		require.NoError(t, part.Error)
		answer += part.Delta
	}
	require.Equal(t, "answer", answer)
}
