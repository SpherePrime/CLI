package agent

import (
	"testing"
	"testing/synctest"
	"time"

	"github.com/SpherePrime/CLI/internal/config"
	"github.com/SpherePrime/CLI/vendordeps/fantasy"
	"github.com/SpherePrime/CLI/vendordeps/stretchr/testify/require"
)

func TestConfiguredStreamTimeout(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		inner := &fakeLanguageModel{}
		options := &config.Options{RequestTimeout: new(120)}
		model := configuredTimeoutModel(inner, options)
		stream, err := model.Stream(t.Context(), fantasy.Call{})
		require.NoError(t, err)
		time.Sleep(121 * time.Second)
		require.Error(t, inner.streamCtx.Err())
		for range stream {
		}
		options.RequestTimeout = new(0)
		require.Same(t, inner, configuredTimeoutModel(inner, options))
	})
}

func TestLongSilentReasoning(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		inner := &fakeLanguageModel{}
		inner.stream = func(yield func(fantasy.StreamPart) bool) {
			for range 2 {
				time.Sleep(6 * time.Minute)
				if !yield(fantasy.StreamPart{Error: inner.streamCtx.Err()}) {
					return
				}
			}
		}
		options := &config.Options{}
		model := configuredTimeoutModel(inner, options)
		stream, err := model.Stream(t.Context(), fantasy.Call{})
		require.NoError(t, err)
		parts := 0
		for part := range stream {
			require.NoError(t, part.Error)
			parts++
		}
		require.Equal(t, 2, parts)
	})
}
