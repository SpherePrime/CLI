package agent

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/SpherePrime/CLI/internal/message"
	"github.com/SpherePrime/CLI/vendordeps/fantasy"
)

const (
	projectionInlineBytes = 8192
	projectionEdgeBytes   = 1024
)

type toolArtifactsContext struct {
	Store toolArtifactStore
	Scope string
}

type toolArtifactsContextKey struct{}

func withToolArtifacts(ctx context.Context, store toolArtifactStore, scope string) context.Context {
	return context.WithValue(ctx, toolArtifactsContextKey{}, toolArtifactsContext{Store: store, Scope: scope})
}

func toolArtifactsFromContext(ctx context.Context) toolArtifactsContext {
	value, _ := ctx.Value(toolArtifactsContextKey{}).(toolArtifactsContext)
	return value
}

func (a *sessionAgent) toolArtifactStore() (toolArtifactStore, error) {
	a.artifactStoreOnce.Do(func() {
		a.artifactStore, a.artifactStoreErr = newToolArtifactStore(a.dataDir)
	})
	return a.artifactStore, a.artifactStoreErr
}

func (a *sessionAgent) toolScope(sessionID string) string {
	return a.dataDir + "|" + sessionID
}

func projectToolMessages(ctx context.Context, scope string, store toolArtifactStore, messages []fantasy.Message) []fantasy.Message {
	calls := agedCalls(messages)
	projected := ageToolHistory(ctx, scope, store, cloneFantasyMessages(messages), runtimeHistoryAgingPolicy())
	for i := range projected {
		for j, part := range projected[i].Content {
			result, ok := part.(fantasy.ToolResultPart)
			if !ok {
				continue
			}
			call := calls[result.ToolCallID]
			if call.Name == message.InternalEventTool || inlineDocumentedTool(call.Name) || isProtectedSkillView(call.Name, call.Input) {
				continue
			}
			project := func(raw string, outcome fantasy.ToolOutcome) string {
				return projectToolResultText(ctx, scope, store, result.ToolCallID, outcome, raw, compactToolOutput(call.Name, raw))
			}
			switch output := result.Output.(type) {
			case fantasy.ToolResultOutputContentText:
				output.Text = project(output.Text, result.Outcome)
				result.Output = output
			case fantasy.ToolResultOutputContentMedia:
				output.Text = project(output.Text, result.Outcome)
				result.Output = output
			case fantasy.ToolResultOutputContentError:
				if output.Error == nil {
					continue
				}
				raw := output.Error.Error()
				if rewritten := project(raw, fantasy.ToolOutcomeFailure); rewritten != raw {
					output.Error = errors.New(rewritten)
					result.Output = output
				}
			default:
				continue
			}
			projected[i].Content[j] = result
		}
	}
	return projected
}

func projectToolResultText(ctx context.Context, scope string, store toolArtifactStore, callID string, outcome fantasy.ToolOutcome, raw, text string) string {
	if len(raw) <= projectionInlineBytes || store == nil {
		return text
	}
	id, err := store.Put(ctx, scope, callID, outcome, []byte(raw))
	if err != nil {
		return text
	}
	label, edge := "tool", projectionEdgeBytes
	switch outcome {
	case fantasy.ToolOutcomeFailure:
		label, edge = "failure", 2*projectionEdgeBytes
	case fantasy.ToolOutcomeSuccess:
		label = "success"
	}
	var builder strings.Builder
	fmt.Fprintf(&builder, "%s result shortened: %d bytes. Call %s with artifact_id=%q to read the original.\n", label, len(raw), readToolResultName, id)
	if len(text) <= 2*edge {
		builder.WriteString(text)
	} else {
		fmt.Fprintf(&builder, "%s\n[...]\n%s", utf8SafePrefix(text, edge), utf8SafeSuffix(text, edge))
	}
	return builder.String()
}

func utf8SafePrefix(text string, limit int) string {
	if len(text) <= limit {
		return text
	}
	end := limit
	for end > 0 && !utf8.RuneStart(text[end]) {
		end--
	}
	return text[:end]
}

func utf8SafeSuffix(text string, limit int) string {
	if len(text) <= limit {
		return text
	}
	start := len(text) - limit
	for start < len(text) && !utf8.RuneStart(text[start]) {
		start++
	}
	return text[start:]
}
