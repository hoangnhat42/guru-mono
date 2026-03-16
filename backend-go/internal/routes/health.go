package routes

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"runtime"
	"strings"
	"time"

	"guru-backend/internal/config"
	"guru-backend/internal/services"

	"github.com/gin-gonic/gin"
)

// RegisterHealthRoutes mounts health-check endpoints on the given router group.
// These routes do NOT require authentication.
func RegisterHealthRoutes(rg *gin.RouterGroup) {
	rg.GET("/ai", handleHealthAI)
	rg.GET("/memory", handleHealthMemory)
}

// ---------------------------------------------------------------------------
// GET /health/ai — test OpenRouter API with streaming
// ---------------------------------------------------------------------------

func handleHealthAI(c *gin.Context) {
	cfg := config.Get()

	startTime := time.Now()

	reqBody := map[string]interface{}{
		"model": cfg.OpenRouterModel,
		"messages": []map[string]string{
			{"role": "system", "content": "You are a helpful assistant."},
			{"role": "user", "content": "Say hello in one word."},
		},
		"stream": true,
	}

	bodyBytes, err := json.Marshal(reqBody)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"success": false,
			"error":   err.Error(),
			"model":   cfg.OpenRouterModel,
			"baseUrl": cfg.OpenRouterBaseURL,
		})
		return
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 30*time.Second)
	defer cancel()

	url := strings.TrimRight(cfg.OpenRouterBaseURL, "/") + "/chat/completions"
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(bodyBytes))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"success": false,
			"error":   err.Error(),
			"model":   cfg.OpenRouterModel,
			"baseUrl": cfg.OpenRouterBaseURL,
		})
		return
	}

	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+cfg.OpenRouterAPIKey)
	req.Header.Set("Accept", "text/event-stream")

	client := &http.Client{}
	resp, err := client.Do(req)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"success": false,
			"error":   err.Error(),
			"model":   cfg.OpenRouterModel,
			"baseUrl": cfg.OpenRouterBaseURL,
		})
		return
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(resp.Body)
		c.JSON(http.StatusInternalServerError, gin.H{
			"success": false,
			"error":   fmt.Sprintf("API error (status %d): %s", resp.StatusCode, string(body)),
			"model":   cfg.OpenRouterModel,
			"baseUrl": cfg.OpenRouterBaseURL,
		})
		return
	}

	var content strings.Builder
	chunkCount := 0
	var rawChunks []string

	scanner := bufio.NewScanner(resp.Body)
	scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)

	for scanner.Scan() {
		line := scanner.Text()
		if line == "" || strings.HasPrefix(line, ":") {
			continue
		}
		if !strings.HasPrefix(line, "data: ") {
			continue
		}
		data := strings.TrimPrefix(line, "data: ")
		data = strings.TrimSpace(data)
		if data == "[DONE]" {
			break
		}

		chunkCount++

		var chunk struct {
			Choices []struct {
				Delta struct {
					Content string `json:"content"`
				} `json:"delta"`
				FinishReason *string `json:"finish_reason"`
			} `json:"choices"`
		}
		if err := json.Unmarshal([]byte(data), &chunk); err != nil {
			continue
		}

		if chunkCount <= 5 {
			rawChunks = append(rawChunks, data)
		}

		for _, choice := range chunk.Choices {
			if choice.Delta.Content != "" {
				content.WriteString(choice.Delta.Content)
			}
		}
	}

	elapsed := time.Since(startTime)

	// Trim raw chunks to 3 for the response.
	if len(rawChunks) > 3 {
		rawChunks = rawChunks[:3]
	}

	c.JSON(http.StatusOK, gin.H{
		"success":    content.Len() > 0,
		"elapsed":    fmt.Sprintf("%dms", elapsed.Milliseconds()),
		"model":      cfg.OpenRouterModel,
		"content":    content.String(),
		"chunkCount": chunkCount,
	})
}

// ---------------------------------------------------------------------------
// GET /health/memory — runtime memory stats + process count
// ---------------------------------------------------------------------------

func handleHealthMemory(c *gin.Context) {
	var mem runtime.MemStats
	runtime.ReadMemStats(&mem)

	pm := services.PM()
	processList := pm.ListProjectProcesses()

	totalProcesses := len(processList)
	runningProcesses := 0
	for _, p := range processList {
		if p.Status == "running" {
			runningProcesses++
		}
	}

	c.JSON(http.StatusOK, gin.H{
		"heap": gin.H{
			"usedMB":     float64(mem.HeapAlloc) / 1024 / 1024,
			"totalMB":    float64(mem.HeapSys) / 1024 / 1024,
			"rssMB":      float64(mem.Sys) / 1024 / 1024,
			"externalMB": float64(mem.MSpanSys+mem.MCacheSys) / 1024 / 1024,
		},
		"processes": gin.H{
			"total":   totalProcesses,
			"running": runningProcesses,
		},
		"goroutines": runtime.NumGoroutine(),
	})
}
