package routes

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"guru-backend/internal/config"
	"guru-backend/internal/db"
	"guru-backend/internal/middleware"
	"guru-backend/internal/models"
	"guru-backend/internal/repositories"
	"guru-backend/internal/services"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// creatingUsers prevents duplicate project creation per user.
var creatingUsers sync.Map

// RegisterContainerRoutes mounts container management endpoints on the given router group.
// All routes require authentication.
func RegisterContainerRoutes(rg *gin.RouterGroup) {
	g := rg.Group("", middleware.RequireAuth())
	{
		g.GET("", handleListContainers)
		g.POST("/create", handleCreateContainer)
		g.POST("/:containerId/start", handleStartContainer)
		g.POST("/:containerId/stop", handleStopContainer)
		g.PATCH("/:containerId", handleUpdateContainer)
		g.DELETE("/:containerId", handleDeleteContainer)
		g.GET("/:containerId/ready", handleReadyCheck)
		g.GET("/:containerId/files", handleListFiles)
		g.GET("/:containerId/file-tree", handleFileTree)
		g.GET("/:containerId/file-content-tree", handleFileContentTree)
		g.GET("/:containerId/file", handleReadFile)
		g.PUT("/:containerId/files", handleWriteFile)
		g.PUT("/:containerId/files/rename", handleRenameFile)
		g.DELETE("/:containerId/files", handleDeleteFile)
		g.POST("/:containerId/dependencies", handleAddDependency)
		g.GET("/:containerId/export", handleExportProject)
		g.GET("/:containerId/export/production", handleExportProductionProject)
		g.POST("/:containerId/backend/start", handleStartBackend)
		g.POST("/:containerId/backend/stop", handleStopBackend)
		g.GET("/:containerId/backend/status", handleBackendStatus)

		// Phase pipeline
		g.GET("/:containerId/phases", handleGetPhases)
		g.PATCH("/:containerId/phases/:phaseKey", handleCompletePhase)

		// Knowledge base documents
		g.POST("/:containerId/documents", handleUploadDocument)
		g.GET("/:containerId/documents", handleListDocuments)
		g.GET("/:containerId/documents/:docId/download", handleDownloadDocument)
		g.DELETE("/:containerId/documents/:docId", handleDeleteDocument)

		// Project spec (IR)
		g.GET("/:containerId/spec", handleGetSpec)
		g.PUT("/:containerId/spec", handleUpsertSpec)
		g.GET("/:containerId/spec/history", handleGetSpecHistory)
		g.POST("/:containerId/spec/rollback/:version", handleRollbackSpec)
	}
}

// ---------------------------------------------------------------------------
// GET / — list containers
// ---------------------------------------------------------------------------

func handleListContainers(c *gin.Context) {
	userID, _ := c.Get("userId")
	uid := userID.(string)

	pm := services.PM()
	processList := pm.ListProjectProcesses()

	projects, err := repositories.FindAllProjects(c.Request.Context(), db.Pool, uid)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"success": false,
			"error":   err.Error(),
		})
		return
	}

	cfg := config.Get()
	var containers []gin.H
	for _, proc := range processList {
		var matched bool
		for _, proj := range projects {
			if proj.ContainerID == proc.ID {
				item := gin.H{
					"id":            proc.ID,
					"status":        proc.Status,
					"port":          proc.Port,
					"ready":         proc.Ready,
					"url":           fmt.Sprintf("http://%s:%d", cfg.InternalAppHost, proc.Port),
					"pid":           nil,
					"createdAt":     proc.CreatedAt,
					"backendStatus": proc.BackendStatus,
					"backendPort":   proc.BackendPort,
					"backendReady":  proc.BackendReady,
					"backendType":   proc.BackendType,
					"name":          proj.Name,
					"description":   proj.Description,
					"category":      proj.Category,
					"projectId":     proj.ID,
				}
				containers = append(containers, item)
				matched = true
				break
			}
		}
		_ = matched
	}

	if containers == nil {
		containers = []gin.H{}
	}

	c.JSON(http.StatusOK, gin.H{
		"success":    true,
		"containers": containers,
	})
}

