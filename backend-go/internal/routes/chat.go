package routes

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"guru-backend/internal/db"
	"guru-backend/internal/middleware"
	"guru-backend/internal/repositories"

	"github.com/gin-gonic/gin"
)

// aiPythonURL is the base URL of the AI-Python service, set by SetAIPythonURL.
var aiPythonURL string

// SetAIPythonURL configures the AI-Python service URL used by chat handlers.
// Must be called before the router starts handling requests.
func SetAIPythonURL(url string) {
	aiPythonURL = url
}

// RegisterChatRoutes mounts chat endpoints on the given router group.
// All routes require authentication. Message sending (which triggers LLM generation)
// is additionally rate-limited to prevent runaway costs.
func RegisterChatRoutes(rg *gin.RouterGroup) {
	g := rg.Group("", middleware.RequireAuth())
	{
		g.POST("/:containerId/messages", middleware.RateLimit(), handleSendMessage)
		g.GET("/:containerId/messages", handleGetMessages)
	}
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

// Attachment represents an uploaded file attached to a chat message.
type Attachment struct {
	Type     string `json:"type"`
	Data     string `json:"data"`
	Name     string `json:"name"`
	MimeType string `json:"mimeType"`
	Size     int    `json:"size"`
}

type sendMessageRequest struct {
	Message     string       `json:"message"`
	Attachments []Attachment `json:"attachments"`
	Stream      bool         `json:"stream"`
	Pipeline    string       `json:"pipeline"` // "legacy" (old agent loop) or "structured" (new pipeline), default: "structured"
	Mode        string       `json:"mode"`     // "default" or "ui" (UI-focused generation with full codebase context)
	UIMode      bool         `json:"uiMode"`
}

// aiPythonChatRequest is the request body sent to AI-Python's /api/chat/stream.
type aiPythonChatRequest struct {
	ContainerID string       `json:"container_id"`
	Message     string       `json:"message"`
	Attachments []Attachment `json:"attachments"`
	Pipeline    string       `json:"pipeline"`
	Mode        string       `json:"mode"`
	UIMode      bool         `json:"ui_mode"`
}

// ---------------------------------------------------------------------------
// Helpers: persist messages to DB (best-effort, never blocks response)
// ---------------------------------------------------------------------------

// ensureSession returns an active chat session for the container, creating one if needed.
// Returns "" on error (caller should proceed without persistence).
func ensureSession(ctx context.Context, containerID string) string {
	if db.Pool == nil {
		return ""
	}
	session, err := repositories.GetOrCreateByContainerID(ctx, db.Pool, containerID)
	if err != nil {
		log.Printf("[chat] session lookup failed for %s: %v", containerID, err)
		return ""
	}
	return session.ID
}

// saveMessage persists a single message. Errors are logged, never returned.
func saveMessage(ctx context.Context, sessionID, role, content string) string {
	if sessionID == "" || db.Pool == nil {
		return ""
	}
	msg, err := repositories.CreateMessage(ctx, db.Pool, sessionID, role, content)
	if err != nil {
		log.Printf("[chat] failed to persist %s message: %v", role, err)
		return ""
	}
	return msg.ID
}

// ---------------------------------------------------------------------------
// POST /:containerId/messages
// ---------------------------------------------------------------------------

func handleSendMessage(c *gin.Context) {
	containerID := c.Param("containerId")

	var req sendMessageRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": err.Error()})
		return
	}

	if req.Message == "" {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": "Message is required"})
		return
	}

	if req.Attachments == nil {
		req.Attachments = []Attachment{}
	}

	// Persist the user message before proxying to AI-Python.
	// Use a background context so DB writes survive client disconnect.
	bgCtx := context.Background()
	sessionID := ensureSession(bgCtx, containerID)
	saveMessage(bgCtx, sessionID, "user", req.Message)

	if req.Stream {
		handleStreamMessage(c, containerID, req, sessionID)
	} else {
		handleSyncMessage(c, containerID, req, sessionID)
	}
}

// ---------------------------------------------------------------------------
// SSE event extraction helper
// ---------------------------------------------------------------------------

// extractAssistantContent parses a single SSE data line and returns any
// assistant text content it contains.
func extractAssistantContent(data []byte) string {
	var event struct {
		Type string `json:"type"`
		Data struct {
			Content string `json:"content"`
		} `json:"data"`
	}
	if err := json.Unmarshal(data, &event); err != nil {
		return ""
	}
	if event.Type == "assistant" {
		return event.Data.Content
	}
	return ""
}

