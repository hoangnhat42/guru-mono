package main

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"regexp"
	"strings"
	"syscall"
	"time"

	"guru-backend/internal/config"
	"guru-backend/internal/db"
	"guru-backend/internal/middleware"
	"guru-backend/internal/routes"
	"guru-backend/internal/services"

	"github.com/gin-gonic/gin"
)

// previewPathRe matches preview proxy paths: /containers/{id}/preview/...
var previewPathRe = regexp.MustCompile(`^/containers/([^/]+)/preview(/.*)?$`)

func main() {
	// 1. Load configuration.
	cfg := config.Get()
	log.Printf("[startup] loaded configuration (port=%s)", cfg.Port)

	// 2. Initialize database pool.
	if err := db.Init(cfg.DatabaseURL); err != nil {
		log.Fatalf("[startup] failed to initialize database: %v", err)
	}
	defer db.Close()

	// 3. Run migrations.
	ctx := context.Background()
	if err := db.RunMigrations(ctx, db.Pool); err != nil {
		log.Fatalf("[startup] failed to run migrations: %v", err)
	}

	// 4. Seed default user.
	if err := db.SeedDefaultUser(ctx, db.Pool); err != nil {
		log.Printf("[startup] warning: failed to seed default user: %v", err)
	}

	// 5. Recover processes from Docker.
	pm := services.PM()
	pm.RecoverProcesses()

	// 6. Create LLM service.
	llmSvc := services.NewLLMService()
	defer llmSvc.Stop()
	routes.SetLLMService(llmSvc)

	// 7. Create Gin engine.
	if !cfg.IsDebug {
		gin.SetMode(gin.ReleaseMode)
	}

	engine := gin.New()
	engine.Use(gin.Recovery())
	engine.Use(middleware.CORS())

	// Body limit: 10MB — handled by http.Server MaxHeaderBytes for headers;
	// for body, we rely on Gin's default behavior + client Content-Length.
	// Gin does not have a built-in body limit, so we set it on the http.Server.

	// 8. Preview proxy middleware — must run BEFORE route groups.
	engine.Use(previewProxyMiddleware(pm, cfg))

	// 9. Route groups.
	routes.RegisterAuthRoutes(engine.Group("/auth"))
	routes.RegisterContainerRoutes(engine.Group("/containers"))
	routes.RegisterChatRoutes(engine.Group("/chat"))
	routes.RegisterHealthRoutes(engine.Group("/health"))

	// 10. Start idle cleanup goroutine.
	pm.StartIdleCleanup()

	// 11. Create http.Server.
	srv := &http.Server{
		Addr:           ":" + cfg.Port,
		Handler:        engine,
		ReadTimeout:    0, // SSE streams need no read timeout
		WriteTimeout:   0, // SSE streams need no write timeout
		MaxHeaderBytes: 10 << 20, // 10MB
	}

	// 12. WebSocket upgrade handler — attach to the underlying listener.
	//     We wrap the server handler to intercept upgrade requests.
	originalHandler := srv.Handler
	srv.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if isWebSocketUpgrade(r) {
			handleWebSocketProxy(w, r, pm, cfg)
			return
		}
		originalHandler.ServeHTTP(w, r)
	})

	// 13. Start listening.
	go func() {
		log.Printf("Guru API running on port %s", cfg.Port)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("[startup] server error: %v", err)
		}
	}()

	// 14. Graceful shutdown on SIGTERM/SIGINT.
	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGTERM, syscall.SIGINT)
	sig := <-quit
	log.Printf("[shutdown] Received %s, shutting down gracefully...", sig)

	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer shutdownCancel()

	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Printf("[shutdown] server shutdown error: %v", err)
	}

	pm.Shutdown()
	llmSvc.Stop()
	db.Close()

	log.Println("[shutdown] Cleanup complete. Exiting.")
}

// ---------------------------------------------------------------------------
// Preview proxy middleware
// ---------------------------------------------------------------------------