// ---------------------------------------------------------------------------
// POST /create
// ---------------------------------------------------------------------------

type createContainerRequest struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	Category    string `json:"category"`
	BackendType string `json:"backendType"`
	Stream      bool   `json:"stream"`
}

func handleCreateContainer(c *gin.Context) {
	userID, _ := c.Get("userId")
	uid := userID.(string)

	var req createContainerRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": err.Error()})
		return
	}

	// Per-user creation lock.
	if _, loaded := creatingUsers.LoadOrStore(uid, true); loaded {
		c.JSON(http.StatusConflict, gin.H{
			"success": false,
			"error":   "A project is already being created for this user",
		})
		return
	}

	containerID := uuid.New().String()
	projectID := uuid.New().String()

	name := req.Name
	if name == "" {
		name = "Untitled Project"
	}
	category := req.Category
	if category == "" {
		category = "general"
	}

	cfg := config.Get()
	pm := services.PM()

	if req.Stream {
		c.Writer.Header().Set("Content-Type", "text/event-stream")
		c.Writer.Header().Set("Cache-Control", "no-cache")
		c.Writer.Header().Set("Connection", "keep-alive")
		c.Writer.Header().Set("Access-Control-Allow-Origin", "*")
		c.Writer.Header().Set("Access-Control-Allow-Credentials", "true")

		// Ensure lock is released when the connection closes.
		defer creatingUsers.Delete(uid)

		sendSSE := func(data interface{}) {
			jsonBytes, _ := json.Marshal(data)
			fmt.Fprintf(c.Writer, "data: %s\n\n", jsonBytes)
			c.Writer.Flush()
		}

		sendSSE(gin.H{"type": "log", "message": "Initializing project setup..."})
		sendSSE(gin.H{"type": "progress", "progress": 10, "stage": "Initializing"})

		sendSSE(gin.H{"type": "log", "message": "Cloning template and installing dependencies..."})
		sendSSE(gin.H{"type": "progress", "progress": 20, "stage": "Setting up project"})

		port, err := pm.CreateProcess(containerID)
		if err != nil {
			sendSSE(gin.H{"type": "error", "error": err.Error()})
			return
		}

		sendSSE(gin.H{"type": "log", "message": "Saving project metadata..."})
		sendSSE(gin.H{"type": "progress", "progress": 90, "stage": "Finalizing"})

		diskPath := pm.GetProjectPath(containerID)
		_, err = repositories.CreateProjectWithSession(
			c.Request.Context(), db.Pool,
			projectID, uid, containerID, name, category, req.Description, diskPath,
		)
		if err != nil {
			sendSSE(gin.H{"type": "error", "error": err.Error()})
			return
		}

		// Provision per-project schema (non-blocking).
		go func() {
			if err := db.ProvisionProjectSchema(context.Background(), db.Pool, containerID); err != nil {
				log.Printf("[schema] Provision failed for %s: %v", containerID[:8], err)
			}
		}()

		sendSSE(gin.H{"type": "progress", "progress": 100, "stage": "Complete"})
		sendSSE(gin.H{"type": "log", "message": "Project created successfully!"})

		sendSSE(gin.H{
			"type":        "complete",
			"success":     true,
			"containerId": containerID,
			"projectId":   projectID,
			"container": gin.H{
				"id":          projectID,
				"containerId": containerID,
				"status":      "running",
				"port":        port,
				"url":         fmt.Sprintf("http://%s:%d", cfg.AppHost, port),
				"createdAt":   time.Now().UTC().Format(time.RFC3339),
				"type":        "React Vite App",
			},
		})
	} else {
		defer creatingUsers.Delete(uid)

		port, err := pm.CreateProcess(containerID)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": err.Error()})
			return
		}

		diskPath := pm.GetProjectPath(containerID)
		_, err = repositories.CreateProjectWithSession(
			c.Request.Context(), db.Pool,
			projectID, uid, containerID, name, category, req.Description, diskPath,
		)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": err.Error()})
			return
		}

		go func() {
			if err := db.ProvisionProjectSchema(context.Background(), db.Pool, containerID); err != nil {
				log.Printf("[schema] Provision failed for %s: %v", containerID[:8], err)
			}
		}()

		c.JSON(http.StatusOK, gin.H{
			"success":     true,
			"containerId": containerID,
			"projectId":   projectID,
			"container": gin.H{
				"id":          projectID,
				"containerId": containerID,
				"status":      "running",
				"port":        port,
				"url":         fmt.Sprintf("http://%s:%d", cfg.AppHost, port),
				"createdAt":   time.Now().UTC().Format(time.RFC3339),
				"type":        "React Vite App",
			},
		})
	}
}

