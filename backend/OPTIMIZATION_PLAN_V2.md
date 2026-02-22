# Backend Optimization Plan V2 – Post-Implementation Review

## Current Status (After V1 Fixes)

| Metric | Before | After V1 | Change | Target |
|--------|--------|----------|--------|--------|
| CPU | 30.96% | 6.41% | ✅ -79% | < 5% idle |
| Memory | 4.51GB (59.5%) | 3.80GB (50.1%) | ⚠️ -16% | < 2GB (< 26%) |
| Disk I/O Write | 1.01GB | 158MB | ✅ -84% | < 100MB |
| Net I/O | 20MB / 39.7MB | 777kB / 13.4MB | ✅ -96% / -66% | OK |
| PIDs | 314 | 277 | ✅ -12% | < 100 |

### V1 Fixes Implemented ✅
1. LRU eviction on `chatSessions` (MAX_SESSIONS=50)
2. Message trimming (MAX_SESSION_MESSAGES=50)
3. Strip base64 attachment data after DB persist
4. MAX_CONCURRENT_PROCESSES=5 with oldest eviction
5. Lazy process recovery (register all, start up to 5)
6. Graceful shutdown (SIGTERM/SIGINT)
7. ContextLoader caching (warm at startup, no more `readFileSync` per-request)
8. TTL cache for context (30s per containerId)
9. File size limit (200KB) in `walkWithContent`
10. Multi-stage Dockerfile
11. Access-Control-Max-Age: 3600
12. Body parser limit 50MB → 10MB
13. Config env var with fallback warning

---

## 🔴 Why Memory is Still 3.8GB

### Primary Cause: Child Next.js Dev Servers (~200-500MB each)

The biggest memory consumer is NOT the Node.js backend itself — it's the **child processes** (`pnpm dev`) spawned for each project. Each Next.js dev server typically uses:
- 200-400MB for the Node.js process
- Additional memory for webpack/turbopack compilation cache

With `MAX_CONCURRENT_PROCESSES = 5`, worst case = **2.5GB just from child processes**.

The backend's own heap (Express + OpenAI client + in-memory maps) is likely only ~300-500MB.

### Secondary Causes

1. **Session loading pulls 200 messages from DB** — each message can be 10-50KB
2. **`getFileContentTree` endpoint still loads entire projects** into memory
3. **Duplicate LLM calls** — tool call mechanism triggers 2nd full API call
4. **No idle process cleanup** — dev servers run forever even if unused

---

## Proposed Changes (Priority Order)

### Priority 1: Idle Process Cleanup (Est. -1-2GB RAM) 🔴

#### [MODIFY] `src/services/process.ts`

**Problem**: Dev servers (`pnpm dev`) run indefinitely once started. If a user hasn't accessed a project in hours, that server is wasting 200-500MB RAM.

**Solution**: Add idle timeout — stop dev servers not accessed in 30 minutes. They auto-restart on next request via `ensureProcessRunning()`.

```typescript
// Add to ProcessInfo
lastAccessedAt: string; // updated on every ensureProcessRunning / proxy call

// Track access
function touchProcess(id: string) {
  const info = processes.get(id);
  if (info) info.lastAccessedAt = new Date().toISOString();
}

// Periodic cleanup (every 5 minutes)
const IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes

setInterval(() => {
  const now = Date.now();
  for (const [id, info] of processes) {
    if (info.status !== 'running' || !info.proc) continue;
    const lastAccess = new Date(info.lastAccessedAt).getTime();
    if (now - lastAccess > IDLE_TIMEOUT_MS) {
      console.log(`[process] Stopping idle process ${id.slice(0, 8)} (idle ${Math.round((now - lastAccess) / 60000)}m)`);
      stopProcess(id);
    }
  }
}, 5 * 60 * 1000);
```

**Impact**: If 3 out of 5 processes are idle → saves 600MB-1.5GB immediately.

---

### Priority 2: Reduce Session Memory Footprint (Est. -200-500MB) ⚠️

