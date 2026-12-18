package agent

import (
	"context"
	"testing"

	"github.com/SpherePrime/CLI/internal/agent/tools"
	"github.com/SpherePrime/CLI/internal/agent/tools/mcp"
	"github.com/SpherePrime/CLI/internal/config"
	"github.com/SpherePrime/CLI/vendordeps/fantasy"
	sdkmcp "github.com/SpherePrime/CLI/vendordeps/modelcontextprotocol/go-sdk/mcp"
	"github.com/SpherePrime/CLI/vendordeps/stretchr/testify/require"
)

func TestConnectedMCPInstructionsFilteredByRole(t *testing.T) {
	newClientInfo := func(t *testing.T, name, instructions string) mcp.ClientInfo {
		t.Helper()
		serverTransport, clientTransport := sdkmcp.NewInMemoryTransports()
		server := sdkmcp.NewServer(&sdkmcp.Implementation{Name: name}, &sdkmcp.ServerOptions{Instructions: instructions})
		serverSession, err := server.Connect(context.Background(), serverTransport, nil)
		require.NoError(t, err)
		t.Cleanup(func() { _ = serverSession.Close() })

		ctx, cancel := context.WithCancel(context.Background())
		client := sdkmcp.NewClient(&sdkmcp.Implementation{Name: "test-client"}, nil)
		clientSession, err := client.Connect(ctx, clientTransport, nil)
		require.NoError(t, err)
		sess := &mcp.ClientSession{ClientSession: clientSession}
		t.Cleanup(func() {
			cancel()
			_ = clientSession.Close()
		})

		return mcp.ClientInfo{
			Name:   name,
			State:  mcp.StateConnected,
			Client: sess,
		}
	}

	states := map[string]mcp.ClientInfo{
		"browser":                 newClientInfo(t, "browser", "Browser instructions."),
		"apps":                    newClientInfo(t, "apps", "Apps instructions."),
		"windows":                 newClientInfo(t, "windows", "Windows instructions."),
		"prime-desktop-browser-2": newClientInfo(t, "prime-desktop-browser-2", "Browser 2 instructions."),
		"context7":                newClientInfo(t, "context7", "Context7 docs."),
	}

	all := append(fakeServer("browser", "", 140, nil), fakeServer("context7", "", 2, nil)...)
	standard := buildMCPCatalog(all, config.Agent{ID: config.AgentCode}, states)
	require.NotContains(t, standard.prompt, "Browser instructions.")
	require.Contains(t, standard.prompt, "browser")
	require.NotContains(t, standard.prompt, "search_mcp")
	require.Equal(t, "Browser instructions.", standard.instructions["mcp:browser"])
	all = append(all, tools.NewSearchMCPTool(nil))
	catalog := buildMCPCatalog(all, config.Agent{ID: config.AgentCode}, states)
	require.Contains(t, catalog.prompt, "search_mcp only for missing tools")
	require.Contains(t, catalog.prompt, "browser* (140)")
	require.Contains(t, catalog.prompt, "context7* (2)")
	require.NotContains(t, catalog.prompt, "Browser instructions.")
	require.NotContains(t, catalog.prompt, "t139")
	require.NotContains(t, catalog.prompt, "windows")
	docs := map[string]toolDocument{}
	catalog.addDocuments("session", docs)
	require.Len(t, docs, 2)
	response, err := newReadToolDocumentationTool().Run(withToolDocumentation(t.Context(), "session", docs), fantasy.ToolCall{Input: `{"tool_name":"mcp:browser"}`})
	require.NoError(t, err)
	require.Contains(t, response.Content, "Browser instructions.")
	require.NotContains(t, response.Content, "Context7 docs.")
	restricted := buildMCPCatalog(all, config.Agent{AllowedMCP: map[string][]string{"context7": nil}}, states)
	require.NotContains(t, restricted.prompt, "browser")
	require.NotContains(t, restricted.instructions, "mcp:browser")

	require.Equal(t, 5, len(connectedMCPInstructions(states, config.Agent{ID: config.AgentCode})))
	require.Equal(t, []mcpInstruction{{Server: "context7", Text: "Context7 docs."}}, connectedMCPInstructions(states, config.Agent{ID: config.AgentCode, AllowedMCP: map[string][]string{"context7": nil}}))
	require.Empty(t, connectedMCPInstructions(states, config.Agent{ID: config.AgentExplore, AllowedMCP: map[string][]string{}}))
	require.Len(t, connectedMCPInstructions(states, config.Agent{ID: config.AgentReview}), 5)
}