// ---------------------------------------------------------------------------
// POST /:containerId/start
// ---------------------------------------------------------------------------

func handleStartContainer(c *gin.Context) {
	containerID := c.Param("containerId")
	cfg := config.Get()
	pm := services.PM()

	info, err := pm.EnsureProcessRunning(containerID)
	if err != nil || info == nil {
		c.JSON(http.StatusNotFound, gin.H{
			"success": false,
			"error":   "Project not found on disk",
		})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"success":     true,
		"containerId": containerID,
		"port":        info.Port,
		"url":         fmt.Sprintf("http://%s:%d", cfg.AppHost, info.Port),
		"status":      info.Status,
		"ready":       info.Ready,
		"message":     "Process is running",
	})
}

// ---------------------------------------------------------------------------
// POST /:containerId/stop
// ---------------------------------------------------------------------------

func handleStopContainer(c *gin.Context) {
	containerID := c.Param("containerId")
	pm := services.PM()

	if err := pm.StopProcess(containerID); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"success":     true,
		"containerId": containerID,
		"status":      "stopped",
		"message":     "Process stopped successfully",
	})
}

// ---------------------------------------------------------------------------
// PATCH /:containerId — update project metadata
// ---------------------------------------------------------------------------

type updateContainerRequest struct {
	Name        *string `json:"name"`
	Description *string `json:"description"`
	Category    *string `json:"category"`
}

func handleUpdateContainer(c *gin.Context) {
	containerID := c.Param("containerId")
	userID, _ := c.Get("userId")
	uid := userID.(string)

	var req updateContainerRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": err.Error()})
		return
	}

	if req.Name == nil && req.Description == nil && req.Category == nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"success": false,
			"error":   "At least one field (name, description, category) is required",
		})
		return
	}

	updates := make(map[string]interface{})
	if req.Name != nil {
		updates["name"] = *req.Name
	}
	if req.Description != nil {
		updates["description"] = *req.Description
	}
	if req.Category != nil {
		updates["category"] = *req.Category
	}

	updated, err := repositories.UpdateProject(c.Request.Context(), db.Pool, containerID, uid, updates)
	if err != nil || updated == nil {
		c.JSON(http.StatusNotFound, gin.H{"success": false, "error": "Project not found"})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"project": updated,
	})
}

// ---------------------------------------------------------------------------
// DELETE /:containerId
// ---------------------------------------------------------------------------

func handleDeleteContainer(c *gin.Context) {
	containerID := c.Param("containerId")
	userID, _ := c.Get("userId")
	uid := userID.(string)

	pm := services.PM()
	if err := pm.DeleteProcess(containerID); err != nil {
		log.Printf("[containers] delete process error: %v", err)
	}

	if err := repositories.SoftDeleteProject(c.Request.Context(), db.Pool, containerID, uid); err != nil {
		log.Printf("[containers] soft delete project error: %v", err)
	}

	// Drop per-project schema (non-blocking).
	go func() {
		if err := db.DropProjectSchema(context.Background(), db.Pool, containerID); err != nil {
			log.Printf("[schema] Drop failed for %s: %v", containerID[:8], err)
		}
	}()

	c.JSON(http.StatusOK, gin.H{
		"success":     true,
		"containerId": containerID,
		"message":     "Project deleted successfully",
	})
}

