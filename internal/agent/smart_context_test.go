package agent

import (
	"fmt"
	"testing"

	"github.com/SpherePrime/CLI/internal/agent/tools"
	"github.com/SpherePrime/CLI/vendordeps/fantasy"
	"github.com/SpherePrime/CLI/vendordeps/stretchr/testify/require"
)

func TestSmartContextWrappedServers(t *testing.T) {
	all := append(fakeServer("docs", "", 140, nil), fakeServer("files", "", 1, nil)...)
	all = wrapToolsWithVerifyTracker(wrapToolsWithPlaceholderGuard(append(all, tools.NewSearchMCPTool(nil))))
	_, ok := mcpIdentity(all[0])
	require.True(t, ok)
	agent := testSessionAgent(testEnv(t), nil, nil, "system", all...).(*sessionAgent)
	totals := map[string]int64{}
	agent.addBaseContextCategories(func(k string, n int64) { totals[k] += n }, true)
	require.Zero(t, totals[ContextMCPTools])
	require.Positive(t, totals[ContextMCPInstructions])
	require.Less(t, totals[ContextMCPInstructions], int64(200))
}

func TestSmartContextRecentDiscoveries(t *testing.T) {
	all := append(fakeServer("docs", "", 30, nil), tools.NewSearchMCPTool(nil))
	var steps []fantasy.StepResult
	for i := range 31 {
		steps = append(steps, fantasy.StepResult{Content: fantasy.ResponseContent{fantasy.ToolResultContent{
			ToolName: "search_mcp", ClientMetadata: fmt.Sprintf(`{"discovered_tools":["mcp_docs_t%d"]}`, i%30),
			Result: fantasy.ToolResultOutputContentText{Text: "found"},
		}}})
	}
	active := namesOf(smartToolSelection(all, steps))
	require.LessOrEqual(t, len(active), 13)
	require.Contains(t, active, "mcp_docs_t0")
	require.Contains(t, active, "mcp_docs_t29")
	require.NotContains(t, active, "mcp_docs_t1")
}

func TestSmartContextBuiltinNamesAvailableBeforeSearch(t *testing.T) {
	all := builtToolSet(t, true)
	search := builtToolByName(t, all, "search_tools")
	require.Contains(t, search.Info().Description, "lsp_diagnostics")
	require.NotContains(t, search.Info().Description, "multiedit")
}

func TestStandardCatalogLargeMCPAvoidsDuplicateNames(t *testing.T) {
	card, _, err := compactToolDefinition(newMCPCallTool(fakeServer("catalog", "", 140, nil)))
	require.NoError(t, err)
	require.Less(t, len(card.Description), 600)
	properties := card.InputSchema["properties"].(map[string]any)
	names := properties["tool"].(map[string]any)["enum"]
	require.Len(t, names, 140)
}

func TestOutgoingMCPContextBothModes(t *testing.T) {
	for _, smart := range []bool{false, true} {
		t.Run(fmt.Sprint(smart), func(t *testing.T) {
			env := testEnv(t)
			model := &scriptedModel{}
			var ran []string
			all := fakeServer("docs", "", 140, &ran)
			all = append(all, newReadToolDocumentationTool())
			if smart {
				all = append(all, tools.NewSearchMCPTool([]tools.SmartSearchEntry{{Name: "mcp_docs_t139", Kind: "mcp"}}))
				model.reset(scriptedStep{toolCalls: []fantasy.StreamPart{toolCallPart("s", "search_mcp", `{"query":"t139"}`)}}, scriptedStep{toolCalls: []fantasy.StreamPart{toolCallPart("c", "mcp_docs_t139", `{"query":"x"}`)}})
			} else {
				model.reset(scriptedStep{toolCalls: []fantasy.StreamPart{toolCallPart("c", "mcp_call", `{"tool":"mcp_docs_t139","arguments":{"query":"x"}}`)}})
			}
			all = wrapToolsWithVerifyTracker(wrapToolsWithPlaceholderGuard(all))
			agent := testSessionAgent(env, model, &finishStreamModel{text: "title"}, "system", all...)
			session, err := env.sessions.Create(t.Context(), "catalog")
			require.NoError(t, err)
			_, err = agent.Run(t.Context(), SessionAgentCall{SessionID: session.ID, Prompt: "read docs"})
			require.NoError(t, err)
			requests := model.captured()
			require.NotEmpty(t, requests)
			require.Contains(t, requestSystemText(requests[0]), "docs (140)")
			require.NotContains(t, requestToolNames(requests[0]), "mcp_docs_t139")
			require.Len(t, requestToolNames(requests[0]), 2)
			require.Equal(t, []string{`mcp_docs_t139 {"query":"x"}`}, ran)
		})
	}
}
