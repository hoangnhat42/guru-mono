package services

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"guru-backend/internal/config"
	"guru-backend/internal/db"
	"guru-backend/internal/models"
	"guru-backend/internal/repositories"

	"github.com/google/uuid"
)

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const (
	MaxContextChars      = 30000
	MaxSessions          = 15
	MaxSessionMessages   = 30
	MaxSingleFileChars   = 6000
	LLMTimeout           = 600 * time.Second
	ContextCacheTTL      = 30 * time.Second
	maxContextCacheItems = 10
	cleanupInterval      = 5 * time.Minute
	staleSessionAge      = 1 * time.Hour
)

// PRIORITY_FILES lists paths that should be loaded first when building context.
var PRIORITY_FILES = []string{
	"src/App.tsx",
	"src/App.jsx",
	"src/main.tsx",
	"src/main.jsx",
	"src/index.tsx",
	"src/index.jsx",
	"package.json",
	"tsconfig.json",
	"vite.config.ts",
	"vite.config.js",
	"tailwind.config.ts",
	"tailwind.config.js",
	"next.config.ts",
	"next.config.js",
	"next.config.mjs",
	"backend/main.go",
	"backend/go.mod",
}

// FORBIDDEN_PATTERNS lists path substrings that should never be included in context.
var FORBIDDEN_PATTERNS = []string{
	"node_modules",
	".next",
	".git/",
	"dist/",
	"build/",
	".cache",
	".turbo",
	"coverage/",
	".env",
	"package-lock.json",
	"bun.lockb",
	"bun.lock",
	"pnpm-lock",
	"yarn.lock",
	"go.sum",
	"tmp/main",  // Air compiled binary
	".ico",
	".svg",
	".png",
	".jpg",
	".jpeg",
	".gif",
	".woff",
	".woff2",
	".ttf",
	".eot",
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

// LLMMessage is an in-memory chat message used within chat sessions.
type LLMMessage struct {
	ID          string       `json:"id"`
	Role        string       `json:"role"`
	Content     string       `json:"content"`
	Timestamp   string       `json:"timestamp"`
	Attachments []Attachment `json:"attachments,omitempty"`
}

// LLMChatSession holds the in-memory state for a single chat session.
type LLMChatSession struct {
	ID          string       `json:"id"`
	ContainerID string       `json:"containerId"`
	Messages    []LLMMessage `json:"messages"`
	CreatedAt   string       `json:"createdAt"`
	UpdatedAt   string       `json:"updatedAt"`
}

// StreamEvent is sent through the streaming channel to the caller.
type StreamEvent struct {
	Type string      `json:"type"` // "user", "assistant", "done", "error"
	Data interface{} `json:"data"`
}

// contextCacheEntry stores a cached system prompt with a TTL.
type contextCacheEntry struct {
	prompt    string
	timestamp time.Time
}

// openRouterMessage is the message format for the OpenRouter API.
type openRouterMessage struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

// openRouterRequest is the request body for the OpenRouter chat completions API.
type openRouterRequest struct {
	Model       string              `json:"model"`
	Messages    []openRouterMessage `json:"messages"`
	Stream      bool                `json:"stream"`
	Temperature float64             `json:"temperature"`
}

// openRouterStreamChunk represents a single SSE chunk from the OpenRouter API.
type openRouterStreamChunk struct {
	Choices []struct {
		Delta struct {
			Content string `json:"content"`
		} `json:"delta"`
		FinishReason *string `json:"finish_reason"`
	} `json:"choices"`
}

// ---------------------------------------------------------------------------
// LLMService
// ---------------------------------------------------------------------------

// LLMService manages chat sessions, context building, and LLM streaming.
type LLMService struct {
	mu            sync.RWMutex
	sessions      map[string]*LLMChatSession // containerID → session
	contextCache  map[string]*contextCacheEntry
	contextLoader *ContextLoader
	httpClient    *http.Client
	stopCleanup   chan struct{}
}

// NewLLMService creates a new LLMService, starts the background cleanup
// goroutine, and initializes the context loader.
func NewLLMService() *LLMService {
	svc := &LLMService{
		sessions:      make(map[string]*LLMChatSession),
		contextCache:  make(map[string]*contextCacheEntry),
		contextLoader: NewContextLoader(),
		httpClient: &http.Client{
			Timeout: 0, // No timeout on client; we use context deadlines for streaming.
		},
		stopCleanup: make(chan struct{}),
	}

	go svc.cleanupLoop()
	return svc
}

// Stop signals the background cleanup goroutine to exit.
func (s *LLMService) Stop() {
	close(s.stopCleanup)
}

// ---------------------------------------------------------------------------
// Session management
// ---------------------------------------------------------------------------

// GetOrCreateChatSession returns the in-memory session for a container,
// loading from the database on cache miss.
func (s *LLMService) GetOrCreateChatSession(containerID string) *LLMChatSession {
	s.mu.RLock()
	if sess, ok := s.sessions[containerID]; ok {
		s.mu.RUnlock()
		return sess
	}
	s.mu.RUnlock()

	// Try loading from the database.
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	dbSession, err := repositories.GetOrCreateByContainerID(ctx, db.Pool, containerID)
	if err != nil {
		log.Printf("[llm] failed to load session from DB for %s: %v", containerID, err)
	}

	sess := &LLMChatSession{
		ContainerID: containerID,
		CreatedAt:   time.Now().UTC().Format(time.RFC3339),
		UpdatedAt:   time.Now().UTC().Format(time.RFC3339),
	}

	if dbSession != nil {
		sess.ID = dbSession.ID

		// Load recent messages from DB.
		msgs, err := repositories.FindBySessionID(ctx, db.Pool, dbSession.ID, MaxSessionMessages, 0)
		if err != nil {
			log.Printf("[llm] failed to load messages for session %s: %v", dbSession.ID, err)
		} else {
			for _, m := range msgs {
				sess.Messages = append(sess.Messages, LLMMessage{
					ID:        m.ID,
					Role:      m.Role,
					Content:   m.Content,
					Timestamp: m.CreatedAt.UTC().Format(time.RFC3339),
				})
			}
		}
	} else {
		sess.ID = uuid.New().String()
	}

	s.mu.Lock()
	// LRU eviction: if at capacity, remove the oldest session.
	if len(s.sessions) >= MaxSessions {
		s.evictOldestSession()
	}
	s.sessions[containerID] = sess
	s.mu.Unlock()

	return sess
}

// evictOldestSession removes the session with the oldest UpdatedAt timestamp.
// Caller must hold s.mu write lock.
func (s *LLMService) evictOldestSession() {
	var oldestKey string
	var oldestTime time.Time

	for key, sess := range s.sessions {
		t, _ := time.Parse(time.RFC3339, sess.UpdatedAt)
		if oldestKey == "" || t.Before(oldestTime) {
			oldestKey = key
			oldestTime = t
		}
	}

	if oldestKey != "" {
		delete(s.sessions, oldestKey)
		log.Printf("[llm] evicted oldest session: %s", oldestKey)
	}
}

// GetSessionMessages returns paginated messages for a container's session.
func (s *LLMService) GetSessionMessages(containerID string, limit, offset int) ([]LLMMessage, string, int) {
	sess := s.GetOrCreateChatSession(containerID)

	total := len(sess.Messages)
	if offset >= total {
		return nil, sess.ID, total
	}

	end := offset + limit
	if end > total {
		end = total
	}

	return sess.Messages[offset:end], sess.ID, total
}

// ---------------------------------------------------------------------------
// Streaming
// ---------------------------------------------------------------------------

// SendMessageStream sends a user message and streams the LLM response back
// through the returned channel. The channel is closed when streaming completes.
func (s *LLMService) SendMessageStream(containerID, userMessage string, attachments []Attachment) <-chan StreamEvent {
	ch := make(chan StreamEvent, 64)

	go func() {
		defer close(ch)
		s.runStream(ch, containerID, userMessage, attachments)
	}()

	return ch
}

func (s *LLMService) runStream(ch chan<- StreamEvent, containerID, userMessage string, attachments []Attachment) {
	cfg := config.Get()
	startTime := time.Now()

	// 1. Get or create the session.
	sess := s.GetOrCreateChatSession(containerID)
	log.Printf("[llm-timing] session loaded: %dms", time.Since(startTime).Milliseconds())

	// Emit analyzing status
	ch <- StreamEvent{Type: "status", Data: map[string]string{"status": "analyzing", "message": "Analyzing your request..."}}

	// 2. Create and append the user message.
	userMsg := LLMMessage{
		ID:          uuid.New().String(),
		Role:        "user",
		Content:     userMessage,
		Timestamp:   time.Now().UTC().Format(time.RFC3339),
		Attachments: attachments,
	}

	s.mu.Lock()
	sess.Messages = append(sess.Messages, userMsg)
	sess.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
	// Trim to max messages.
	if len(sess.Messages) > MaxSessionMessages {
		sess.Messages = sess.Messages[len(sess.Messages)-MaxSessionMessages:]
	}
	s.mu.Unlock()

	// Send user event.
	ch <- StreamEvent{Type: "user", Data: map[string]interface{}{
		"id":          userMsg.ID,
		"content":     userMsg.Content,
		"attachments": userMsg.Attachments,
	}}

	// 3. Persist user message to DB (fire-and-forget).
	go s.persistMessage(sess.ID, "user", userMessage, attachments)

	// 4. Build context / system prompt.
	t4 := time.Now()
	systemPrompt := s.buildIntelligentSystemPrompt(containerID, userMessage)
	log.Printf("[llm-timing] context built: %dms (prompt size: %d chars)", time.Since(t4).Milliseconds(), len(systemPrompt))

	// 5. Assemble messages for the API call.
	apiMessages := s.buildAPIMessages(systemPrompt, sess)

	// 6. Call OpenRouter API with streaming.
	t6 := time.Now()
	log.Printf("[llm-timing] calling OpenRouter (model=%s, messages=%d)...", cfg.OpenRouterModel, len(apiMessages))
	fullResponse, err := s.streamOpenRouter(ch, cfg, apiMessages)
	log.Printf("[llm-timing] OpenRouter complete: %dms (response size: %d chars)", time.Since(t6).Milliseconds(), len(fullResponse))
	if err != nil {
		log.Printf("[llm] streaming error for %s: %v", containerID, err)
		ch <- StreamEvent{Type: "error", Data: map[string]string{"error": err.Error()}}
		return
	}

	// 7. Process tool calls.
	_, toolResults, hasToolCalls := ProcessToolCalls(fullResponse, s.contextLoader)
	if hasToolCalls {
		fullResponse = CleanAssistantResponse(fullResponse)

		// If tool calls produced results, make a follow-up API call.
		if len(toolResults) > 0 {
			var toolContent strings.Builder
			for _, tr := range toolResults {
				toolContent.WriteString(tr.Result)
				toolContent.WriteString("\n")
			}

			// Append assistant + tool result, then re-stream.
			followUpMessages := append(apiMessages,
				openRouterMessage{Role: "assistant", Content: fullResponse},
				openRouterMessage{Role: "user", Content: "Here are the requested examples:\n" + toolContent.String() + "\nPlease continue with your response using these examples."},
			)

			followUpResponse, err := s.streamOpenRouter(ch, cfg, followUpMessages)
			if err != nil {
				log.Printf("[llm] follow-up streaming error for %s: %v", containerID, err)
			} else {
				fullResponse = fullResponse + "\n" + followUpResponse
			}
		}
	}

	// 8. Parse guru tags and execute commands.
	processed := ParseGuruTags(fullResponse)
	if processed.HasCommands {
		// Determine generation status from commands
		for _, cmd := range processed.Commands {
			if cmd.Type == "write" {
				if strings.HasPrefix(cmd.FilePath, "backend/") {
					ch <- StreamEvent{Type: "status", Data: map[string]string{"status": "generating_backend", "message": "Writing backend code..."}}
					break
				} else {
					ch <- StreamEvent{Type: "status", Data: map[string]string{"status": "generating_frontend", "message": "Writing frontend code..."}}
					break
				}
			} else if cmd.Type == "db-push" {
				ch <- StreamEvent{Type: "status", Data: map[string]string{"status": "generating_db", "message": "Setting up database..."}}
				break
			} else if cmd.Type == "exec" {
				ch <- StreamEvent{Type: "status", Data: map[string]string{"status": "building", "message": "Running build commands..."}}
				break
			}
		}

		success, errs, _, execResults := ExecuteGuruCommands(containerID, processed.Commands)
		if !success {
			log.Printf("[llm] some commands failed for %s: %v", containerID, errs)
		}

		// Stream exec output to client
		for _, er := range execResults {
			ch <- StreamEvent{Type: "exec_output", Data: map[string]interface{}{
				"command":  er.Command,
				"scope":    er.Scope,
				"output":   er.Output,
				"exitCode": er.ExitCode,
				"success":  er.Success,
			}}
		}

		// Handle phase plan creation
		if processed.HasPhasePlan {
			go func() {
				pCtx, pCancel := context.WithTimeout(context.Background(), 10*time.Second)
				defer pCancel()
				projectID, err := repositories.GetProjectIDByContainerID(pCtx, db.Pool, containerID)
				if err != nil {
					log.Printf("[llm] could not get project ID for %s: %v", containerID, err)
					return
				}
				var inputs []repositories.PhaseInput
				for i, p := range processed.PhasePlan {
					inputs = append(inputs, repositories.PhaseInput{
						PhaseKey:    p.Key,
						PhaseLabel:  p.Label,
						PhaseOrder:  i + 1,
						AutoAdvance: p.AutoAdvance,
					})
				}
				if err := repositories.CreatePhases(pCtx, db.Pool, projectID, inputs); err != nil {
					log.Printf("[llm] failed to create phases for %s: %v", containerID, err)
					return
				}
				log.Printf("[llm] created %d phases for %s", len(inputs), containerID)
				ch <- StreamEvent{Type: "phase_update", Data: map[string]string{"action": "plan_created"}}
			}()
		}

		// Handle phase transitions
		for _, pt := range processed.PhaseTransitions {
			if pt.Type == "complete" {
				go func(key, summary string) {
					pCtx, pCancel := context.WithTimeout(context.Background(), 10*time.Second)
					defer pCancel()
					projectID, err := repositories.GetProjectIDByContainerID(pCtx, db.Pool, containerID)
					if err != nil {
						return
					}
					// Check if auto_advance - if so, complete immediately
					phase, _ := repositories.GetCurrentPhase(pCtx, db.Pool, projectID)
					if phase != nil && phase.PhaseKey == key && phase.AutoAdvance {
						if err := repositories.CompletePhase(pCtx, db.Pool, projectID, key, summary); err != nil {
							log.Printf("[llm] failed to complete phase %s: %v", key, err)
						} else {
							log.Printf("[llm] auto-completed phase %s for %s", key, containerID)
							ch <- StreamEvent{Type: "phase_update", Data: map[string]string{"action": "phase_completed", "key": key}}
						}
					} else {
						// Not auto_advance - just update summary, user must click Mark as Done
						ch <- StreamEvent{Type: "phase_update", Data: map[string]string{"action": "phase_ready", "key": key, "summary": summary}}
					}
				}(pt.Key, pt.Summary)
			}
		}

		// Invalidate context cache since files changed.
		s.InvalidateContextCache(containerID)

		// 8.1 Error recovery: if backend files were written, verify the build.
		hasBackendFiles := false
		for _, cmd := range processed.Commands {
			if cmd.Type == "write" && strings.HasPrefix(cmd.FilePath, "backend/") {
				hasBackendFiles = true
				break
			}
		}
		if hasBackendFiles {
			ch <- StreamEvent{Type: "status", Data: map[string]string{"status": "building", "message": "Verifying build..."}}
			s.attemptBuildRecovery(ch, cfg, containerID, apiMessages, fullResponse, 0)
		}
	}

	// Use cleaned content for storage.
	cleanedResponse := processed.CleanedContent
	if cleanedResponse == "" {
		cleanedResponse = fullResponse
	}

	// 9. Store assistant message in session.
	assistantMsg := LLMMessage{
		ID:        uuid.New().String(),
		Role:      "assistant",
		Content:   cleanedResponse,
		Timestamp: time.Now().UTC().Format(time.RFC3339),
	}

	s.mu.Lock()
	sess.Messages = append(sess.Messages, assistantMsg)
	sess.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
	if len(sess.Messages) > MaxSessionMessages {
		sess.Messages = sess.Messages[len(sess.Messages)-MaxSessionMessages:]
	}
	s.mu.Unlock()

	// 10. Persist assistant message to DB.
	go s.persistMessage(sess.ID, "assistant", cleanedResponse, nil)

	// 11. Send ready + done events.
	ch <- StreamEvent{Type: "status", Data: map[string]string{"status": "ready", "message": "Application is ready!"}}
	ch <- StreamEvent{Type: "done", Data: map[string]interface{}{
		"id":          assistantMsg.ID,
		"hasCommands": processed.HasCommands,
		"commands":    len(processed.Commands),
	}}
}

// ---------------------------------------------------------------------------
// Build error recovery
// ---------------------------------------------------------------------------

const maxBuildRetries = 2

// attemptBuildRecovery checks if the Go backend compiles successfully after
// code generation. If the build fails, it sends the error output back to the
// LLM for auto-fix. This runs synchronously within the stream goroutine.
func (s *LLMService) attemptBuildRecovery(ch chan<- StreamEvent, cfg *config.Config, containerID string, apiMessages []openRouterMessage, lastResponse string, attempt int) {
	if attempt >= maxBuildRetries {
		log.Printf("[llm-recovery] max retries (%d) reached for %s, giving up", maxBuildRetries, containerID)
		return
	}

	// Wait briefly for the backend container to be ready.
	time.Sleep(3 * time.Second)

	shortID := containerID
	if len(shortID) > 8 {
		shortID = shortID[:8]
	}
	backendContainer := fmt.Sprintf("guru-be-%s", shortID)

	// Check if backend container is running.
	running, err := DockerIsRunning(backendContainer)
	if err != nil || !running {
		log.Printf("[llm-recovery] backend container %s not running, skipping build check", backendContainer)
		return
	}

	// Try to build.
	output, exitCode, err := DockerExec(backendContainer, "cd /workspaces/backend && go build ./...", "")
	if err != nil {
		log.Printf("[llm-recovery] could not run build check in %s: %v", backendContainer, err)
		return
	}

	if exitCode == 0 {
		log.Printf("[llm-recovery] build succeeded for %s on attempt %d", containerID, attempt)
		return
	}

	// Build failed — send error to AI for auto-fix.
	log.Printf("[llm-recovery] build failed for %s (attempt %d), sending error to AI for fix", containerID, attempt+1)

	ch <- StreamEvent{Type: "status", Data: map[string]string{
		"status":  "fixing_errors",
		"message": fmt.Sprintf("Build failed, auto-fixing (attempt %d/%d)...", attempt+1, maxBuildRetries),
	}}

	// Construct the error recovery prompt.
	errorPrompt := fmt.Sprintf(
		"The Go backend build failed with the following error:\n\n```\n%s\n```\n\nPlease fix the code. Only rewrite the file(s) that contain errors. Use <guru-write> tags to write the corrected file(s).",
		output,
	)

	// Build follow-up messages with the error context.
	recoveryMessages := append(apiMessages,
		openRouterMessage{Role: "assistant", Content: lastResponse},
		openRouterMessage{Role: "user", Content: errorPrompt},
	)

	// Stream the fix response.
	fixResponse, streamErr := s.streamOpenRouter(ch, cfg, recoveryMessages)
	if streamErr != nil {
		log.Printf("[llm-recovery] fix stream failed for %s: %v", containerID, streamErr)
		return
	}

	// Process guru tags from the fix response.
	fixProcessed := ParseGuruTags(fixResponse)
	if fixProcessed.HasCommands {
		success, fixErrs, _, _ := ExecuteGuruCommands(containerID, fixProcessed.Commands)
		if !success {
			log.Printf("[llm-recovery] fix commands failed for %s: %v", containerID, fixErrs)
		}
		s.InvalidateContextCache(containerID)
	}

	// Recursively attempt again.
	s.attemptBuildRecovery(ch, cfg, containerID, apiMessages, fixResponse, attempt+1)
}

// ---------------------------------------------------------------------------
// OpenRouter streaming
// ---------------------------------------------------------------------------

func (s *LLMService) streamOpenRouter(ch chan<- StreamEvent, cfg *config.Config, messages []openRouterMessage) (string, error) {
	reqBody := openRouterRequest{
		Model:       cfg.OpenRouterModel,
		Messages:    messages,
		Stream:      true,
		Temperature: cfg.AITemperature,
	}

	bodyBytes, err := json.Marshal(reqBody)
	if err != nil {
		return "", fmt.Errorf("failed to marshal request: %w", err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), LLMTimeout)
	defer cancel()

	url := strings.TrimRight(cfg.OpenRouterBaseURL, "/") + "/chat/completions"
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(bodyBytes))
	if err != nil {
		return "", fmt.Errorf("failed to create request: %w", err)
	}

	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+cfg.OpenRouterAPIKey)
	req.Header.Set("Accept", "text/event-stream")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return "", fmt.Errorf("request failed: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(resp.Body)
		return "", fmt.Errorf("OpenRouter API error (status %d): %s", resp.StatusCode, string(body))
	}

	// Read SSE stream.
	var fullResponse strings.Builder
	scanner := bufio.NewScanner(resp.Body)
	// Increase scanner buffer for potentially large chunks.
	scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)

	firstChunk := true
	streamStart := time.Now()

	for scanner.Scan() {
		line := scanner.Text()

		// Skip empty lines and keepalive comments.
		if line == "" || strings.HasPrefix(line, ":") {
			continue
		}

		// Parse "data: ..." lines.
		if !strings.HasPrefix(line, "data: ") {
			continue
		}

		data := strings.TrimPrefix(line, "data: ")
		data = strings.TrimSpace(data)

		// Check for stream end.
		if data == "[DONE]" {
			break
		}

		var chunk openRouterStreamChunk
		if err := json.Unmarshal([]byte(data), &chunk); err != nil {
			log.Printf("[llm] warning: failed to parse SSE chunk: %v", err)
			continue
		}

		for _, choice := range chunk.Choices {
			content := choice.Delta.Content
			if content != "" {
				if firstChunk {
					log.Printf("[llm-timing] TTFB (time to first token): %dms", time.Since(streamStart).Milliseconds())
					firstChunk = false
					ch <- StreamEvent{Type: "status", Data: map[string]string{"status": "planning", "message": "AI is planning..."}}
				}
				fullResponse.WriteString(content)
				ch <- StreamEvent{
					Type: "assistant",
					Data: map[string]string{"content": content},
				}
			}
		}
	}

	if err := scanner.Err(); err != nil {
		return fullResponse.String(), fmt.Errorf("stream read error: %w", err)
	}

	return fullResponse.String(), nil
}

