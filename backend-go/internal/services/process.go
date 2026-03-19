package services

import (
	"context"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"guru-backend/internal/config"
	"guru-backend/internal/db"
)

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const (
	BaseDir             = "/tmp/process-apps"
	fePortMin           = 10000
	fePortMax           = 59999
	bePortMin           = 60000
	bePortMax           = 65535
	FrontendTemplateURL = "https://github.com/beguruuu/guru-react-template.git"
	GolangTemplateURL   = "https://github.com/beguruuu/guru-go-template.git"
	MaxConcurrent       = 20
	IdleTimeout         = 3 * time.Hour
	IdleCheckInterval   = 5 * time.Minute
)

// ---------------------------------------------------------------------------
// ProcessInfo
// ---------------------------------------------------------------------------

// ProcessInfo represents the in-memory state of a sandbox container pair.
type ProcessInfo struct {
	ID              string `json:"id"`
	Cwd             string `json:"cwd"`
	FeContainerName string `json:"feContainerName"`
	Port            int    `json:"port"`
	Status          string `json:"status"` // "running", "stopped", "starting", "error"
	Ready           bool   `json:"ready"`
	CreatedAt       string `json:"createdAt"`
	LastAccessedAt  string `json:"lastAccessedAt"`
	BeContainerName string `json:"beContainerName"`
	BackendPort     int    `json:"backendPort"`
	BackendStatus   string `json:"backendStatus"` // "running", "stopped", "starting"
	BackendReady    bool   `json:"backendReady"`
	BackendType     string `json:"backendType"` // always "golang"
}

// ---------------------------------------------------------------------------
// ProcessManager — singleton
// ---------------------------------------------------------------------------

// ProcessManager manages all sandbox Docker containers.
type ProcessManager struct {
	mu        sync.RWMutex
	processes map[string]*ProcessInfo
	stopIdle  chan struct{} // closed to stop idle cleanup goroutine
}

var (
	pmInstance *ProcessManager
	pmOnce     sync.Once
)

// PM returns the singleton ProcessManager.
func PM() *ProcessManager {
	pmOnce.Do(func() {
		pmInstance = &ProcessManager{
			processes: make(map[string]*ProcessInfo),
			stopIdle:  make(chan struct{}),
		}
	})
	return pmInstance
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

func feContainerName(id string) string {
	short := id
	if len(short) > 8 {
		short = short[:8]
	}
	return fmt.Sprintf("guru-fe-%s", short)
}

func beContainerName(id string) string {
	short := id
	if len(short) > 8 {
		short = short[:8]
	}
	return fmt.Sprintf("guru-be-%s", short)
}

func nowISO() string {
	return time.Now().UTC().Format(time.RFC3339)
}

// allocatePort finds a free port within the given range.
// It checks the in-memory process map first (to avoid ports already assigned
// to running sandbox containers on the Docker host), then verifies with
// a Docker port check.
func (pm *ProcessManager) allocatePort(minPort, maxPort int, isFrontend bool) (int, error) {
	// Collect ports already used by known processes.
	usedPorts := make(map[int]bool)
	pm.mu.RLock()
	for _, p := range pm.processes {
		if p.Port != 0 {
			usedPorts[p.Port] = true
		}
		if p.BackendPort != 0 {
			usedPorts[p.BackendPort] = true
		}
	}
	pm.mu.RUnlock()

	// Also query Docker for any guru containers that might not be in our map.
	dockerPorts := getDockerUsedPorts()
	for p := range dockerPorts {
		usedPorts[p] = true
	}

	for port := minPort; port <= maxPort; port++ {
		if usedPorts[port] {
			continue
		}
		return port, nil
	}
	return 0, fmt.Errorf("no available port in range %d-%d", minPort, maxPort)
}

// getDockerUsedPorts queries Docker for host ports used by guru containers.
func getDockerUsedPorts() map[int]bool {
	ports := make(map[int]bool)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	out, err := exec.CommandContext(ctx, "docker", "ps",
		"--format", "{{.Ports}}",
		"--filter", "name=guru-",
	).Output()
	if err != nil {
		return ports
	}

	// Parse lines like: "0.0.0.0:10000->3000/tcp, ..."
	for _, line := range strings.Split(string(out), "\n") {
		for _, part := range strings.Split(line, ",") {
			part = strings.TrimSpace(part)
			if idx := strings.Index(part, "->"); idx > 0 {
				hostPart := part[:idx]
				// hostPart is like "0.0.0.0:10000" or ":::10000"
				if ci := strings.LastIndex(hostPart, ":"); ci >= 0 {
					if p, err := strconv.Atoi(hostPart[ci+1:]); err == nil {
						ports[p] = true
					}
				}
			}
		}
	}
	return ports
}

// waitForReady polls an HTTP endpoint until it responds (any status code) or
// the context deadline expires. Any HTTP response means the server is up.
func waitForReady(ctx context.Context, host string, port int) bool {
	url := fmt.Sprintf("http://%s:%d/", host, port)
	client := &http.Client{Timeout: 2 * time.Second}

	ticker := time.NewTicker(1 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return false
		case <-ticker.C:
			resp, err := client.Get(url)
			if err == nil {
				resp.Body.Close()
				return true // Any HTTP response = server is running
			}
		}
	}
}

