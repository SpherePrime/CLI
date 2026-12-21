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
