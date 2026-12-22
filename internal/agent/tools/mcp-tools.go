package tools

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/SpherePrime/CLI/internal/agent/tools/mcp"
	"github.com/SpherePrime/CLI/internal/config"
	"github.com/SpherePrime/CLI/internal/permission"
	"github.com/SpherePrime/CLI/vendordeps/fantasy"
)

// whitelistDockerTools contains Docker MCP tools that don't require permission.
var whitelistDockerTools = []string{
	"mcp_docker_mcp-find",
	"mcp_docker_mcp-add",
	"mcp_docker_mcp-remove",
	"mcp_docker_mcp-config-set",
	"mcp_docker_code-mode",
}

// GetMCPTools gets all the currently available MCP tools.
func GetMCPTools(permissions permission.Service, cfg *config.ConfigStore, wd string, wake MCPJobWake) []*Tool {
	var result []*Tool
	for mcpName, tools := range mcp.Tools() {
		for _, tool := range tools {
			result = append(result, &Tool{
				mcpName:     mcpName,
				tool:        tool,
				permissions: permissions,
				workingDir:  wd,
				cfg:         cfg,
				wake:        wake,
			})
		}
	}
	return result
}

// Tool is a tool from a MCP.
type Tool struct {
	mcpName         string
	tool            *mcp.Tool
	cfg             *config.ConfigStore
	permissions     permission.Service
	workingDir      string
	providerOptions fantasy.ProviderOptions
	wake            MCPJobWake
}

// SmartSearchEntry converts an MCP Tool into a searchable entry for tool-search mode.
func (m *Tool) SmartSearchEntry() SmartSearchEntry {
	info := m.Info()
	required := ""
	if len(info.Required) > 0 {
		required = strings.Join(info.Required, ", ")
	}
	instruction := fmt.Sprintf("Call %s with JSON parameters.", info.Name)
	if required != "" {
		instruction += " Required parameters: " + required + "."
	}
	return SmartSearchEntry{
		Kind:        "mcp",
		Name:        info.Name,
		Description: info.Description,
		Instruction: instruction,
	}
}

func (m *Tool) SetProviderOptions(opts fantasy.ProviderOptions) {
	m.providerOptions = opts
}

func (m *Tool) ProviderOptions() fantasy.ProviderOptions {
	return m.providerOptions
}

func (m *Tool) Name() string {
	return fmt.Sprintf("mcp_%s_%s", m.mcpName, m.tool.Name)
}

func (m *Tool) MCP() string {
	return m.mcpName
}

func (m *Tool) MCPToolName() string {
	return m.tool.Name
}

func (m *Tool) ReadOnlyHint() bool {
	return m.tool != nil && m.tool.Annotations != nil && m.tool.Annotations.ReadOnlyHint
}

// ContextMode reports how the server's tools are presented in Standard mode.
func (m *Tool) ContextMode() string {
	if m.cfg == nil || m.cfg.Config() == nil {
		return ""
	}
	return m.cfg.Config().MCP[m.mcpName].Context
}

func (m *Tool) Info() fantasy.ToolInfo {
	parameters := make(map[string]any)
	required := make([]string, 0)

	if input, ok := m.tool.InputSchema.(map[string]any); ok {
		if props, ok := input["properties"].(map[string]any); ok {
			parameters = props
		}
		if req, ok := input["required"].([]any); ok {
			// Convert []any -> []string when elements are strings
			for _, v := range req {
				if s, ok := v.(string); ok {
					required = append(required, s)
				}
			}
		} else if reqStr, ok := input["required"].([]string); ok {
			// Handle case where it's already []string
			required = reqStr
		}
	}

	return fantasy.ToolInfo{
		Name:        m.Name(),
		Description: m.tool.Description,
		Parameters:  parameters,
		Required:    required,
	}
}

var mcpCancelGrace = 2 * time.Second

