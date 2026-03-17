# GURU Chat-to-SaaS — Implementation Roadmap v2.0

> **Kim chỉ nam phát triển module Chat-to-SaaS**
> Cập nhật: 2026-03-17 | Owner: GURU Dev Team

---

## 1. Strategic Constraints (Xác nhận từ User)

| Hạng mục | Quyết định | Ghi chú |
|----------|-----------|---------|
| **VPS Resources** | Không giới hạn — ưu tiên tính năng | Server `52.77.64.187`, bỏ qua RAM/CPU cap |
| **LLM Strategy** | `minimax/minimax-m2.5` cho test cơ bản | Switch sang model mạnh hơn (GPT-4o/Claude) khi có real users |
| **Template Mgmt** | Tạo mới trong repo, không fetch từ ngoài | `guru-react-template` (shadcn/ui) + `guru-go-template` (GORM) |
| **Phân kỳ** | Sprint 1 (Sandbox) là nền tảng bắt buộc | Không skip, tất cả sprint sau phụ thuộc vào đây |
| **DB Strategy** | Schema isolation trên shared PostgreSQL | `project_{containerId}` schema per project, không tạo DB container riêng |

---

## 2. Kiến trúc tổng quan

```mermaid
graph TB
    subgraph "GURU Platform"
        FE["Frontend<br/>Next.js + React"]
        BE["Backend<br/>Go + Gin"]
        LLM["LLM Service<br/>OpenRouter"]
        DB_MAIN["Platform DB<br/>PostgreSQL 16"]
    end

    subgraph "Per-Project Sandbox"
        SB_FE["guru-fe-{id}<br/>Vite + React 19<br/>shadcn/ui<br/>:3000"]
        SB_BE["guru-be-{id}<br/>Go + Gin + Air<br/>GORM<br/>:4000"]
        SB_DB["Schema: project_{id}<br/>trên shared PostgreSQL"]
    end

    FE -->|SSE Stream| BE
    BE -->|Chat API| LLM
    BE -->|Docker API| SB_FE
    BE -->|Docker API| SB_BE
    SB_BE -->|GORM| SB_DB
    BE -->|Manage| DB_MAIN

    FE -->|iframe preview| SB_FE
    FE -->|API proxy| SB_BE
```

```mermaid
sequenceDiagram
    participant U as User
    participant FE as Frontend
    participant BE as Backend
    participant AI as LLM
    participant SF as Sandbox FE
    participant SB as Sandbox BE

    U->>FE: "Tạo app quản lý kho"
    FE->>BE: POST /chat (SSE)
    BE->>AI: System Prompt + User Message
    AI-->>BE: <guru-write> backend/main.go
    BE->>SB: Write file + Air hot-reload
    AI-->>BE: <guru-write> frontend/src/...
    BE->>SF: Write file + Vite HMR
    AI-->>BE: <guru-exec scope="backend"> go build
    BE->>SB: docker exec → check build
    alt Build fails
        BE->>AI: Error log → auto-fix
        AI-->>BE: <guru-write> fixed code
    end
    BE-->>FE: SSE: status updates
    FE->>U: Live Preview (iframe)
```

---

## 3. Sprint Plan chi tiết

### Phase 1 — Sprint 1: Foundation & Sandbox (Tuần 1)

**Mục tiêu:** Sandbox có thể chạy full-stack app (React + Go + PostgreSQL) từ AI-generated code.

#### 3.1.1 Sandbox Prerequisites

| Công cụ | Phiên bản | Cài đặt trong |
|---------|----------|---------------|
| Go | 1.22.5 | guru-sandbox image (đã có) |
| Air | latest | guru-sandbox image (đã có) |
| Bun | latest | guru-sandbox image (đã có) |
| PostgreSQL Client | 16 | **Cần thêm** vào guru-sandbox |
| golang-migrate CLI | v4 | **Cần thêm** vào guru-sandbox |

#### 3.1.2 Files cần sửa/tạo

