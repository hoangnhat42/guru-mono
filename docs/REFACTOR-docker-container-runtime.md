# Plan: Docker Container Runtime cho Generated Apps

> Status: **DRAFT — chờ review trước khi implement**
> Ngày: 2026-03-15
> Tác giả: Claude (principal review session)

---

## 1. Vấn đề với cách hiện tại (raw `spawn()`)

| Vấn đề | Hệ quả |
|--------|--------|
| `getPort()` dùng bất kỳ port nào | Có thể lấy port < 10000, xung đột với system services |
| `ChildProcess` — process die là mất | Custom restart logic phức tạp, dễ miss edge cases |
| `MAX_CONCURRENT_PROCESSES = 3` | Quá thấp, LRU eviction làm mất project không dùng |
| Không có resource limits | 1 project bị leak memory → ảnh hưởng cả server |
| State recovery sau restart | JSON file → dễ stale, phải reconcile thủ công |
| Frontend + Backend trong cùng `ProcessInfo` | Coupling, khó scale riêng từng phần |
| `bun install` chạy trong platform container | Pollute host env, chậm nếu cache miss |
| Không có container isolation | File system access không giới hạn |

---

## 2. Architecture mới

```
┌─────────────────────────────────────────────────────────────┐
│  HOST (AWS EC2)                                              │
│                                                              │
│  ┌──────────────────┐    Docker socket                      │
│  │  guru-ai-be      │─────────────────────────┐             │
│  │  (platform API)  │                         ↓             │
│  └──────────────────┘    ┌─────────────────────────────┐   │
│         ↑                │  guru-fe-{8chars}            │   │
│  Volume: guru_process_apps│  image: guru-sandbox:latest  │   │
│  /tmp/process-apps/      │  port: 1xxxx:3000             │   │
│  ├── {id-1}/             │  mount: guru_process_apps     │   │
│  │   ├── src/            │  restart: unless-stopped      │   │
│  │   ├── vite.config.ts  └─────────────────────────────┘   │
│  │   └── backend/        ┌─────────────────────────────┐   │
│  ├── {id-2}/             │  guru-be-{8chars}            │   │
│  └── ...                 │  image: guru-sandbox:latest  │   │
│                          │  port: 2xxxx:4000             │   │
│                          │  mount: guru_process_apps     │   │
│                          │  restart: unless-stopped      │   │
│                          └─────────────────────────────┘   │
└─────────────────────────────────────────────────────────────┘
```

**Key principles:**
- Mỗi project = tối đa 2 containers (`guru-fe-{id}` + `guru-be-{id}`)
- Source files vẫn trên `guru_process_apps` volume (LLM vẫn write file bình thường)
- Docker manage restart, không cần custom logic
- Platform communicate với containers qua `host.docker.internal:{port}`
- 5-digit ports: **10000–59999** cho frontend, **60000–65535** cho backend

---

## 3. guru-sandbox base image

Cần build 1 lần và push lên Docker Hub (hoặc local registry). Giữ image nhỏ và fast startup.

```dockerfile
# backend/docker/guru-sandbox/Dockerfile
FROM oven/bun:1-alpine

# Git for template operations, curl for health checks
RUN apk add --no-cache git curl

WORKDIR /app

# Pre-warm Bun global cache với common packages
# → bun install của project sau này sẽ hit cache (< 5s)
COPY warmup/package.json ./package.json
RUN bun install && rm -rf node_modules package.json

EXPOSE 3000 4000
```

```json
// backend/docker/guru-sandbox/warmup/package.json
{
  "dependencies": {
    "react": "^19.0.0",
    "react-dom": "^19.0.0",
    "vite": "^8.0.0",
    "@vitejs/plugin-react": "^4.0.0",
    "tailwindcss": "^4.0.0",
    "@tailwindcss/vite": "^4.0.0",
    "typescript": "^5.0.0",
    "express": "^5.0.0",
    "drizzle-orm": "^0.40.0",
    "postgres": "^3.0.0",
    "zod": "^3.0.0"
  }
}
```

Build & tag: `docker build -t guru-sandbox:latest ./backend/docker/guru-sandbox/`

> **Tại sao không dùng image có sẵn?**
> Cần pre-warm Bun cache để `bun install` của project chạy nhanh. Image `oven/bun:1-alpine` không có cache này.

---

## 4. Port Management

