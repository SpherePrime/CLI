package agent

import (
	"context"

	"github.com/SpherePrime/CLI/vendordeps/fantasy"
	"github.com/SpherePrime/CLI/vendordeps/google/uuid"
)

func customToolContext(all []fantasy.AgentTool, dataDir string) (fantasy.PrepareStepFunction, func()) {
	scope := uuid.NewString()
	store, _ := newToolArtifactStore(dataDir)
	available := append(all, newReadToolDocumentationTool())
	if store != nil {
		available = append(available, newReadToolResultTool())
	}
	documents, err := buildToolDocuments(scope, available)
	var definitions []fantasy.Tool
	if err == nil {
		for _, tool := range available {
			var definition fantasy.FunctionTool
			definition, _, err = compactToolDefinition(tool)
			if err != nil {
				break
			}
			definitions = append(definitions, definition)
		}
	}
	prepare := func(ctx context.Context, options fantasy.PrepareStepFunctionOptions) (context.Context, fantasy.PrepareStepResult, error) {
		if err != nil {
			return ctx, fantasy.PrepareStepResult{}, err
		}
		ctx = withToolDocumentation(ctx, scope, documents)
		ctx = withToolArtifacts(ctx, store, scope)
		return ctx, fantasy.PrepareStepResult{
			Tools: available, ToolDefinitions: definitions,
			Messages: projectToolMessages(ctx, scope, store, options.Messages),
		}, nil
	}
	return prepare, func() {
		if store != nil {
			_ = store.DeleteSession(context.Background(), scope)
		}
	}
}
