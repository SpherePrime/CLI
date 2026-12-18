package agent

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"strings"
	"sync"
	"testing"

	"github.com/SpherePrime/CLI/vendordeps/fantasy"
)

func TestPrefixHistoryChanges(t *testing.T) {
	var history prefixHistory
	var output bytes.Buffer
	logger := slog.New(slog.NewTextHandler(&output, &slog.HandlerOptions{Level: slog.LevelDebug}))
	schema := map[string]any{"type": "object", "description": "secret-schema"}
	tools := []fantasy.Tool{fantasy.FunctionTool{Name: "secret-tool", InputSchema: schema}, fantasy.FunctionTool{Name: "second"}}
	messages := []fantasy.Message{fantasy.NewSystemMessage("secret-system"), fantasy.NewUserMessage("secret-user")}
	check := func(want string) {
		t.Helper()
		request := []any{tools, messages}
		before, err := json.Marshal(request)
		if err != nil {
			t.Fatal(err)
		}
		history.observe(logger, "secret-session", tools, messages)
		after, err := json.Marshal(request)
		if err != nil || !bytes.Equal(before, after) {
			t.Fatal("request changed")
		}
		got := output.String()
		if strings.Contains(got, "secret") || (want == "" && got != "") || !strings.Contains(got, want) {
			t.Fatalf("want %q, got %q", want, got)
		}
		output.Reset()
	}
	check("")
	check("")
	messages = append(messages, fantasy.NewUserMessage("secret-tail"))
	check("")
	t.Setenv("PRIME_DISABLE_ANTHROPIC_CACHE", "false")
	cache := (&sessionAgent{}).getCacheControlOptions()
	messages[1].ProviderOptions = cache
	messages[2].ProviderOptions = cache
	check("")
	messages[1].ProviderOptions = nil
	tail := fantasy.NewUserMessage("secret-next")
	tail.ProviderOptions = cache
	messages = append(messages, tail)
	check("")
	messages[1] = fantasy.NewUserMessage("secret-edit")
	check("first_message_difference=1")
	messages = messages[:2]
	check("first_message_difference=2")
	messages[0] = fantasy.NewSystemMessage("secret-new")
	check("system_changed=true")
	tools[0], tools[1] = tools[1], tools[0]
	check("tools_changed=true")
	schema["type"] = "string"
	check("tools_changed=true")
	check("")
}

func TestPrefixHistoryBounds(t *testing.T) {
	var history prefixHistory
	logger := slog.New(slog.NewTextHandler(io.Discard, &slog.HandlerOptions{Level: slog.LevelDebug}))
	var wg sync.WaitGroup
	for i := range prefixSessionLimit * 2 {
		wg.Go(func() {
			history.observe(logger, fmt.Sprint(i), nil, nil)
			history.observe(logger, "shared", nil, []fantasy.Message{fantasy.NewUserMessage(fmt.Sprint(i))})
		})
	}
	wg.Wait()
	if len(history.sessions) != prefixSessionLimit || len(history.order) != prefixSessionLimit {
		t.Fatal("session bound")
	}
	messages := make([]fantasy.Message, prefixMessageLimit+2)
	previous, _, err := snapshotPrefix(nil, messages[:len(messages)-1], 0)
	if err != nil || len(previous.parts) != prefixMessageLimit {
		t.Fatal("message bound")
	}
	next, common, err := snapshotPrefix(nil, messages, previous.count)
	if err != nil || previous.firstDifference(next, common) != -1 {
		t.Fatal("append reported as change")
	}
	messages[prefixMessageLimit] = fantasy.NewUserMessage("edited")
	next, common, err = snapshotPrefix(nil, messages, previous.count)
	if err != nil || previous.firstDifference(next, common) != -2 {
		t.Fatal("missed change beyond bound")
	}
}