// ---------------------------------------------------------------------------
// GET /:containerId/ready
// ---------------------------------------------------------------------------

func handleReadyCheck(c *gin.Context) {
	containerID := c.Param("containerId")
	pm := services.PM()

	info, _ := pm.EnsureProcessRunning(containerID)
	if info == nil {
		c.JSON(http.StatusOK, gin.H{"success": true, "ready": false})
		return
	}

	ready := pm.ProbeProcessReady(containerID)
	c.JSON(http.StatusOK, gin.H{"success": true, "ready": ready})
}

// ---------------------------------------------------------------------------
// GET /:containerId/files
// ---------------------------------------------------------------------------

func handleListFiles(c *gin.Context) {
	containerID := c.Param("containerId")
	dirPath := c.DefaultQuery("path", "")

	files, err := services.ListFiles(containerID, dirPath)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"path":    dirPath,
		"files":   files,
	})
}

// ---------------------------------------------------------------------------
// GET /:containerId/file-tree
// ---------------------------------------------------------------------------

func handleFileTree(c *gin.Context) {
	containerID := c.Param("containerId")

	tree, err := services.GetFileTree(containerID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"success":  true,
		"fileTree": tree,
	})
}

// ---------------------------------------------------------------------------
// GET /:containerId/file-content-tree
// ---------------------------------------------------------------------------

func handleFileContentTree(c *gin.Context) {
	containerID := c.Param("containerId")

	tree, err := services.GetFileContentTree(containerID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"success":         true,
		"fileContentTree": tree,
	})
}

// ---------------------------------------------------------------------------
// GET /:containerId/file
// ---------------------------------------------------------------------------

func handleReadFile(c *gin.Context) {
	containerID := c.Param("containerId")
	filePath := c.Query("path")

	if filePath == "" {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": "File path is required"})
		return
	}

	content, err := services.ReadFile(containerID, filePath)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"content": content,
	})
}

// ---------------------------------------------------------------------------
// PUT /:containerId/files — write file
// ---------------------------------------------------------------------------

type writeFileRequest struct {
	Path    string `json:"path"`
	Content string `json:"content"`
}

func handleWriteFile(c *gin.Context) {
	containerID := c.Param("containerId")

	var req writeFileRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": err.Error()})
		return
	}

	if err := services.WriteFile(containerID, req.Path, req.Content); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"success":              true,
		"message":              "File updated successfully",
		"path":                 req.Path,
		"shouldRefreshPreview": true,
	})
}

// ---------------------------------------------------------------------------
// PUT /:containerId/files/rename
// ---------------------------------------------------------------------------

type renameFileRequest struct {
	OldPath string `json:"oldPath"`
	NewPath string `json:"newPath"`
}

func handleRenameFile(c *gin.Context) {
	containerID := c.Param("containerId")

	var req renameFileRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": err.Error()})
		return
	}

	if err := services.RenameFile(containerID, req.OldPath, req.NewPath); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "File renamed successfully",
	})
}

// ---------------------------------------------------------------------------
// DELETE /:containerId/files
// ---------------------------------------------------------------------------

type deleteFileRequest struct {
	Path string `json:"path"`
}

func handleDeleteFile(c *gin.Context) {
	containerID := c.Param("containerId")

	var req deleteFileRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": err.Error()})
		return
	}

	if err := services.RemoveFile(containerID, req.Path); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "File removed successfully",
	})
}

// ---------------------------------------------------------------------------
// POST /:containerId/dependencies
// ---------------------------------------------------------------------------

type addDependencyRequest struct {
	PackageName string `json:"packageName"`
	IsDev       bool   `json:"isDev"`
}

