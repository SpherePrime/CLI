package tools

import (
	"bytes"
	"context"
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/textproto"
	"strconv"
	"strings"
	"time"
)

const imageAPIMaxErrorLength = 500

type imageAPIStatusError struct {
	statusCode int
	message    string
}

func (e *imageAPIStatusError) Error() string {
	return fmt.Sprintf("image API error HTTP %d: %s", e.statusCode, e.message)
}

func (e *imageAPIStatusError) isModelFallbackEligible() bool {
	return e.statusCode == http.StatusBadRequest ||
		e.statusCode == http.StatusNotFound ||
		e.statusCode == http.StatusUnprocessableEntity
}

type imageAPIRequest struct {
	Model          string `json:"model"`
	Prompt         string `json:"prompt"`
	N              int    `json:"n"`
	Size           string `json:"size,omitempty"`
}

type imageAPIResponseItem struct {
	B64JSON      string `json:"b64_json"`
	URL          string `json:"url"`
	RevisedPrompt string `json:"revised_prompt"`
}

type imageAPIResponse struct {
	Data  []imageAPIResponseItem `json:"data"`
	Error *struct {
		Message string `json:"message"`
	} `json:"error"`
}

type sourceImage struct {
	Name      string
	MediaType string
	Bytes     []byte
}

type generatedImage struct {
	Bytes         []byte
	RevisedPrompt string
}

// summarizeErrorBody collapses an error response body into one short line:
// an HTML page becomes its title, anything else is whitespace-compacted and
// truncated so a wall of markup never reaches the model.
func summarizeErrorBody(rawBody string) string {
	if start := strings.Index(rawBody, "<title"); start >= 0 {
		if rest := rawBody[start:]; strings.Contains(rest, ">") {
			rest = rest[strings.Index(rest, ">")+1:]
			if end := strings.Index(rest, "</title>"); end >= 0 {
				if title := strings.TrimSpace(rest[:end]); title != "" {
					return title
				}
			}
		}
	}
	compact := strings.Join(strings.Fields(rawBody), " ")
	if len(compact) > imageAPIMaxErrorLength {
		return compact[:imageAPIMaxErrorLength] + "…"
	}
	return compact
}

func readErrorMessage(rawBody string) string {
	var parsed imageAPIResponse
	if err := json.Unmarshal([]byte(rawBody), &parsed); err == nil && parsed.Error != nil && parsed.Error.Message != "" {
		return parsed.Error.Message
	}
	return summarizeErrorBody(rawBody)
}

func editRequestBody(request imageAPIRequest, sources []sourceImage) (*bytes.Buffer, string, error) {
	body := &bytes.Buffer{}
	writer := multipart.NewWriter(body)
	fields := [][2]string{{"model", request.Model}, {"prompt", request.Prompt}, {"n", strconv.Itoa(request.N)}, {"size", request.Size}}
	for _, field := range fields {
		if field[1] == "" {
			continue
		}
		if err := writer.WriteField(field[0], field[1]); err != nil {
			return nil, "", err
		}
	}
	for _, source := range sources {
		header := make(textproto.MIMEHeader)
		header.Set("Content-Disposition", fmt.Sprintf(`form-data; name="image[]"; filename=%q`, source.Name))
		header.Set("Content-Type", source.MediaType)
		part, err := writer.CreatePart(header)
		if err != nil {
			return nil, "", err
		}
		if _, err := part.Write(source.Bytes); err != nil {
			return nil, "", err
		}
	}
	if err := writer.Close(); err != nil {
		return nil, "", err
	}
	return body, writer.FormDataContentType(), nil
}

// generateImages calls POST {baseURL}/images/generations, or
// {baseURL}/images/edits as multipart when source images are given, and
// returns the decoded image bytes. Both b64_json and url result styles are
// supported.
func generateImages(ctx context.Context, client *http.Client, baseURL, apiKey string, request imageAPIRequest, sources []sourceImage, timeout time.Duration) ([]generatedImage, error) {
	requestCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	var body *bytes.Buffer
	contentType := "application/json"
	path := "/images/generations"
	if len(sources) > 0 {
		var err error
		body, contentType, err = editRequestBody(request, sources)
		if err != nil {
			return nil, fmt.Errorf("failed to encode request: %w", err)
		}
		path = "/images/edits"
	} else {
		encoded, err := json.Marshal(request)
		if err != nil {
			return nil, fmt.Errorf("failed to encode request: %w", err)
		}
		body = bytes.NewBuffer(encoded)
	}

	req, err := http.NewRequestWithContext(requestCtx, http.MethodPost, baseURL+path, body)
	if err != nil {
		return nil, fmt.Errorf("failed to create request: %w", err)
	}
	req.Header.Set("Content-Type", contentType)
	req.Header.Set("Authorization", "Bearer "+apiKey)

	resp, err := client.Do(req)
	if err != nil {
		if requestCtx.Err() == context.DeadlineExceeded {
			return nil, fmt.Errorf("image API request timed out after %s", timeout)
		}
		return nil, fmt.Errorf("image API request failed: %w", err)
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, fmt.Errorf("failed to read image API response: %w", err)
	}

	if resp.StatusCode != http.StatusOK {
		return nil, &imageAPIStatusError{
			statusCode: resp.StatusCode,
			message:    readErrorMessage(string(raw)),
		}
	}

	var payload imageAPIResponse
	if err := json.Unmarshal(raw, &payload); err != nil {
		return nil, fmt.Errorf("failed to parse image API response: %w", err)
	}
	if len(payload.Data) == 0 {
		return nil, fmt.Errorf("image API returned no images")
	}

	images := make([]generatedImage, 0, len(payload.Data))
	for _, item := range payload.Data {
		switch {
		case item.B64JSON != "":
			decoded, err := base64.StdEncoding.DecodeString(item.B64JSON)
			if err != nil {
				return nil, fmt.Errorf("failed to decode image data: %w", err)
			}
			images = append(images, generatedImage{Bytes: decoded, RevisedPrompt: item.RevisedPrompt})
		case item.URL != "":
			imageBytes, err := downloadImage(ctx, client, item.URL, timeout)
			if err != nil {
				return nil, err
			}
			images = append(images, generatedImage{Bytes: imageBytes, RevisedPrompt: item.RevisedPrompt})
		default:
			return nil, fmt.Errorf("image API response item has neither b64_json nor url")
		}
	}
	return images, nil
}

func downloadImage(ctx context.Context, client *http.Client, imageURL string, timeout time.Duration) ([]byte, error) {
	downloadCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	req, err := http.NewRequestWithContext(downloadCtx, http.MethodGet, imageURL, nil)
	if err != nil {
		return nil, fmt.Errorf("failed to create image download request: %w", err)
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("failed to download image from %s: %w", imageURL, err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("failed to download image from %s: HTTP %d", imageURL, resp.StatusCode)
	}
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, fmt.Errorf("failed to download image from %s: %w", imageURL, err)
	}
	return data, nil
}