```typescript
// Thay getPort() bằng custom allocator với range rõ ràng
import { getPort, portRange } from 'get-port'

const FE_PORT_RANGE = portRange({ from: 10000, to: 59999 })
const BE_PORT_RANGE = portRange({ from: 60000, to: 65535 })

async function allocateFrontendPort(): Promise<number> {
  return getPort({ port: FE_PORT_RANGE })
}

async function allocateBackendPort(): Promise<number> {
  return getPort({ port: BE_PORT_RANGE })
}
```

---

## 5. ProcessInfo — Updated Interface

```typescript
export interface ProcessInfo {
  id: string
  cwd: string                          // /tmp/process-apps/{id} WITHIN the volume

  // Frontend container
  feContainerName: string              // guru-fe-{id[:8]}
  port: number                         // host port (10000–59999)
  status: "running" | "stopped" | "starting" | "error"
  ready: boolean

  // Backend container (optional)
  beContainerName?: string             // guru-be-{id[:8]}
  backendPort?: number                 // host port (60000–65535)
  backendStatus?: "running" | "stopped" | "starting"
  backendReady?: boolean

  createdAt: string
  lastAccessedAt: string
}
```

**Bỏ hoàn toàn:**
- `proc?: ChildProcess` — Docker manage, không cần reference
- `backendProc?: ChildProcess` — same
- `restartAttempts` Map — Docker tự restart
- `scheduleRestart()` function
- `spawnDevServer()` / `spawnBackendServer()` — replace bằng `docker run`

---

## 6. Container Naming Convention

```
Frontend: guru-fe-{first-8-chars-of-uuid}
Backend:  guru-be-{first-8-chars-of-uuid}

Ví dụ: id = "ae65d912-87b2-44b3-9346-5ecc8c4668c1"
  → guru-fe-ae65d912
  → guru-be-ae65d912
```

Với naming này:
- `docker ps --filter name=guru-fe-` → list tất cả frontend containers
- `docker stop guru-fe-ae65d912` → stop theo project
- Tối đa 16^8 = 4 tỷ unique names, không bao giờ collision

---

## 7. Volume Strategy

### 7.1 Source files: `guru_process_apps`
Named volume đã có trong docker-compose. Mount vào tất cả containers:

```bash
docker run \
  --mount source=guru_process_apps,target=/workspaces \
  -w /workspaces/{id} \          # working directory = project root
  guru-sandbox:latest
```

> File thay đổi từ `guru-ai-be` → visible ngay trong container → Vite hot reload hoạt động.

### 7.2 Bun global cache: `guru_bun_cache`
Chia sẻ Bun package cache giữa tất cả containers để `bun install` nhanh:

```bash
docker run \
  --mount source=guru_bun_cache,target=/root/.bun/install/cache \
  ...
```

Cần thêm vào `docker-compose.yml`:
```yaml
volumes:
  guru_pgdata:
  guru_process_apps:
  guru_bun_cache:      # NEW
```

---

## 8. Container Startup Command

### Frontend (Vite dev server):
```bash
docker run -d \
  --name guru-fe-{id[:8]} \
  --restart unless-stopped \
  --memory 512m \
  --cpus 0.5 \
  -p {fePort}:3000 \
  -e PORT=3000 \
  -e NODE_ENV=development \
  --mount source=guru_process_apps,target=/workspaces \
  --mount source=guru_bun_cache,target=/root/.bun/install/cache \
  -w /workspaces/{id} \
  guru-sandbox:latest \
  sh -c "bun install --frozen-lockfile 2>/dev/null || bun install; bun run dev"
```

### Backend (Express server):
```bash
docker run -d \
  --name guru-be-{id[:8]} \
  --restart unless-stopped \
  --memory 256m \
  --cpus 0.3 \
  -p {bePort}:4000 \
  -e PORT=4000 \
  -e NODE_ENV=development \
  -e DATABASE_URL="{projectDbUrl}" \
  --mount source=guru_process_apps,target=/workspaces \
  --mount source=guru_bun_cache,target=/root/.bun/install/cache \
  -w /workspaces/{id}/backend \
  guru-sandbox:latest \
  sh -c "bun install --frozen-lockfile 2>/dev/null || bun install; bun run dev"
```

**Access từ platform:**
```typescript
// guru-ai-be → sibling containers qua host.docker.internal (đã có extra_hosts)
const feUrl = `http://host.docker.internal:${fePort}`
const beUrl = `http://host.docker.internal:${bePort}`

// Vite proxy (trong vite.config.ts đã được patch):
// BACKEND_PORT={bePort} → proxy /containers/{id}/preview/api → host.docker.internal:{bePort}
```

---

## 9. State Recovery sau Platform Restart

Thay vì JSON state file, dùng Docker labels để reconstruct state:

```bash
# Khi run container, gắn labels:
docker run \
  --label guru.projectId={id} \
  --label guru.type=frontend \
  --label guru.port={fePort} \
  ...