func handleAddDependency(c *gin.Context) {
	containerID := c.Param("containerId")

	var req addDependencyRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": err.Error()})
		return
	}

	output, err := services.AddDependency(containerID, req.PackageName, req.IsDev, "frontend")
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "Dependency added successfully",
		"output":  output,
	})
}

// ---------------------------------------------------------------------------
// GET /:containerId/export
// ---------------------------------------------------------------------------

func handleExportProject(c *gin.Context) {
	containerID := c.Param("containerId")
	userID, _ := c.Get("userId")
	uid := userID.(string)

	zipData, err := services.ExportProjectCode(containerID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": err.Error()})
		return
	}

	// Track the export artifact (fire-and-forget).
	go func() {
		project, err := repositories.GetProject(c.Request.Context(), db.Pool, containerID, uid)
		if err == nil && project != nil {
			short := containerID
			if len(short) > 8 {
				short = short[:8]
			}
			_, err := repositories.CreateArtifact(
				c.Request.Context(), db.Pool,
				project.ID, "export",
				fmt.Sprintf("nextjs-project-%s.zip", short),
				int64(len(zipData)),
				map[string]interface{}{"exportedAt": time.Now().UTC().Format(time.RFC3339)},
			)
			if err != nil {
				log.Printf("[export] Failed to track artifact: %v", err)
			}
		}
	}()

	short := containerID
	if len(short) > 8 {
		short = short[:8]
	}

	c.Header("Content-Type", "application/zip")
	c.Header("Content-Disposition", fmt.Sprintf(`attachment; filename="react-vite-project-%s.zip"`, short))
	c.Header("Content-Length", fmt.Sprintf("%d", len(zipData)))
	c.Data(http.StatusOK, "application/zip", zipData)
}

// ---------------------------------------------------------------------------
// GET /:containerId/export/production
// ---------------------------------------------------------------------------

func handleExportProductionProject(c *gin.Context) {
	containerID := c.Param("containerId")

	zipData, err := services.ExportProductionProject(containerID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": err.Error()})
		return
	}

	short := containerID
	if len(short) > 8 {
		short = short[:8]
	}

	c.Header("Content-Type", "application/zip")
	c.Header("Content-Disposition", fmt.Sprintf(`attachment; filename="fullstack-app-%s.zip"`, short))
	c.Header("Content-Length", fmt.Sprintf("%d", len(zipData)))
	c.Data(http.StatusOK, "application/zip", zipData)
}

// ---------------------------------------------------------------------------
// POST /:containerId/backend/start
// ---------------------------------------------------------------------------

type startBackendRequest struct {
	BackendType string `json:"backendType"`
}

func handleStartBackend(c *gin.Context) {
	containerID := c.Param("containerId")
	cfg := config.Get()
	pm := services.PM()

	var req startBackendRequest
	_ = c.ShouldBindJSON(&req) // optional body

	backendPort, err := pm.StartBackendProcess(containerID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": err.Error()})
		return
	}

	bt := req.BackendType
	if bt == "" {
		bt = "golang"
	}

	c.JSON(http.StatusOK, gin.H{
		"success":     true,
		"backendPort": backendPort,
		"backendType": bt,
		"url":         fmt.Sprintf("http://%s:%d", cfg.AppHost, backendPort),
		"message":     "Backend started successfully",
	})
}

// ---------------------------------------------------------------------------
// POST /:containerId/backend/stop
// ---------------------------------------------------------------------------

func handleStopBackend(c *gin.Context) {
	containerID := c.Param("containerId")
	pm := services.PM()

	if err := pm.StopBackendProcess(containerID); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "Backend stopped",
	})
}

// ---------------------------------------------------------------------------
// GET /:containerId/backend/status
// ---------------------------------------------------------------------------