| # | File | Hành động | Mục đích |
|---|------|----------|---------|
| 1 | `backend-go/docker/guru-sandbox/Dockerfile` | Sửa | Thêm `postgresql16-client` |
| 2 | `backend-go/instructions/guru_core.txt` | Sửa | Nâng cấp system prompt cho SaaS generation |
| 3 | `backend-go/instructions/context/fullstack_saas_documentation.md` | **Tạo mới** | Architecture patterns, CRUD patterns, multi-entity relationships |
| 4 | `backend-go/instructions/examples/fullstack_saas_examples.md` | **Tạo mới** | Order Management blueprint hoàn chỉnh |
| 5 | `backend-go/internal/services/context_loader.go` | Sửa | Register triggers cho docs/examples mới |
| 6 | `backend-go/internal/services/response_processor.go` | Sửa | Thêm `<guru-exec>` tag |
| 7 | `backend-go/internal/services/llm.go` | Sửa | Error recovery flow (auto-retry 2 lần) |
| 8 | `backend-go/internal/services/process.go` | Sửa | `EnsureFullStackReady()` method |
| 9 | `backend-go/internal/services/export.go` | Sửa | Production Docker export templates |

#### 3.1.3 Sandbox Execution Flow

```
┌─────────────────────────────────────────────────────────────────┐
│                    Sandbox Execution Flow                        │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  Step 1: SETUP                                                   │
│  ┌──────────────────────────────────────────────────────┐       │
│  │ • Kiểm tra guru-sandbox image có pg client chưa      │       │
│  │ • Tạo schema project_{id} trên shared PostgreSQL     │       │
│  │ • Khởi động guru-be-{id} + guru-fe-{id} containers   │       │
│  └──────────────────┬───────────────────────────────────┘       │
│                     ▼                                            │
│  Step 2: AI CODE GENERATION                                      │
│  ┌──────────────────────────────────────────────────────┐       │
│  │ • AI đọc internal templates (guru-go, guru-react)     │       │
│  │ • Generate backend: main.go (routes, models, handlers)│       │
│  │ • Generate frontend: pages, components, API layer     │       │
│  │ • Write files qua <guru-write> tags                   │       │
│  └──────────────────┬───────────────────────────────────┘       │
│                     ▼                                            │
│  Step 3: BUILD & VALIDATE                                        │
│  ┌──────────────────────────────────────────────────────┐       │
│  │ • <guru-exec scope="backend"> go build ./...          │       │
│  │ • Nếu fail → Error Recovery (xem Section 5)           │       │
│  │ • Air tự restart backend khi build thành công         │       │
│  │ • Vite HMR tự refresh frontend                        │       │
│  └──────────────────┬───────────────────────────────────┘       │
│                     ▼                                            │
│  Step 4: PORT ALLOCATION                                         │
│  ┌──────────────────────────────────────────────────────┐       │
│  │ • FE port: 10000 + (id % 10000) — range 10000-19999  │       │
│  │ • BE port: 30000 + (id % 10000) — range 30000-39999  │       │
│  │ • Collision check trước khi allocate                  │       │
│  └──────────────────┬───────────────────────────────────┘       │
│                     ▼                                            │
│  Step 5: LIVE PREVIEW                                            │
│  ┌──────────────────────────────────────────────────────┐       │
│  │ • Frontend: /containers/{id}/preview/* → FE container │       │
│  │ • Backend API: /containers/{id}/api/* → BE container  │       │
│  │ • WebSocket HMR proxy đã có sẵn                       │       │
│  └──────────────────────────────────────────────────────┘       │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

---

### Phase 2 — Sprint 2: UX & Status Tracking (Tuần 2)

**Mục tiêu:** UI Chat/Preview tỉ lệ 30/70, hệ thống 8 trạng thái tracking.

#### 3.2.1 Layout Chat/Preview

```
┌──────────────────────────────────────────────────────────────┐
│  GURU — Project: App Quản lý Kho                    [Export] │
├──────────────┬───────────────────────────────────────────────┤
│              │                                               │
│  💬 Chat     │            📱 Live Preview                    │
│  (30%)       │            (70%)                              │
│              │                                               │
│  ┌────────┐  │  ┌───────────────────────────────────────┐   │
│  │ User:  │  │  │                                       │   │
│  │ Tạo app│  │  │  [iframe: sandbox app đang chạy]      │   │
│  │ quản lý│  │  │                                       │   │
│  │ kho    │  │  │                                       │   │
│  └────────┘  │  │                                       │   │
│              │  │                                       │   │
│  ┌────────┐  │  └───────────────────────────────────────┘   │
│  │ AI:    │  │                                               │
│  │ Đang   │  │  Status: ██████████░░ 80% — Building BE     │
│  │ tạo... │  │                                               │
│  └────────┘  │  [Console] [Network] [Files]                  │
│              │                                               │
│  ┌────────┐  │                                               │
│  │ [Input]│  │                                               │
│  └────────┘  │                                               │
├──────────────┴───────────────────────────────────────────────┤
│  ⚡ FE: Ready  |  🔧 BE: Building  |  🗄 DB: Connected      │
└──────────────────────────────────────────────────────────────┘
```

#### 3.2.2 Bộ 8 trạng thái tracking

| # | Status | Icon | Mô tả | SSE Event |
|---|--------|------|-------|-----------|
| 1 | `analyzing` | 🔍 | AI đang phân tích yêu cầu | `status:analyzing` |
| 2 | `planning` | 📋 | AI đang lên kế hoạch entities/architecture | `status:planning` |
| 3 | `generating_db` | 🗄️ | Đang tạo DB schema + migrations | `status:generating_db` |
| 4 | `generating_backend` | ⚙️ | Đang viết Go backend code | `status:generating_backend` |
| 5 | `generating_frontend` | 🎨 | Đang viết React frontend code | `status:generating_frontend` |
| 6 | `building` | 🔨 | Đang build + compile | `status:building` |
| 7 | `fixing_errors` | 🔧 | AI đang tự sửa lỗi build | `status:fixing_errors` |
| 8 | `ready` | ✅ | App đã chạy, sẵn sàng preview | `status:ready` |

---

### Phase 3 — Sprint 3: Docker Export (Tuần 3)

**Mục tiêu:** Export production-ready `.tar.gz` kèm Docker configs.

#### 3.3.1 Cấu trúc output

```
exported-app-{name}.tar.gz
├── docker-compose.yml          # 3 services: frontend, backend, postgres
├── .env.example                # Environment variables template
├── frontend/
│   ├── Dockerfile              # Multi-stage: bun build → nginx
│   ├── nginx.conf              # SPA routing
│   └── src/                    # Generated React source
├── backend/
│   ├── Dockerfile              # Multi-stage: go build → alpine
│   ├── go.mod
│   ├── go.sum
│   └── main.go                 # Generated Go source
├── nginx/
│   └── nginx.conf              # Reverse proxy (/ → FE, /api/* → BE)
├── database/
│   └── migrations/             # SQL migration files
└── README.md                   # Deploy instructions
```

#### 3.3.2 docker-compose.yml template

```yaml
version: '3.8'
services:
  postgres:
    image: postgres:16-alpine
    environment:
      POSTGRES_DB: ${DB_NAME:-appdb}
      POSTGRES_USER: ${DB_USER:-appuser}
      POSTGRES_PASSWORD: ${DB_PASS:-changeme}
    volumes:
      - postgres_data:/var/lib/postgresql/data
      - ./database/migrations:/docker-entrypoint-initdb.d
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U ${DB_USER:-appuser}"]
      interval: 5s
      retries: 5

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
    ports:
      - "${APP_PORT:-80}:80"
    depends_on:
      - backend
    restart: unless-stopped

