# Plan: Nâng cấp UI Generation cho Guru-Mono (Học từ December)

## Phân tích: Tại sao December generate UI tốt đến 90%?

### Bí quyết cốt lõi của December

**1. Full Codebase Context trên MỖI message**
December gọi `getFileContentTree()` đọc NỘI DUNG TOÀN BỘ file (không chỉ tên file) và inject vào system prompt:
```
System prompt + "\n\nCurrent codebase structure and content:\n" + JSON.stringify(allFileContents)
```
→ AI LUÔN biết chính xác code hiện tại trông như thế nào → sửa đổi coherent, không conflict.

**2. Không có Pipeline phức tạp**
December: `User message → AI (with full code) → AI output code → Write files → Hot reload`
Không có: classify → spec → plan → generate → validate. Chỉ 1 bước duy nhất.

**3. Template Next.js + shadcn/ui đã cài sẵn đầy đủ**
AI chỉ cần viết component sử dụng library có sẵn, không cần install gì thêm.

**4. Một model duy nhất: Claude Sonnet 4**
Không multi-model routing. Luôn dùng model tốt nhất cho UI generation.

**5. System prompt ngắn gọn, tập trung vào UI**
Không có hướng dẫn backend, database, API. Chỉ focus vào: layout, components, styling.

### So sánh với Guru hiện tại

| Yếu tố | December | Guru hiện tại | Vấn đề |
|---------|----------|---------------|--------|
| Context | Full file contents | File tree (tên only) + spec | AI không thấy code hiện tại |
| Pipeline | Không có (direct) | 6 bước phức tạp | Chậm, nhiều điểm lỗi |
| Model | Claude Sonnet 4 luôn | Multi-tier (fast/default/premium) | Model rẻ = output kém |
| Prompt | Ngắn, focus UI | 1088 lines + 30+ context files | Quá nhiều noise |
| Template | Next.js + shadcn/ui | React Vite + shadcn/ui | OK, tương đương |

---

## Implementation Plan

### Phase 1: Full Codebase Context (Backend-Go)
**Mục tiêu**: AI nhìn thấy TOÀN BỘ code hiện tại trên mỗi message

**File: `backend-go/internal/routes/containers.go`**
- Endpoint `GET /:containerId/file-content-tree` đã tồn tại (gọi `fileService.getFileContentTree`)
- Cần verify rằng endpoint này trả về nội dung file, không chỉ structure
- Nếu chưa có, tạo endpoint mới đọc toàn bộ file contents (exclude: node_modules, .next, components/ui, bun.lock, package-lock.json, *.ico, images)

**File: `backend-go/internal/services/file.go` hoặc tương đương**
- Thêm function `GetFileContentTree(containerId)` nếu chưa có
- Filter rules (giống December):
  - Skip: `node_modules/`, `.next/`, `components/ui/`, `bun.lock`, `next-env.d.ts`, `package-lock.json`, `postcss.config.mjs`, `favicon.ico`, `.gitignore`, image files
  - Keep: tất cả `.tsx`, `.ts`, `.css`, `.json` (package.json, tsconfig), `.html`
- Batch read files (50 concurrent) cho performance
- Max file size: 10KB per file (skip larger files)

### Phase 2: Simplified "UI Mode" trong AI Service
**Mục tiêu**: Bypass pipeline phức tạp, đi thẳng từ prompt → code

**File: `ai-python/src/api/routes.py`**
- Thêm parameter `mode: "ui"` vào ChatRequest
- Khi `mode == "ui"`:
  1. Fetch full file content tree từ backend-go (endpoint mới hoặc existing)
  2. Build system prompt = `ui_prompt.txt` + full codebase context
  3. Gọi LLM trực tiếp (không qua pipeline orchestrator)
  4. Stream response + execute tool calls (write_file, read_file)
  5. Không classify, không spec, không plan, không validate

**File: `ai-python/src/api/routes.py` - New function `handle_ui_mode()`**
```python
async def handle_ui_mode(request, db_pool, agent_manager):
    # 1. Fetch full codebase content from backend-go
    file_content_tree = await fetch_file_content_tree(request.container_id)

    # 2. Build focused system prompt
    system_prompt = load_ui_prompt() + "\n\nCurrent codebase:\n" + json.dumps(file_content_tree)

    # 3. Load chat history
    history = await load_chat_history(db_pool, request.container_id)

    # 4. Call LLM with tools (write_file, read_file, exec_command)
    # 5. Stream response + execute tools
    # 6. Save to history
```

### Phase 3: UI-Focused System Prompt
**Mục tiêu**: Prompt ngắn gọn, tập trung 100% vào UI/layout quality

**File: `ai-python/instructions/ui_generation.txt`** (MỚI)