func handleBackendStatus(c *gin.Context) {
	containerID := c.Param("containerId")
	pm := services.PM()

	info := pm.GetBackendProcessInfo(containerID)

	c.JSON(http.StatusOK, gin.H{
		"success":     true,
		"running":     info["status"] == "running",
		"status":      info["status"],
		"port":        info["port"],
		"ready":       info["ready"],
		"backendType": info["backendType"],
		"error":       info["error"],
	})
}

// ---------------------------------------------------------------------------
// Phase Pipeline
// ---------------------------------------------------------------------------

func handleGetPhases(c *gin.Context) {
	containerID := c.Param("containerId")
	ctx := c.Request.Context()

	projectID, err := repositories.GetProjectIDByContainerID(ctx, db.Pool, containerID)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"success": false, "error": "Project not found"})
		return
	}

	// Auto-create default phases for existing projects that don't have them.
	if err := repositories.EnsureDefaultPhases(ctx, db.Pool, projectID); err != nil {
		log.Printf("[phases] EnsureDefaultPhases failed for %s: %v", projectID, err)
	}

	phases, err := repositories.GetPhasesByProject(ctx, db.Pool, projectID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": err.Error()})
		return
	}
	if phases == nil {
		phases = []models.ProjectPhase{}
	}

	c.JSON(http.StatusOK, gin.H{"success": true, "phases": phases})
}

