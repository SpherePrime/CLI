package agent

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/SpherePrime/CLI/vendordeps/fantasy"
)

type summaryRequest struct {
	background                bool
	model                     Model
	prefix, sessionID, prompt string
	opts                      fantasy.ProviderOptions
	refresh                   func(context.Context, *fantasy.ProviderError) error
}

func (r summaryRequest) generate(ctx context.Context, history []fantasy.Message, compacted bool) (*fantasy.AgentResult, string, error) {
	budget := summaryTranscriptBudget(r.model, r.prefix, r.prompt)
	lead := 0
	if compacted {
		lead = 1
	}
	end, recent := len(history), ""
	if !r.background {
		end, recent = recentContext(history, lead, min(15000, budget*2/5))
	}
	target := budget
	overflow, _ := ctx.Value(overflowCompactionKey{}).(bool)
	if overflow {
		target = min(target, estimateMessageTokens(history)*85/100)
	}
	forceText := overflow
	shrink := []int64{85, 70, 50, 35}
	var rejected int64
	for {
		input := history
		if forceText || estimateMessageTokens(input) > budget {
			input = history[:end]
			if forceText {
				input = flattenSummaryTranscript(input, target, lead)
			} else {
				forceText = estimateMessageTokens(input) > target
				input = fitSummaryTranscript(input, target, lead)
			}
			if len(input) == 0 {
				return nil, "", errors.New("cannot fit the latest exchange and previous checkpoint into the context window")
			}
		}
		result, text, err := r.send(ctx, input)
		if err == nil {
			return result, withRecentContext(text, recent), nil
		}
		var providerErr *fantasy.ProviderError
		if !errors.As(err, &providerErr) || ctx.Err() != nil {
			return nil, "", err
		}
		payloadTooLarge := providerErr.StatusCode == http.StatusRequestEntityTooLarge
		if payloadTooLarge && !forceText {
			forceText = true
			continue
		}
		if (!payloadTooLarge && !providerErr.IsContextTooLarge()) || len(shrink) == 0 {
			return nil, "", err
		}
		if rejected == 0 {
			rejected = estimateMessageTokens(input)
		}
		target = min(budget, rejected*shrink[0]/100)
		shrink = shrink[1:]
		forceText = true
	}
}

func recentContext(history []fantasy.Message, lead int, keep int64) (int, string) {
	start := len(history)
	latestUser := -1
	lines := make([]string, len(history))
	for i := len(history) - 1; i >= lead; i-- {
		line := flattenTranscriptMessage(history[i], 0)
		if line == "" {
			continue
		}
		keep -= approxTokenCount(line) + 1
		if keep < 0 {
			break
		}
		if latestUser < 0 && history[i].Role == fantasy.MessageRoleUser {
			latestUser = i
		}
		lines[i] = line
		start = i
	}
	if start == lead {
		if latestUser <= lead {
			return len(history), ""
		}
		start = latestUser
	}
	if start < len(history) && history[start].Role == fantasy.MessageRoleTool && start > lead {
		start++
	}
	var tail []string
	for _, line := range lines[start:] {
		if line != "" {
			tail = append(tail, line)
		}
	}
	return start, strings.Join(tail, "\n\n")
}

func (r summaryRequest) send(ctx context.Context, input []fantasy.Message) (*fantasy.AgentResult, string, error) {
	system := string(summaryPrompt)
	if r.prefix != "" {
		system = r.prefix + "\n\n" + system
	}
	runner := fantasy.NewAgent(r.model.Model, fantasy.WithSystemPrompt(system), fantasy.WithUserAgent(userAgent), fantasy.WithMaxRetries(1))
	template := strings.ReplaceAll(string(summaryPrompt), "\r", "")
	prompt := r.prompt
	for attempt := 0; attempt < 2; attempt++ {
		output := modelMaxOutputTokens(r.model)
		if output <= 0 {
			output = 16000
		}
		output = min(output, 32000)
		if window := int64(r.model.CatwalkCfg.ContextWindow); window > 0 {
			output = min(output, max(1, window-approxTokenCount(system)-approxTokenCount(prompt)-estimateMessageTokens(input)))
		}
		result, err := runner.Stream(ctx, fantasy.AgentStreamCall{
			Prompt:          prompt,
			Messages:        input,
			Headers:         sessionHeaders(r.sessionID),
			ProviderOptions: r.opts,
			OnAuthRefresh:   r.refresh,
			MaxOutputTokens: &output,
			StopWhen:        []fantasy.StopCondition{fantasy.StepCountIs(1)},
		})
		if err != nil {
			return nil, "", err
		}
		if result.Response.FinishReason != fantasy.FinishReasonStop {
			return nil, "", fmt.Errorf("incomplete compaction response (%s)", result.Response.FinishReason)
		}
		text := strings.TrimSpace(result.Response.Content.Text())
		for line := range strings.SplitSeq(text, "\n") {
			heading := strings.TrimSpace(line)
			if strings.HasPrefix(heading, "##") && strings.Contains(template, "\n"+heading+"\n") {
				return result, text, nil
			}
		}
		if attempt == 1 && text == "" {
			return nil, "", errors.New("model returned an empty summary")
		}
		prompt += "\n\n" + emptySummaryNudgePrompt
	}
	return nil, "", errors.New("compaction summary did not match the required template")
}