// previewProxyMiddleware intercepts requests matching /containers/{id}/preview/**
// and proxies them to the appropriate container.
func previewProxyMiddleware(pm *services.ProcessManager, cfg *config.Config) gin.HandlerFunc {
	return func(c *gin.Context) {
		match := previewPathRe.FindStringSubmatch(c.Request.URL.Path)
		if match == nil {
			c.Next()
			return
		}

		containerID := match[1]
		subPath := match[2]
		if subPath == "" {
			subPath = "/"
		}

		hostGW := cfg.InternalAppHost

		// API proxy: route /containers/{id}/preview/api/* to the backend container.
		if strings.HasPrefix(subPath, "/api") {
			backendInfo := pm.GetBackendProcessInfo(containerID)
			status, _ := backendInfo["status"].(string)
			port, _ := backendInfo["port"].(int)

			if status != "running" || port == 0 {
				c.JSON(http.StatusServiceUnavailable, gin.H{
					"error":       "Backend is starting, please retry in a few seconds",
					"containerId": containerID,
				})
				c.Abort()
				return
			}

			proxyToBackend(c, hostGW, port, subPath)
			c.Abort()
			return
		}

		// Static/HTML proxy: route to Vite dev server.
		info, err := pm.EnsureProcessRunning(containerID)
		if err != nil || info == nil || info.Status != "running" {
			c.JSON(http.StatusBadGateway, gin.H{
				"error":       "Process not running",
				"containerId": containerID,
			})
			c.Abort()
			return
		}

		proxyToVite(c, hostGW, info.Port, containerID)
		c.Abort()
	}
}

// proxyToBackend forwards the request to the backend container.
func proxyToBackend(c *gin.Context, host string, port int, subPath string) {
	targetURL := fmt.Sprintf("http://%s:%d%s", host, port, subPath)
	if qs := c.Request.URL.RawQuery; qs != "" {
		targetURL += "?" + qs
	}

	proxyReq, err := http.NewRequestWithContext(c.Request.Context(), c.Request.Method, targetURL, c.Request.Body)
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": "Failed to create proxy request"})
		return
	}

	// Copy headers, overriding Host.
	for k, v := range c.Request.Header {
		proxyReq.Header[k] = v
	}
	proxyReq.Header.Set("Host", fmt.Sprintf("%s:%d", host, port))
	proxyReq.Header.Del("Accept-Encoding")

	client := &http.Client{Timeout: 30 * time.Second}
	resp, err := client.Do(proxyReq)
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": "Backend unreachable"})
		return
	}
	defer resp.Body.Close()

	// Copy response headers.
	for k, v := range resp.Header {
		for _, vv := range v {
			c.Writer.Header().Add(k, vv)
		}
	}
	c.Writer.WriteHeader(resp.StatusCode)
	io.Copy(c.Writer, resp.Body)
}

// proxyToVite forwards the request to the Vite dev server, buffering HTML
// responses to rewrite content-length.
func proxyToVite(c *gin.Context, host string, port int, containerID string) {
	// Ensure trailing slash for root requests (Vite v8 requirement).
	requestPath := c.Request.URL.Path
	if !strings.HasSuffix(requestPath, "/") && !strings.Contains(requestPath, ".") {
		// Check if it's the base path without trailing slash.
		basePath := fmt.Sprintf("/containers/%s/preview", containerID)
		if requestPath == basePath {
			requestPath += "/"
		}
	}

	targetURL := fmt.Sprintf("http://%s:%d%s", host, port, requestPath)
	if qs := c.Request.URL.RawQuery; qs != "" {
		targetURL += "?" + qs
	}

	proxyReq, err := http.NewRequestWithContext(c.Request.Context(), c.Request.Method, targetURL, c.Request.Body)
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": "Failed to create proxy request"})
		return
	}

	for k, v := range c.Request.Header {
		proxyReq.Header[k] = v
	}
	proxyReq.Header.Set("Host", fmt.Sprintf("%s:%d", host, port))
	proxyReq.Header.Del("Accept-Encoding")

	client := &http.Client{Timeout: 30 * time.Second}
	resp, err := client.Do(proxyReq)
	if err != nil {
		log.Printf("[preview-proxy] %s:%d - %v", containerID[:min(8, len(containerID))], port, err)
		c.JSON(http.StatusBadGateway, gin.H{
			"error":       "Dev server unreachable",
			"containerId": containerID,
			"port":        port,
		})
		return
	}
	defer resp.Body.Close()

	ct := strings.ToLower(resp.Header.Get("Content-Type"))
	needsRewrite := strings.Contains(ct, "text/html") && !strings.Contains(ct, "text/event-stream")

	if needsRewrite {
		// Buffer HTML responses to rewrite content-length.
		const maxRewriteSize = 5 * 1024 * 1024 // 5MB
		body, err := io.ReadAll(io.LimitReader(resp.Body, maxRewriteSize+1))
		if err != nil {
			c.JSON(http.StatusBadGateway, gin.H{"error": "Failed to read response"})
			return
		}

		// Copy response headers, updating content-length.
		for k, v := range resp.Header {
			lk := strings.ToLower(k)
			if lk == "content-length" || lk == "content-encoding" || lk == "transfer-encoding" {
				continue
			}
			for _, vv := range v {
				c.Writer.Header().Add(k, vv)
			}
		}
		c.Writer.Header().Set("Content-Length", fmt.Sprintf("%d", len(body)))
		c.Writer.WriteHeader(resp.StatusCode)
		c.Writer.Write(body)
	} else {
		// Non-HTML: pipe directly.
		for k, v := range resp.Header {
			for _, vv := range v {
				c.Writer.Header().Add(k, vv)
			}
		}
		c.Writer.WriteHeader(resp.StatusCode)
		io.Copy(c.Writer, resp.Body)
	}
}