func handleCompletePhase(c *gin.Context) {
	containerID := c.Param("containerId")
	phaseKey := c.Param("phaseKey")
	ctx := c.Request.Context()

	projectID, err := repositories.GetProjectIDByContainerID(ctx, db.Pool, containerID)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"success": false, "error": "Project not found"})
		return
	}

	// Read summary from request body (sent by AI-Python complete_phase tool).
	var body struct {
		Summary string `json:"summary"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || body.Summary == "" {
		body.Summary = "Completed"
	}

	if err := repositories.CompletePhase(ctx, db.Pool, projectID, phaseKey, body.Summary); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": err.Error()})
		return
	}

	// Return updated phases
	phases, _ := repositories.GetPhasesByProject(ctx, db.Pool, projectID)
	c.JSON(http.StatusOK, gin.H{"success": true, "phases": phases})
}

// ---------------------------------------------------------------------------
// Knowledge Base Documents
// ---------------------------------------------------------------------------

func handleUploadDocument(c *gin.Context) {
	containerID := c.Param("containerId")
	ctx := c.Request.Context()

	projectID, err := repositories.GetProjectIDByContainerID(ctx, db.Pool, containerID)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"success": false, "error": "Project not found"})
		return
	}

	file, header, err := c.Request.FormFile("file")
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": "File required"})
		return
	}
	defer file.Close()

	// Read entire file content
	if header.Size > 10*1024*1024 {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": "File too large (max 10MB)"})
		return
	}
	content, err := io.ReadAll(file)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": "Failed to read file"})
		return
	}

	// Save file to disk
	docDir := fmt.Sprintf("/tmp/process-apps/%s/documents", containerID)
	if err := os.MkdirAll(docDir, 0755); err != nil {
		log.Printf("[documents] failed to create dir %s: %v", docDir, err)
	}
	docID := uuid.New().String()
	storagePath := fmt.Sprintf("%s/%s_%s", docDir, docID[:8], header.Filename)
	if err := os.WriteFile(storagePath, content, 0644); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": "Failed to save file"})
		return
	}

	// Extract text content for AI context — only store valid UTF-8 text
	contentText := ""
	mimeType := header.Header.Get("Content-Type")

	// Check for Excel files
	isExcelFile := strings.HasSuffix(strings.ToLower(header.Filename), ".xlsx") ||
		strings.HasSuffix(strings.ToLower(header.Filename), ".xls")

	isTextFile := strings.HasPrefix(mimeType, "text/") ||
		mimeType == "application/json" ||
		mimeType == "application/xml" ||
		strings.HasSuffix(header.Filename, ".md") ||
		strings.HasSuffix(header.Filename, ".txt") ||
		strings.HasSuffix(header.Filename, ".csv") ||
		strings.HasSuffix(header.Filename, ".json") ||
		strings.HasSuffix(header.Filename, ".xml") ||
		strings.HasSuffix(header.Filename, ".yaml") ||
		strings.HasSuffix(header.Filename, ".yml")

	if isExcelFile {
		// Excel files: store metadata and instruct user to export as CSV for full content
		contentText = fmt.Sprintf("[Excel file: %s (%s, %d bytes) — To use this data with AI, please also upload as CSV export. Excel binary format is not directly parseable on the server.]", header.Filename, mimeType, len(content))
	} else if isTextFile {
		raw := strings.ReplaceAll(string(content), "\x00", "")
		contentText = strings.ToValidUTF8(raw, "")
		// Strip control characters (except newline, tab, carriage return)
		contentText = strings.Map(func(r rune) rune {
			if r < 32 && r != '\n' && r != '\r' && r != '\t' {
				return -1
			}
			return r
		}, contentText)
	} else {
		contentText = fmt.Sprintf("[Binary file: %s (%s, %d bytes)]", header.Filename, mimeType, header.Size)
	}

	if len(contentText) > 50000 {
		contentText = contentText[:50000]
	}

	doc, err := repositories.CreateDocument(ctx, db.Pool, projectID, header.Filename, header.Header.Get("Content-Type"), int(header.Size), contentText, storagePath)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": err.Error()})
		return
	}

	// Strip contentText from response (internal for AI context only)
	doc.ContentText = ""
	doc.StoragePath = ""
	c.JSON(http.StatusCreated, gin.H{"success": true, "document": doc})
}

func handleListDocuments(c *gin.Context) {
	containerID := c.Param("containerId")
	ctx := c.Request.Context()

	projectID, err := repositories.GetProjectIDByContainerID(ctx, db.Pool, containerID)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"success": false, "error": "Project not found"})
		return
	}

	docs, err := repositories.GetDocumentsByProject(ctx, db.Pool, projectID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": err.Error()})
		return
	}
	if docs == nil {
		docs = []models.ProjectDocument{}
	}

	// Strip internal fields from response
	for i := range docs {
		docs[i].ContentText = ""
		docs[i].StoragePath = ""
	}

	c.JSON(http.StatusOK, gin.H{"success": true, "documents": docs})
}

func handleDownloadDocument(c *gin.Context) {
	docID := c.Param("docId")
	ctx := c.Request.Context()

	doc, err := repositories.GetDocumentByID(ctx, db.Pool, docID)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"success": false, "error": "Document not found"})
		return
	}

	// Serve from disk if storage path exists
	if doc.StoragePath != "" {
		if _, err := os.Stat(doc.StoragePath); err == nil {
			c.Header("Content-Disposition", fmt.Sprintf("attachment; filename=\"%s\"", doc.Name))
			c.File(doc.StoragePath)
			return
		}
	}

	// Fallback: serve text content from DB
	c.Header("Content-Disposition", fmt.Sprintf("attachment; filename=\"%s\"", doc.Name))
	c.Header("Content-Type", doc.MimeType)
	c.String(http.StatusOK, doc.ContentText)
}

func handleDeleteDocument(c *gin.Context) {
	docID := c.Param("docId")
	ctx := c.Request.Context()

	if err := repositories.DeleteDocument(ctx, db.Pool, docID); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"success": true})
}

// ---------------------------------------------------------------------------
// GET /:containerId/spec — get project spec (IR)
// ---------------------------------------------------------------------------

func handleGetSpec(c *gin.Context) {
	containerID := c.Param("containerId")
	userID := c.GetString("userId")
	ctx := c.Request.Context()

	spec, err := repositories.GetSpecByContainerID(ctx, db.Pool, containerID, userID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": gin.H{"code": "SPEC_FETCH_FAILED", "message": err.Error()}})
		return
	}
	if spec == nil {
		c.JSON(http.StatusOK, gin.H{"spec": nil, "version": 0})
		return
	}
	c.JSON(http.StatusOK, gin.H{"spec": json.RawMessage(spec.Spec), "version": spec.Version, "updatedAt": spec.UpdatedAt})
}

// ---------------------------------------------------------------------------
// PUT /:containerId/spec — create or update project spec (IR)
// ---------------------------------------------------------------------------

func handleUpsertSpec(c *gin.Context) {
	containerID := c.Param("containerId")
	userID := c.GetString("userId")
	ctx := c.Request.Context()

	var body struct {
		Spec json.RawMessage `json:"spec" binding:"required"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": gin.H{"code": "INVALID_BODY", "message": err.Error()}})
		return
	}

	// Validate spec is valid JSON
	if !json.Valid(body.Spec) {
		c.JSON(http.StatusBadRequest, gin.H{"error": gin.H{"code": "INVALID_JSON", "message": "spec must be valid JSON"}})
		return
	}

	// Resolve project by container_id + user_id
	project, err := repositories.GetProject(ctx, db.Pool, containerID, userID)
	if err != nil || project == nil {
		c.JSON(http.StatusNotFound, gin.H{"error": gin.H{"code": "PROJECT_NOT_FOUND", "message": "project not found"}})
		return
	}

	spec, err := repositories.UpsertSpec(ctx, db.Pool, project.ID, body.Spec)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": gin.H{"code": "SPEC_SAVE_FAILED", "message": err.Error()}})
		return
	}

	c.JSON(http.StatusOK, gin.H{"spec": json.RawMessage(spec.Spec), "version": spec.Version, "updatedAt": spec.UpdatedAt})
}