# Khi platform restart, reconstruct từ Docker:
docker ps --filter label=guru.projectId --format json
```

```typescript
// Trong initializeProcesses() — chạy khi platform khởi động:
async function reconcileFromDocker(): Promise<void> {
  const output = await dockerCmd(["ps", "--filter", "label=guru.projectId",
    "--format", "{{.Names}}\t{{.Labels}}\t{{.Status}}"])
  // Parse output, rebuild processes Map
}
```

> Đây là improvement lớn so với `.process-state.json` hiện tại — không cần manual file I/O.

---

## 10. Docker CLI Wrapper

Dùng Docker CLI (`docker` command) thay vì `dockerode` để giảm dependency và dễ debug:

```typescript
// backend/src/services/docker.ts
import { spawn } from "child_process"

export async function dockerRun(args: string[]): Promise<string> { ... }
export async function dockerStop(name: string): Promise<void> { ... }
export async function dockerRemove(name: string): Promise<void> { ... }
export async function dockerPs(filter: string): Promise<ContainerInfo[]> { ... }
export async function dockerLogs(name: string, lines = 50): Promise<string> { ... }
export async function isContainerRunning(name: string): Promise<boolean> { ... }
```

> Tại sao không dùng `dockerode`?
> - Không thêm dependency
> - `docker` CLI đã có sẵn trong host (và dễ debug trực tiếp SSH)
> - Đủ cho use case của chúng ta

---

## 11. MAX_CONCURRENT điều chỉnh

Với Docker:
- Resource limits per container → tăng lên **20 containers** an toàn
- Memory limit 512MB/container × 20 = 10GB → phù hợp với server 10GB hiện có
- Idle timeout vẫn giữ (3 hours) → `docker stop` thay vì `kill()`

---

## 12. Logs Access (bonus)

```typescript
// Route mới: GET /containers/:id/logs
// Returns last N lines từ Docker container logs
const logs = await dockerLogs(`guru-fe-${id.slice(0,8)}`)
```

→ User có thể xem logs trực tiếp từ UI mà không cần SSH.

---

## 13. waitForReady — Dùng Docker health check

Thay vì HTTP poll thủ công:

```bash
docker run \
  --health-cmd "curl -f http://localhost:3000/ || exit 1" \
  --health-interval 2s \
  --health-timeout 3s \
  --health-retries 15 \   # 30 seconds total
  ...
```

```typescript
async function waitForContainerHealthy(name: string, timeoutMs = 60_000): Promise<boolean> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const healthy = await isContainerHealthy(name)  // docker inspect --format {{.State.Health.Status}}
    if (healthy) return true
    await sleep(1000)
  }
  return false
}
```

---

## 14. Thay đổi `docker-compose.yml`

```yaml
# Thêm volume mới:
volumes:
  guru_pgdata:
  guru_process_apps:
  guru_bun_cache:          # NEW — shared Bun package cache

# Backend service: đã có /var/run/docker.sock (không đổi)
# Thêm env để flag Docker mode:
backend:
  environment:
    - RUNTIME_MODE=docker   # NEW — process.ts đọc để chọn spawn vs docker