// ---------------------------------------------------------------------------
// Context building
// ---------------------------------------------------------------------------

func (s *LLMService) buildIntelligentSystemPrompt(containerID, userMessage string) string {
	// Check context cache.
	s.mu.RLock()
	if entry, ok := s.contextCache[containerID]; ok {
		if time.Since(entry.timestamp) < ContextCacheTTL {
			s.mu.RUnlock()
			return entry.prompt
		}
	}
	s.mu.RUnlock()

	// Build the prompt from scratch.
	var prompt strings.Builder

	// Core instructions.
	coreInstructions := s.contextLoader.LoadCoreInstructions()
	prompt.WriteString(coreInstructions)

	// Keyword-matched examples and context.
	examples, ctxFiles := s.contextLoader.AnalyzeUserRequest(userMessage)
	if len(examples) > 0 {
		prompt.WriteString(s.contextLoader.LoadExamples(examples))
	}
	if len(ctxFiles) > 0 {
		prompt.WriteString(s.contextLoader.LoadContext(ctxFiles))
	}

	// File tree.
	fileTree := s.buildFileTreeString(containerID)
	if fileTree != "" {
		prompt.WriteString("\n--- PROJECT FILE TREE ---\n")
		prompt.WriteString(fileTree)
		prompt.WriteString("\n")
	}

	// Smart file contents.
	fileContents := s.buildSmartContext(containerID)
	if fileContents != "" {
		prompt.WriteString("\n--- PROJECT FILE CONTENTS ---\n")
		prompt.WriteString(fileContents)
		prompt.WriteString("\n")
	}

	// Backend status.
	backendStatus := s.getBackendStatus(containerID)
	if backendStatus != "" {
		prompt.WriteString("\n--- BACKEND STATUS ---\n")
		prompt.WriteString(backendStatus)
		prompt.WriteString("\n")
	}

	// Phase pipeline context
	phaseCtx := s.buildPhaseContext(containerID)
	if phaseCtx != "" {
		prompt.WriteString("\n--- CURRENT PHASE ---\n")
		prompt.WriteString(phaseCtx)
		prompt.WriteString("\n")
	}

	// Knowledge base documents
	kbCtx := s.buildKnowledgeBaseContext(containerID)
	if kbCtx != "" {
		prompt.WriteString("\n--- KNOWLEDGE BASE ---\n")
		prompt.WriteString(kbCtx)
		prompt.WriteString("\n")
	}

	result := prompt.String()

	// Cache the prompt.
	s.mu.Lock()
	if len(s.contextCache) >= maxContextCacheItems {
		// Evict oldest entry.
		var oldestKey string
		var oldestTime time.Time
		for k, v := range s.contextCache {
			if oldestKey == "" || v.timestamp.Before(oldestTime) {
				oldestKey = k
				oldestTime = v.timestamp
			}
		}
		if oldestKey != "" {
			delete(s.contextCache, oldestKey)
		}
	}
	s.contextCache[containerID] = &contextCacheEntry{
		prompt:    result,
		timestamp: time.Now(),
	}
	s.mu.Unlock()

	return result
}