// handleStreamMessage proxies the request to AI-Python and pipes the SSE
// response directly back to the client while capturing assistant content
// for persistence.
func handleStreamMessage(c *gin.Context, containerID string, req sendMessageRequest, sessionID string) {
	// Set SSE headers.
	c.Writer.Header().Set("Content-Type", "text/event-stream")
	c.Writer.Header().Set("Cache-Control", "no-cache, no-transform")
	c.Writer.Header().Set("Connection", "keep-alive")
	c.Writer.Header().Set("Access-Control-Allow-Origin", "*")
	c.Writer.Header().Set("X-Accel-Buffering", "no")

	// Build AI-Python request body.
	mode := req.Mode
	if mode == "" {
		mode = "default"
	}
	proxyBody := aiPythonChatRequest{
		ContainerID: containerID,
		Message:     req.Message,
		Attachments: req.Attachments,
		Pipeline:    "single",
		Mode:        mode,
		UIMode:      req.UIMode,
	}

	bodyBytes, err := json.Marshal(proxyBody)
	if err != nil {
		fmt.Fprintf(c.Writer, "data: {\"type\":\"error\",\"data\":{\"error\":\"failed to marshal request\"}}\n\n")
		fmt.Fprintf(c.Writer, "data: [DONE]\n\n")
		c.Writer.Flush()
		return
	}

	// Use the gin request context for cancellation propagation.
	ctx := c.Request.Context()

	// Route to new pipeline or legacy agent loop based on request.
	upstreamPath := "/api/chat/pipeline"
	if req.Pipeline == "legacy" {
		upstreamPath = "/api/chat/stream"
	}
	upstreamURL := aiPythonURL + upstreamPath
	proxyReq, err := http.NewRequestWithContext(ctx, http.MethodPost, upstreamURL, bytes.NewReader(bodyBytes))
	if err != nil {
		log.Printf("[chat-proxy] failed to create request to AI-Python: %v", err)
		fmt.Fprintf(c.Writer, "data: {\"type\":\"error\",\"data\":{\"error\":\"failed to create proxy request\"}}\n\n")
		fmt.Fprintf(c.Writer, "data: [DONE]\n\n")
		c.Writer.Flush()
		return
	}

	proxyReq.Header.Set("Content-Type", "application/json")

	// Forward the Authorization header from the original request.
	if authHeader := c.GetHeader("Authorization"); authHeader != "" {
		proxyReq.Header.Set("Authorization", authHeader)
	}

	// Use a client with no timeout (SSE streams can be long-lived).
	client := &http.Client{Timeout: 0}

	resp, err := client.Do(proxyReq)
	if err != nil {
		if ctx.Err() != nil {
			return
		}
		log.Printf("[chat-proxy] AI-Python request failed: %v", err)
		fmt.Fprintf(c.Writer, "data: {\"type\":\"error\",\"data\":{\"error\":\"AI service unavailable\"}}\n\n")
		fmt.Fprintf(c.Writer, "data: [DONE]\n\n")
		c.Writer.Flush()
		return
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(resp.Body)
		log.Printf("[chat-proxy] AI-Python returned status %d: %s", resp.StatusCode, string(body))
		fmt.Fprintf(c.Writer, "data: {\"type\":\"error\",\"data\":{\"error\":\"AI service error (status %d)\"}}\n\n", resp.StatusCode)
		fmt.Fprintf(c.Writer, "data: [DONE]\n\n")
		c.Writer.Flush()
		return
	}

	// Stream SSE line-by-line: forward to client AND capture assistant content.
	var assistantContent strings.Builder
	flusher := c.Writer
	scanner := bufio.NewScanner(resp.Body)
	scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024) // up to 1MB lines

	for scanner.Scan() {
		line := scanner.Text()

		// Forward every line to the client.
		if _, writeErr := fmt.Fprintf(flusher, "%s\n", line); writeErr != nil {
			// Client disconnected.
			break
		}
		flusher.Flush()

		// Parse SSE data lines to capture assistant content.
		if strings.HasPrefix(line, "data: ") {
			data := strings.TrimPrefix(line, "data: ")
			if data == "[DONE]" {
				continue
			}
			chunk := extractAssistantContent([]byte(data))
			if chunk != "" {
				assistantContent.WriteString(chunk)
			}
		}
	}

	if err := scanner.Err(); err != nil && err != io.EOF {
		log.Printf("[chat-proxy] stream scan error: %v", err)
	}

	// Persist assistant response (best-effort, background context).
	if content := assistantContent.String(); content != "" {
		go saveMessage(context.Background(), sessionID, "assistant", content)
	}
}

