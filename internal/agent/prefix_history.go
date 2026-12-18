package agent

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"log/slog"
	"sync"

	"github.com/SpherePrime/CLI/vendordeps/fantasy"
	"github.com/SpherePrime/CLI/vendordeps/fantasy/providers/anthropic"
)

const (
	prefixSessionLimit = 64
	prefixMessageLimit = 1024
)

var prefixKey = sync.OnceValue(func() []byte {
	key := make([]byte, 32)
	rand.Read(key)
	return key
})

type prefixDigest [16]byte

func (d prefixDigest) String() string { return hex.EncodeToString(d[:]) }

type prefixSnapshot struct {
	system, tools, messages prefixDigest
	parts                   []prefixDigest
	count                   int
}

type prefixHistory struct {
	mu       sync.Mutex
	sessions map[prefixDigest]prefixSnapshot
	order    []prefixDigest
}

func snapshotPrefix(tools []fantasy.Tool, messages []fantasy.Message, previousCount int) (prefixSnapshot, prefixDigest, error) {
	snapshot := prefixSnapshot{count: len(messages), parts: make([]prefixDigest, min(len(messages), prefixMessageLimit))}
	part := hmac.New(sha256.New, prefixKey())
	system := hmac.New(sha256.New, prefixKey())
	all := hmac.New(sha256.New, prefixKey())
	encoder := json.NewEncoder(part)
	var common prefixDigest
	if err := encoder.Encode(tools); err != nil {
		return snapshot, common, err
	}
	snapshot.tools = prefixDigest(part.Sum(nil))
	for i, message := range messages {
		if i == previousCount {
			common = prefixDigest(all.Sum(nil))
		}
		options := message.ProviderOptions
		message.ProviderOptions = nil
		for provider, option := range options {
			if _, cache := option.(*anthropic.ProviderCacheControlOptions); cache {
				continue
			}
			if message.ProviderOptions == nil {
				message.ProviderOptions = make(fantasy.ProviderOptions)
			}
			message.ProviderOptions[provider] = option
		}
		part.Reset()
		if err := encoder.Encode(message); err != nil {
			return snapshot, common, err
		}
		digest := prefixDigest(part.Sum(nil))
		if i < len(snapshot.parts) {
			snapshot.parts[i] = digest
		}
		if message.Role == fantasy.MessageRoleSystem {
			system.Write(digest[:])
		}
		all.Write(digest[:])
	}
	snapshot.system = prefixDigest(system.Sum(nil))
	snapshot.messages = prefixDigest(all.Sum(nil))
	return snapshot, common, nil
}

func (s prefixSnapshot) firstDifference(next prefixSnapshot, common prefixDigest) int {
	if s.messages == next.messages || (s.count < next.count && s.messages == common) {
		return -1
	}
	for i := range min(len(s.parts), len(next.parts)) {
		if s.parts[i] != next.parts[i] {
			return i
		}
	}
	if next.count < s.count && next.count <= prefixMessageLimit {
		return next.count
	}
	return -2
}

func (h *prefixHistory) observe(logger *slog.Logger, session string, tools []fantasy.Tool, messages []fantasy.Message) {
	if session == "" || !logger.Enabled(context.Background(), slog.LevelDebug) {
		return
	}
	mac := hmac.New(sha256.New, prefixKey())
	mac.Write([]byte(session))
	id := prefixDigest(mac.Sum(nil))
	h.mu.Lock()
	defer h.mu.Unlock()
	previous, known := h.sessions[id]
	next, common, err := snapshotPrefix(tools, messages, previous.count)
	if err != nil {
		return
	}
	if !known {
		if h.sessions == nil {
			h.sessions = make(map[prefixDigest]prefixSnapshot)
		}
		if len(h.order) == prefixSessionLimit {
			delete(h.sessions, h.order[0])
			h.order = h.order[1:]
		}
		h.order = append(h.order, id)
	}
	h.sessions[id] = next
	if !known {
		return
	}
	first := previous.firstDifference(next, common)
	if first == -1 && previous.system == next.system && previous.tools == next.tools {
		return
	}
	logger.Debug("Request prefix changed", "session_hash", id.String(),
		"system_hash", next.system.String(), "system_changed", previous.system != next.system,
		"tools_hash", next.tools.String(), "tools_changed", previous.tools != next.tools,
		"messages_hash", next.messages.String(), "first_message_difference", first)
}