const MaxFileTreeChars = 4000

// buildFileTreeString generates a flat text representation of the project's file tree.
// Capped at MaxFileTreeChars to avoid bloating the system prompt.
func (s *LLMService) buildFileTreeString(containerID string) string {
	tree, err := GetFileTree(containerID)
	if err != nil {
		log.Printf("[llm] failed to get file tree for %s: %v", containerID, err)
		return ""
	}

	var b strings.Builder
	truncated := false
	var walk func(items []*FileItem, indent string)
	walk = func(items []*FileItem, indent string) {
		if truncated {
			return
		}
		for _, item := range items {
			if truncated {
				return
			}
			if isForbidden(item.Path) {
				continue
			}
			if item.Type == "directory" {
				line := indent + item.Name + "/\n"
				if b.Len()+len(line) > MaxFileTreeChars {
					b.WriteString("... (truncated)\n")
					truncated = true
					return
				}
				b.WriteString(line)
				walk(item.Children, indent+"  ")
			} else {
				line := indent + item.Name + "\n"
				if b.Len()+len(line) > MaxFileTreeChars {
					b.WriteString("... (truncated)\n")
					truncated = true
					return
				}
				b.WriteString(line)
			}
		}
	}
	walk(tree, "")
	return b.String()
}

// buildSmartContext reads project files up to MaxContextChars, prioritizing important files.
func (s *LLMService) buildSmartContext(containerID string) string {
	tree, err := GetFileTree(containerID)
	if err != nil {
		return ""
	}

	// Flatten the tree into a list of file paths.
	var allFiles []string
	var flatten func(items []*FileItem)
	flatten = func(items []*FileItem) {
		for _, item := range items {
			if item.Type == "file" && !isForbidden(item.Path) {
				allFiles = append(allFiles, item.Path)
			}
			if item.Type == "directory" {
				flatten(item.Children)
			}
		}
	}
	flatten(tree)

	// Sort files: priority files first, then alphabetically.
	prioritySet := make(map[string]int)
	for i, p := range PRIORITY_FILES {
		prioritySet[p] = i
	}

	sort.SliceStable(allFiles, func(i, j int) bool {
		pi, okI := prioritySet[allFiles[i]]
		pj, okJ := prioritySet[allFiles[j]]
		if okI && okJ {
			return pi < pj
		}
		if okI {
			return true
		}
		if okJ {
			return false
		}
		return allFiles[i] < allFiles[j]
	})

	// Read files up to the context char limit.
	var b strings.Builder
	totalChars := 0

	for _, filePath := range allFiles {
		if totalChars >= MaxContextChars {
			break
		}

		content, err := ReadFile(containerID, filePath)
		if err != nil {
			continue
		}

		// Skip files that are too large.
		if len(content) > MaxSingleFileChars {
			content = content[:MaxSingleFileChars] + "\n... (truncated)"
		}

		entry := fmt.Sprintf("\n### %s\n```\n%s\n```\n", filePath, content)
		if totalChars+len(entry) > MaxContextChars {
			break
		}

		b.WriteString(entry)
		totalChars += len(entry)
	}

	return b.String()
}

