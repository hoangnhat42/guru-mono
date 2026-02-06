# Backend Flow Documentation

## 📋 Tổng quan

Backend này là một API server được xây dựng bằng **Express.js (TypeScript)** với **Bun** runtime, phục vụ cho việc quản lý Docker containers chứa các ứng dụng Next.js và tích hợp AI chat để hỗ trợ người dùng phát triển ứng dụng.

### Tech Stack hiện tại
- **Runtime**: Bun
- **Framework**: Express.js 5.x
- **Language**: TypeScript
- **Docker SDK**: dockerode
- **AI**: OpenAI SDK (OpenRouter)
- **Port**: 9933 (default)

---

## 🏗️ Kiến trúc tổng quan

```
┌─────────────────────────────────────────────────────────────────┐
│                         Frontend (Next.js)                       │
└─────────────────────────────────────────────────────────────────┘
                                  │
                                  ▼
┌─────────────────────────────────────────────────────────────────┐
│                     Express.js API Server                        │
│                         (Port: 9933)                             │
├─────────────────────────────────────────────────────────────────┤
│  ┌─────────────────┐  ┌─────────────────────────────────────┐   │
│  │   /containers   │  │            /chat                     │   │
│  │     Routes      │  │           Routes                     │   │
│  └────────┬────────┘  └───────────────┬─────────────────────┘   │
│           │                           │                          │
│           ▼                           ▼                          │
│  ┌────────────────────────────────────────────────────────────┐ │
│  │                      SERVICES LAYER                        │ │
│  ├──────────┬──────────┬──────────┬──────────┬───────────────┤ │
│  │  docker  │   file   │    llm   │  project │ export/package│ │
│  └──────────┴──────────┴──────────┴──────────┴───────────────┘ │
└─────────────────────────────────────────────────────────────────┘
                                  │
                                  ▼
┌─────────────────────────────────────────────────────────────────┐
│                     Docker Engine                                │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐              │
│  │ Next.js App │  │ Next.js App │  │ Next.js App │  ...         │
│  │ Container 1 │  │ Container 2 │  │ Container 3 │              │
│  │ Port: 8000  │  │ Port: 8001  │  │ Port: 8002  │              │
│  └─────────────┘  └─────────────┘  └─────────────┘              │
└─────────────────────────────────────────────────────────────────┘
```

---

## 📁 Cấu trúc thư mục

```
backend/
├── config.ts              # Cấu hình AI SDK (OpenRouter)
├── package.json           # Dependencies
├── tsconfig.json          # TypeScript config
├── Dockerfile             # Docker build file
├── data/
│   └── projects.json      # Lưu trữ metadata projects
└── src/
    ├── index.ts           # Entry point - Express server
    ├── Dockerfile         # Dockerfile template cho Next.js apps
    ├── routes/
    │   ├── chat.ts        # Chat API routes
    │   └── containers.ts  # Container management routes
    ├── services/
    │   ├── docker.ts      # Docker operations
    │   ├── file.ts        # File operations trong container
    │   ├── llm.ts         # AI/LLM integration
    │   ├── project.ts     # Project metadata management
    │   ├── export.ts      # Export project to ZIP
    │   └── package.ts     # Package/dependency management
    └── utils/
        └── prompt.txt     # System prompt cho AI
```

---

## 🔄 Flow Chi tiết

### 1. Container Management Flow

#### 1.1 Tạo Container mới (`POST /containers/create`)

```
┌──────────┐    ┌──────────────┐    ┌─────────────┐    ┌────────────┐
│  Client  │───▶│ Create Route │───▶│dockerService│───▶│Docker Engine│
└──────────┘    └──────────────┘    └─────────────┘    └────────────┘
                       │                   │
                       │     1. buildImage │
                       │◀──────────────────┘
                       │
                       │     2. createContainer
                       │───────────────────▶
                       │
                       │     3. Save project metadata
                       │───▶ projectService
                       │
                       ▼
               Return container info
```

**Chi tiết các bước:**

1. **Build Image** (`dockerService.buildImage`)
   - Đọc Dockerfile template từ `src/Dockerfile`
   - Tạo temp directory và copy Dockerfile
   - Build image với tag: `guru-nextjs-{containerId}`
   - Cleanup temp directory

