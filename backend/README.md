# backend

This README explains the backend in depth so it is easy to extend and implement new features.

## 1) Services mechanism (backend/src/services)

### Overview
- Services implement core logic: project/container lifecycle, file operations, dependency management, export, AI prompt assembly, and response parsing.
- Services are invoked by routes in [src/routes/](src/routes) and by the AI pipeline in [src/services/llm.ts](src/services/llm.ts).

### Service list and responsibilities

#### 1. process.ts (dev server + project folder)
- Creates a workspace per container at `/tmp/process-apps/{id}`.
- `createProcess(id)`:
	- `git clone` the `guru-nextjs-template` into the container folder.
	- `pnpm install` dependencies.
	- start `pnpm dev` on a free port (get-port).
	- wait for readiness using `waitForServerReady()` (HTTP polling).
- `startProcess(id)`/`stopProcess(id)`: start or stop a dev server.
- `deleteProcess(id)`: kill process and remove project directory (even after restart).
- `probeProcessReady(id)`: readiness check via memory flag or HTTP probe.

#### 2. file.ts (file system API for a container)
- Resolves the project root using `processService.getProjectPath(id)`.
- `getFileTree()` and `getFileContentTree()` read the project tree (with or without content).
- CRUD helpers: `readFile`, `writeFile`, `renameFile`, `removeFile`.
- Ignores `node_modules`, `.next`, `.git`.
- `resolveFilePath()` prevents doubled base path issues.

#### 3. package.ts (dependency management + build)
- `addDependency(id, packageName, isDev)` runs `pnpm add` in the project.
- `buildProject(id)` runs `pnpm build`.

#### 4. project.ts (project metadata)
- Persists metadata in `backend/data/projects.json`.
- CRUD: `createProject`, `getProject`, `getAllProjects`, `updateProject`, `deleteProject`.
- Supports lookups by `projectId` or `containerId`.

#### 5. export.ts (export project as zip)
- `exportProjectCode(id)`:
	- runs `pnpm build` first.
	- copies the project to a temp folder, removing `node_modules` and `.next`.
	- zips the folder for download.

#### 6. contextLoader.ts (instruction and example loading)
- Analyzes the user message for trigger keywords.
- Loads:
	- core instructions: `guru_core.txt`.
	- examples/context: `instructions/examples/*` and `instructions/context/*`.
- `assemblePromptWithExamples()` merges core + requested examples/context.
- `getFallbackPrompt()` loads `utils/prompt.txt` if core instructions fail.

#### 7. toolProcessor.ts (AI tool calls)
- Parses `<load_examples>` tags from the AI response.
- If present, calls `contextLoader.assemblePromptWithExamples()` to load extra context.
- `cleanAssistantResponse()` strips tool tags from output.

#### 8. responseProcessor.ts (Guru commands)
- Parses `<guru-*>` tags:
	- `<guru-write file_path="...">...</guru-write>`
	- `<guru-rename from="..." to="..." />`
	- `<guru-delete file_path="..." />`
	- `<guru-add-dependency package="..." />`
- `executeGuruCommands()` invokes `fileService`/`packageService`.
- `processGuruResponse()` returns cleaned text and execution results.

## 2) AI mechanism (chat + context + tools + commands)

### Chat flow
- Entry point: [src/routes/chat.ts](src/routes/chat.ts).
- `POST /chat/:containerId/messages`:
	- non-stream: calls `llm.sendMessage()`.
	- stream (SSE): calls `llm.sendMessageStream()` and emits chunks.
- Chat sessions are stored in memory (Map) per `containerId`.

### System prompt construction (smart context)
- In [src/services/llm.ts](src/services/llm.ts):
	- `prepareContext()` reads the file tree via `fileService.getFileTree()`.
	- `buildSmartContext()`:
		- filters files using `FORBIDDEN_PATTERNS`.
		- prioritizes important files (package.json, configs, layout, page, lib, components).
		- reads file content within `MAX_CONTEXT_CHARS` and `MAX_SINGLE_FILE_CHARS`.
		- extracts dependencies from `package.json`.
- `buildIntelligentSystemPrompt()`:
	- analyzes the user message via `contextLoader.analyzeUserRequest()`.
	- auto-loads examples/context when trigger keywords match.
	- merges core instructions + context + dependencies + file tree + file contents.

### Tool calls (dynamic instruction loading)
- The model can emit `<load_examples>` tags.
- `toolProcessor.processToolCalls()`:
	- parses example/context lists.
	- loads more content via `contextLoader`.
	- re-queries OpenAI with an enhanced prompt.

### Guru commands (apply code changes)
- After the final response, `processGuruResponse()`:
	- parses `<guru-*>` tags.
	- executes file operations or dependency changes.
	- returns cleaned text to the client.