volumes:
  postgres_data:
```

---

### Phase 4 — Sprint 4: Smart Prompt & E2E Testing (Tuần 4)

**Mục tiêu:** Guided Prompt Builder UI + kiểm thử 2 template mẫu.

#### 3.4.1 Guided Prompt Builder

```
┌─────────────────────────────────────────────┐
│  🚀 Tạo ứng dụng mới                       │
├─────────────────────────────────────────────┤
│                                              │
│  Chọn loại ứng dụng:                        │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐    │
│  │ 📦 Quản  │ │ 🛒 Sàn   │ │ ✏️ Tự    │    │
│  │ lý kho   │ │ TMĐT     │ │ mô tả   │    │
│  └──────────┘ └──────────┘ └──────────┘    │
│                                              │
│  Hoặc mô tả ý tưởng:                       │
│  ┌─────────────────────────────────────┐    │
│  │ Tạo app quản lý đơn hàng cho       │    │
│  │ cửa hàng bán lẻ...                 │    │
│  └─────────────────────────────────────┘    │
│                                              │
│  Tùy chọn nâng cao:                        │
│  ☑ Authentication (JWT)                     │
│  ☑ Dashboard thống kê                       │
│  ☐ Multi-language (i18n)                    │
│  ☐ Real-time notifications                  │
│                                              │
│  [🚀 Bắt đầu tạo ứng dụng]                │
└─────────────────────────────────────────────┘
```

#### 3.4.2 E2E Test Templates

| Template | Entities | API Endpoints | Pages |
|----------|----------|---------------|-------|
| **Order Management** | Order, OrderItem, Product, Customer | 16 CRUD endpoints | Dashboard, Orders, Products, Customers |
| **E-commerce Mini** | Product, Category, Cart, Order, User | 20 CRUD endpoints | Home, Catalog, Cart, Checkout, Admin |

---

## 4. Internal Templates

### 4.1 guru-go-template (Backend)

Lưu tại: `backend-go/instructions/templates/guru-go-template/`

```
guru-go-template/
├── main.go              # Entry point: Gin setup, CORS, routes, GORM auto-migrate
├── go.mod               # Module declaration + dependencies
├── .air.toml            # Hot-reload config (đã có)
└── README.md            # Template usage guide
```

**Chuẩn hoá:**
- GORM với PostgreSQL driver
- Gin CORS middleware (allow sandbox frontend origin)
- `ensureSchema()` — tạo schema riêng per project
- JSON response format: `{"data": ..., "error": ..., "meta": {"total": N, "page": N}}`
- Pagination: `?page=1&limit=20`
- Validation: Gin binding tags

### 4.2 guru-react-template (Frontend)

Lưu tại: `backend-go/instructions/templates/guru-react-template/`

```
guru-react-template/
├── index.html
├── package.json         # React 19, Vite, Tailwind, shadcn/ui deps
├── vite.config.ts       # Proxy /api → backend:4000
├── tailwind.config.ts
├── tsconfig.json
├── components.json      # shadcn/ui config
└── src/
    ├── main.tsx
    ├── App.tsx           # React Router setup
    ├── index.css         # Tailwind directives
    ├── lib/
    │   └── utils.ts      # cn() helper
    └── components/
        └── ui/           # shadcn/ui base components