2. **Create Container** (`dockerService.createContainer`)
   - Tìm port khả dụng (bắt đầu từ 8000)
   - Tạo container với port binding (3001 → assigned port)
   - Thêm labels: `project=guru`, `type=nextjs-app`, `assignedPort`
   - Start container và wait for app ready

3. **Save Metadata** (`projectService.createProject`)
   - Lưu vào `data/projects.json`
   - Fields: id, name, description, category, containerId, timestamps

#### 1.2 Quản lý Container lifecycle

```
Start:  POST /containers/:containerId/start
        └─▶ dockerService.startContainer()
            └─▶ Container.start() + return port

Stop:   POST /containers/:containerId/stop
        └─▶ dockerService.stopContainer()
            └─▶ Container.stop() + release port

Delete: DELETE /containers/:containerId
        └─▶ dockerService.deleteContainer()
            └─▶ Container.remove() + Image.remove()
```

---

### 2. File Management Flow

#### 2.1 Read Operations

```
GET /containers/:containerId/files
    └─▶ fileService.listFiles()
        └─▶ Docker exec: find command
            └─▶ Parse output → FileItem[]

GET /containers/:containerId/file-tree
    └─▶ fileService.getFileTree()
        └─▶ Recursive file structure

GET /containers/:containerId/file-content-tree
    └─▶ fileService.getFileContentTree()
        └─▶ File tree + content của từng file
            (Exclude: node_modules, .next, components/ui)

GET /containers/:containerId/file?path=...
    └─▶ fileService.readFile()
        └─▶ Docker exec: cat {filepath}
```

#### 2.2 Write Operations

```
PUT /containers/:containerId/files
    Body: { path, content }
    └─▶ fileService.writeFile()
        └─▶ Docker exec: tee {filepath}

PUT /containers/:containerId/files/rename
    Body: { oldPath, newPath }
    └─▶ fileService.renameFile()
        └─▶ Docker exec: mv {old} {new}

DELETE /containers/:containerId/files
    Body: { path }
    └─▶ fileService.removeFile()
        └─▶ Docker exec: rm -rf {path}
```

---

### 3. Chat/LLM Flow

```
┌──────────┐    ┌────────────┐    ┌────────────┐    ┌─────────────┐
│  Client  │───▶│ Chat Route │───▶│ llmService │───▶│ OpenAI API  │
└──────────┘    └────────────┘    └────────────┘    └─────────────┘
     │                │                 │
     │                │   1. Get/Create Session
     │                │   2. Get file content tree
     │                │   3. Build system prompt
     │                │   4. Call OpenAI API
     │                │                 │
     │◀───────────────│◀────────────────┘
     │    Response (stream or regular)
```

#### 3.1 Send Message (`POST /chat/:containerId/messages`)

**Input:**
```json
{
  "message": "User message",
  "attachments": [{ "type": "image|document", "data": "base64", ... }],
  "stream": true/false
}
```

**Process:**
1. `getOrCreateChatSession(containerId)` - Lấy/tạo session
2. `fileService.getFileContentTree()` - Lấy context code hiện tại
3. Build system prompt với code context
4. Gửi request tới OpenAI API (stream hoặc regular)
5. Lưu messages vào session
6. Return response

#### 3.2 Session Management

```typescript
// In-memory storage
const chatSessions = new Map<string, ChatSession>()

interface ChatSession {
  id: string;
  containerId: string;
  messages: Message[];
  createdAt: string;
  updatedAt: string;
}
```

---

### 4. Export Flow

```
GET /containers/:containerId/export
    └─▶ exportService.exportContainerCode()
        ├─▶ docker cp container:/app/my-nextjs-app → temp dir
        ├─▶ Remove node_modules, .next
        ├─▶ zip -r
        └─▶ Return ZIP buffer
```

---

### 5. Dependency Management Flow

```
POST /containers/:containerId/dependencies
    Body: { packageName, isDev }
    └─▶ packageService.addDependency()
        └─▶ Docker exec: bun add {package} [--dev]
```

---

