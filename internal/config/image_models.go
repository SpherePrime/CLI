package config

import (
	"slices"
	"strings"

	"github.com/SpherePrime/CLI/vendordeps/catwalk/pkg/catwalk"
)

const imageOutputOption = "image_output"

func IsImageOutputModel(model catwalk.Model) bool {
	if flag, ok := model.Options.ProviderOptions[imageOutputOption].(bool); ok {
		return flag
	}
	name := strings.ToLower(model.ID)
	if index := strings.LastIndex(name, "/"); index >= 0 {
		name = name[index+1:]
	}
	for _, segment := range strings.FieldsFunc(name, func(r rune) bool { return r == '-' || r == '_' || r == '.' || r == ':' }) {
		if segment == "image" || strings.HasPrefix(segment, "imagen") || segment == "dall" {
			return true
		}
	}
	return false
}

type ProviderImageModel struct {
	ProviderID string
	BaseURL    string
	APIKey     string
	Model      string
}

func imageModelPriority(model catwalk.Model) int {
	if flag, ok := model.Options.ProviderOptions[imageOutputOption].(bool); ok && flag {
		return 0
	}
	if strings.HasPrefix(strings.ToLower(model.ID), "antigravity/") {
		return 1
	}
	return 2
}

func (c *Config) ProviderImageModels() []ProviderImageModel {
	if c == nil || c.Providers == nil {
		return nil
	}
	preferred := ""
	if selected, ok := c.Models[SelectedModelTypeLarge]; ok {
		preferred = selected.Provider
	}
	var providerIDs []string
	for providerID, provider := range c.Providers.Seq2() {
		if provider.Disable || strings.TrimSpace(provider.BaseURL) == "" {
			continue
		}
		if provider.Type != "" && provider.Type != catwalk.TypeOpenAI && provider.Type != catwalk.TypeOpenAICompat {
			continue
		}
		providerIDs = append(providerIDs, providerID)
	}
	slices.SortFunc(providerIDs, func(a, b string) int {
		if a == preferred && b != preferred {
			return -1
		}
		if b == preferred && a != preferred {
			return 1
		}
		return strings.Compare(a, b)
	})
	var candidates []ProviderImageModel
	for _, providerID := range providerIDs {
		provider, ok := c.Providers.Get(providerID)
		if !ok {
			continue
		}
		var models []catwalk.Model
		for _, model := range provider.Models {
			if IsImageOutputModel(model) {
				models = append(models, model)
			}
		}
		slices.SortStableFunc(models, func(a, b catwalk.Model) int {
			return imageModelPriority(a) - imageModelPriority(b)
		})
		baseURL := strings.TrimRight(strings.TrimSpace(provider.BaseURL), "/")
		for _, model := range models {
			candidates = append(candidates, ProviderImageModel{
				ProviderID: providerID,
				BaseURL:    baseURL,
				APIKey:     provider.APIKey,
				Model:      model.ID,
			})
		}
	}
	return candidates
}

func (c *Config) ProviderImageModel() (ProviderImageModel, bool) {
	candidates := c.ProviderImageModels()
	if len(candidates) == 0 {
		return ProviderImageModel{}, false
	}
	return candidates[0], true
}