// cloneGolangTemplate clones the Go backend template from GitHub into the
// backend directory. If the directory already has a main.go, it skips the clone
// (no-clobber behavior — AI-written code takes precedence).
func cloneGolangTemplate(backendDir string) error {
	// If main.go already exists, skip clone (AI has already written backend code)
	if _, err := os.Stat(filepath.Join(backendDir, "main.go")); err == nil {
		log.Printf("[process] backend/main.go already exists, skipping template clone")
		// Still ensure .air.toml and go.mod exist from template if missing
		return cloneTemplateMissingFiles(backendDir)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()

	log.Printf("[process] cloning Go template from %s into %s", GolangTemplateURL, backendDir)
	cmd := exec.CommandContext(ctx, "git", "clone", GolangTemplateURL, ".")
	cmd.Dir = backendDir
	if out, err := cmd.CombinedOutput(); err != nil {
		return fmt.Errorf("git clone Go template failed: %w, output: %s", err, strings.TrimSpace(string(out)))
	}

	// Remove .git directory — we don't want nested git repos
	os.RemoveAll(filepath.Join(backendDir, ".git"))
	return nil
}

// cloneTemplateMissingFiles clones the template to a temp dir and copies only
// files that don't exist in backendDir (no-clobber merge for .air.toml, go.mod, etc.)
func cloneTemplateMissingFiles(backendDir string) error {
	// Check if essential files exist
	essentialFiles := []string{".air.toml", "go.mod", "go.sum"}
	allExist := true
	for _, f := range essentialFiles {
		if _, err := os.Stat(filepath.Join(backendDir, f)); err != nil {
			allExist = false
			break
		}
	}
	if allExist {
		return nil
	}

	// Clone to temp, copy missing files
	tmpDir, err := os.MkdirTemp("", "guru-go-template-*")
	if err != nil {
		return fmt.Errorf("create temp dir: %w", err)
	}
	defer os.RemoveAll(tmpDir)

	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()

	cmd := exec.CommandContext(ctx, "git", "clone", "--depth=1", GolangTemplateURL, ".")
	cmd.Dir = tmpDir
	if out, err := cmd.CombinedOutput(); err != nil {
		return fmt.Errorf("git clone Go template (temp) failed: %w, output: %s", err, strings.TrimSpace(string(out)))
	}

	entries, err := os.ReadDir(tmpDir)
	if err != nil {
		return err
	}

	for _, entry := range entries {
		if entry.IsDir() || entry.Name() == ".git" {
			continue
		}
		target := filepath.Join(backendDir, entry.Name())
		if _, err := os.Stat(target); err == nil {
			continue // File exists, skip (no-clobber)
		}
		data, err := os.ReadFile(filepath.Join(tmpDir, entry.Name()))
		if err != nil {
			continue
		}
		os.WriteFile(target, data, 0644)
		log.Printf("[process] copied missing template file: %s", entry.Name())
	}

	return nil
}

// ---------------------------------------------------------------------------
// Create / Start / Stop / Delete — Frontend
// ---------------------------------------------------------------------------

// CreateProcess creates a new project directory, clones the frontend template,
// patches the Vite config, installs dependencies, and starts a frontend Docker
// container. Returns the allocated host port.
func (pm *ProcessManager) CreateProcess(id string) (int, error) {
	pm.mu.RLock()
	count := len(pm.processes)
	pm.mu.RUnlock()
	if count >= MaxConcurrent {
		return 0, fmt.Errorf("maximum concurrent processes (%d) reached", MaxConcurrent)
	}

	cfg := config.Get()

	projectDir := filepath.Join(BaseDir, id)
	if err := os.MkdirAll(projectDir, 0755); err != nil {
		return 0, fmt.Errorf("mkdir project dir: %w", err)
	}

	// Git clone frontend template
	log.Printf("[process] cloning frontend template for %s", id)
	ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
	defer cancel()

	cmd := exec.CommandContext(ctx, "git", "clone", FrontendTemplateURL, ".")
	cmd.Dir = projectDir
	if out, err := cmd.CombinedOutput(); err != nil {
		return 0, fmt.Errorf("git clone failed: %w, output: %s", err, strings.TrimSpace(string(out)))
	}

	// Patch vite.config.ts — keep template's path alias and tailwindcss plugin
	viteConfig := fmt.Sprintf(`import path from "path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  base: "/containers/%s/preview/",
  server: {
    port: parseInt(process.env.PORT ?? "3000"),
    strictPort: true,
    host: "0.0.0.0",
    allowedHosts: true,
  },
});
`, id)
	if err := os.WriteFile(filepath.Join(projectDir, "vite.config.ts"), []byte(viteConfig), 0644); err != nil {
		return 0, fmt.Errorf("write vite.config.ts: %w", err)
	}

	// Write .env.local
	envLocal := fmt.Sprintf("VITE_API_BASE=/containers/%s/preview\n", id)
	if err := os.WriteFile(filepath.Join(projectDir, ".env.local"), []byte(envLocal), 0644); err != nil {
		return 0, fmt.Errorf("write .env.local: %w", err)
	}

	// Patch src/App.tsx — ensure BrowserRouter has basename for proxy routing
	appTsxPath := filepath.Join(projectDir, "src", "App.tsx")
	if appTsxBytes, err := os.ReadFile(appTsxPath); err == nil {
		appTsx := string(appTsxBytes)
		if strings.Contains(appTsx, "<BrowserRouter>") {
			appTsx = strings.Replace(appTsx, "<BrowserRouter>", `<BrowserRouter basename={import.meta.env.BASE_URL}>`, 1)
			if err := os.WriteFile(appTsxPath, []byte(appTsx), 0644); err != nil {
				log.Printf("[process] warning: failed to patch App.tsx basename: %v", err)
			}
		}
	}

	// Also handle createBrowserRouter pattern (if template is updated)
	routerTsxPath := filepath.Join(projectDir, "src", "router.tsx")
	if routerBytes, err := os.ReadFile(routerTsxPath); err == nil {
		routerTsx := string(routerBytes)
		if strings.Contains(routerTsx, "createBrowserRouter(") && !strings.Contains(routerTsx, "basename") {
			log.Printf("[process] warning: router.tsx uses createBrowserRouter without basename")
		}
	}

	// Install dependencies
	log.Printf("[process] installing frontend dependencies for %s", id)
	installCtx, installCancel := context.WithTimeout(context.Background(), 120*time.Second)
	defer installCancel()

	installCmd := exec.CommandContext(installCtx, "bun", "install")
	installCmd.Dir = projectDir
	if out, err := installCmd.CombinedOutput(); err != nil {
		return 0, fmt.Errorf("bun install failed: %w, output: %s", err, strings.TrimSpace(string(out)))
	}

	// Allocate a port
	port, err := pm.allocatePort(fePortMin, fePortMax, true)
	if err != nil {
		return 0, fmt.Errorf("allocate FE port: %w", err)
	}

	containerName := feContainerName(id)
	now := nowISO()

	// Run the Docker container
	_, err = DockerRun(DockerRunOptions{
		Name:    containerName,
		Image:   cfg.SandboxImage,
		Detach:  true,
		Restart: "unless-stopped",
		Memory:  "768m",
		CPUs:    "1.0",
		Ports:   []string{fmt.Sprintf("%d:3000", port)},
		Envs: map[string]string{
			"PORT": "3000",
		},
		Mounts: []VolumeMount{
			{Source: cfg.ProcessAppsVolume, Target: "/tmp/process-apps"},
			{Source: cfg.BunCacheVolume, Target: "/root/.bun"},
		},
		Labels: map[string]string{
			"guru.projectId": id,
			"guru.type":      "frontend",
			"guru.port":      strconv.Itoa(port),
			"guru.createdAt": now,
		},
		WorkDir: filepath.Join("/tmp/process-apps", id),
		Cmd:     []string{"bun", "run", "dev"},
	})
	if err != nil {
		return 0, fmt.Errorf("docker run frontend: %w", err)
	}

	info := &ProcessInfo{
		ID:              id,
		Cwd:             projectDir,
		FeContainerName: containerName,
		Port:            port,
		Status:          "starting",
		Ready:           false,
		CreatedAt:       now,
		LastAccessedAt:  now,
		BackendStatus:   "stopped",
		BackendType:     "golang",
	}

	pm.mu.Lock()
	pm.processes[id] = info
	pm.mu.Unlock()

	// Wait for ready in background
	go func() {
		readyCtx, readyCancel := context.WithTimeout(context.Background(), 60*time.Second)
		defer readyCancel()

		if waitForReady(readyCtx, cfg.InternalAppHost, port) {
			pm.mu.Lock()
			if p, ok := pm.processes[id]; ok {
				p.Status = "running"
				p.Ready = true
			}
			pm.mu.Unlock()
			log.Printf("[process] frontend ready for %s on port %d", id, port)
		} else {
			pm.mu.Lock()
			if p, ok := pm.processes[id]; ok {
				p.Status = "error"
			}
			pm.mu.Unlock()
			log.Printf("[process] frontend failed readiness check for %s", id)
		}
	}()

	log.Printf("[process] created process %s on port %d", id, port)
	return port, nil
}

// StartProcess starts an existing stopped frontend container. Returns the host port.
func (pm *ProcessManager) StartProcess(id string) (int, error) {
	cfg := config.Get()

	pm.mu.RLock()
	info, exists := pm.processes[id]
	pm.mu.RUnlock()

	if !exists {
		return 0, fmt.Errorf("process %s not found", id)
	}

	if err := DockerStart(info.FeContainerName); err != nil {
		return 0, fmt.Errorf("start frontend container: %w", err)
	}

	pm.mu.Lock()
	info.Status = "starting"
	info.LastAccessedAt = nowISO()
	pm.mu.Unlock()

	// Wait for ready in background
	go func() {
		readyCtx, readyCancel := context.WithTimeout(context.Background(), 60*time.Second)
		defer readyCancel()

		if waitForReady(readyCtx, cfg.InternalAppHost, info.Port) {
			pm.mu.Lock()
			info.Status = "running"
			info.Ready = true
			pm.mu.Unlock()
		} else {
			pm.mu.Lock()
			info.Status = "error"
			pm.mu.Unlock()
		}
	}()

	return info.Port, nil
}

// StopProcess stops the frontend container for the given project.
func (pm *ProcessManager) StopProcess(id string) error {
	pm.mu.RLock()
	info, exists := pm.processes[id]
	pm.mu.RUnlock()

	if !exists {
		return fmt.Errorf("process %s not found", id)
	}

	if err := DockerStop(info.FeContainerName); err != nil {
		return fmt.Errorf("stop frontend container: %w", err)
	}

	pm.mu.Lock()
	info.Status = "stopped"
	info.Ready = false
	pm.mu.Unlock()

	log.Printf("[process] stopped frontend for %s", id)
	return nil
}

// DeleteProcess stops and removes both frontend and backend containers and
// deletes the project directory from disk.
func (pm *ProcessManager) DeleteProcess(id string) error {
	pm.mu.RLock()
	info, exists := pm.processes[id]
	pm.mu.RUnlock()

	feName := feContainerName(id)
	beName := beContainerName(id)

	if exists {
		feName = info.FeContainerName
		beName = info.BeContainerName
	}

	// Stop and remove frontend container
	if feName != "" {
		_ = DockerStop(feName)
		_ = DockerRemove(feName, true)
	}

	// Stop and remove backend container
	if beName != "" {
		_ = DockerStop(beName)
		_ = DockerRemove(beName, true)
	}

	// Remove project directory
	projectDir := filepath.Join(BaseDir, id)
	if err := os.RemoveAll(projectDir); err != nil {
		log.Printf("[process] warning: failed to remove project dir %s: %v", projectDir, err)
	}

	pm.mu.Lock()
	delete(pm.processes, id)
	pm.mu.Unlock()

	log.Printf("[process] deleted process %s", id)
	return nil
}

// ---------------------------------------------------------------------------
// EnsureProcessRunning
// ---------------------------------------------------------------------------

// EnsureProcessRunning checks that the frontend container is running for the
// given project. If it is not in memory, it attempts to recover from disk and
// Docker labels. If the container exists but is stopped, it restarts it.
func (pm *ProcessManager) EnsureProcessRunning(id string) (*ProcessInfo, error) {
	cfg := config.Get()

	pm.mu.RLock()
	info, exists := pm.processes[id]
	pm.mu.RUnlock()

	// If not in memory, try to recover
	if !exists {
		recovered, err := pm.recoverSingleProcess(id)
		if err != nil {
			return nil, fmt.Errorf("process %s not found and recovery failed: %w", id, err)
		}
		if recovered == nil {
			return nil, fmt.Errorf("process %s not found", id)
		}
		info = recovered
	}

	// Check real container state
	running, err := DockerIsRunning(info.FeContainerName)
	if err != nil {
		// Container might not exist at all
		containerExists, _ := DockerExists(info.FeContainerName)
		if !containerExists {
			// Need to recreate
			pm.mu.Lock()
			delete(pm.processes, id)
			pm.mu.Unlock()
			return nil, fmt.Errorf("frontend container %s does not exist, process must be recreated", info.FeContainerName)
		}
	}

	if !running {
		log.Printf("[process] restarting stopped frontend for %s", id)
		if err := DockerStart(info.FeContainerName); err != nil {
			return nil, fmt.Errorf("restart frontend container: %w", err)
		}

		pm.mu.Lock()
		info.Status = "starting"
		info.LastAccessedAt = nowISO()
		pm.mu.Unlock()

		// Wait for ready
		readyCtx, readyCancel := context.WithTimeout(context.Background(), 60*time.Second)
		defer readyCancel()

		if waitForReady(readyCtx, cfg.InternalAppHost, info.Port) {
			pm.mu.Lock()
			info.Status = "running"
			info.Ready = true
			pm.mu.Unlock()
		} else {
			pm.mu.Lock()
			info.Status = "error"
			pm.mu.Unlock()
		}
	} else {
		pm.mu.Lock()
		info.Status = "running"
		info.Ready = true
		info.LastAccessedAt = nowISO()
		pm.mu.Unlock()
	}

	return info, nil
}

// EnsureFullStackReady makes sure both the frontend and backend containers are
// running and ready for the given project. It starts the backend if not yet
// running, and verifies both are accessible.
func (pm *ProcessManager) EnsureFullStackReady(id string) error {
	// Ensure frontend is running.
	info, err := pm.EnsureProcessRunning(id)
	if err != nil {
		return fmt.Errorf("ensure frontend running: %w", err)
	}

	// Check if backend is already running.
	beInfo := pm.GetBackendProcessInfo(id)
	beStatus, _ := beInfo["status"].(string)

	if beStatus != "running" {
		log.Printf("[process] starting backend for full-stack project %s", id)
		_, err := pm.StartBackendProcess(id)
		if err != nil {
			return fmt.Errorf("start backend: %w", err)
		}
	}

	log.Printf("[process] full-stack ready for %s (FE port=%d)", id, info.Port)
	return nil
}

// recoverSingleProcess attempts to recover a process from Docker labels and disk.
func (pm *ProcessManager) recoverSingleProcess(id string) (*ProcessInfo, error) {
	name := feContainerName(id)

	exists, err := DockerExists(name)
	if err != nil || !exists {
		return nil, nil
	}

	// Inspect the container for labels
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	cmd := exec.CommandContext(ctx, "docker", "inspect",
		"--format", "{{index .Config.Labels \"guru.port\"}}|{{index .Config.Labels \"guru.createdAt\"}}|{{.State.Running}}",
		name,
	)
	out, err := cmd.CombinedOutput()
	if err != nil {
		return nil, fmt.Errorf("inspect container %s: %w", name, err)
	}

	parts := strings.SplitN(strings.TrimSpace(string(out)), "|", 3)
	if len(parts) < 3 {
		return nil, fmt.Errorf("unexpected inspect output for %s", name)
	}

	port, _ := strconv.Atoi(parts[0])
	createdAt := parts[1]
	isRunning := parts[2] == "true"

	status := "stopped"
	if isRunning {
		status = "running"
	}

	info := &ProcessInfo{
		ID:              id,
		Cwd:             filepath.Join(BaseDir, id),
		FeContainerName: name,
		Port:            port,
		Status:          status,
		Ready:           isRunning,
		CreatedAt:       createdAt,
		LastAccessedAt:  nowISO(),
		BackendStatus:   "stopped",
		BackendType:     "golang",
	}

	// Check for backend container
	beName := beContainerName(id)
	beExists, _ := DockerExists(beName)
	if beExists {
		beRunning, _ := DockerIsRunning(beName)

		beCtx, beCancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer beCancel()

		beCmd := exec.CommandContext(beCtx, "docker", "inspect",
			"--format", "{{index .Config.Labels \"guru.port\"}}",
			beName,
		)
		beOut, beErr := beCmd.CombinedOutput()
		if beErr == nil {
			bePort, _ := strconv.Atoi(strings.TrimSpace(string(beOut)))
			info.BeContainerName = beName
			info.BackendPort = bePort
			if beRunning {
				info.BackendStatus = "running"
				info.BackendReady = true
			}
		}
	}

	pm.mu.Lock()
	pm.processes[id] = info
	pm.mu.Unlock()

	log.Printf("[process] recovered process %s from Docker (port=%d, status=%s)", id, port, status)
	return info, nil
}

// ---------------------------------------------------------------------------
// Backend (Golang only)
// ---------------------------------------------------------------------------

// StartBackendProcess sets up and starts a Golang backend container for the
// project. It merges the Go template (no-clobber), writes a .env file,
// provisions the DB schema, and starts the container.
func (pm *ProcessManager) StartBackendProcess(id string) (int, error) {
	cfg := config.Get()

	pm.mu.RLock()
	info, exists := pm.processes[id]
	pm.mu.RUnlock()

	if !exists {
		return 0, fmt.Errorf("process %s not found, create frontend first", id)
	}

	// If backend already running, return its port
	if info.BackendStatus == "running" && info.BackendPort > 0 {
		pm.mu.Lock()
		info.LastAccessedAt = nowISO()
		pm.mu.Unlock()
		return info.BackendPort, nil
	}

	projectDir := filepath.Join(BaseDir, id)
	backendDir := filepath.Join(projectDir, "backend")

	if err := os.MkdirAll(backendDir, 0755); err != nil {
		return 0, fmt.Errorf("mkdir backend dir: %w", err)
	}

	// Clone Go template from GitHub (no-clobber — skips if main.go exists)
	if err := cloneGolangTemplate(backendDir); err != nil {
		return 0, fmt.Errorf("clone Go template: %w", err)
	}

	// Provision DB schema
	ctx := context.Background()
	if err := db.ProvisionProjectSchema(ctx, db.Pool, id); err != nil {
		log.Printf("[process] warning: failed to provision schema for %s: %v", id, err)
	}

	// Write .env for the backend container
	dbURL := db.GetProjectDBURL(id)
	schemaName := db.ToSchemaName(id)
	envContent := fmt.Sprintf("DATABASE_URL=%s\nDATABASE_SCHEMA=%s\nPORT=8080\n", dbURL, schemaName)
	if err := os.WriteFile(filepath.Join(backendDir, ".env"), []byte(envContent), 0644); err != nil {
		return 0, fmt.Errorf("write backend .env: %w", err)
	}

	// Allocate backend port
	bePort, err := pm.allocatePort(bePortMin, bePortMax, false)
	if err != nil {
		return 0, fmt.Errorf("allocate BE port: %w", err)
	}

	containerName := beContainerName(id)
	now := nowISO()

	// Remove stale backend container if it exists
	if staleExists, _ := DockerExists(containerName); staleExists {
		_ = DockerRemove(containerName, true)
	}

	_, err = DockerRun(DockerRunOptions{
		Name:    containerName,
		Image:   cfg.SandboxImage,
		Detach:  true,
		Restart: "unless-stopped",
		Memory:  "512m",
		CPUs:    "1.0",
		Ports:   []string{fmt.Sprintf("%d:8080", bePort)},
		Envs: map[string]string{
			"PORT":            "8080",
			"DATABASE_URL":    dbURL,
			"DATABASE_SCHEMA": schemaName,
		},
		Mounts: []VolumeMount{
			{Source: cfg.ProcessAppsVolume, Target: "/tmp/process-apps"},
			{Source: cfg.BunCacheVolume, Target: "/root/.bun"},
			{Source: cfg.GoModCacheVolume, Target: "/root/go/pkg/mod"},
		},
		Labels: map[string]string{
			"guru.projectId":   id,
			"guru.type":        "backend",
			"guru.port":        strconv.Itoa(bePort),
			"guru.createdAt":   now,
			"guru.backendType": "golang",
		},
		WorkDir:    filepath.Join("/tmp/process-apps", id, "backend"),
		ExtraHosts: []string{"host.docker.internal:host-gateway"},
		Network:    cfg.ComposeNetwork,
		Cmd:        []string{"sh", "-c", "GOFLAGS=-mod=mod go mod tidy; air"},
	})
	if err != nil {
		return 0, fmt.Errorf("docker run backend: %w", err)
	}

	pm.mu.Lock()
	info.BeContainerName = containerName
	info.BackendPort = bePort
	info.BackendStatus = "starting"
	info.BackendReady = false
	info.BackendType = "golang"
	info.LastAccessedAt = nowISO()
	pm.mu.Unlock()

	// Wait for ready in background
	go func() {
		readyCtx, readyCancel := context.WithTimeout(context.Background(), 180*time.Second)
		defer readyCancel()

		if waitForReady(readyCtx, cfg.InternalAppHost, bePort) {
			pm.mu.Lock()
			info.BackendStatus = "running"
			info.BackendReady = true
			pm.mu.Unlock()
			log.Printf("[process] backend ready for %s on port %d", id, bePort)
		} else {
			pm.mu.Lock()
			info.BackendStatus = "error"
			pm.mu.Unlock()
			log.Printf("[process] backend failed readiness check for %s", id)
		}
	}()

	log.Printf("[process] started backend for %s on port %d", id, bePort)
	return bePort, nil
}

// StopBackendProcess stops the backend container for the given project.
func (pm *ProcessManager) StopBackendProcess(id string) error {
	pm.mu.RLock()
	info, exists := pm.processes[id]
	pm.mu.RUnlock()

	if !exists {
		return fmt.Errorf("process %s not found", id)
	}

	if info.BeContainerName == "" {
		return fmt.Errorf("no backend container for process %s", id)
	}

	if err := DockerStop(info.BeContainerName); err != nil {
		return fmt.Errorf("stop backend container: %w", err)
	}

	pm.mu.Lock()
	info.BackendStatus = "stopped"
	info.BackendReady = false
	pm.mu.Unlock()

	log.Printf("[process] stopped backend for %s", id)
	return nil
}

// EnsureBackendRunning checks if the backend container is running and attempts
// auto-recovery if it's not. Similar to EnsureProcessRunning for frontends.
// Returns (port, error). If the backend was never started, returns (0, error).
func (pm *ProcessManager) EnsureBackendRunning(id string) (int, error) {
	cfg := config.Get()

	pm.mu.RLock()
	info, exists := pm.processes[id]
	pm.mu.RUnlock()

	// If not in memory, try to recover from Docker
	if !exists {
		recovered, err := pm.recoverSingleProcess(id)
		if err != nil || recovered == nil {
			return 0, fmt.Errorf("process %s not found", id)
		}
		info = recovered
	}

	// If backend already running and ready, return immediately
	if info.BackendStatus == "running" && info.BackendPort > 0 && info.BackendReady {
		pm.mu.Lock()
		info.LastAccessedAt = nowISO()
		pm.mu.Unlock()
		return info.BackendPort, nil
	}

	// Check if backend container exists
	beName := info.BeContainerName
	if beName == "" {
		beName = beContainerName(id)
	}

	beExists, _ := DockerExists(beName)
	if !beExists {
		// Backend was never started — cannot auto-create, needs explicit start
		return 0, fmt.Errorf("backend container for %s does not exist", id)
	}

	// Check if container is running
	beRunning, _ := DockerIsRunning(beName)
	if !beRunning {
		log.Printf("[process] restarting stopped backend for %s", id)
		if err := DockerStart(beName); err != nil {
			return 0, fmt.Errorf("restart backend container: %w", err)
		}
	}

	// Ensure we have the port
	port := info.BackendPort
	if port == 0 {
		// Try to get port from Docker labels
		inspCtx, inspCancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer inspCancel()
		cmd := exec.CommandContext(inspCtx, "docker", "inspect",
			"--format", `{{index .Config.Labels "guru.port"}}`,
			beName,
		)
		out, err := cmd.CombinedOutput()
		if err == nil {
			port, _ = strconv.Atoi(strings.TrimSpace(string(out)))
		}
		if port == 0 {
			return 0, fmt.Errorf("cannot determine backend port for %s", id)
		}
	}

	pm.mu.Lock()
	info.BeContainerName = beName
	info.BackendPort = port
	info.BackendStatus = "starting"
	info.BackendReady = false
	info.LastAccessedAt = nowISO()
	pm.mu.Unlock()

	// Wait for readiness (blocking, with timeout for proxy requests)
	readyCtx, readyCancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer readyCancel()

	if waitForReady(readyCtx, cfg.InternalAppHost, port) {
		pm.mu.Lock()
		info.BackendStatus = "running"
		info.BackendReady = true
		pm.mu.Unlock()
		log.Printf("[process] backend recovered for %s on port %d", id, port)
		return port, nil
	}

	pm.mu.Lock()
	info.BackendStatus = "error"
	pm.mu.Unlock()
	return 0, fmt.Errorf("backend for %s failed readiness check after restart", id)
}

// ---------------------------------------------------------------------------
// Query helpers
// ---------------------------------------------------------------------------

// GetBackendProcessInfo returns backend status information for the given project.
func (pm *ProcessManager) GetBackendProcessInfo(id string) map[string]interface{} {
	pm.mu.RLock()
	info, exists := pm.processes[id]
	pm.mu.RUnlock()

	if !exists {
		return map[string]interface{}{
			"status":      "stopped",
			"port":        0,
			"ready":       false,
			"backendType": "golang",
		}
	}

	return map[string]interface{}{
		"status":      info.BackendStatus,
		"port":        info.BackendPort,
		"ready":       info.BackendReady,
		"backendType": info.BackendType,
	}
}

// GetProcessInfo returns the ProcessInfo for the given project, or nil.
func (pm *ProcessManager) GetProcessInfo(id string) *ProcessInfo {
	pm.mu.RLock()
	defer pm.mu.RUnlock()

	info, exists := pm.processes[id]
	if !exists {
		return nil
	}
	info.LastAccessedAt = nowISO()
	return info
}

// GetProjectPath returns the filesystem path for a project.
func (pm *ProcessManager) GetProjectPath(id string) string {
	return filepath.Join(BaseDir, id)
}

// ListProjectProcesses returns a slice of all tracked ProcessInfo entries.
func (pm *ProcessManager) ListProjectProcesses() []*ProcessInfo {
	pm.mu.RLock()
	defer pm.mu.RUnlock()

	result := make([]*ProcessInfo, 0, len(pm.processes))
	for _, info := range pm.processes {
		result = append(result, info)
	}
	return result
}

// IsProcessReady returns whether the frontend container is marked as ready.
func (pm *ProcessManager) IsProcessReady(id string) bool {
	pm.mu.RLock()
	defer pm.mu.RUnlock()

	info, exists := pm.processes[id]
	return exists && info.Ready
}

// ProbeProcessReady actively probes the frontend container's health endpoint
// and updates the in-memory state. Returns the current ready state.
func (pm *ProcessManager) ProbeProcessReady(id string) bool {
	cfg := config.Get()

	pm.mu.RLock()
	info, exists := pm.processes[id]
	pm.mu.RUnlock()

	if !exists || info.Port == 0 {
		return false
	}

	url := fmt.Sprintf("http://%s:%d/", cfg.InternalAppHost, info.Port)
	client := &http.Client{Timeout: 2 * time.Second}
	resp, err := client.Get(url)
	if err != nil {
		return false
	}
	resp.Body.Close()

	ready := resp.StatusCode >= 200 && resp.StatusCode < 400

	pm.mu.Lock()
	info.Ready = ready
	if ready {
		info.Status = "running"
	}
	pm.mu.Unlock()

	return ready
}

// ---------------------------------------------------------------------------
// Recovery
// ---------------------------------------------------------------------------

// RecoverProcesses scans Docker for existing guru frontend containers and
// rebuilds in-memory state from their labels.
func (pm *ProcessManager) RecoverProcesses() {
	log.Println("[process] recovering processes from Docker...")

	containers, err := DockerListByLabel("guru.type=frontend")
	if err != nil {
		log.Printf("[process] warning: failed to list containers for recovery: %v", err)
		return
	}

	recovered := 0
	for _, c := range containers {
		projectID := c.Labels["guru.projectId"]
		if projectID == "" {
			continue
		}

		port, _ := strconv.Atoi(c.Labels["guru.port"])
		createdAt := c.Labels["guru.createdAt"]

		status := "stopped"
		if c.Running {
			status = "running"
		}

		info := &ProcessInfo{
			ID:              projectID,
			Cwd:             filepath.Join(BaseDir, projectID),
			FeContainerName: c.Name,
			Port:            port,
			Status:          status,
			Ready:           c.Running,
			CreatedAt:       createdAt,
			LastAccessedAt:  nowISO(),
			BackendStatus:   "stopped",
			BackendType:     "golang",
		}

		// Check for backend container
		beName := beContainerName(projectID)
		beExists, _ := DockerExists(beName)
		if beExists {
			beRunning, _ := DockerIsRunning(beName)

			beCtx, beCancel := context.WithTimeout(context.Background(), 5*time.Second)
			beCmd := exec.CommandContext(beCtx, "docker", "inspect",
				"--format", "{{index .Config.Labels \"guru.port\"}}",
				beName,
			)
			beOut, beErr := beCmd.CombinedOutput()
			beCancel()

			if beErr == nil {
				bePort, _ := strconv.Atoi(strings.TrimSpace(string(beOut)))
				info.BeContainerName = beName
				info.BackendPort = bePort
				if beRunning {
					info.BackendStatus = "running"
					info.BackendReady = true
				}
			}
		}

		pm.mu.Lock()
		pm.processes[projectID] = info
		pm.mu.Unlock()
		recovered++
	}

	log.Printf("[process] recovered %d process(es)", recovered)
}

// ---------------------------------------------------------------------------
// Shutdown & Idle Cleanup
// ---------------------------------------------------------------------------

// Shutdown clears the in-memory process map. Containers continue running
// because they use restart=unless-stopped.
func (pm *ProcessManager) Shutdown() {
	log.Println("[process] shutting down process manager...")

	// Signal idle cleanup goroutine to stop
	select {
	case <-pm.stopIdle:
		// already closed
	default:
		close(pm.stopIdle)
	}

	pm.mu.Lock()
	pm.processes = make(map[string]*ProcessInfo)
	pm.mu.Unlock()

	log.Println("[process] process manager shut down (containers still running)")
}

// StartIdleCleanup launches a background goroutine that periodically checks
// for containers that have been idle longer than IdleTimeout and stops them.
func (pm *ProcessManager) StartIdleCleanup() {
	go func() {
		ticker := time.NewTicker(IdleCheckInterval)
		defer ticker.Stop()

		for {
			select {
			case <-pm.stopIdle:
				log.Println("[process] idle cleanup stopped")
				return
			case <-ticker.C:
				pm.cleanupIdleProcesses()
			}
		}
	}()
	log.Printf("[process] idle cleanup started (interval=%s, timeout=%s)", IdleCheckInterval, IdleTimeout)
}

// cleanupIdleProcesses stops containers that have been idle beyond IdleTimeout.
func (pm *ProcessManager) cleanupIdleProcesses() {
	pm.mu.RLock()
	var toStop []string
	for id, info := range pm.processes {
		if info.Status != "running" && info.BackendStatus != "running" {
			continue
		}
		lastAccessed, err := time.Parse(time.RFC3339, info.LastAccessedAt)
		if err != nil {
			continue
		}
		if time.Since(lastAccessed) > IdleTimeout {
			toStop = append(toStop, id)
		}
	}
	pm.mu.RUnlock()

	for _, id := range toStop {
		log.Printf("[process] stopping idle process: %s", id)
		_ = pm.StopProcess(id)
		_ = pm.StopBackendProcess(id)
	}
}
