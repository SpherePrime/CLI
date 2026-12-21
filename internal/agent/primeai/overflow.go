package primeai

import (
	"github.com/SpherePrime/CLI/vendordeps/fantasy"
	"net/http"
	"strings"
)

func classifyCompletionError(err *fantasy.ProviderError) *fantasy.ProviderError {
	text := strings.ToLower(err.Error())
	overflow := err.StatusCode == http.StatusRequestEntityTooLarge
	for _, signal := range []string{"context_length_exceeded", "context_window_exceeded", "context_too_large", "prompt_too_long", "maximum context length", "context length exceeded", "context window exceeded", "exceeds the context window", "prompt is too long", "input is too long", "too many input tokens", "payload too large", "request entity too large"} {
		if strings.Contains(text, signal) {
			overflow = true
			break
		}
	}
	if overflow {
		err.ContextTooLargeErr = true
		err.NonRetryable = true
		err.TransientError = false
	}
	return err
}