#### [MODIFY] `src/services/llm.ts`

**Problem 1**: `getOrCreateChatSession()` loads up to 200 messages from DB. Each assistant message can be 10-50KB of generated code. That's 2-10MB per session × 50 sessions = **100-500MB**.

**Solution**: Only load last 20 messages for context, not 200. The DB has the full history — the in-memory session only needs enough for LLM context window.

```typescript
// Change in getOrCreateChatSession:
const dbMessages = await messageRepo.findBySessionId(dbSession.id, {
  limit: 20,  // was 200 — LLM only needs recent context
});
```

**Problem 2**: The `contextCache` Map stores full system prompts (80KB+ each) for up to 20 containers. That's ~1.6MB. Not huge, but the TTL should also evict on memory pressure.

**Solution**: Reduce max cache size from 20 to 10, and reduce TTL from 30s to 15s.

---

### Priority 3: Eliminate Duplicate LLM Calls (Cost + Latency) ⚠️

#### [MODIFY] `src/services/llm.ts` — `sendMessage()` and `sendMessageStream()`

**Problem**: When the LLM response contains `<load_examples>` tags, the system makes a **2nd full API call**. But `buildIntelligentSystemPrompt()` already pre-loads relevant examples via `analyzeUserRequest()` BEFORE the first call. So the tool call mechanism is largely redundant — the context is already there.

**Solution**: Remove the 2nd LLM call entirely. The pre-analysis in `buildIntelligentSystemPrompt()` already covers the same use case. If the LLM asks for examples that weren't pre-loaded, just append the content and let the client retry, rather than doubling API cost automatically.

```typescript
// In sendMessage() and sendMessageStream(), after getting assistant response:
const toolProcessing = processToolCalls(assistantContent);
if (toolProcessing.hasToolCalls) {
  // Instead of making a 2nd API call, just strip the tool tags
  assistantContent = cleanAssistantResponse(assistantContent);
  // The pre-loaded context in buildIntelligentSystemPrompt already covered this
}
```

**Impact**: 
- Halves API cost on tool-triggered requests
- Reduces latency by 3-10s per request
- Reduces memory usage (no 2nd prompt in memory)

---

### Priority 4: Deprecate `getFileContentTree` Endpoint ⚠️

#### [MODIFY] `src/routes/containers.ts` + `src/services/file.ts`

**Problem**: The `/file-content-tree` endpoint still exists and reads ALL file contents into memory at once. Even with the 200KB per-file limit, a project with 100 files × 200KB = **20MB per request** loaded into memory and serialized to JSON.

**Solution**: Add caching, pagination, or deprecate entirely.

```typescript
// Option A: Deprecate with warning (recommended)
router.get("/:containerId/file-content-tree", requireAuth, async (req, res) => {
  res.status(410).json({
    success: false,
    error: "This endpoint is deprecated. Use /file-tree + /file for selective reads.",
    migration: "GET /:containerId/file-tree for structure, GET /:containerId/file?path=... for content"
  });
});

// Option B: Add max file count limit
const MAX_CONTENT_TREE_FILES = 30;
```

---

### Priority 5: Add Memory Monitoring Endpoint 🟡

#### [MODIFY] `src/index.ts`

**Problem**: No visibility into actual Node.js heap usage vs child process memory. Can't track if optimizations are working without restarting + checking docker stats.

**Solution**: Add a `/health/memory` endpoint.

```typescript
app.get("/health/memory", async (_req, res) => {
  const mem = process.memoryUsage();
  const processList = await processService.listProjectProcesses();
  
  res.json({
    heap: {
      used: `${(mem.heapUsed / 1024 / 1024).toFixed(1)}MB`,
      total: `${(mem.heapTotal / 1024 / 1024).toFixed(1)}MB`,
      rss: `${(mem.rss / 1024 / 1024).toFixed(1)}MB`,
      external: `${(mem.external / 1024 / 1024).toFixed(1)}MB`,
    },
    sessions: {
      active: chatSessions.size,
      maxAllowed: MAX_SESSIONS,
    },
    processes: {
      total: processList.length,
      running: processList.filter(p => p.status === 'running').length,
      maxConcurrent: MAX_CONCURRENT_PROCESSES,
    },
    contextCache: {
      entries: contextCache.size,
    },
    uptime: `${(process.uptime() / 3600).toFixed(1)}h`,
  });
});
```

