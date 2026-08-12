package services

import (
	"context"
	"fmt"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

// ExportProjectCode creates a ZIP archive of the project directory, excluding
// node_modules, .next, and .DS_Store files. Returns the ZIP bytes.
func ExportProjectCode(containerID string) ([]byte, error) {
	basePath := ResolveProjectPath(containerID)

	if _, err := os.Stat(basePath); err != nil {
		return nil, fmt.Errorf("project directory does not exist: %s: %w", basePath, err)
	}

	timestamp := time.Now().UnixMilli()
	zipPath := fmt.Sprintf("/tmp/export-%s-%d.zip", containerID, timestamp)

	// Clean up any previous export file
	os.Remove(zipPath)

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	log.Printf("[export] creating zip for project: %s", containerID)

	cmd := exec.CommandContext(ctx, "zip", "-r", zipPath, ".",
		"-x", "node_modules/*",
		"-x", ".next/*",
		"-x", "*.DS_Store",
	)
	cmd.Dir = basePath
	output, err := cmd.CombinedOutput()
	if err != nil {
		return nil, fmt.Errorf("zip command failed: %w, output: %s", err, strings.TrimSpace(string(output)))
	}

	// Read the zip file
	data, err := os.ReadFile(zipPath)
	if err != nil {
		return nil, fmt.Errorf("failed to read zip file %s: %w", zipPath, err)
	}

	// Clean up the temporary zip file
	if err := os.Remove(zipPath); err != nil {
		log.Printf("[export] warning: failed to remove temp zip file %s: %v", zipPath, err)
	}

	log.Printf("[export] exported %d bytes for project %s", len(data), containerID)
	return data, nil
}

// ExportProductionProject creates a production-ready ZIP archive containing
// the project source code along with Docker, Nginx, and deployment configs.
func ExportProductionProject(containerID string) ([]byte, error) {
	basePath := ResolveProjectPath(containerID)
	if _, err := os.Stat(basePath); err != nil {
		return nil, fmt.Errorf("project directory does not exist: %s: %w", basePath, err)
	}

	timestamp := time.Now().UnixMilli()
	exportDir := fmt.Sprintf("/tmp/export-prod-%s-%d", containerID, timestamp)
	zipPath := exportDir + ".zip"

	// Clean up previous exports
	os.RemoveAll(exportDir)
	os.Remove(zipPath)

	// Create export directory structure
	dirs := []string{
		exportDir,
		filepath.Join(exportDir, "frontend"),
		filepath.Join(exportDir, "backend"),
		filepath.Join(exportDir, "nginx"),
		filepath.Join(exportDir, "database", "migrations"),
	}
	for _, d := range dirs {
		if err := os.MkdirAll(d, 0755); err != nil {
			return nil, fmt.Errorf("create export dir %s: %w", d, err)
		}
	}

	// Copy source files
	srcDir := filepath.Join(basePath, "src")
	if _, err := os.Stat(srcDir); err == nil {
		copyDir(srcDir, filepath.Join(exportDir, "frontend", "src"))
	}
	// Copy frontend config files
	for _, f := range []string{"index.html", "package.json", "vite.config.ts", "tailwind.config.ts", "tsconfig.json", "postcss.config.js", "components.json"} {
		src := filepath.Join(basePath, f)
		if _, err := os.Stat(src); err == nil {
			copyFile(src, filepath.Join(exportDir, "frontend", f))
		}
	}

	// Copy backend files
	backendSrc := filepath.Join(basePath, "backend")
	if _, err := os.Stat(backendSrc); err == nil {
		copyDir(backendSrc, filepath.Join(exportDir, "backend"))
	}

	// Generate production config files
	writeProductionConfigs(exportDir)

	// Create ZIP
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	cmd := exec.CommandContext(ctx, "zip", "-r", zipPath, ".")
	cmd.Dir = exportDir
	output, err := cmd.CombinedOutput()
	if err != nil {
		return nil, fmt.Errorf("zip failed: %w, output: %s", err, strings.TrimSpace(string(output)))
	}

	data, err := os.ReadFile(zipPath)
	if err != nil {
		return nil, fmt.Errorf("read zip: %w", err)
	}

	// Cleanup
	os.RemoveAll(exportDir)
	os.Remove(zipPath)

	log.Printf("[export] production export: %d bytes for %s", len(data), containerID)
	return data, nil
}

// writeProductionConfigs generates docker-compose.yml, Dockerfiles, nginx.conf, and README.
func writeProductionConfigs(exportDir string) {
	// docker-compose.yml
	os.WriteFile(filepath.Join(exportDir, "docker-compose.yml"), []byte(dockerComposeTemplate), 0644)

	// Frontend Dockerfile
	os.WriteFile(filepath.Join(exportDir, "frontend", "Dockerfile"), []byte(frontendDockerfile), 0644)

	// Frontend nginx config (for serving SPA)
	os.WriteFile(filepath.Join(exportDir, "frontend", "nginx.conf"), []byte(frontendNginxConf), 0644)

	// Backend Dockerfile
	os.WriteFile(filepath.Join(exportDir, "backend", "Dockerfile"), []byte(backendDockerfile), 0644)

	// Main nginx reverse proxy
	os.WriteFile(filepath.Join(exportDir, "nginx", "nginx.conf"), []byte(mainNginxConf), 0644)
	os.WriteFile(filepath.Join(exportDir, "nginx", "Dockerfile"), []byte(nginxDockerfile), 0644)

	// .env.example
	os.WriteFile(filepath.Join(exportDir, ".env.example"), []byte(envExample), 0644)

	// README.md
	os.WriteFile(filepath.Join(exportDir, "README.md"), []byte(readmeTemplate), 0644)
}

// copyDir recursively copies a directory.
func copyDir(src, dst string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "cp", "-r", src, dst)
	_, err := cmd.CombinedOutput()
	return err
}

