package agent

import (
	"strings"
	"testing"
	"time"

	"github.com/SpherePrime/CLI/internal/customagents"
	"github.com/SpherePrime/CLI/vendordeps/stretchr/testify/require"
)

func TestCustomStepStreamBatchesAndFlushes(t *testing.T) {
	stream := &customStepStream{}
	require.NoError(t, stream.textDelta("a", "  Hello"))
	require.NoError(t, stream.textDelta("a", " 世界\n"))
	stream.emit(customagents.RunStep{Kind: "tool_call", CallID: "lookup"})
	stream.emit(customagents.RunStep{Kind: "tool_result", CallID: "lookup"})
	require.NoError(t, stream.textDelta("b", " "))
	stream.emit(customagents.RunStep{Kind: "llm_step"})
	require.NoError(t, stream.textDelta("c", "partial"))
	steps := stream.finish()
	require.Len(t, steps, 6)
	for i, kind := range []string{"assistant_text", "tool_call", "tool_result", "assistant_text", "llm_step", "assistant_text"} {
		require.Equal(t, kind, steps[i].Kind)
		require.Equal(t, i+1, steps[i].Sequence)
	}
	require.Equal(t, "  Hello 世界\n", steps[0].Detail)
	require.Equal(t, " ", steps[3].Detail)
	require.Equal(t, "partial", steps[5].Detail)
}

func TestCustomStepStreamLiveDeltas(t *testing.T) {
	live := make(chan customagents.RunStep, 8)
	stream := &customStepStream{onStep: func(step customagents.RunStep) { live <- step }}
	require.NoError(t, stream.textDelta("a", ""))
	require.NoError(t, stream.textDelta("a", "early"))
	select {
	case step := <-live:
		require.Equal(t, "early", step.Detail)
	case <-time.After(3 * time.Second):
		t.Fatal("no live text received")
	}
	large := strings.Repeat("a", 4096)
	require.NoError(t, stream.textDelta("a", large))
	require.Len(t, live, 1)
	require.Equal(t, large, (<-live).Detail)
	require.NoError(t, stream.textDelta("b", "tail"))
	require.Empty(t, stream.finish())
	require.NoError(t, stream.textDelta("b", "late"))
	stream.emit(customagents.RunStep{Kind: "tool_result"})
	require.Len(t, live, 1)
	require.Equal(t, "tail", (<-live).Detail)
}
