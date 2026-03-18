package routes

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"time"

	"guru-backend/internal/middleware"
	"guru-backend/internal/services"

	"github.com/gin-gonic/gin"
)

// llmService is the singleton LLM service instance, set by SetLLMService.
var llmService *services.LLMService

// SetLLMService configures the LLM service used by chat handlers.
// Must be called before the router starts handling requests.
func SetLLMService(svc *services.LLMService) {
	llmService = svc
}

// RegisterChatRoutes mounts chat endpoints on the given router group.
// All routes require authentication.
func RegisterChatRoutes(rg *gin.RouterGroup) {
	g := rg.Group("", middleware.RequireAuth())
	{
		g.POST("/:containerId/messages", handleSendMessage)
		g.GET("/:containerId/messages", handleGetMessages)
	}
}

// ---------------------------------------------------------------------------
// POST /:containerId/messages
// ---------------------------------------------------------------------------

type sendMessageRequest struct {
	Message     string              `json:"message"`
	Attachments []services.Attachment `json:"attachments"`
	Stream      bool                `json:"stream"`
}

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
		req.Attachments = []services.Attachment{}
	}

	if req.Stream {
		handleStreamMessage(c, containerID, req)
	} else {
		handleSyncMessage(c, containerID, req)
	}
}

// handleStreamMessage sends the LLM response as Server-Sent Events.
func handleStreamMessage(c *gin.Context, containerID string, req sendMessageRequest) {
	c.Writer.Header().Set("Content-Type", "text/event-stream")
	c.Writer.Header().Set("Cache-Control", "no-cache, no-transform")
	c.Writer.Header().Set("Connection", "keep-alive")
	c.Writer.Header().Set("Access-Control-Allow-Origin", "*")
	c.Writer.Header().Set("X-Accel-Buffering", "no")

	// Keepalive ticker — sends SSE comments every 10 seconds to prevent
	// proxy/nginx timeouts.
	keepaliveTicker := time.NewTicker(10 * time.Second)
	defer keepaliveTicker.Stop()

	ch := llmService.SendMessageStream(containerID, req.Message, req.Attachments)

	flusher := c.Writer

	clientGone := c.Request.Context().Done()

	for {
		select {
		case <-clientGone:
			// Client disconnected — drain the channel so the goroutine doesn't leak.
			go func() {
				for range ch {
				}
			}()
			return

		case <-keepaliveTicker.C:
			// SSE comment line, ignored by compliant clients.
			fmt.Fprintf(flusher, ": keepalive\n\n")
			flusher.Flush()

		case event, ok := <-ch:
			if !ok {
				// Channel closed — stream done.
				fmt.Fprintf(flusher, "data: [DONE]\n\n")
				flusher.Flush()
				return
			}

			jsonBytes, err := json.Marshal(event)
			if err != nil {
				continue
			}

			fmt.Fprintf(flusher, "data: %s\n\n", jsonBytes)
			flusher.Flush()

			// If this was an error event, end the stream.
			if event.Type == "error" {
				fmt.Fprintf(flusher, "data: [DONE]\n\n")
				flusher.Flush()
				return
			}
		}
	}
}

// handleSyncMessage returns the user+assistant messages as a single JSON response.
func handleSyncMessage(c *gin.Context, containerID string, req sendMessageRequest) {
	// For non-streaming, consume the stream and collect messages.
	ch := llmService.SendMessageStream(containerID, req.Message, req.Attachments)

	var userMsg, assistantMsg interface{}
	var lastError string

	for event := range ch {
		switch event.Type {
		case "user":
			userMsg = event.Data
		case "done":
			// Extract final assistant message from the done event data.
			if data, ok := event.Data.(map[string]interface{}); ok {
				assistantMsg = data
			}
		case "error":
			if data, ok := event.Data.(map[string]string); ok {
				lastError = data["error"]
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

	c.JSON(http.StatusOK, gin.H{
		"success":          true,
		"userMessage":      userMsg,
		"assistantMessage": assistantMsg,
	})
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

	messages, sessionID, total := llmService.GetSessionMessages(containerID, limit, offset)
	if messages == nil {
		messages = []services.LLMMessage{}
	}

	c.JSON(http.StatusOK, gin.H{
		"success":   true,
		"messages":  messages,
		"sessionId": sessionID,
		"total":     total,
		"pagination": gin.H{
			"limit":   limit,
			"offset":  offset,
			"hasMore": offset+len(messages) < total,
		},
	})
}
