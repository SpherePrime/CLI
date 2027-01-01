package agent

import (
	"context"
	"log/slog"
	"time"

	"github.com/SpherePrime/CLI/internal/agent/primeai"
	"github.com/SpherePrime/CLI/internal/config"
	"github.com/SpherePrime/CLI/vendordeps/catwalk/pkg/catwalk"
	"github.com/SpherePrime/CLI/vendordeps/fantasy/providers/anthropic"
	"github.com/SpherePrime/CLI/vendordeps/fantasy/providers/bedrock"
)

func callMaxOutputTokens(ctx context.Context, store *config.ConfigStore, model Model, providerType catwalk.Type) int64 {
	if providerType == primeai.Name && model.ModelCfg.Provider == primeai.Name {
		options := store.Config().Options
		if options != nil && !options.DisableDefaultProviders && !options.DisableProviderAutoUpdate {
			refreshCtx, cancel := context.WithTimeout(ctx, 2500*time.Millisecond)
			defer cancel()
			if err := store.RefreshPrimeAIIfStale(refreshCtx, 20*time.Second); err != nil {
				slog.Warn("Could not refresh PrimeAI output limits", "error", err)
			}
			current := store.Config().GetModel(primeai.Name, model.ModelCfg.Model)
			if current != nil && current.DefaultMaxTokens > 0 {
				return current.DefaultMaxTokens
			}
			if model.CatwalkCfg.DefaultMaxTokens > 0 {
				return model.CatwalkCfg.DefaultMaxTokens
			}
		}
	}
	maxTokens := modelMaxOutputTokens(model)
	if maxTokens > 0 {
		return maxTokens
	}
	if providerType == anthropic.Name || providerType == bedrock.Name {
		return anthropicDefaultMaxTokens
	}
	return 0
}