---

### Priority 6: Reduce Verbose Logging 🟡

#### [MODIFY] Multiple files

**Problem**: Every stream chunk, every context analysis, every file read is logged. In production with `bun`, this creates GC pressure from string concatenation and I/O overhead.

**Solution**: Add log levels. Only log important events in production.

```typescript
// Add to config.ts
const LOG_LEVEL = process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'production' ? 'info' : 'debug');

const isDebug = LOG_LEVEL === 'debug';

// Replace verbose logs
if (isDebug) console.log(`[sendMessageStream] Raw chunk #${chunkCount}: ...`);
```

**Key logs to remove/downgrade in production:**
- `[sendMessageStream] Raw chunk #N` — logged for EVERY chunk (llm.ts:714)
- `Analyzing user request for context loading:` — every message (contextLoader.ts:83)
- `Loading example file:` / `Loading context file:` — every match (contextLoader.ts)
- `Building system prompt with intelligent example loading` (llm.ts:180)

---

### Priority 7: Export Service Optimization 🟡

#### [MODIFY] `src/services/export.ts`

**Problem**: `exportProjectCode()` does `pnpm build` (which spins up a full build process consuming 500MB+ RAM temporarily), then copies the ENTIRE project to a temp directory (doubling disk usage), then zips it.

**Solution**: 
1. Skip `pnpm build` — export source code only, let the user build locally
2. Use `zip` directly on the project directory with exclusions instead of copying

```typescript
export async function exportProjectCode(id: string): Promise<Buffer> {
  const projectPath = processService.getProjectPath(id);
  if (!projectPath) throw new Error("Project not found");

  const zipPath = `/tmp/export-${id}-${Date.now()}.zip`;

  try {
    // Zip directly without copying or building
    await execAsync(
      `zip -r ${zipPath} . -x "node_modules/*" ".next/*" "*.DS_Store"`,
      { cwd: projectPath }
    );
    const zipBuffer = await fs.readFile(zipPath);
    await fs.rm(zipPath, { force: true });
    return zipBuffer;
  } catch (error) {
    await fs.rm(zipPath, { force: true }).catch(() => {});
    throw new Error(`Export failed: ${error instanceof Error ? error.message : "Unknown error"}`);
  }
}
```

**Impact**: Eliminates ~500MB RAM spike + ~200MB disk during export.

---

### Priority 8: Request Timeout for LLM Calls 🟡

#### [MODIFY] `src/services/llm.ts`

**Problem**: If OpenRouter/OpenAI hangs, the request holds memory + connection indefinitely. No timeout.

**Solution**: Add AbortController with 120s timeout.

```typescript
const controller = new AbortController();
const timeout = setTimeout(() => controller.abort(), 120_000);

try {
  const stream = await openai.chat.completions.create({
    model: config.aiSdk.model,
    messages: openaiMessages,
    stream: true,
  }, { signal: controller.signal });
  // ... process stream
} finally {
  clearTimeout(timeout);
}
```

---

### Priority 9: Database Connection Pool Tuning 🟢

#### [MODIFY] `src/db/index.ts`

**Problem**: Pool size `max: 10` connections. Each postgres connection uses ~5-10MB of server memory. With only a few concurrent users, this is wasteful.

**Solution**: Reduce to 5, add lifecycle hooks.

```typescript
const sql = postgres(connectionString, {
  max: 5,           // reduced from 10
  idle_timeout: 30, // increased from 20 — keep connections longer
  connect_timeout: 10,
  max_lifetime: 60 * 30, // 30 min max lifetime per connection
});
```

