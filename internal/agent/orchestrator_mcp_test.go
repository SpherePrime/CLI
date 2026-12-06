package agent

import (
	"context"
	"encoding/json"
	"sync/atomic"
	"testing"

	"github.com/SpherePrime/CLI/internal/agent/tools"
	"github.com/SpherePrime/CLI/vendordeps/fantasy"
	"github.com/SpherePrime/CLI/vendordeps/stretchr/testify/require"
)

type fakeMCPAgentTool struct {
	mcp      string
	toolName string
	readOnly bool
	run      func(context.Context, fantasy.ToolCall) (fantasy.ToolResponse, error)
	opts     fantasy.ProviderOptions
}

func (f *fakeMCPAgentTool) Info() fantasy.ToolInfo {
	return fantasy.ToolInfo{
		Name:        "mcp_" + f.mcp + "_" + f.toolName,
		Description: f.mcp + " " + f.toolName,
		Parameters:  map[string]any{},
	}
}

func (f *fakeMCPAgentTool) Run(ctx context.Context, call fantasy.ToolCall) (fantasy.ToolResponse, error) {
	return f.run(ctx, call)
}

func (f *fakeMCPAgentTool) ProviderOptions() fantasy.ProviderOptions    { return f.opts }
func (f *fakeMCPAgentTool) SetProviderOptions(o fantasy.ProviderOptions) { f.opts = o }
func (f *fakeMCPAgentTool) MCP() string                                 { return f.mcp }
func (f *fakeMCPAgentTool) MCPToolName() string                         { return f.toolName }
func (f *fakeMCPAgentTool) ContextMode() string                         { return "" }
func (f *fakeMCPAgentTool) ReadOnlyHint() bool                          { return f.readOnly }
func (f *fakeMCPAgentTool) SmartSearchEntry() tools.SmartSearchEntry {
	info := f.Info()
	return tools.SmartSearchEntry{
		Kind:        "mcp",
		Name:        info.Name,
		Description: info.Description,
		Instruction: "Call " + info.Name + " with JSON parameters.",
	}
}