Nội dung prompt cần cover:
1. **Role**: "You are an expert UI/UX developer. You build beautiful, functional web interfaces."
2. **Stack**: React 19 + TypeScript + Vite + Tailwind CSS v4 + shadcn/ui (pre-installed)
3. **Available components**: List toàn bộ shadcn/ui components có sẵn trong template
4. **Design rules** (từ `design_system.md` hiện tại - đã rất tốt):
   - Layout rules, spacing, colors
   - Card styling, table styling
   - Empty states, loading states
   - Responsive design
   - Animation guidelines
5. **Output format**: Sử dụng `write_file` tool để viết file
6. **Architecture rules**:
   - Pages in `src/pages/`
   - Components in `src/components/`
   - Router in `src/router.tsx` (createBrowserRouter with basename)
   - `export default function` cho tất cả page components
   - Import path: `@/components/ui/*` cho shadcn
7. **Critical rules**:
   - NO mock data - use useState with empty arrays/objects
   - React hooks MUST be inside components
   - ALL files in ONE response
   - Beautiful, polished UI by default

**KHÔNG include trong prompt**:
- Backend/Go/API instructions
- Database/migration instructions
- Complex pipeline/phase instructions
- IR/Spec schema

### Phase 4: Model Selection
**Mục tiêu**: Luôn dùng model tốt nhất cho UI generation

**File: `ai-python/src/agent/router.py`**
- Khi `mode == "ui"`: luôn return premium tier (`anthropic/claude-sonnet-4`)
- Không cost-optimize cho initial generation

**File: `ai-python/src/config.py`**
- Thêm config `UI_MODEL` override (default: `anthropic/claude-sonnet-4`)

### Phase 5: Frontend - Thêm "UI Mode" option
**Mục tiêu**: User có thể chọn mode tạo app (UI-only vs Full-stack)

**File: `frontend-react/src/app/projects/components/WorkspaceDashboard.tsx`**
- Khi gọi `sendChatMessageStream()`, thêm `pipeline: "ui"` parameter
- Hoặc auto-detect: nếu project chưa có backend → default to UI mode

**File: `frontend-react/src/lib/backend/api.ts`**
- Thêm `mode` parameter vào `sendChatMessageStream()`

**File: `frontend-react/src/app/create/components/ChatInput.tsx`**
- Thêm toggle/dropdown cho mode selection (UI Only / Full-Stack)

### Phase 6: Mobile Preview (Bonus từ December)
**File: `frontend-react/src/app/projects/components/LivePreview.tsx`** (hoặc tương đương)
- Thêm toggle Desktop/Mobile view
- Mobile: iframe 320×680px trong phone frame mockup
- Desktop: iframe full-width

---

## Thứ tự thực hiện (Priority)

### Sprint 1 - Core (Quan trọng nhất)
1. **[P0] Full codebase context** - Phase 1
   - Verify/tạo endpoint `file-content-tree` trên backend-go
   - Modify AI service để fetch và inject full code vào context

2. **[P0] UI Mode bypass** - Phase 2
   - Thêm `mode: "ui"` parameter
   - Handle trực tiếp trong routes.py, skip pipeline

3. **[P0] UI-focused prompt** - Phase 3
   - Viết `ui_generation.txt` ngắn gọn, tập trung
   - Include design system rules + component catalog

### Sprint 2 - Polish
4. **[P1] Premium model cho UI** - Phase 4
5. **[P1] Frontend mode toggle** - Phase 5
6. **[P2] Mobile preview** - Phase 6

---

## Files cần thay đổi

| File | Thay đổi | Priority |
|------|----------|----------|
| `ai-python/src/api/routes.py` | Thêm UI mode handler | P0 |
| `ai-python/instructions/ui_generation.txt` | MỚI - UI-focused prompt | P0 |
| `ai-python/src/agent/factory.py` | Fetch file content tree, build UI context | P0 |
| `ai-python/src/agent/router.py` | Premium model cho UI mode | P1 |
| `ai-python/src/config.py` | UI_MODEL config | P1 |
| `backend-go/internal/routes/containers.go` | Verify file-content-tree endpoint | P0 |
| `frontend-react/src/lib/backend/api.ts` | Thêm mode parameter | P1 |
| `frontend-react/src/app/projects/components/WorkspaceDashboard.tsx` | UI mode toggle | P1 |

---

## Expected Outcome
- User nhập prompt → AI generate toàn bộ UI code trong 1 response
- Code được write vào container → Hot reload → Preview ngay
- Chất lượng UI tương đương December (~90% preview được)
- Thời gian response nhanh hơn (không qua pipeline 6 bước)
- Non-tech users chỉ thấy chat + preview, không cần biết API/DB
