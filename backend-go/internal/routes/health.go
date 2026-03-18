package routes

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"runtime"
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
// GET /health/ai — proxy to AI-Python health endpoint
// ---------------------------------------------------------------------------

func handleHealthAI(c *gin.Context) {
	cfg := config.Get()
	startTime := time.Now()

	url := cfg.AIPythonURL + "/health"
	client := &http.Client{Timeout: 10 * time.Second}
	resp, err := client.Get(url)
	if err != nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{
			"success": false,
			"error":   fmt.Sprintf("AI-Python unreachable: %v", err),
			"service": "ai-python",
		})
		return
	}
	defer resp.Body.Close()

	body, _ := io.ReadAll(resp.Body)
	elapsed := time.Since(startTime)

	var result map[string]interface{}
	if err := json.Unmarshal(body, &result); err != nil {
		result = map[string]interface{}{"raw": string(body)}
	}

	result["success"] = resp.StatusCode == http.StatusOK
	result["elapsed"] = fmt.Sprintf("%dms", elapsed.Milliseconds())

	c.JSON(resp.StatusCode, result)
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