// ---------------------------------------------------------------------------
// WebSocket proxy
// ---------------------------------------------------------------------------

// isWebSocketUpgrade checks if the request is an HTTP upgrade request.
func isWebSocketUpgrade(r *http.Request) bool {
	return strings.EqualFold(r.Header.Get("Upgrade"), "websocket")
}

// handleWebSocketProxy hijacks the connection and performs a TCP-level proxy
// to the Vite dev server for HMR WebSocket connections.
func handleWebSocketProxy(w http.ResponseWriter, r *http.Request, pm *services.ProcessManager, cfg *config.Config) {
	match := previewPathRe.FindStringSubmatch(r.URL.Path)
	if match == nil {
		http.Error(w, "Not found", http.StatusNotFound)
		return
	}

	containerID := match[1]
	hostGW := cfg.InternalAppHost

	info, err := pm.EnsureProcessRunning(containerID)
	if err != nil || info == nil || info.Status != "running" {
		http.Error(w, "Process not running", http.StatusBadGateway)
		return
	}

	// Hijack the connection.
	hj, ok := w.(http.Hijacker)
	if !ok {
		http.Error(w, "WebSocket proxy not supported", http.StatusInternalServerError)
		return
	}

	clientConn, _, err := hj.Hijack()
	if err != nil {
		http.Error(w, "Failed to hijack connection", http.StatusInternalServerError)
		return
	}
	defer clientConn.Close()

	// Connect to the upstream Vite dev server with retries (Vite may still be starting).
	upstreamAddr := fmt.Sprintf("%s:%d", hostGW, info.Port)
	var upstream net.Conn
	for attempt := 0; attempt < 5; attempt++ {
		upstream, err = net.DialTimeout("tcp", upstreamAddr, 3*time.Second)
		if err == nil {
			break
		}
		if attempt < 4 {
			time.Sleep(time.Duration(500*(attempt+1)) * time.Millisecond)
		}
	}
	if err != nil {
		log.Printf("[ws-proxy] dial %s after retries: %v", upstreamAddr, err)
		clientConn.Close()
		return
	}
	defer upstream.Close()

	// Keep the original request URI — Vite 8 requires the WS path to match
	// the configured base path (/containers/{id}/preview/).
	upstreamURI := r.URL.RequestURI()

	// Forward the raw HTTP upgrade request to Vite with corrected Host header.
	var reqBuf bytes.Buffer
	fmt.Fprintf(&reqBuf, "%s %s HTTP/1.1\r\n", r.Method, upstreamURI)
	// Host header must be set explicitly — Go stores it in r.Host, not r.Header.
	fmt.Fprintf(&reqBuf, "Host: %s:%d\r\n", hostGW, info.Port)
	for k, vals := range r.Header {
		lk := strings.ToLower(k)
		if lk == "host" {
			continue // Already written above
		}
		for _, v := range vals {
			fmt.Fprintf(&reqBuf, "%s: %s\r\n", k, v)
		}
	}
	reqBuf.WriteString("\r\n")
	upstream.Write(reqBuf.Bytes())

	// Read the initial upgrade response from Vite and forward it to the client.
	upstream.SetReadDeadline(time.Now().Add(5 * time.Second))
	respBuf := make([]byte, 4096)
	respN, respErr := upstream.Read(respBuf)
	if respErr != nil {
		log.Printf("[ws-proxy] upstream response: %v", respErr)
		return
	}
	upstream.SetReadDeadline(time.Time{})
	clientConn.Write(respBuf[:respN])

	// Bidirectional pipe.
	done := make(chan struct{}, 2)
	go func() {
		io.Copy(upstream, clientConn)
		done <- struct{}{}
	}()
	go func() {
		io.Copy(clientConn, upstream)
		done <- struct{}{}
	}()
	<-done
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}