## 🔌 API Endpoints Summary

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/containers` | List all containers |
| POST | `/containers/create` | Create new container (supports SSE) |
| POST | `/containers/:id/start` | Start container |
| POST | `/containers/:id/stop` | Stop container |
| DELETE | `/containers/:id` | Delete container |
| GET | `/containers/:id/files` | List files |
| GET | `/containers/:id/file-tree` | Get file tree |
| GET | `/containers/:id/file-content-tree` | Get files with content |
| GET | `/containers/:id/file` | Read file content |
| PUT | `/containers/:id/files` | Write file |
| PUT | `/containers/:id/files/rename` | Rename file |
| DELETE | `/containers/:id/files` | Delete file |
| POST | `/containers/:id/dependencies` | Add dependency |
| GET | `/containers/:id/export` | Export to ZIP |
| POST | `/chat/:id/messages` | Send chat message |
| GET | `/chat/:id/messages` | Get chat history |

---

## 💾 Data Storage

### Project Metadata (`data/projects.json`)
```json
[
  {
    "id": "uuid",
    "name": "Project Name",
    "description": "Description",
    "category": "general",
    "containerId": "docker-container-id",
    "createdAt": "ISO timestamp",
    "updatedAt": "ISO timestamp"
  }
]
```

### Chat Sessions (In-memory)
- Lưu trong `Map<string, ChatSession>`
- Mất khi restart server
- Mỗi container có 1 session

---

## ⚙️ Configuration

### AI Config (`config.ts`)
```typescript
export const config = {
  aiSdk: {
    baseUrl: "https://openrouter.ai/api/v1",
    apiKey: "sk-or-v1-xxx",
    model: "anthropic/claude-sonnet-4.5",
  },
}
```

### Port Management
- Base port: 8000
- Container internal: 3001
- Auto-find available port từ 8000-9000

---

# 🔄 Migration Plan: TypeScript → Go

## Phase 2: Core Implementation

### 2.1 Config & Server Setup

**`internal/config/config.go`**
```go
package config

import "os"

type Config struct {
    Port      string
    AIConfig  AIConfig
}

type AIConfig struct {
    BaseURL string
    APIKey  string
    Model   string
}

func Load() *Config {
    return &Config{
        Port: getEnv("PORT", "9933"),
        AIConfig: AIConfig{
            BaseURL: getEnv("AI_BASE_URL", "https://openrouter.ai/api/v1"),
            APIKey:  os.Getenv("AI_API_KEY"),
            Model:   getEnv("AI_MODEL", "anthropic/claude-sonnet-4.5"),
        },
    }
}
```

**`cmd/server/main.go`**
```go
package main

import (
    "github.com/gin-gonic/gin"
    "guru-backend/internal/config"
    "guru-backend/internal/handlers"
    "guru-backend/internal/middleware"
)

func main() {
    cfg := config.Load()
    r := gin.Default()
    
    r.Use(middleware.CORS())
    
    containers := r.Group("/containers")
    {
        containers.GET("/", handlers.ListContainers)
        containers.POST("/create", handlers.CreateContainer)
        containers.POST("/:containerId/start", handlers.StartContainer)
        containers.POST("/:containerId/stop", handlers.StopContainer)
        containers.DELETE("/:containerId", handlers.DeleteContainer)
        // ... file routes
    }
    
    chat := r.Group("/chat")
    {
        chat.POST("/:containerId/messages", handlers.SendMessage)
        chat.GET("/:containerId/messages", handlers.GetMessages)
    }
    
    r.Run(":" + cfg.Port)
}
```

### 2.2 Docker Service Mapping

| TypeScript | Go |
|------------|-----|
| `dockerode` | `github.com/docker/docker/client` |
| `await container.start()` | `cli.ContainerStart(ctx, id, opts)` |
| `await container.stop()` | `cli.ContainerStop(ctx, id, opts)` |
| `await container.exec()` | `cli.ContainerExecCreate()` + `ContainerExecAttach()` |
| `docker.buildImage()` | `cli.ImageBuild(ctx, tarReader, opts)` |

**Example: Docker Service**
```go
package services

import (
    "context"
    "github.com/docker/docker/client"
)

type DockerService struct {
    cli *client.Client
}