// getBackendStatus checks if a backend directory exists and whether it appears active.
func (s *LLMService) getBackendStatus(containerID string) string {
	basePath := ResolveProjectPath(containerID)
	backendDir := filepath.Join(basePath, "backend")

	if _, err := os.Stat(backendDir); os.IsNotExist(err) {
		return "No backend directory found. User can request a Go (Gin) backend."
	}

	// Check for main.go (Go backend).
	mainGo := filepath.Join(backendDir, "main.go")
	if _, err := os.Stat(mainGo); err == nil {
		pm := PM()
		info := pm.GetBackendProcessInfo(containerID)
		status, _ := info["status"].(string)
		return fmt.Sprintf("Go (Gin) backend exists. Status: %s.", status)
	}

	return "Backend directory exists but no main.go found."
}

// isForbidden returns true if the path matches any forbidden pattern.
func isForbidden(path string) bool {
	for _, pattern := range FORBIDDEN_PATTERNS {
		if strings.Contains(path, pattern) {
			return true
		}
	}
	return false
}

// buildAPIMessages assembles the system prompt and session messages into the
// format expected by the OpenRouter API.
func (s *LLMService) buildAPIMessages(systemPrompt string, sess *LLMChatSession) []openRouterMessage {
	messages := []openRouterMessage{
		{Role: "system", Content: systemPrompt},
	}

	s.mu.RLock()
	for _, msg := range sess.Messages {
		if msg.Role == "user" || msg.Role == "assistant" {
			content := msg.Content
			// Append attachment info for user messages.
			if msg.Role == "user" && len(msg.Attachments) > 0 {
				var attachInfo strings.Builder
				attachInfo.WriteString("\n\n[Attachments: ")
				for i, a := range msg.Attachments {
					if i > 0 {
						attachInfo.WriteString(", ")
					}
					attachInfo.WriteString(fmt.Sprintf("%s (%s)", a.Name, a.MimeType))
				}
				attachInfo.WriteString("]")
				content += attachInfo.String()
			}
			messages = append(messages, openRouterMessage{
				Role:    msg.Role,
				Content: content,
			})
		}
	}
	s.mu.RUnlock()

	return messages
}