```

**Chuẩn hoá:**
- React 19 + React Router v7
- Tailwind CSS v4
- shadcn/ui component library
- Axios hoặc fetch wrapper cho API calls
- Vite proxy: `/api` → `http://localhost:4000`

---

## 5. Error Handling & Security

### 5.1 Bảng mã lỗi

| Code | Tên | Mô tả | Auto-fix? | Hành động |
|------|-----|-------|-----------|-----------|
| E1 | `GO_BUILD_FAIL` | `go build` thất bại | ✅ | AI đọc error log, sửa code, retry (max 2) |
| E2 | `GO_MOD_MISSING` | Thiếu dependency trong go.mod | ✅ | AI chạy `go mod tidy` |
| E3 | `VITE_BUILD_FAIL` | Frontend build lỗi | ✅ | AI đọc error, sửa import/syntax |
| E4 | `DB_CONN_FAIL` | Không kết nối được PostgreSQL | ❌ | Thông báo user kiểm tra DB service |
| E5 | `DB_MIGRATION_FAIL` | Migration SQL lỗi | ✅ | AI sửa SQL syntax |
| E6 | `PORT_CONFLICT` | Port đã bị chiếm | ✅ | Auto-allocate port khác |
| E7 | `CONTAINER_OOM` | Container hết memory | ❌ | Thông báo user, suggest giảm scope |
| E8 | `CONTAINER_CRASH` | Container exit unexpectedly | ✅ | Restart + đọc logs |
| E9 | `API_MISMATCH` | Frontend gọi API sai endpoint | ✅ | AI đối chiếu FE/BE routes, sửa |
| E10 | `IMPORT_ERROR` | Import module không tồn tại | ✅ | AI cài package hoặc sửa import path |
| E11 | `CORS_BLOCKED` | CORS policy chặn request | ✅ | AI thêm CORS middleware config |
| E12 | `TYPE_ERROR` | TypeScript type mismatch | ✅ | AI sửa type definitions |
| E13 | `TIMEOUT` | Build/start quá 120s | ❌ | Thông báo user, suggest simplify |
| E14 | `DISK_FULL` | Hết disk space | ❌ | Thông báo user cleanup old projects |

