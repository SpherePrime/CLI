package agent

import (
	"context"
	"encoding/json"
	"errors"
	"sync/atomic"
	"testing"
	"time"

	"github.com/SpherePrime/CLI/internal/agent/tools"
	"github.com/SpherePrime/CLI/internal/config"
	"github.com/SpherePrime/CLI/vendordeps/fantasy"
	"github.com/SpherePrime/CLI/vendordeps/stretchr/testify/require"
)

func TestAgentToolDoesNotGateReadOnlyTaskOnExploreReports(t *testing.T) {
	env := testEnv(t)
	coord := newJobCoordinator(t, env)
	coord.cfg.Config().SetupAgents()
	parent, err := env.sessions.Create(t.Context(), "parent")
	require.NoError(t, err)

	explore := newMockAgent("job-provider", 1024, func(context.Context, SessionAgentCall) (*fantasy.AgentResult, error) {
		return agentResultWithText("Explore report: package alpha has an entry point."), nil
	})
	taskStarted := make(chan string, 1)
	task := newMockAgent("job-provider", 1024, func(_ context.Context, call SessionAgentCall) (*fantasy.AgentResult, error) {
		taskStarted <- call.Prompt
		return agentResultWithText("Task complete."), nil
	})
	coord.subAgents = map[string]SessionAgent{
		config.AgentExplore: explore,
		config.AgentTask:    task,
	}
	agentTool, err := coord.agentTool(t.Context())
	require.NoError(t, err)
	ctx := context.WithValue(t.Context(), tools.SessionIDContextKey, parent.ID)
	ctx = context.WithValue(ctx, tools.MessageIDContextKey, "msg-1")

	exploreResponse, err := agentTool.Run(ctx, fantasy.ToolCall{
		ID:    "explore-call",
		Name:  AgentToolName,
		Input: `{"agent":"explore","prompt":"Inspect package alpha.","background":true}`,
	})
	require.NoError(t, err)
	var exploreMetadata backgroundAgentMetadata
	require.NoError(t, json.Unmarshal([]byte(exploreResponse.Metadata), &exploreMetadata))
	status, _ := waitForJob(t, coord, exploreMetadata.JobID)
	require.Equal(t, "done", status)

	response, err := agentTool.Run(ctx, fantasy.ToolCall{
		ID:    "task-call",
		Name:  AgentToolName,
		Input: `{"agent":"task","prompt":"Check package alpha tests."}`,
	})
	require.NoError(t, err)
	require.False(t, response.IsError)
	require.False(t, response.StopTurn)
	select {
	case prompt := <-taskStarted:
		require.Contains(t, prompt, "Check package alpha tests.")
	default:
		t.Fatal("read-only Task worker did not start while an Explore report was pending")
	}
}

func TestAgentToolAllowsAdditionalExploreBeforeImplementation(t *testing.T) {
	env := testEnv(t)
	coord := newJobCoordinator(t, env)
	coord.cfg.Config().SetupAgents()
	parent, err := env.sessions.Create(t.Context(), "parent")
	require.NoError(t, err)

	var exploreCalls atomic.Int32
	explore := newMockAgent("job-provider", 1024, func(_ context.Context, call SessionAgentCall) (*fantasy.AgentResult, error) {
		exploreCalls.Add(1)
		return agentResultWithText("Explore report for: " + call.Prompt), nil
	})
	code := newMockAgent("job-provider", 1024, func(context.Context, SessionAgentCall) (*fantasy.AgentResult, error) {
		return agentResultWithText("implemented"), nil
	})
	coord.subAgents = map[string]SessionAgent{
		config.AgentExplore: explore,
		config.AgentCode:    code,
	}
	agentTool, err := coord.agentTool(t.Context())
	require.NoError(t, err)
	ctx := context.WithValue(t.Context(), tools.SessionIDContextKey, parent.ID)
	ctx = context.WithValue(ctx, tools.MessageIDContextKey, "msg-1")

	for _, prompt := range []string{"Inspect package alpha.", "Inspect package beta."} {
		response, runErr := agentTool.Run(ctx, fantasy.ToolCall{
			ID:    "explore-" + prompt,
			Name:  AgentToolName,
			Input: `{"agent":"explore","prompt":"` + prompt + `","background":true}`,
		})
		require.NoError(t, runErr)
		require.False(t, response.IsError)
		require.False(t, response.StopTurn)
	}

	require.Eventually(t, func() bool { return exploreCalls.Load() == 2 }, time.Second, time.Millisecond)
}