// ---------------------------------------------------------------------------
// Persistence helpers
// ---------------------------------------------------------------------------

func (s *LLMService) persistMessage(sessionID, role, content string, attachments []Attachment) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	if len(attachments) > 0 {
		// Persist with attachments.
		msg := &struct {
			ChatSessionID string
			Role          string
			Content       string
		}{
			ChatSessionID: sessionID,
			Role:          role,
			Content:       content,
		}

		var dbAttachments []struct {
			Type     string
			Name     string
			MimeType string
			Size     int
		}
		for _, a := range attachments {
			dbAttachments = append(dbAttachments, struct {
				Type     string
				Name     string
				MimeType string
				Size     int
			}{
				Type:     a.Type,
				Name:     a.Name,
				MimeType: a.MimeType,
				Size:     a.Size,
			})
		}

		_ = msg
		_ = dbAttachments
		// Use the repository directly for simplicity.
		_, err := repositories.CreateMessage(ctx, db.Pool, sessionID, role, content, nil, nil, nil)
		if err != nil {
			log.Printf("[llm] failed to persist %s message: %v", role, err)
		}
	} else {
		_, err := repositories.CreateMessage(ctx, db.Pool, sessionID, role, content, nil, nil, nil)
		if err != nil {
			log.Printf("[llm] failed to persist %s message: %v", role, err)
		}
	}

	// Update session activity timestamp.
	if err := repositories.UpdateActivity(ctx, db.Pool, sessionID); err != nil {
		log.Printf("[llm] failed to update session activity: %v", err)
	}
}