### 5.2 Error Recovery Decision Tree

```mermaid
flowchart TD
    A[Build/Run Error Detected] --> B{Error Type?}
    B -->|Compilation| C[Đọc error log từ container]
    B -->|Runtime| D[Đọc crash log]
    B -->|Infrastructure| E[Thông báo User]

    C --> F{Retry count < 2?}
    F -->|Yes| G[Gửi error log cho AI]
    G --> H[AI generate fix]
    H --> I[Write fixed code]
    I --> J[Re-build]
    J --> K{Build OK?}
    K -->|Yes| L[✅ Continue]
    K -->|No| F

    F -->|No| M[❌ Thông báo User kèm error details]

    D --> N{Auto-recoverable?}
    N -->|Yes: E1,E2,E3,E5,E6,E8-E12| F
    N -->|No: E4,E7,E13,E14| E
```

### 5.3 Security Baseline

| Lĩnh vực | Chuẩn áp dụng | Implementation |
|----------|---------------|----------------|
| **Authentication** | JWT (HS256) | Backend middleware, access + refresh token |
| **Password** | Bcrypt (cost 10) | `golang.org/x/crypto/bcrypt` |
| **SQL Injection** | Parameterized queries | GORM auto-parameterize, không raw SQL |
| **XSS** | React auto-escape | Không dùng `dangerouslySetInnerHTML` |
| **CORS** | Whitelist origins | Gin CORS middleware, chỉ cho phép sandbox FE |
| **Input Validation** | Server-side validation | Gin binding tags (`binding:"required"`) |
| **Environment** | Không hardcode secrets | `.env` file, `os.Getenv()` |
| **Container Isolation** | Docker network isolation | Mỗi project có network riêng |

---

## 6. Acceptance Criteria

### Sprint 1 Done khi:

- [ ] Sandbox image có PostgreSQL 16 client
- [ ] AI có thể generate full-stack app từ mô tả 1 câu
- [ ] Backend Go build thành công trong container
- [ ] Frontend Vite dev server chạy trong container
- [ ] DB schema tự tạo khi project khởi tạo
- [ ] `<guru-exec>` tag hoạt động (chạy command trong container)
- [ ] Error recovery tự fix được `go build` errors (≥ 1 lần)
- [ ] Live preview hiển thị app qua iframe

### Sprint 2 Done khi:

- [ ] UI Chat/Preview layout 30/70
- [ ] 8 trạng thái tracking hiển thị real-time
- [ ] Status bar (FE/BE/DB indicators)
- [ ] Console log panel hoạt động

### Sprint 3 Done khi:

- [ ] Export button tạo `.tar.gz`
- [ ] Zip chứa đủ: docker-compose.yml, 2 Dockerfiles, nginx.conf, README.md
- [ ] Exported app chạy được với `docker compose up`

### Sprint 4 Done khi:

- [ ] Guided Prompt Builder UI
- [ ] Template: Order Management generate + chạy thành công
- [ ] Template: E-commerce Mini generate + chạy thành công
- [ ] E2E: User mô tả → AI generate → preview → export → deploy thành công

---

## 7. Risk Register

| Risk | Impact | Probability | Mitigation |
|------|--------|------------|------------|
| minimax model không đủ mạnh để generate Go code chính xác | Cao | Trung bình | Dùng detailed examples + error recovery. Fallback: switch model |
| Nhiều project chạy đồng thời → hết RAM | Trung bình | Thấp (đã quyết định bỏ giới hạn) | Idle timeout 3h tự dừng container |
| PostgreSQL shared bị bottleneck | Thấp | Thấp | Schema isolation đủ cho MVP |
| AI generate code có security vulnerabilities | Cao | Trung bình | Security baseline trong system prompt + template code đã hardened |
| Export app không chạy được trên máy user | Trung bình | Trung bình | Test trên clean Docker environment, README chi tiết |

---

*Tài liệu này là nguồn tham chiếu chính cho toàn bộ quá trình phát triển module Chat-to-SaaS. Cập nhật sau mỗi Sprint review.*