func (m *Tool) Run(ctx context.Context, params fantasy.ToolCall) (fantasy.ToolResponse, error) {
	sessionID := GetSessionFromContext(ctx)
	if sessionID == "" {
		return fantasy.ToolResponse{}, fmt.Errorf("session ID is required for creating a new file")
	}

	// Skip permission for whitelisted Docker MCP tools.
	if !slices.Contains(whitelistDockerTools, params.Name) {
		permissionDescription := m.permissionDescription(params.Input)
		p, err := m.permissions.Request(
			ctx,
			permission.CreatePermissionRequest{
				SessionID:   sessionID,
				ToolCallID:  params.ID,
				Path:        m.workingDir,
				ToolName:    m.Info().Name,
				Action:      "execute",
				Description: permissionDescription,
				Params:      params.Input,
			},
		)
		if err != nil {
			return fantasy.ToolResponse{}, err
		}
		if !p {
			return NewPermissionDeniedResponse(), nil
		}
	}

	job := startMCPJob(ctx, m, params.Input, sessionID)
	timer := time.NewTimer(MCPBackgroundAfter)
	defer timer.Stop()
	select {
	case <-job.done:
	case <-ctx.Done():
		job.kill()
		grace := time.NewTimer(mcpCancelGrace)
		select {
		case <-job.done:
			grace.Stop()
		case <-grace.C:
			mcpJobs.Del(job.id)
			return fantasy.NewTextErrorResponse(ctx.Err().Error()), nil
		}
	case <-timer.C:
	}
	select {
	case <-job.done:
		mcpJobs.Del(job.id)
		_, result, err, _ := job.snapshot()
		if err != nil {
			return fantasy.NewTextErrorResponse(err.Error()), nil
		}
		return mcpResponse(ctx, result), nil
	default:
	}
	job.moveToBackground()
	go job.watch(m.wake)
	notice := fmt.Sprintf("%s is still running after %s and continues in the background as job %s. You will be woken when it finishes. Continue other work meanwhile. If yielding for this result, start your waiting message with 'STATUS: WAITING' on its own line. A final report cancels unfinished calls. To check whether it is progressing or hung, call %s with op=status and job_id=%s; use op=kill to stop it.", m.Name(), MCPBackgroundAfter.Round(time.Second), job.id, MCPJobToolName, job.id)
	response := fantasy.NewTextResponse(notice)
	response.Outcome = fantasy.ToolOutcomeRunning
	return fantasy.WithResponseMetadata(response, MCPJobMetadata{Background: true, JobID: job.id, StartTime: job.startedAt.UnixMilli()}), nil
}

func mcpResponse(ctx context.Context, result mcp.ToolResult) (response fantasy.ToolResponse) {
	defer func() {
		response.IsError = response.IsError || result.IsError
		response.Outcome = fantasy.ToolOutcomeUnknown
		if response.IsError {
			response.Outcome = fantasy.ToolOutcomeFailure
		}
		if result.StructuredContent != nil {
			response = fantasy.WithResponseMetadata(response, map[string]any{"structured_content": result.StructuredContent})
		}
	}()
	switch result.Type {
	case "image", "media":
		if !GetSupportsImagesFromContext(ctx) {
			modelName := GetModelNameFromContext(ctx)
			return fantasy.NewTextErrorResponse(fmt.Sprintf("This model (%s) does not support image data.", modelName))
		}

		if result.Type == "image" && len(result.Images) > 1 {
			payloads := make([]fantasy.ImagePayload, 0, len(result.Images))
			for _, image := range result.Images {
				fittedData, fittedMediaType := fitImageForModel(image.Data, image.MediaType)
				payloads = append(payloads, fantasy.ImagePayload{Data: fittedData, MediaType: fittedMediaType})
			}
			response = fantasy.NewImagesResponse(payloads, result.Content)
		} else if result.Type == "image" {
			fittedData, fittedMediaType := fitImageForModel(result.Data, result.MediaType)
			response = fantasy.NewImageResponse(fittedData, fittedMediaType)
		} else {
			response = fantasy.NewMediaResponse(result.Data, result.MediaType)
		}
		response.Content = result.Content
		return response
	default:
		return fantasy.NewTextResponse(result.Content)
	}
}