// ---------------------------------------------------------------------------
// Cache management
// ---------------------------------------------------------------------------

// InvalidateContextCache removes the cached system prompt for a container,
// forcing a rebuild on the next request.
func (s *LLMService) InvalidateContextCache(containerID string) {
	s.mu.Lock()
	delete(s.contextCache, containerID)
	s.mu.Unlock()
	log.Printf("[llm] invalidated context cache for %s", containerID)
}

// buildPhaseContext returns the current phase status for the system prompt.
func (s *LLMService) buildPhaseContext(containerID string) string {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	projectID, err := repositories.GetProjectIDByContainerID(ctx, db.Pool, containerID)
	if err != nil {
		return ""
	}

	hasPhases, _ := repositories.HasPhases(ctx, db.Pool, projectID)
	if !hasPhases {
		return "No phases defined yet. You MUST start with Business Analysis:\n1. Analyze the user's request\n2. Output a <guru-plan> with appropriate phases\n3. Output your BA analysis\n4. Emit <guru-phase-complete key=\"ba\" summary=\"...\"/>"
	}

	phases, err := repositories.GetPhasesByProject(ctx, db.Pool, projectID)
	if err != nil || len(phases) == 0 {
		return ""
	}

	var current *models.ProjectPhase
	var completed, remaining []string
	for i := range phases {
		switch phases[i].Status {
		case "completed":
			completed = append(completed, phases[i].PhaseKey)
		case "in_progress":
			current = &phases[i]
		case "locked":
			remaining = append(remaining, phases[i].PhaseKey)
		}
	}

	if current == nil {
		return "All phases completed. Respond to user requests normally."
	}

	result := fmt.Sprintf("Active phase: %s — \"%s\" (Phase %d of %d)\n", current.PhaseKey, current.PhaseLabel, current.PhaseOrder, len(phases))
	if len(completed) > 0 {
		result += fmt.Sprintf("Completed: %s\n", strings.Join(completed, ", "))
	}
	if len(remaining) > 0 {
		result += fmt.Sprintf("Remaining: %s\n", strings.Join(remaining, ", "))
	}

	// Phase-specific instructions
	switch current.PhaseKey {
	case "ba":
		result += "\nFOCUS: Analyze requirements. Identify entities, API endpoints, pages. Output a structured plan.\nWhen done, emit <guru-phase-complete key=\"ba\" summary=\"...\"/>"
	case "design_frontend":
		result += "\nFOCUS: Generate ONLY React/TypeScript frontend code. Do NOT write backend/Go code.\nWhen done, emit <guru-phase-complete key=\"design_frontend\" summary=\"...\"/>"
	case "backend":
		result += "\nFOCUS: Generate ONLY Go backend code (backend/main.go). Do NOT rewrite frontend.\nWhen done, emit <guru-phase-complete key=\"backend\" summary=\"...\"/>"
	case "testing":
		result += "\nFOCUS: Verify integration. Check API endpoints match frontend calls. Fix any mismatches.\nWhen done, emit <guru-phase-complete key=\"testing\" summary=\"...\"/>"
	case "deploy":
		result += "\nFOCUS: Ensure app is ready for production. Final checks and optimizations.\nWhen done, emit <guru-phase-complete key=\"deploy\" summary=\"...\"/>"
	default:
		result += fmt.Sprintf("\nFOCUS: Complete the \"%s\" phase. When done, emit <guru-phase-complete key=\"%s\" summary=\"...\"/>\n", current.PhaseLabel, current.PhaseKey)
	}

	if !current.AutoAdvance {
		result += "\nNOTE: This phase requires user approval. After you generate code, wait for user to click 'Mark as Done' before proceeding to next phase."
	}

	return result
}