func TestOrchestrator_MCPToolsInPlannerAndExecutor(t *testing.T) {
	env := testEnv(t)
	var lookCalled atomic.Bool
	var execCalled atomic.Bool

	lookTool := &fakeMCPAgentTool{
		mcp:      "blender",
		toolName: "look",
		run: func(context.Context, fantasy.ToolCall) (fantasy.ToolResponse, error) {
			lookCalled.Store(true)
			return fantasy.NewTextResponse("viewport ok"), nil
		},
	}
	execTool := &fakeMCPAgentTool{
		mcp:      "blender",
		toolName: "execute_blender_code",
		run: func(context.Context, fantasy.ToolCall) (fantasy.ToolResponse, error) {
			execCalled.Store(true)
			return fantasy.NewTextResponse("script ok"), nil
		},
	}
	searchMCP := tools.NewSearchMCPTool([]tools.SmartSearchEntry{
		lookTool.SmartSearchEntry(),
		execTool.SmartSearchEntry(),
	})
	viewTool := fantasy.NewAgentTool("view", "view", func(context.Context, struct{}, fantasy.ToolCall) (fantasy.ToolResponse, error) {
		return fantasy.NewTextResponse("viewed"), nil
	})

	var sawReadOnlyError atomic.Bool
	planner := &scriptedOrchestratorModel{
		provider: "anthropic",
		modelID:  "planner-model",
		steps: []func(context.Context, fantasy.Call) ([]fantasy.StreamPart, error){
			func(_ context.Context, _ fantasy.Call) ([]fantasy.StreamPart, error) {
				return toolCallParts("s1", "search_mcp", `{"query":"blender"}`, fantasy.Usage{InputTokens: 10, OutputTokens: 10}), nil
			},
			func(_ context.Context, call fantasy.Call) ([]fantasy.StreamPart, error) {
				var names []string
				for _, td := range call.Tools {
					names = append(names, td.GetName())
				}
				require.Contains(t, names, "mcp_blender_look")
				require.NotContains(t, names, "mcp_blender_execute_blender_code")
				return []fantasy.StreamPart{
					{Type: fantasy.StreamPartTypeToolCall, ID: "c1", ToolCallName: "mcp_blender_look", ToolCallInput: `{}`},
					{Type: fantasy.StreamPartTypeToolCall, ID: "c2", ToolCallName: "mcp_blender_execute_blender_code", ToolCallInput: `{}`},
					{Type: fantasy.StreamPartTypeFinish, FinishReason: fantasy.FinishReasonToolCalls, Usage: fantasy.Usage{InputTokens: 10, OutputTokens: 10}},
				}, nil
			},
			func(_ context.Context, call fantasy.Call) ([]fantasy.StreamPart, error) {
				for _, msg := range call.Prompt {
					for _, part := range msg.Content {
						tr, ok := part.(fantasy.ToolResultPart)
						if !ok || tr.ToolCallID != "c2" {
							continue
						}
						if errOut, ok := tr.Output.(fantasy.ToolResultOutputContentError); ok && errOut.Error != nil {
							require.Contains(t, errOut.Error.Error(), "handoff_to_executor")
							require.NotContains(t, errOut.Error.Error(), "tool not active")
							sawReadOnlyError.Store(true)
						}
					}
				}
				payload, _ := json.Marshal(handoffToExecutorParams{Plan: "Run blender diagnostics"})
				return toolCallParts("h1", HandoffToExecutorToolName, string(payload), fantasy.Usage{InputTokens: 10, OutputTokens: 10}), nil
			},
			func(_ context.Context, _ fantasy.Call) ([]fantasy.StreamPart, error) {
				return textStopParts("Blender diagnostics complete.", fantasy.Usage{InputTokens: 10, OutputTokens: 10}), nil
			},
		},
	}

	executor := &scriptedOrchestratorModel{
		provider: "openai",
		modelID:  "executor-model",
		steps: []func(context.Context, fantasy.Call) ([]fantasy.StreamPart, error){
			func(_ context.Context, _ fantasy.Call) ([]fantasy.StreamPart, error) {
				return toolCallParts("s2", "search_mcp", `{"query":"execute_blender_code"}`, fantasy.Usage{InputTokens: 10, OutputTokens: 10}), nil
			},
			func(_ context.Context, call fantasy.Call) ([]fantasy.StreamPart, error) {
				var names []string
				for _, td := range call.Tools {
					names = append(names, td.GetName())
				}
				require.Contains(t, names, "mcp_blender_execute_blender_code")
				return toolCallParts("c3", "mcp_blender_execute_blender_code", `{}`, fantasy.Usage{InputTokens: 10, OutputTokens: 10}), nil
			},
			func(_ context.Context, _ fantasy.Call) ([]fantasy.StreamPart, error) {
				return textStopParts("Executed blender script.", fantasy.Usage{InputTokens: 10, OutputTokens: 10}), nil
			},
		},
	}

	sa := testSessionAgent(env, planner, executor, "base system", viewTool, searchMCP, lookTool, execTool)
	sess, err := env.sessions.Create(t.Context(), "orch-blender-mcp")
	require.NoError(t, err)

	orch := makeOrchestratorModelsConfig(planner, executor, defaultTestCatwalkModel("planner-model"), defaultTestCatwalkModel("executor-model"), true)
	res, err := sa.Run(t.Context(), SessionAgentCall{
		SessionID:    sess.ID,
		Prompt:       "Check blender color management",
		Orchestrator: orch,
	})
	require.NoError(t, err)
	require.Equal(t, "Blender diagnostics complete.", res.Response.Content.Text())
	require.True(t, lookCalled.Load())
	require.True(t, sawReadOnlyError.Load())
	require.True(t, execCalled.Load())
}