// copyFile copies a single file.
func copyFile(src, dst string) error {
	data, err := os.ReadFile(src)
	if err != nil {
		return err
	}
	return os.WriteFile(dst, data, 0644)
}

// ---------------------------------------------------------------------------
// Production templates
// ---------------------------------------------------------------------------

const dockerComposeTemplate = `version: '3.8'

services:
  postgres:
    image: postgres:16-alpine
    environment:
      POSTGRES_DB: ${DB_NAME:-appdb}
      POSTGRES_USER: ${DB_USER:-appuser}
      POSTGRES_PASSWORD: ${DB_PASS:-changeme}
    volumes:
      - postgres_data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U ${DB_USER:-appuser}"]
      interval: 5s
      retries: 5
    restart: unless-stopped

  backend:
    build: ./backend
    environment:
      DATABASE_URL: postgres://${DB_USER:-appuser}:${DB_PASS:-changeme}@postgres:5432/${DB_NAME:-appdb}?sslmode=disable
      PORT: "4000"
    depends_on:
      postgres:
        condition: service_healthy
    restart: unless-stopped

  frontend:
    build: ./frontend
    depends_on:
      - backend
    restart: unless-stopped

  nginx:
    build: ./nginx
    ports:
      - "${APP_PORT:-80}:80"
    depends_on:
      - frontend
      - backend
    restart: unless-stopped

volumes:
  postgres_data:
`

const frontendDockerfile = `# Stage 1: Build
FROM oven/bun:1-alpine AS builder
WORKDIR /app
COPY package.json bun.lock* ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

# Stage 2: Serve
FROM nginx:alpine
COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
`

const frontendNginxConf = `server {
    listen 80;
    root /usr/share/nginx/html;
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;
    }

    location /assets/ {
        expires 1y;
        add_header Cache-Control "public, immutable";
    }
}
`

const backendDockerfile = `# Stage 1: Build
FROM golang:1.22-alpine AS builder
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -o server .

# Stage 2: Run
FROM alpine:3.19
RUN apk add --no-cache ca-certificates
WORKDIR /app
COPY --from=builder /app/server .
EXPOSE 4000
CMD ["./server"]
`

const mainNginxConf = `upstream frontend {
    server frontend:80;
}

upstream backend {
    server backend:4000;
}

server {
    listen 80;

    # API requests -> backend
    location /api/ {
        proxy_pass http://backend;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # Everything else -> frontend
    location / {
        proxy_pass http://frontend;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }
}
`

const nginxDockerfile = `FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
`

const envExample = `# Database
DB_NAME=appdb
DB_USER=appuser
DB_PASS=changeme

# App
APP_PORT=80
`

const readmeTemplate = `# Exported Application

This application was generated by [GURU](https://guru.dev) — an AI-powered full-stack development platform.

## Quick Start

1. **Copy environment file:**
` + "```bash" + `
cp .env.example .env
` + "```" + `

2. **Edit .env** with your production values (especially DB_PASS).

3. **Start all services:**
` + "```bash" + `
docker compose up -d
` + "```" + `

4. **Access the app** at http://localhost (or your configured APP_PORT).

## Architecture

- **Frontend:** React 19 + Vite + Tailwind CSS + shadcn/ui → served by Nginx
- **Backend:** Go (Gin framework) + GORM → REST API on port 4000
- **Database:** PostgreSQL 16
- **Reverse Proxy:** Nginx routes /api/* to backend, everything else to frontend

## Services

| Service    | Port (internal) | Description                  |
|------------|----------------|------------------------------|
| nginx      | 80             | Reverse proxy (entry point)  |
| frontend   | 80             | Static SPA served by Nginx   |
| backend    | 4000           | Go REST API                  |
| postgres   | 5432           | PostgreSQL database          |

## Development

To run in development mode without Docker:

` + "```bash" + `
# Terminal 1: Database
docker compose up postgres

# Terminal 2: Backend
cd backend && go run .

# Terminal 3: Frontend
cd frontend && bun install && bun run dev
` + "```" + `

## Stopping

` + "```bash" + `
docker compose down        # Stop services (keep data)
docker compose down -v     # Stop and remove all data
` + "```" + `
`
