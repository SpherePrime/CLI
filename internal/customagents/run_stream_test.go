package customagents

import (
	"context"
	"encoding/json"
	"sync"
	"testing"

	"github.com/SpherePrime/CLI/vendordeps/stretchr/testify/require"
)

func TestRunningStepSnapshots(t *testing.T) {
	ctx := context.Background()
	store, err := OpenStore(t.TempDir())
	require.NoError(t, err)
	t.Cleanup(func() { require.NoError(t, store.Close()) })
	agent, err := store.CreateAgent(ctx, CustomAgent{Slug: "stream", Name: "Stream", Role: RoleWorker, Enabled: true})
	require.NoError(t, err)
	sink := &mockEventSink{}
	exec := &mockExecutor{handler: func(ctx context.Context, req ExecuteRequest, _ int) (ExecuteResult, error) {
		steps := []RunStep{
			{Kind: "assistant_text", Detail: " hello\n"},
			{Kind: "assistant_text", Detail: " hello\n"},
			{Kind: "tool_call", CallID: "id", Title: "lookup"},
			{Kind: "tool_result", CallID: "id", Detail: "✓"},
		}
		for i, step := range steps {
			req.OnStep(step)
			current, err := store.GetRun(ctx, req.RunID)
			require.NoError(t, err)
			require.Equal(t, RunRunning, current.Status)
			require.Equal(t, req.ModelID, current.ResolvedModel)
			require.Len(t, current.Steps, i+1)
			require.Equal(t, step.Detail, current.Steps[i].Detail)
			require.Equal(t, step.CallID, current.Steps[i].CallID)
			require.Equal(t, i+1, current.Steps[i].Sequence)
			data, err := json.Marshal(current.Steps[i])
			require.NoError(t, err)
			if step.CallID == "" {
				require.NotContains(t, string(data), `"call_id"`)
			} else {
				require.Contains(t, string(data), `"call_id":"id"`)
			}
		}
		var wg sync.WaitGroup
		for range 8 {
			wg.Go(func() { req.OnStep(RunStep{Kind: "tool_result"}) })
		}
		wg.Wait()
		return ExecuteResult{OutputText: "done", Steps: steps}, nil
	}}
	svc := NewService(store, exec, &mockModelCatalog{models: testCatalog()}, sink)
	run, err := svc.DispatchSync(ctx, DispatchRequest{AgentID: agent.ID, Prompt: "test"})
	require.NoError(t, err)
	exec.snapshotCalls()[0].OnStep(RunStep{Kind: "late"})
	require.Len(t, run.Steps, 12)
	final, err := store.GetRun(ctx, run.ID)
	require.NoError(t, err)
	require.Equal(t, run.Steps, final.Steps)
	seenRunning := false
	var published []RunStep
	for _, event := range sink.events {
		switch event.Type {
		case "run.running":
			snapshot := event.Payload.(CustomAgentRun)
			require.Equal(t, RunRunning, snapshot.Status)
			require.NotEmpty(t, snapshot.ResolvedModel)
			require.Equal(t, run.ResolvedModel, snapshot.ResolvedModel)
			require.Empty(t, snapshot.Steps)
			seenRunning = true
		case "run.step":
			require.True(t, seenRunning)
			published = append(published, event.Payload.(RunStep))
		}
	}
	require.Equal(t, run.Steps, published)
}
