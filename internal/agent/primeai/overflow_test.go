package primeai

import (
	"io"
	"strings"
	"testing"

	"github.com/SpherePrime/CLI/vendordeps/fantasy"
	"github.com/SpherePrime/CLI/vendordeps/stretchr/testify/require"
)

func TestContextOverflowSignals(t *testing.T) {
	m := &languageModel{client: &Client{}}
	var streamErr error
	m.consumeSSE(t.Context(), io.NopCloser(strings.NewReader("event: error\ndata: {\"code\":\"upstream_error\",\"detail\":\"maximum context length exceeded\",\"retryable\":true}\n\n")), func(part fantasy.StreamPart) bool { streamErr = part.Error; return true })
	for _, err := range []error{streamErr, m.parseHTTPError(400, "test", []byte(`{"code":"context_length_exceeded"}`)), m.parseHTTPError(413, "test", nil)} {
		var pe *fantasy.ProviderError
		require.ErrorAs(t, err, &pe)
		require.True(t, pe.IsContextTooLarge())
		require.False(t, pe.IsRetryable())
	}
	require.False(t, m.parseHTTPError(429, "test", []byte(`{"code":"LIMIT_EXCEEDED"}`)).(*fantasy.ProviderError).IsContextTooLarge())
}

func TestCodexRelayOverflow(t *testing.T) {
	m := &languageModel{client: &Client{}}
	body := `{"error":{"code":"context_length_exceeded","message":"Shorten the input"}}`
	check := func(t *testing.T, err error) {
		t.Helper()
		var pe *fantasy.ProviderError
		require.ErrorAs(t, err, &pe)
		require.True(t, pe.IsContextTooLarge())
		require.False(t, pe.IsRetryable())
		require.Equal(t, "Shorten the input", pe.Message)
	}
	t.Run("http", func(t *testing.T) {
		check(t, m.parseHTTPError(400, "test", []byte(body)))
	})
	for name, frame := range map[string]string{
		"named": "event: error\ndata: " + body + "\n\n",
		"early": ": waiting for upstream\n\ndata: " + body + "\n\ndata: [DONE]\n\n",
		"last":  "data: " + body,
	} {
		t.Run(name, func(t *testing.T) {
			var failures []error
			m.consumeSSE(t.Context(), io.NopCloser(strings.NewReader(frame)), func(part fantasy.StreamPart) bool {
				if part.Error != nil {
					failures = append(failures, part.Error)
				}
				return true
			})
			require.Len(t, failures, 1)
			check(t, failures[0])
		})
	}
}