// handleSyncMessage proxies to AI-Python and collects the SSE stream to build
// a single JSON response.
func handleSyncMessage(c *gin.Context, containerID string, req sendMessageRequest, sessionID string) {
	syncMode := req.Mode
	if syncMode == "" {
		syncMode = "default"
	}
	proxyBody := aiPythonChatRequest{
		ContainerID: containerID,
		Message:     req.Message,
		Attachments: req.Attachments,
		Pipeline:    "single",
		Mode:        syncMode,
		UIMode:      req.UIMode,
	}

	bodyBytes, err := json.Marshal(proxyBody)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": "failed to marshal request"})
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 600*time.Second)
	defer cancel()

	// Route to new pipeline or legacy agent loop.
	syncUpstreamPath := "/api/chat/pipeline"
	if req.Pipeline == "legacy" {
		syncUpstreamPath = "/api/chat/stream"
	}
	upstreamURL := aiPythonURL + syncUpstreamPath
	proxyReq, err := http.NewRequestWithContext(ctx, http.MethodPost, upstreamURL, bytes.NewReader(bodyBytes))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": "failed to create proxy request"})
		return
	}

	proxyReq.Header.Set("Content-Type", "application/json")
	if authHeader := c.GetHeader("Authorization"); authHeader != "" {
		proxyReq.Header.Set("Authorization", authHeader)
	}

	client := &http.Client{Timeout: 0}
	resp, err := client.Do(proxyReq)
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"success": false, "error": "AI service unavailable"})
		return
	}
	defer resp.Body.Close()

	// Read the full SSE stream and extract events.
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"success": false, "error": "failed to read AI response"})
		return
	}

	// Parse SSE events from the response body to extract user/done/error events.
	var userMsg, assistantData interface{}
	var lastError string
	var assistantContent string

	lines := bytes.Split(body, []byte("\n"))
	for _, line := range lines {
		line = bytes.TrimSpace(line)
		if !bytes.HasPrefix(line, []byte("data: ")) {
			continue
		}
		data := bytes.TrimPrefix(line, []byte("data: "))
		data = bytes.TrimSpace(data)

		if string(data) == "[DONE]" {
			break
		}

		var event map[string]interface{}
		if err := json.Unmarshal(data, &event); err != nil {
			continue
		}

		eventType, _ := event["type"].(string)
		switch eventType {
		case "user":
			userMsg = event["data"]
		case "assistant":
			if d, ok := event["data"].(map[string]interface{}); ok {
				if content, ok := d["content"].(string); ok {
					assistantContent += content
				}
			}
		case "done":
			assistantData = event["data"]
		case "error":
			if d, ok := event["data"].(map[string]interface{}); ok {
				lastError, _ = d["error"].(string)
			}
		}
	}

	if lastError != "" {
		c.JSON(http.StatusInternalServerError, gin.H{
			"success": false,
			"error":   lastError,
		})
		return
	}

	// Persist assistant response.
	if assistantContent != "" {
		go saveMessage(context.Background(), sessionID, "assistant", assistantContent)
	}

	result := gin.H{
		"success":          true,
		"userMessage":      userMsg,
		"assistantMessage": assistantData,
	}
	if assistantData == nil && assistantContent != "" {
		result["assistantMessage"] = gin.H{"content": assistantContent}
	}

	c.JSON(http.StatusOK, result)
}

// ---------------------------------------------------------------------------
// GET /:containerId/messages
// ---------------------------------------------------------------------------

func handleGetMessages(c *gin.Context) {
	containerID := c.Param("containerId")

	limit, _ := strconv.Atoi(c.DefaultQuery("limit", "100"))
	offset, _ := strconv.Atoi(c.DefaultQuery("offset", "0"))
	if limit <= 0 {
		limit = 100
	}
	if offset < 0 {
		offset = 0
	}

	ctx := c.Request.Context()

	// Get or create session for this container.
	session, err := repositories.GetOrCreateByContainerID(ctx, db.Pool, containerID)
	if err != nil {
		log.Printf("[chat] failed to get session for %s: %v", containerID, err)
		c.JSON(http.StatusOK, gin.H{
			"success":   true,
			"messages":  []interface{}{},
			"sessionId": "",
			"total":     0,
			"pagination": gin.H{
				"limit":   limit,
				"offset":  offset,
				"hasMore": false,
			},
		})
		return
	}

	// Query messages from the database.
	messages, err := repositories.FindBySessionID(ctx, db.Pool, session.ID, limit, offset)
	if err != nil {
		log.Printf("[chat] failed to get messages for session %s: %v", session.ID, err)
		messages = nil
	}

	total, err := repositories.CountBySessionID(ctx, db.Pool, session.ID)
	if err != nil {
		log.Printf("[chat] failed to count messages for session %s: %v", session.ID, err)
		total = len(messages)
	}

	// Convert to response format.
	type messageResponse struct {
		ID          string       `json:"id"`
		Role        string       `json:"role"`
		Content     string       `json:"content"`
		Timestamp   string       `json:"timestamp"`
		Attachments []Attachment `json:"attachments,omitempty"`
	}

	var msgs []messageResponse
	for _, m := range messages {
		msgs = append(msgs, messageResponse{
			ID:        m.ID,
			Role:      m.Role,
			Content:   m.Content,
			Timestamp: m.CreatedAt.UTC().Format(time.RFC3339),
		})
	}

	if msgs == nil {
		msgs = []messageResponse{}
	}

	c.JSON(http.StatusOK, gin.H{
		"success":   true,
		"messages":  msgs,
		"sessionId": session.ID,
		"total":     total,
		"pagination": gin.H{
			"limit":   limit,
			"offset":  offset,
			"hasMore": offset+len(msgs) < total,
		},
	})
}