```

---

## 15. Implementation Steps (10 bước)

### **Bước 1 — Tạo `guru-sandbox` image**
- Viết `Dockerfile` + `warmup/package.json`
- Build local: `docker build -t guru-sandbox:latest .`
- Thêm vào `deploy.sh`: build image trên server
- **Files:** `backend/docker/guru-sandbox/Dockerfile`, `warmup/package.json`, `deploy.sh`

### **Bước 2 — Tạo `services/docker.ts`**
- Thin wrapper quanh Docker CLI
- Functions: `dockerRun`, `dockerStop`, `dockerRemove`, `dockerPs`, `dockerLogs`, `isContainerRunning`, `isContainerHealthy`
- Unit test với real Docker socket
- **Files:** `backend/src/services/docker.ts`

### **Bước 3 — Cập nhật port allocation**
- `getPort()` với range rõ ràng (10000–59999 FE, 60000–65535 BE)
- **Files:** `backend/src/services/process.ts` (chỉ port helpers)

### **Bước 4 — Cập nhật `ProcessInfo` interface**
- Bỏ `proc?: ChildProcess`, `backendProc?: ChildProcess`
- Thêm `feContainerName`, `beContainerName`
- Update tất cả references
- **Files:** `backend/src/services/process.ts`, `backend/src/routes/containers.ts`

### **Bước 5 — Rewrite `createProcess()`**
- Bỏ `spawnDevServer()`, thay bằng `dockerRun()`
- Clone template → patchViteConfig → dockerRun → waitForContainerHealthy
- **Files:** `backend/src/services/process.ts`

### **Bước 6 — Rewrite `startProcess()` / `stopProcess()`**
- `startProcess`: `docker start guru-fe-{id}`
- `stopProcess`: `docker stop guru-fe-{id}`
- Bỏ `scheduleRestart()`, `spawnDevServer()`, `restartAttempts`
- **Files:** `backend/src/services/process.ts`

### **Bước 7 — Rewrite `deleteProcess()`**
- `docker stop + rm guru-fe-{id}` và `guru-be-{id}`
- Drop project schema
- **Files:** `backend/src/services/process.ts`

### **Bước 8 — Rewrite `startBackendProcess()` / `stopBackendProcess()`**
- Tương tự bước 5-6 nhưng cho backend container
- Update vite.config.ts sau khi start backend (BACKEND_PORT)
- **Files:** `backend/src/services/process.ts`

### **Bước 9 — Rewrite state reconciliation**
- `reconcileFromDocker()` thay `loadPersistedState()`
- `docker ps --filter label=guru.projectId` → rebuild processes Map
- Bỏ `.process-state.json` file
- **Files:** `backend/src/services/process.ts`

### **Bước 10 — Update docker-compose + deploy.sh**
- Thêm `guru_bun_cache` volume
- Thêm `RUNTIME_MODE=docker` env
- Build `guru-sandbox` image trong `deploy.sh`
- **Files:** `docker-compose.yml`, `deploy.sh`

---

## 16. Rủi ro và cách xử lý

| Rủi ro | Mức độ | Xử lý |
|--------|--------|--------|
| Docker socket bị deny trong container | Medium | Đã test: `guru-ai-be` có `/var/run/docker.sock` mount |
| `guru_process_apps` volume path khác nhau | Medium | Test với `docker run --mount source=guru_process_apps` |
| Bun global cache conflict giữa containers | Low | Cache là read-only per package, safe to share |
| Container startup chậm hơn spawn | Medium | Pre-warm cache trong base image; bước 1 giải quyết |
| Port 5-digit conflict với existing processes | Low | `get-port` check availability trước khi bind |
| Memory limit quá thấp cho Vite | Low | 512MB đủ; tăng lên 1GB nếu cần |
| Containers remain sau khi platform crashed | Low | `--restart unless-stopped` + reconcile on restart |

---

## 17. Non-goals (không làm trong refactor này)

- **Kubernetes orchestration** — overkill cho current scale
- **Custom network per project** — `host.docker.internal` đơn giản hơn
- **Docker image per project** — shared `guru-sandbox` là đủ
- **Registry push** — local Docker daemon là đủ cho 1 server
- **Live metrics/tracing** — cần Prometheus setup riêng

---

## 18. Tóm tắt delta so với plan cũ

| | Plan cũ (`REFACTOR-react-vite-fullstack-plan.md`) | Plan mới (file này) |
|--|--|--|
| Process model | `spawn()` + ChildProcess | `docker run` + container |
| Port | random (bất kỳ) | 5-digit (10000-65535) |
| Restart | custom `scheduleRestart()` | `--restart unless-stopped` |
| State recovery | JSON file | Docker labels + `docker ps` |
| Resource limits | none | `--memory --cpus` per container |
| Max concurrent | 3 | 20 |
| Isolation | none | container namespace |
| Logs | stdout của platform | `docker logs guru-fe-{id}` |
| Backend process | trong `ProcessInfo.backendProc` | sibling container `guru-be-{id}` |
| Bun install | host env | container với shared cache volume |

**Files thay đổi:**
- `backend/src/services/process.ts` — rewrite (~400 lines giảm còn ~250)
- `backend/src/services/docker.ts` — NEW (~100 lines)
- `backend/docker/guru-sandbox/Dockerfile` — NEW
- `docker-compose.yml` — thêm volume + env
- `deploy.sh` — thêm image build step
- `backend/src/routes/containers.ts` — minor (update ProcessInfo fields)

**Files KHÔNG thay đổi:**
- Toàn bộ instructions (guru_core.txt, examples, context docs)
- `responseProcessor.ts`, `llm.ts`, `contextLoader.ts`
- Platform frontend (Next.js)
- Auth, DB platform schema, chat/SSE logic