func TestAgentToolWaitsForExploreBeforeLaunchingCode(t *testing.T) {
	env := testEnv(t)
	coord := newJobCoordinator(t, env)
	coord.cfg.Config().SetupAgents()
	parent, err := env.sessions.Create(t.Context(), "parent")
	require.NoError(t, err)

	exploreStarted := make(chan struct{})
	releaseExplore := make(chan struct{})
	explore := newMockAgent("job-provider", 1024, func(ctx context.Context, _ SessionAgentCall) (*fantasy.AgentResult, error) {
		close(exploreStarted)
		select {
		case <-releaseExplore:
			return agentResultWithText("Explore report: the implementation lives in package alpha."), nil
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	})
	codeStarted := make(chan string, 2)
	code := newMockAgent("job-provider", 1024, func(_ context.Context, call SessionAgentCall) (*fantasy.AgentResult, error) {
		codeStarted <- call.Prompt
		return agentResultWithText("implemented"), nil
	})
	coord.subAgents = map[string]SessionAgent{
		config.AgentExplore: explore,
		config.AgentCode:    code,
	}
	agentTool, err := coord.agentTool(t.Context())
	require.NoError(t, err)
	require.False(t, agentTool.Info().Parallel, "agent launches must be ordered so implementation cannot overtake exploration")
	ctx := context.WithValue(t.Context(), tools.SessionIDContextKey, parent.ID)
	ctx = context.WithValue(ctx, tools.MessageIDContextKey, "msg-1")

	exploreResponse, err := agentTool.Run(ctx, fantasy.ToolCall{
		ID:    "explore-call",
		Name:  AgentToolName,
		Input: `{"agent":"explore","prompt":"Inspect the implementation entry point.","background":true}`,
	})
	require.NoError(t, err)
	require.False(t, exploreResponse.IsError)
	select {
	case <-exploreStarted:
	case <-time.After(5 * time.Second):
		t.Fatal("Explore did not start")
	}

	codeResult := make(chan fantasy.ToolResponse, 1)
	codeErr := make(chan error, 1)
	go func() {
		response, runErr := agentTool.Run(ctx, fantasy.ToolCall{
			ID:    "code-call",
			Name:  AgentToolName,
			Input: `{"agent":"code","prompt":"Implement the requested change."}`,
		})
		codeResult <- response
		codeErr <- runErr
	}()

	select {
	case prompt := <-codeStarted:
		t.Fatalf("Code started before Explore finished with prompt: %s", prompt)
	case <-time.After(50 * time.Millisecond):
	}

	close(releaseExplore)
	select {
	case response := <-codeResult:
		require.NoError(t, <-codeErr)
		require.True(t, response.StopTurn)
		require.Contains(t, response.Content, "Explore report: the implementation lives in package alpha.")
		require.Contains(t, response.Content, "Implement the requested change.")
	case <-time.After(5 * time.Second):
		t.Fatal("Code handoff did not return after Explore finished")
	}
	select {
	case prompt := <-codeStarted:
		t.Fatalf("Code started before the primary agent could review the Explore report: %s", prompt)
	default:
	}

	ctx = context.WithValue(ctx, tools.MessageIDContextKey, "msg-2")
	response, err := agentTool.Run(ctx, fantasy.ToolCall{
		ID:    "code-retry",
		Name:  AgentToolName,
		Input: `{"agent":"code","prompt":"Implement the requested change."}`,
	})
	require.NoError(t, err)
	require.False(t, response.IsError)
	require.False(t, response.StopTurn)
	select {
	case prompt := <-codeStarted:
		require.Contains(t, prompt, "Implement the requested change.")
		require.NotContains(t, prompt, "Explore report: the implementation lives in package alpha.")
	default:
		t.Fatal("Code did not start after the primary agent reviewed the Explore report")
	}
}

func TestAgentToolReturnsFinishedExploreReportBeforeLaunchingCode(t *testing.T) {
	env := testEnv(t)
	coord := newJobCoordinator(t, env)
	coord.cfg.Config().SetupAgents()
	parent, err := env.sessions.Create(t.Context(), "parent")
	require.NoError(t, err)

	explore := newMockAgent("job-provider", 1024, func(context.Context, SessionAgentCall) (*fantasy.AgentResult, error) {
		return agentResultWithText("Explore report: config is loaded from prime.yaml."), nil
	})
	codeStarted := make(chan string, 1)
	code := newMockAgent("job-provider", 1024, func(_ context.Context, call SessionAgentCall) (*fantasy.AgentResult, error) {
		codeStarted <- call.Prompt
		return agentResultWithText("implemented"), nil
	})
	coord.subAgents = map[string]SessionAgent{
		config.AgentExplore: explore,
		config.AgentCode:    code,
	}
	agentTool, err := coord.agentTool(t.Context())
	require.NoError(t, err)
	ctx := context.WithValue(t.Context(), tools.SessionIDContextKey, parent.ID)
	ctx = context.WithValue(ctx, tools.MessageIDContextKey, "msg-1")

	exploreResponse, err := agentTool.Run(ctx, fantasy.ToolCall{
		ID:    "explore-call",
		Name:  AgentToolName,
		Input: `{"agent":"explore","prompt":"Inspect config loading.","background":true}`,
	})
	require.NoError(t, err)
	require.False(t, exploreResponse.IsError)
	var exploreMetadata backgroundAgentMetadata
	require.NoError(t, json.Unmarshal([]byte(exploreResponse.Metadata), &exploreMetadata))
	status, _ := waitForJob(t, coord, exploreMetadata.JobID)
	require.Equal(t, "done", status)
	job := coord.findJob(exploreMetadata.JobID)
	job.mu.Lock()
	job.seen = true
	job.mu.Unlock()

	reportResponse, err := agentTool.Run(ctx, fantasy.ToolCall{
		ID:    "code-call",
		Name:  AgentToolName,
		Input: `{"agent":"code","prompt":"Implement the requested change."}`,
	})
	require.NoError(t, err)
	require.True(t, reportResponse.StopTurn)
	require.Contains(t, reportResponse.Content, "Explore report: config is loaded from prime.yaml.")
	select {
	case prompt := <-codeStarted:
		t.Fatalf("Code started before the primary agent could review the Explore report: %s", prompt)
	default:
	}

	ctx = context.WithValue(ctx, tools.MessageIDContextKey, "msg-2")
	codeResponse, err := agentTool.Run(ctx, fantasy.ToolCall{
		ID:    "code-retry",
		Name:  AgentToolName,
		Input: `{"agent":"code","prompt":"Implement the requested change."}`,
	})
	require.NoError(t, err)
	require.False(t, codeResponse.IsError)
	select {
	case prompt := <-codeStarted:
		require.Contains(t, prompt, "Implement the requested change.")
		require.NotContains(t, prompt, "Explore report: config is loaded from prime.yaml.")
	default:
		t.Fatal("Code did not start after the primary agent reviewed the Explore report")
	}
}

func TestAgentToolMetadataDistinguishesPreLaunchFromLaunchedErrors(t *testing.T) {
	env := testEnv(t)
	coord := newJobCoordinator(t, env)
	coord.cfg.Config().SetupAgents()
	coord.subAgents = make(map[string]SessionAgent)
	coord.workerLifecycle = t.Context()
	parent, err := env.sessions.Create(t.Context(), "parent")
	require.NoError(t, err)

	agentTool, err := coord.agentTool(t.Context())
	require.NoError(t, err)

	baseCtx := context.WithValue(t.Context(), tools.SessionIDContextKey, parent.ID)
	baseCtx = context.WithValue(baseCtx, tools.MessageIDContextKey, "msg-1")

	t.Run("pre-launch rejection has no job_id metadata", func(t *testing.T) {
		resp, runErr := agentTool.Run(baseCtx, fantasy.ToolCall{
			ID:    "call-unknown",
			Name:  AgentToolName,
			Input: `{"agent":"does-not-exist","prompt":"work"}`,
		})
		require.NoError(t, runErr)
		require.True(t, resp.IsError)
		require.Empty(t, resp.Metadata)
	})

	t.Run("launched worker error attaches job_id metadata", func(t *testing.T) {
		coord.subAgentMu.Lock()
		coord.subAgents[config.AgentCode] = newMockAgent("job-provider", 1024, func(context.Context, SessionAgentCall) (*fantasy.AgentResult, error) {
			return nil, errors.New("worker failed")
		})
		coord.subAgentMu.Unlock()

		resp, runErr := agentTool.Run(baseCtx, fantasy.ToolCall{
			ID:    "call-failed",
			Name:  AgentToolName,
			Input: `{"agent":"code","prompt":"work"}`,
		})
		require.NoError(t, runErr)
		require.True(t, resp.IsError)
		require.NotEmpty(t, resp.Metadata)

		var meta backgroundAgentMetadata
		require.NoError(t, json.Unmarshal([]byte(resp.Metadata), &meta))
		require.NotEmpty(t, meta.JobID)
		require.False(t, meta.Background)
	})

	t.Run("canceled foreground wait attaches job_id metadata", func(t *testing.T) {
		cancelCtx, cancel := context.WithCancel(baseCtx)
		defer cancel()

		coord.subAgentMu.Lock()
		coord.subAgents[config.AgentCode] = newMockAgent("job-provider", 1024, func(runCtx context.Context, _ SessionAgentCall) (*fantasy.AgentResult, error) {
			cancel()
			<-runCtx.Done()
			return nil, runCtx.Err()
		})
		coord.subAgentMu.Unlock()

		resp, runErr := agentTool.Run(cancelCtx, fantasy.ToolCall{
			ID:    "call-canceled",
			Name:  AgentToolName,
			Input: `{"agent":"code","prompt":"work"}`,
		})
		require.NoError(t, runErr)
		require.True(t, resp.IsError)
		require.NotEmpty(t, resp.Metadata)

		var meta backgroundAgentMetadata
		require.NoError(t, json.Unmarshal([]byte(resp.Metadata), &meta))
		require.NotEmpty(t, meta.JobID)
	})
}