func NewDockerService() (*DockerService, error) {
    cli, err := client.NewClientWithOpts(client.FromEnv)
    if err != nil {
        return nil, err
    }
    return &DockerService{cli: cli}, nil
}

func (d *DockerService) ListProjectContainers(ctx context.Context) ([]Container, error) {
    containers, err := d.cli.ContainerList(ctx, types.ContainerListOptions{All: true})
    if err != nil {
        return nil, err
    }
    
    var projectContainers []Container
    for _, c := range containers {
        if c.Labels["project"] == "guru" {
            projectContainers = append(projectContainers, mapContainer(c))
        }
    }
    return projectContainers, nil
}
```

### 2.3 LLM Service Mapping

| TypeScript | Go |
|------------|-----|
| `openai.chat.completions.create()` | `client.CreateChatCompletion()` |
| `for await (const chunk of stream)` | `stream.Recv()` loop |
| `Map<string, ChatSession>` | `sync.Map` hoặc `map` + `sync.RWMutex` |

**Example: LLM Service**
```go
package services

import (
    "context"
    "sync"
    openai "github.com/sashabaranov/go-openai"
)

type LLMService struct {
    client   *openai.Client
    sessions sync.Map // containerId -> *ChatSession
}

func NewLLMService(apiKey, baseURL string) *LLMService {
    config := openai.DefaultConfig(apiKey)
    config.BaseURL = baseURL
    
    return &LLMService{
        client: openai.NewClientWithConfig(config),
    }
}

func (l *LLMService) SendMessage(ctx context.Context, containerId, message string) (*Message, error) {
    session := l.getOrCreateSession(containerId)
    
    // Get file context
    fileTree, _ := fileService.GetFileContentTree(containerId)
    
    // Build messages
    messages := buildMessages(session, message, fileTree)
    
    // Call OpenAI
    resp, err := l.client.CreateChatCompletion(ctx, openai.ChatCompletionRequest{
        Model:    "anthropic/claude-sonnet-4.5",
        Messages: messages,
    })
    
    if err != nil {
        return nil, err
    }
    
    return &Message{
        Content: resp.Choices[0].Message.Content,
        Role:    "assistant",
    }, nil
}
```

### 2.4 File Service với Docker Exec

```go
func (f *FileService) ReadFile(ctx context.Context, containerId, path string) (string, error) {
    execConfig := types.ExecConfig{
        Cmd:          []string{"cat", path},
        AttachStdout: true,
        AttachStderr: true,
    }
    
    execID, err := f.dockerCli.ContainerExecCreate(ctx, containerId, execConfig)
    if err != nil {
        return "", err
    }
    
    resp, err := f.dockerCli.ContainerExecAttach(ctx, execID.ID, types.ExecStartCheck{})
    if err != nil {
        return "", err
    }
    defer resp.Close()
    
    // Read output
    output, _ := io.ReadAll(resp.Reader)
    return string(output), nil
}
```

---

## Phase 3: SSE & Streaming

### Server-Sent Events trong Gin

```go
func (h *ChatHandler) SendMessageStream(c *gin.Context) {
    c.Header("Content-Type", "text/event-stream")
    c.Header("Cache-Control", "no-cache")
    c.Header("Connection", "keep-alive")
    
    containerId := c.Param("containerId")
    
    stream, err := h.llmService.SendMessageStream(c.Request.Context(), containerId, message)
    if err != nil {
        c.SSEvent("error", gin.H{"error": err.Error()})
        return
    }
    
    c.Stream(func(w io.Writer) bool {
        chunk, ok := <-stream
        if !ok {
            c.SSEvent("message", "[DONE]")
            return false
        }
        c.SSEvent("message", chunk)
        return true
    })
}
```

---

## ⚠️ Lưu ý quan trọng

### Breaking Changes cần xử lý:
1. **In-memory sessions**: Cần implement Redis/DB để persist sessions
2. **File paths**: Cần test kỹ với Windows paths nếu cross-platform
3. **Streaming**: Gin SSE khác với Express SSE

### Testing Checklist:
- [ ] Container CRUD operations
- [ ] File read/write trong container
- [ ] Chat với streaming
- [ ] Export ZIP
- [ ] Port management
- [ ] Error handling
- [ ] CORS headers
- [ ] Large file handling