---

### Priority 10: Security — Remove Hardcoded API Key 🟢

#### [MODIFY] `config.ts`

**Problem**: API key `sk-or-v1-bcd6...` is still hardcoded as fallback. Even with the env var warning, this is a security risk if the repo is public or shared.

**Solution**: Fail startup if env var is not set (except in development).

```typescript
const apiKey = process.env.OPENROUTER_API_KEY;

if (!apiKey) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error("[config] FATAL: OPENROUTER_API_KEY is required in production");
  }
  console.warn("[config] ⚠️  OPENROUTER_API_KEY not set. LLM features disabled.");
}
```

---

## Implementation Order

| # | Task | Effort | RAM Impact | Risk |
|---|------|--------|------------|------|
| 1 | Idle process cleanup | 30 min | **-1~2GB** | Low — auto-restarts on access |
| 2 | Reduce session message loading | 10 min | **-200~500MB** | Low — DB retains full history |
| 3 | Eliminate duplicate LLM calls | 20 min | Indirect (cost) | Medium — verify pre-analysis covers all cases |
| 4 | Deprecate `file-content-tree` | 10 min | **-20MB/req** | Medium — check if frontend uses it |
| 5 | Memory monitoring endpoint | 15 min | None | None |
| 6 | Reduce verbose logging | 15 min | **-50MB** GC | None |
| 7 | Export without build+copy | 15 min | **-500MB** spike | Low |
| 8 | LLM request timeout | 10 min | Prevents leaks | None |
| 9 | DB pool tuning | 5 min | **-25~50MB** | None |
| 10 | Remove hardcoded API key | 5 min | None | Needs .env setup |

**Total estimated time**: ~2.5 hours  
**Expected memory after all fixes**: ~1.5-2GB (down from 3.8GB)

---

## Verification Plan

### Before Starting
```bash
docker stats --no-stream guru-ai-be
# Record baseline: 3.8GB / 50.1%
```

### After Each Priority
```bash
# Check memory after idle cleanup (Priority 1)
docker exec guru-ai-be curl -s localhost:9933/health/memory | jq .

# Stress test: send 30 chat messages, check memory stability
for i in $(seq 1 30); do
  curl -X POST localhost:9933/chat/<containerId>/messages \
    -H "Content-Type: application/json" \
    -d '{"message": "hello", "stream": false}'
done
docker stats --no-stream guru-ai-be
```

### Success Criteria
- [ ] Memory < 2GB at idle with ≤ 2 active projects
- [ ] Memory stays stable after 30+ consecutive messages (no unbounded growth)
- [ ] Idle projects auto-stopped after 30 min
- [ ] Export doesn't spike RAM
- [ ] `/health/memory` shows heap < 500MB

---

## User Review Required

> [!IMPORTANT]
> **Priority 3 (Eliminate duplicate LLM calls)**: The `<load_examples>` tool call mechanism triggers a 2nd full API call. Since `buildIntelligentSystemPrompt()` already pre-loads context via `analyzeUserRequest()`, this may be redundant. Removing it **halves API cost** on those requests. However, confirm that the pre-analysis catches all needed examples — otherwise the LLM won't get the context it asked for.

> [!IMPORTANT]
> **Priority 4 (Deprecate file-content-tree)**: Need to verify if the frontend uses the `/file-content-tree` endpoint. If it does, we need to update the frontend to use `/file-tree` + selective `/file` reads instead.

> [!WARNING]
> **Priority 1 (Idle timeout = 30 min)**: Idle projects will be stopped and take ~5-10s to cold-start on next access. Is 30 minutes an acceptable idle timeout? Alternatives: 15 min (more aggressive) or 60 min (more lenient).

> [!CAUTION]
> **Priority 10 (API key)**: The hardcoded key `sk-or-v1-bcd6...` should be **rotated immediately** after moving to env-only. It's been committed to git history.