### Attachments
- `sendMessage()` and `sendMessageStream()` support attachments:
	- images: sent as base64 `image_url`.
	- documents: decoded and appended as text.

### AI health check
- Endpoint in [src/index.ts](src/index.ts): `GET /health/ai`.
- Sends a small streaming request to verify API connectivity and model access.

## 3) API reference (backend)

Base URL: `http://localhost:9933`

### Health

#### GET /health/ai
Checks AI API connectivity and returns basic diagnostics.

Example response:
```json
{
	"success": true,
	"elapsed": "120ms",
	"model": "gpt-4.1",
	"baseUrl": "https://api.openai.com/v1",
	"content": "Hello",
	"chunkCount": 6,
	"finishReason": "stop",
	"rawChunks": ["{...}", "{...}"]
}
```

### Containers (projects)

#### GET /containers
Lists all containers with metadata merged from projects.json.

Example response:
```json
{
	"success": true,
	"containers": [
		{
			"id": "project-uuid",
			"containerId": "container-uuid",
			"status": "running",
			"port": 3001,
			"ready": true,
			"url": "http://localhost:3001",
			"pid": 12345,
			"createdAt": "2026-02-10T10:00:00.000Z",
			"name": "My Project",
			"description": "Demo",
			"category": "general",
			"projectId": "project-uuid"
		}
	]
}
```

#### POST /containers/create
Creates a container and optional metadata.

Request body:
```json
{
	"name": "My Project",
	"description": "Demo",
	"category": "general",
	"stream": false
}
```

Response (non-stream):
```json
{
	"success": true,
	"containerId": "container-uuid",
	"projectId": "project-uuid",
	"container": {
		"id": "project-uuid",
		"containerId": "container-uuid",
		"status": "running",
		"port": 3001,
		"url": "http://localhost:3001",
		"createdAt": "2026-02-10T10:00:00.000Z",
		"type": "Next.js App"
	}
}
```

Streamed response (SSE) emits progress logs and ends with `type: complete`.

#### POST /containers/:containerId/start
Starts a dev server for a container.

#### POST /containers/:containerId/stop
Stops a dev server for a container.

#### DELETE /containers/:containerId
Deletes a container and its project metadata.

#### GET /containers/:containerId/ready
Checks whether the dev server is ready.

#### GET /containers/:containerId/files
Lists files in a directory.

Query params:
- `path` (default: `/app/my-nextjs-app`)

#### GET /containers/:containerId/file-tree
Returns a hierarchical file tree.

#### GET /containers/:containerId/file-content-tree
Returns a file tree with file contents.

#### GET /containers/:containerId/file
Reads a file by path.

Query params:
- `path` (required)

#### PUT /containers/:containerId/files
Writes a file.

Request body:
```json
{
	"path": "src/app/page.tsx",
	"content": "export default function Page() { return null; }"
}
```

#### PUT /containers/:containerId/files/rename
Renames a file.

Request body:
```json
{
	"oldPath": "src/app/page.tsx",
	"newPath": "src/app/home/page.tsx"
}
```

#### DELETE /containers/:containerId/files
Deletes a file.

Request body:
```json
{
	"path": "src/app/home/page.tsx"
}
```

#### POST /containers/:containerId/dependencies
Installs a dependency.

Request body:
```json
{
	"packageName": "zod",
	"isDev": false
}
```

#### GET /containers/:containerId/export
Builds and downloads a zip of the project.

### Chat (AI)

#### POST /chat/:containerId/messages
Sends a message to the AI (streaming or non-streaming).

Request body:
```json
{
	"message": "Create a pricing page",
	"attachments": [],
	"stream": false
}
```

Response (non-stream):
```json
{
	"success": true,
	"userMessage": {
		"id": "user-...",
		"role": "user",
		"content": "Create a pricing page",
		"timestamp": "2026-02-10T10:00:00.000Z"
	},
	"assistantMessage": {
		"id": "assistant-...",
		"role": "assistant",
		"content": "Here is a plan...",
		"timestamp": "2026-02-10T10:00:01.000Z"
	}
}
```

Streaming response (SSE):
- Emits `type: user`, `type: assistant`, `type: tool_processing`, then `type: done`.
- Each chunk is `data: { ... }` followed by a blank line.

#### GET /chat/:containerId/messages
Returns the current chat session messages for a container.

---

Suggested quick entry points:
- AI core: [src/services/llm.ts](src/services/llm.ts)
- Tool/command parsing: [src/services/toolProcessor.ts](src/services/toolProcessor.ts), [src/services/responseProcessor.ts](src/services/responseProcessor.ts)
- File/process management: [src/services/file.ts](src/services/file.ts), [src/services/process.ts](src/services/process.ts)