// ---------------------------------------------------------------------------
// GET /:containerId/spec/history — list spec version history
// ---------------------------------------------------------------------------

func handleGetSpecHistory(c *gin.Context) {
	containerID := c.Param("containerId")
	userID := c.GetString("userId")
	ctx := c.Request.Context()

	project, err := repositories.GetProject(ctx, db.Pool, containerID, userID)
	if err != nil || project == nil {
		c.JSON(http.StatusNotFound, gin.H{"error": gin.H{"code": "PROJECT_NOT_FOUND", "message": "project not found"}})
		return
	}

	history, err := repositories.GetSpecHistory(ctx, db.Pool, project.ID, 20)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": gin.H{"code": "HISTORY_FETCH_FAILED", "message": err.Error()}})
		return
	}

	c.JSON(http.StatusOK, gin.H{"history": history})
}

// ---------------------------------------------------------------------------
// POST /:containerId/spec/rollback/:version — restore a previous spec version
// ---------------------------------------------------------------------------

func handleRollbackSpec(c *gin.Context) {
	containerID := c.Param("containerId")
	userID := c.GetString("userId")
	versionStr := c.Param("version")
	ctx := c.Request.Context()

	var version int
	if _, err := fmt.Sscanf(versionStr, "%d", &version); err != nil || version < 1 {
		c.JSON(http.StatusBadRequest, gin.H{"error": gin.H{"code": "INVALID_VERSION", "message": "version must be a positive integer"}})
		return
	}

	project, err := repositories.GetProject(ctx, db.Pool, containerID, userID)
	if err != nil || project == nil {
		c.JSON(http.StatusNotFound, gin.H{"error": gin.H{"code": "PROJECT_NOT_FOUND", "message": "project not found"}})
		return
	}

	spec, err := repositories.RollbackSpec(ctx, db.Pool, project.ID, version)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": gin.H{"code": "ROLLBACK_FAILED", "message": err.Error()}})
		return
	}
	if spec == nil {
		c.JSON(http.StatusNotFound, gin.H{"error": gin.H{"code": "VERSION_NOT_FOUND", "message": "no history entry found for that version"}})
		return
	}

	c.JSON(http.StatusOK, gin.H{"spec": json.RawMessage(spec.Spec), "version": spec.Version, "updatedAt": spec.UpdatedAt})
}