// buildKnowledgeBaseContext returns KB document text for the system prompt.
func (s *LLMService) buildKnowledgeBaseContext(containerID string) string {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	projectID, err := repositories.GetProjectIDByContainerID(ctx, db.Pool, containerID)
	if err != nil {
		return ""
	}

	return repositories.GetDocumentsText(ctx, db.Pool, projectID)
}

// cleanupLoop runs periodically to remove expired context cache entries and
// stale chat sessions.
func (s *LLMService) cleanupLoop() {
	ticker := time.NewTicker(cleanupInterval)
	defer ticker.Stop()

	for {
		select {
		case <-ticker.C:
			s.runCleanup()
		case <-s.stopCleanup:
			return
		}
	}
}

func (s *LLMService) runCleanup() {
	now := time.Now()

	s.mu.Lock()
	defer s.mu.Unlock()

	// Clean expired context cache entries.
	for key, entry := range s.contextCache {
		if now.Sub(entry.timestamp) > ContextCacheTTL {
			delete(s.contextCache, key)
		}
	}

	// Clean stale sessions (not updated in over an hour).
	for key, sess := range s.sessions {
		updatedAt, err := time.Parse(time.RFC3339, sess.UpdatedAt)
		if err != nil {
			continue
		}
		if now.Sub(updatedAt) > staleSessionAge {
			delete(s.sessions, key)
			log.Printf("[llm] cleaned up stale session for %s", key)
		}
	}
}
