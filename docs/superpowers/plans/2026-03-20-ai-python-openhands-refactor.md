# AI-Python OpenHands Refactor — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace ai-python's custom infrastructure (LLM client, multi-agent pipeline, guru-tags parser, session management) with LiteLLM + native function calling, add multi-model routing via OpenRouter, while maintaining exact backward compatibility with frontend SSE events and backend-go API calls.

**Architecture:** Single agent loop using LiteLLM for multi-provider LLM access with native tool-use (function calling). Custom tools proxy to backend-go. FastAPI server streams SSE events to frontend. ModelRouter selects LLM tier (fast/default/premium) per request. Conversation history persisted to PostgreSQL.

**Tech Stack:** Python 3.12+, LiteLLM, FastAPI, httpx, asyncpg, pgvector

**Design Decision — LiteLLM directly vs OpenHands SDK:**
The original spec mentioned OpenHands SDK. After review, we use LiteLLM directly because:
1. OpenHands SDK adds abstraction layers (Agent, Conversation, Workspace) designed for generic coding agents — GURU's use case is more specific (tools proxy to backend-go, not local filesystem)
2. LiteLLM IS what OpenHands uses internally for LLM access — we get the same multi-provider support
3. Fewer dependencies = simpler deployment, less surface for breaking changes
4. Our custom tool dispatch is straightforward (~50 lines) and doesn't need OpenHands' Pydantic Action/Observation machinery

**Spec:** `docs/superpowers/specs/2026-03-20-ai-python-openhands-refactor-design.md`

---

## File Structure

### New files to create

```
ai-python/
├── src/
│   ├── agent/
│   │   ├── __init__.py
│   │   ├── factory.py          # Creates GURU Agent with tools + system prompt
│   │   └── router.py           # Multi-model routing logic (fast/default/premium)
│   ├── tools/
│   │   ├── __init__.py
│   │   ├── base.py             # Shared base: BackendGoTool with httpx client
│   │   ├── write_file.py       # WriteFileTool → backend-go PUT /files (new files, full rewrites)
│   │   ├── read_file.py        # ReadFileTool → backend-go GET /file
│   │   ├── edit_file.py        # EditFileTool → read + search-replace + write (token-saver)
│   │   ├── list_files.py       # ListFilesTool → backend-go GET /file-tree
│   │   ├── exec_command.py     # ExecCommandTool → backend-go POST /exec
│   │   ├── add_dependency.py   # AddDependencyTool → backend-go POST /dependencies
│   │   ├── complete_phase.py   # CompletePhaseTool → backend-go PATCH /phases/{key}
│   │   └── knowledge.py        # KnowledgeSearchTool → pgvector search
│   ├── bridge/
│   │   ├── __init__.py
│   │   ├── sse.py              # Agent events → SSE stream (backward-compatible)
│   │   └── recovery.py         # Build recovery: post-tool-exec error detection
│   └── prompts/
│       └── loader.py           # Load guru_core.txt + dynamic context per request
```

### Files to modify

```
ai-python/
├── pyproject.toml              # Add openhands-sdk, remove tiktoken/tenacity
├── Dockerfile                  # Update pip install
├── .env.example                # Add MODEL_* env vars
├── src/
│   ├── main.py                 # Simplified lifespan, new dependency wiring
│   ├── api/
│   │   └── routes.py           # Rewrite to use LiteLLM agent loop
│   └── api/
│       └── websocket.py        # Keep, minor updates for new stream registry
```

### Files to keep unchanged

```
ai-python/
├── instructions/               # ALL files kept as-is
│   ├── guru_core.txt
│   ├── examples/
│   └── context/
├── src/
│   ├── clients/
│   │   └── backend_go.py       # Keep — used by custom tools
│   └── knowledge/
│       └── store.py            # Keep — used by KnowledgeSearchTool
```

### Files to delete (after all tasks complete)

```
ai-python/src/
├── llm/                        # Entire directory (LiteLLM replaces)
│   └── client.py
├── agents/                     # Entire directory (single agent replaces pipeline)
│   ├── orchestrator.py
│   └── prompts/
│       ├── pm.py
│       ├── architect.py
│       └── engineer.py
├── tools/
│   ├── parser.py               # Guru-tag regex parser (native tool-use replaces)
│   ├── executor.py             # Old tool executor
│   ├── registry.py             # Old tool registry
│   └── plugins/                # Old plugins directory
│       ├── filesystem.py
│       ├── exec_plugin.py
│       └── sandbox.py
├── memory/                     # Entire directory (DB-backed conversation replaces)
│   ├── session.py
│   └── condenser.py
├── ir/                         # Entire directory (over-engineered, removed)
│   ├── schema.py
│   └── contract_generator.py
├── pipeline/
│   └── state_machine.py        # Removed (simplified phase tracking)
├── events/
│   ├── types.py                # Replaced by bridge/sse.py
│   └── bus.py                  # Replaced by bridge/sse.py
```

---

## Phase 1: Foundation (Tasks 1-4)

Build the core components that everything else depends on.

### Task 1: Update Dependencies

**Files:**
- Modify: `ai-python/pyproject.toml`
- Modify: `ai-python/.env.example`

- [ ] **Step 1: Read current pyproject.toml**

```bash
cat ai-python/pyproject.toml
```

- [ ] **Step 2: Update pyproject.toml — add LiteLLM, add model env vars**

Add to `[project.dependencies]`:
```toml
"litellm>=1.40.0",
```

Remove (LiteLLM handles retries internally, token counting not needed):
```toml
"tiktoken",
"tenacity",
```

Keep all other deps (fastapi, uvicorn, httpx, asyncpg, pgvector, pydantic).

- [ ] **Step 3: Update .env.example with model configuration**

Add these variables:
```env
# Model routing (OpenRouter)
OPENROUTER_API_KEY=sk-or-your-key
MODEL_FAST=google/gemini-2.0-flash-001
MODEL_DEFAULT=google/gemini-2.5-flash
MODEL_PREMIUM=anthropic/claude-sonnet-4
```

- [ ] **Step 4: Install dependencies**

```bash
cd ai-python && pip install -e .
```

Verify: `python -c "from litellm import acompletion; print('OK')"`

- [ ] **Step 5: Commit**

```bash
git add ai-python/pyproject.toml ai-python/.env.example
git commit -m "chore: add openhands-sdk deps, add model routing env vars"
```

---

### Task 2: Model Router

**Files:**
- Create: `ai-python/src/agent/__init__.py`
- Create: `ai-python/src/agent/router.py`

- [ ] **Step 1: Create agent package**

`ai-python/src/agent/__init__.py`:
```python
# Imports added incrementally as modules are created.
# After Task 2: ModelRouter available
# After Task 5: create_agent available
```

NOTE: This file will be updated in Task 5 to add the `create_agent` import. For now, leave it minimal to avoid forward dependency.

- [ ] **Step 2: Implement ModelRouter**

`ai-python/src/agent/router.py`:
```python
import os
from dataclasses import dataclass


@dataclass
class ModelTier:
    name: str
    model_id: str


class ModelRouter:
    """Selects LLM model based on task complexity and retry count."""

    def __init__(self):
        self.fast = ModelTier(
            name="fast",
            model_id=os.getenv("MODEL_FAST", "google/gemini-2.0-flash-001"),
        )
        self.default = ModelTier(
            name="default",
            model_id=os.getenv("MODEL_DEFAULT", "google/gemini-2.5-flash"),
        )
        self.premium = ModelTier(
            name="premium",
            model_id=os.getenv("MODEL_PREMIUM", "anthropic/claude-sonnet-4"),
        )

    # Vietnamese + English keywords for edit detection
    _EDIT_KEYWORDS = [
        "sửa", "đổi", "fix", "change", "update", "thêm", "xóa",
        "color", "màu", "rename", "move", "remove", "delete",
        "chỉnh", "thay", "bỏ", "ẩn", "hiện",
    ]

    def select(
        self,
        message: str,
        file_count: int = 0,
        retry_count: int = 0,
    ) -> ModelTier:
        """Select model tier based on task characteristics.

        Args:
            message: User's message text
            file_count: Number of files in the project
            retry_count: How many times this request has been retried
        """
        # Escalation: cheaper model failed twice → premium
        if retry_count >= 2:
            return self.premium

        # Small edit: short message + existing project + edit-like keywords
        has_files = file_count > 3
        is_short = len(message) < 150
        msg_lower = message.lower()
        is_edit = any(kw in msg_lower for kw in self._EDIT_KEYWORDS)

        if has_files and is_short and is_edit:
            return self.fast

        # Default: full code generation
        return self.default
```

- [ ] **Step 3: Verify module imports**

```bash
cd ai-python && python -c "from src.agent.router import ModelRouter; r = ModelRouter(); print(r.select('Tạo app quản lý kho').model_id)"
```

Expected: prints the default model ID (e.g., `google/gemini-2.5-flash`)

- [ ] **Step 4: Commit**

```bash
git add ai-python/src/agent/
git commit -m "feat: add ModelRouter with fast/default/premium tiers"
```

---

### Task 3: Custom Tools (backend-go proxies)

**Files:**
- Create: `ai-python/src/tools/__init__.py` (new version)
- Create: `ai-python/src/tools/base.py`
- Create: `ai-python/src/tools/write_file.py`
- Create: `ai-python/src/tools/read_file.py`
- Create: `ai-python/src/tools/list_files.py`
- Create: `ai-python/src/tools/exec_command.py`
- Create: `ai-python/src/tools/add_dependency.py`
- Create: `ai-python/src/tools/complete_phase.py`
- Create: `ai-python/src/tools/knowledge.py`

**Important:** The current `ai-python/src/tools/` directory has old files (parser.py, executor.py, registry.py, plugins/). We create new files alongside them first, then delete old files in the cleanup phase.

- [ ] **Step 1: Create tools base with shared httpx client**

`ai-python/src/tools/base.py`:
```python
"""Base class for tools that proxy to backend-go."""
import httpx
from typing import Optional


class BackendGoClient:
    """Shared HTTP client for backend-go API calls.

    All tools use this to communicate with the container management service.
    """

    def __init__(self, base_url: str):
        self.base_url = base_url.rstrip("/")
        self._client: Optional[httpx.AsyncClient] = None

    async def get_client(self) -> httpx.AsyncClient:
        if self._client is None or self._client.is_closed:
            self._client = httpx.AsyncClient(
                base_url=self.base_url,
                timeout=60.0,
            )
        return self._client

    async def close(self):
        if self._client and not self._client.is_closed:
            await self._client.aclose()

    def _headers(self, auth_token: Optional[str] = None) -> dict:
        headers = {"Content-Type": "application/json"}
        if auth_token:
            headers["Authorization"] = f"Bearer {auth_token}"
        return headers
```

- [ ] **Step 2: Implement WriteFileTool**

`ai-python/src/tools/write_file.py`:
```python
"""WriteFileTool — writes a file to the user's project container via backend-go."""
from dataclasses import dataclass
from .base import BackendGoClient


@dataclass
class WriteFileAction:
    """Write content to a file in the project."""
    file_path: str  # Path relative to project root (e.g., "src/App.tsx")
    content: str    # Complete file content


@dataclass
class WriteFileResult:
    success: bool
    message: str


class WriteFileTool:
    """Writes a file to the user's container via backend-go PUT /containers/{id}/files."""

    name = "write_file"
    description = (
        "Write content to a file in the user's project. "
        "The file_path is relative to project root (e.g., 'src/App.tsx', 'backend/main.go'). "
        "Always write the COMPLETE file content — never partial updates."
    )

    def __init__(self, client: BackendGoClient):
        self.client = client

    async def execute(
        self,
        container_id: str,
        auth_token: str,
        action: WriteFileAction,
    ) -> WriteFileResult:
        try:
            http = await self.client.get_client()
            resp = await http.put(
                f"/containers/{container_id}/files",
                json={"path": action.file_path, "content": action.content},
                headers=self.client._headers(auth_token),
            )
            if resp.status_code < 400:
                return WriteFileResult(success=True, message=f"Wrote {action.file_path}")
            return WriteFileResult(
                success=False,
                message=f"Failed to write {action.file_path}: HTTP {resp.status_code}",
            )
        except Exception as e:
            return WriteFileResult(success=False, message=f"Error writing file: {e}")

    def to_openai_tool(self) -> dict:
        """Return OpenAI-compatible tool definition for LLM function calling."""
        return {
            "type": "function",
            "function": {
                "name": self.name,
                "description": self.description,
                "parameters": {
                    "type": "object",
                    "properties": {
                        "file_path": {
                            "type": "string",
                            "description": "Path relative to project root (e.g., 'src/App.tsx', 'backend/main.go')",
                        },
                        "content": {
                            "type": "string",
                            "description": "Complete file content to write",
                        },
                    },
                    "required": ["file_path", "content"],
                },
            },
        }
```

- [ ] **Step 3: Implement ReadFileTool**

`ai-python/src/tools/read_file.py`:
```python
"""ReadFileTool — reads a file from the user's project container."""
from dataclasses import dataclass
from .base import BackendGoClient


@dataclass
class ReadFileAction:
    """Read content of a file in the project."""
    file_path: str


@dataclass
class ReadFileResult:
    content: str
    exists: bool


class ReadFileTool:
    name = "read_file"
    description = (
        "Read the content of a file in the user's project. "
        "Use this to understand existing code before making changes."
    )

    def __init__(self, client: BackendGoClient):
        self.client = client

    async def execute(
        self, container_id: str, auth_token: str, action: ReadFileAction
    ) -> ReadFileResult:
        try:
            http = await self.client.get_client()
            resp = await http.get(
                f"/containers/{container_id}/file",
                params={"path": action.file_path},
                headers=self.client._headers(auth_token),
            )
            if resp.status_code < 400:
                data = resp.json()
                content = data.get("content") or data.get("data", {}).get("content", "")
                return ReadFileResult(content=content, exists=True)
            return ReadFileResult(content="", exists=False)
        except Exception:
            return ReadFileResult(content="", exists=False)

    def to_openai_tool(self) -> dict:
        return {
            "type": "function",
            "function": {
                "name": self.name,
                "description": self.description,
                "parameters": {
                    "type": "object",
                    "properties": {
                        "file_path": {
                            "type": "string",
                            "description": "Path relative to project root",
                        },
                    },
                    "required": ["file_path"],
                },
            },
        }
```

- [ ] **Step 4: Implement ListFilesTool**

`ai-python/src/tools/list_files.py`:
```python
"""ListFilesTool — gets the file tree of the user's project."""
from dataclasses import dataclass
from .base import BackendGoClient
import json


@dataclass
class ListFilesAction:
    """List all files in the project."""
    pass  # No parameters needed


@dataclass
class ListFilesResult:
    tree: str  # Formatted file tree string for LLM consumption


class ListFilesTool:
    name = "list_files"
    description = (
        "List all files in the user's project as a tree structure. "
        "Use this to understand the project structure before making changes."
    )

    def __init__(self, client: BackendGoClient):
        self.client = client

    async def execute(
        self, container_id: str, auth_token: str, action: ListFilesAction
    ) -> ListFilesResult:
        try:
            http = await self.client.get_client()
            resp = await http.get(
                f"/containers/{container_id}/file-tree",
                headers=self.client._headers(auth_token),
            )
            if resp.status_code < 400:
                data = resp.json()
                tree = data.get("fileTree") or data.get("data") or []
                return ListFilesResult(tree=json.dumps(tree, indent=2))
            return ListFilesResult(tree="[]")
        except Exception:
            return ListFilesResult(tree="[]")

    def to_openai_tool(self) -> dict:
        return {
            "type": "function",
            "function": {
                "name": self.name,
                "description": self.description,
                "parameters": {
                    "type": "object",
                    "properties": {},
                    "required": [],
                },
            },
        }
```

- [ ] **Step 5: Implement ExecCommandTool**

`ai-python/src/tools/exec_command.py`:
```python
"""ExecCommandTool — executes a command in the user's container."""
from dataclasses import dataclass
from .base import BackendGoClient


@dataclass
class ExecCommandAction:
    """Execute a shell command in the project container."""
    command: str
    scope: str = "frontend"  # "frontend" or "backend"


@dataclass
class ExecCommandResult:
    stdout: str
    stderr: str
    exit_code: int
    success: bool


class ExecCommandTool:
    name = "exec_command"
    description = (
        "Execute a shell command in the user's project container. "
        "Scope can be 'frontend' (React/Vite) or 'backend' (Go). "
        "Use this to run build checks, install dependencies, or verify code."
    )

    def __init__(self, client: BackendGoClient):
        self.client = client

    async def execute(
        self, container_id: str, auth_token: str, action: ExecCommandAction
    ) -> ExecCommandResult:
        try:
            http = await self.client.get_client()
            resp = await http.post(
                f"/containers/{container_id}/exec",
                json={"command": action.command, "scope": action.scope},
                headers=self.client._headers(auth_token),
                timeout=120.0,
            )
            if resp.status_code < 400:
                data = resp.json()
                return ExecCommandResult(
                    stdout=data.get("stdout", ""),
                    stderr=data.get("stderr", ""),
                    exit_code=data.get("exitCode", 0),
                    success=data.get("exitCode", 0) == 0,
                )
            return ExecCommandResult(
                stdout="", stderr=f"HTTP {resp.status_code}", exit_code=1, success=False
            )
        except Exception as e:
            return ExecCommandResult(stdout="", stderr=str(e), exit_code=1, success=False)

    def to_openai_tool(self) -> dict:
        return {
            "type": "function",
            "function": {
                "name": self.name,
                "description": self.description,
                "parameters": {
                    "type": "object",
                    "properties": {
                        "command": {
                            "type": "string",
                            "description": "Shell command to execute",
                        },
                        "scope": {
                            "type": "string",
                            "enum": ["frontend", "backend"],
                            "description": "Which container to run in",
                        },
                    },
                    "required": ["command"],
                },
            },
        }
```

- [ ] **Step 6: Implement AddDependencyTool**

`ai-python/src/tools/add_dependency.py`:
```python
"""AddDependencyTool — adds a package dependency to the project."""
from dataclasses import dataclass
from .base import BackendGoClient


@dataclass
class AddDependencyAction:
    """Add a package dependency."""
    package: str
    scope: str = "frontend"  # "frontend" or "backend"
    is_dev: bool = False


@dataclass
class AddDependencyResult:
    success: bool
    output: str


class AddDependencyTool:
    name = "add_dependency"
    description = (
        "Add a package dependency to the project. "
        "For frontend: adds npm package via bun. "
        "For backend: Go dependencies are auto-resolved by go mod tidy. "
        "IMPORTANT: Only add packages from the approved list in the system instructions."
    )

    def __init__(self, client: BackendGoClient):
        self.client = client

    async def execute(
        self, container_id: str, auth_token: str, action: AddDependencyAction
    ) -> AddDependencyResult:
        try:
            http = await self.client.get_client()
            resp = await http.post(
                f"/containers/{container_id}/dependencies",
                json={
                    "packageName": action.package,
                    "isDev": action.is_dev,
                },
                headers=self.client._headers(auth_token),
                timeout=120.0,
            )
            if resp.status_code < 400:
                return AddDependencyResult(success=True, output=f"Added {action.package}")
            return AddDependencyResult(
                success=False, output=f"Failed: HTTP {resp.status_code}"
            )
        except Exception as e:
            return AddDependencyResult(success=False, output=str(e))

    def to_openai_tool(self) -> dict:
        return {
            "type": "function",
            "function": {
                "name": self.name,
                "description": self.description,
                "parameters": {
                    "type": "object",
                    "properties": {
                        "package": {
                            "type": "string",
                            "description": "Package name to install",
                        },
                        "scope": {
                            "type": "string",
                            "enum": ["frontend", "backend"],
                        },
                        "is_dev": {
                            "type": "boolean",
                            "description": "Install as dev dependency",
                        },
                    },
                    "required": ["package"],
                },
            },
        }
```

- [ ] **Step 7: Implement CompletePhaseTool**

`ai-python/src/tools/complete_phase.py`:
```python
"""CompletePhaseTool — marks a project phase as complete."""
from dataclasses import dataclass
from .base import BackendGoClient


@dataclass
class CompletePhaseAction:
    """Mark a generation phase as complete."""
    phase_key: str  # e.g., "ba", "design_frontend", "backend"
    summary: str    # Brief summary of what was done


@dataclass
class CompletePhaseResult:
    success: bool
    next_phase: str | None


class CompletePhaseTool:
    name = "complete_phase"
    description = (
        "Mark a project generation phase as complete. "
        "Phase keys: 'ba' (business analysis), 'design_frontend', 'backend'. "
        "Include a brief summary of what was accomplished."
    )

    def __init__(self, client: BackendGoClient):
        self.client = client

    async def execute(
        self, container_id: str, auth_token: str, action: CompletePhaseAction
    ) -> CompletePhaseResult:
        try:
            http = await self.client.get_client()
            resp = await http.patch(
                f"/containers/{container_id}/phases/{action.phase_key}",
                json={"summary": action.summary},
                headers=self.client._headers(auth_token),
            )
            if resp.status_code < 400:
                return CompletePhaseResult(success=True, next_phase=None)
            return CompletePhaseResult(success=False, next_phase=None)
        except Exception:
            return CompletePhaseResult(success=False, next_phase=None)

    def to_openai_tool(self) -> dict:
        return {
            "type": "function",
            "function": {
                "name": self.name,
                "description": self.description,
                "parameters": {
                    "type": "object",
                    "properties": {
                        "phase_key": {
                            "type": "string",
                            "enum": ["ba", "design_frontend", "backend", "testing"],
                            "description": "Phase identifier to complete",
                        },
                        "summary": {
                            "type": "string",
                            "description": "Brief summary of what was accomplished",
                        },
                    },
                    "required": ["phase_key", "summary"],
                },
            },
        }
```

- [ ] **Step 8: Implement KnowledgeSearchTool**

`ai-python/src/tools/knowledge.py`:
```python
"""KnowledgeSearchTool — searches project knowledge base via pgvector."""
from dataclasses import dataclass


@dataclass
class KnowledgeSearchAction:
    """Search the project knowledge base."""
    query: str


@dataclass
class KnowledgeSearchResult:
    results: list[dict]  # [{content: str, score: float}]


class KnowledgeSearchTool:
    name = "search_knowledge"
    description = (
        "Search the project's knowledge base for relevant documentation. "
        "Use this when the user has uploaded documents or you need context "
        "about the project's domain."
    )

    def __init__(self, knowledge_store):
        """knowledge_store: instance of src.knowledge.store.KnowledgeStore"""
        self.store = knowledge_store

    async def execute(
        self, container_id: str, auth_token: str, action: KnowledgeSearchAction
    ) -> KnowledgeSearchResult:
        try:
            results = await self.store.search(
                container_id=container_id,
                query=action.query,
                top_k=3,
            )
            return KnowledgeSearchResult(
                results=[{"content": r.content, "score": r.score} for r in results]
            )
        except Exception:
            return KnowledgeSearchResult(results=[])

    def to_openai_tool(self) -> dict:
        return {
            "type": "function",
            "function": {
                "name": self.name,
                "description": self.description,
                "parameters": {
                    "type": "object",
                    "properties": {
                        "query": {
                            "type": "string",
                            "description": "Search query for the knowledge base",
                        },
                    },
                    "required": ["query"],
                },
            },
        }
```

- [ ] **Step 9: Implement EditFileTool (token-saver, learned from Lovable)**

Instead of rewriting an entire 500-line file to change 1 line, `edit_file` does a targeted search-and-replace. This reduces output tokens by 60-80% for small edits — critical for cost optimization with cheap models.

`ai-python/src/tools/edit_file.py`:
```python
"""EditFileTool — edit specific parts of a file without rewriting it entirely.

Learned from Lovable's approach: diff-based editing saves 60-80% tokens
compared to full file rewrites for small changes.
"""
from dataclasses import dataclass
from .base import BackendGoClient


@dataclass
class EditFileAction:
    """Edit a file by replacing specific content."""
    file_path: str      # Path relative to project root
    old_content: str    # Exact text to find in the file
    new_content: str    # Text to replace it with


@dataclass
class EditFileResult:
    success: bool
    message: str


class EditFileTool:
    name = "edit_file"
    description = (
        "Edit a specific part of an existing file by replacing old_content with new_content. "
        "Much more token-efficient than write_file for small changes. "
        "IMPORTANT: old_content must match EXACTLY (including whitespace/indentation). "
        "Use read_file first to get the current content, then use edit_file to change it. "
        "For new files or complete rewrites, use write_file instead."
    )

    def __init__(self, client: BackendGoClient):
        self.client = client

    async def execute(
        self, container_id: str, auth_token: str, action: EditFileAction
    ) -> EditFileResult:
        try:
            http = await self.client.get_client()

            # 1. Read current file content
            resp = await http.get(
                f"/containers/{container_id}/file",
                params={"path": action.file_path},
                headers=self.client._headers(auth_token),
            )
            if resp.status_code >= 400:
                return EditFileResult(
                    success=False, message=f"File not found: {action.file_path}"
                )

            data = resp.json()
            current = data.get("content") or data.get("data", {}).get("content", "")

            # 2. Check old_content exists
            if action.old_content not in current:
                return EditFileResult(
                    success=False,
                    message=f"old_content not found in {action.file_path}. Use read_file to check current content.",
                )

            # 3. Apply replacement
            updated = current.replace(action.old_content, action.new_content, 1)

            # 4. Write back
            resp = await http.put(
                f"/containers/{container_id}/files",
                json={"path": action.file_path, "content": updated},
                headers=self.client._headers(auth_token),
            )
            if resp.status_code < 400:
                return EditFileResult(success=True, message=f"Edited {action.file_path}")
            return EditFileResult(
                success=False, message=f"Failed to write: HTTP {resp.status_code}"
            )
        except Exception as e:
            return EditFileResult(success=False, message=f"Error: {e}")

    def to_openai_tool(self) -> dict:
        return {
            "type": "function",
            "function": {
                "name": self.name,
                "description": self.description,
                "parameters": {
                    "type": "object",
                    "properties": {
                        "file_path": {
                            "type": "string",
                            "description": "Path relative to project root",
                        },
                        "old_content": {
                            "type": "string",
                            "description": "Exact text to find and replace (must match exactly including whitespace)",
                        },
                        "new_content": {
                            "type": "string",
                            "description": "New text to replace old_content with",
                        },
                    },
                    "required": ["file_path", "old_content", "new_content"],
                },
            },
        }
```

- [ ] **Step 10: Update tools __init__.py**

`ai-python/src/tools/__init__.py`:
```python
from .base import BackendGoClient
from .write_file import WriteFileTool
from .read_file import ReadFileTool
from .edit_file import EditFileTool
from .list_files import ListFilesTool
from .exec_command import ExecCommandTool
from .add_dependency import AddDependencyTool
from .complete_phase import CompletePhaseTool
from .knowledge import KnowledgeSearchTool

ALL_TOOLS = [
    WriteFileTool,
    ReadFileTool,
    EditFileTool,
    ListFilesTool,
    ExecCommandTool,
    AddDependencyTool,
    CompletePhaseTool,
    KnowledgeSearchTool,
]

__all__ = [
    "BackendGoClient",
    "WriteFileTool",
    "ReadFileTool",
    "EditFileTool",
    "ListFilesTool",
    "ExecCommandTool",
    "AddDependencyTool",
    "CompletePhaseTool",
    "KnowledgeSearchTool",
    "ALL_TOOLS",
]
```

- [ ] **Step 10: Verify all tools import cleanly**

```bash
cd ai-python && python -c "
from src.tools import ALL_TOOLS, BackendGoClient
client = BackendGoClient('http://localhost:9933')
for Tool in ALL_TOOLS:
    t = Tool(client) if Tool.name != 'search_knowledge' else None
    if t:
        print(f'{t.name}: {t.to_openai_tool()[\"function\"][\"name\"]}')
print('All tools OK')
"
```

- [ ] **Step 11: Commit**

```bash
git add ai-python/src/tools/
git commit -m "feat: add custom tools proxying to backend-go (write/read/edit/exec/phase/knowledge)"
```

---

### Task 4: Prompt Loader

**Files:**
- Create: `ai-python/src/prompts/__init__.py`
- Create: `ai-python/src/prompts/loader.py`

- [ ] **Step 1: Implement prompt loader**

`ai-python/src/prompts/loader.py`:
```python
"""Load guru_core.txt and dynamic context for agent system prompt."""
import os
from pathlib import Path
from typing import Optional


class PromptLoader:
    """Loads instruction files and builds system prompts for the agent.

    Always-loaded: guru_core.txt, allowed_deps.md, security_rules.md
    Dynamic: file tree, file contents, backend status, phase info
    """

    def __init__(self, instructions_dir: str = "/app/instructions"):
        self.instructions_dir = Path(instructions_dir)
        self._core_prompt: Optional[str] = None

    def _load_file(self, relative_path: str) -> str:
        """Load a file from the instructions directory."""
        path = self.instructions_dir / relative_path
        if path.exists():
            return path.read_text(encoding="utf-8")
        return ""

    @property
    def core_prompt(self) -> str:
        """Load and cache the always-included instruction files."""
        if self._core_prompt is None:
            parts = [
                self._load_file("guru_core.txt"),
                "\n\n---\n\n## ALLOWED DEPENDENCIES\n\n",
                self._load_file("context/allowed_deps.md"),
                "\n\n---\n\n## SECURITY RULES\n\n",
                self._load_file("context/security_rules.md"),
            ]
            self._core_prompt = "".join(parts)
        return self._core_prompt

    def build_system_prompt(
        self,
        file_tree: str = "",
        backend_status: str = "",
        active_phase: str = "",
        phase_list: str = "",
        knowledge_context: str = "",
        extra_context: str = "",
    ) -> str:
        """Build complete system prompt with dynamic context.

        Args:
            file_tree: Current project file tree (JSON string)
            backend_status: Backend running status
            active_phase: Currently active phase key
            phase_list: All phases and their statuses
            knowledge_context: RAG results from knowledge base
            extra_context: Any additional context
        """
        sections = [self.core_prompt]

        if file_tree:
            sections.append(f"\n\n---\n\n## CURRENT PROJECT FILES\n\n```\n{file_tree}\n```")

        if backend_status:
            sections.append(f"\n\n---\n\n## BACKEND STATUS\n\n{backend_status}")

        if active_phase:
            sections.append(f"\n\n---\n\n## ACTIVE PHASE\n\nActive phase: `{active_phase}`")

        if phase_list:
            sections.append(f"\n\n## ALL PHASES\n\n{phase_list}")

        if knowledge_context:
            sections.append(f"\n\n---\n\n## PROJECT KNOWLEDGE BASE\n\n{knowledge_context}")

        if extra_context:
            sections.append(f"\n\n---\n\n{extra_context}")

        # Tool usage instructions (replaces guru-tag documentation)
        sections.append("""

---

## TOOL USAGE

You have access to these tools. Use them instead of outputting code blocks:

- **write_file(file_path, content)** — Write a complete NEW file or fully rewrite an existing one.
- **edit_file(file_path, old_content, new_content)** — Edit a SPECIFIC part of an existing file. Much cheaper than write_file for small changes.
- **read_file(file_path)** — Read an existing file before modifying it.
- **list_files()** — See the project file structure.
- **exec_command(command, scope)** — Run a shell command in frontend or backend container.
- **add_dependency(package, scope)** — Add a package (frontend only, from approved list).
- **complete_phase(phase_key, summary)** — Mark a phase as done.
- **search_knowledge(query)** — Search uploaded project documents.

## EDITING RULES (CRITICAL — saves cost and prevents bugs)

- **For NEW files:** Use write_file with complete content.
- **For SMALL changes (< 20 lines changed):** Use edit_file. This is 5-10x cheaper on tokens.
- **For LARGE rewrites (> 50% of file changes):** Use write_file with complete content.
- **ALWAYS read_file before using edit_file** — you need the exact current content to match old_content.
- **old_content must match EXACTLY** including whitespace and indentation.

## FILE WRITE RULES

**CRITICAL:** When creating a new app, write ALL files needed in your response. If App.tsx imports from @/pages/Dashboard, you MUST also call write_file for src/pages/Dashboard.tsx.

**CRITICAL:** After writing backend files, the Go backend auto-rebuilds via Air. After writing frontend files, Vite HMR picks up changes automatically.

## IMAGE/SCREENSHOT INPUT

When the user sends an image or screenshot:
1. Analyze the visual design carefully — layout, colors, typography, spacing, components
2. Recreate the UI as closely as possible using shadcn/ui components + Tailwind CSS
3. Match the color palette, spacing ratios, and visual hierarchy
4. Use appropriate shadcn/ui components (Card, Table, Button, etc.) that match the UI elements in the image
5. If the image shows data, create appropriate empty states (don't hardcode the visible data)

## AUTO-COMMIT (version control)

After each successful generation round (all files written, build passes), the system automatically creates a git checkpoint. Users can rollback to any previous version.
""")

        return "\n".join(sections)

    def get_keyword_context(self, message: str) -> str:
        """Load additional context files based on keywords in the user's message."""
        context_parts = []

        keyword_map = {
            "backend": ["context/backend_api_documentation.md", "context/golang_api_documentation.md"],
            "go ": ["context/golang_api_documentation.md"],
            "golang": ["context/golang_api_documentation.md"],
            "database": ["context/backend_api_documentation.md"],
            "postgres": ["context/backend_api_documentation.md"],
            "component": ["context/component_catalog.md"],
            "shadcn": ["context/shadcn_documentation.md"],
            "ui": ["context/component_catalog.md"],
            "error": ["context/common_errors.md"],
            "lỗi": ["context/common_errors.md"],
            "saas": ["context/fullstack_saas_documentation.md"],
            "fullstack": ["context/fullstack_saas_documentation.md"],
            "full-stack": ["context/fullstack_saas_documentation.md"],
            "vite": ["context/vite_react_documentation.md"],
            "route": ["context/vite_react_documentation.md"],
        }

        loaded = set()
        msg_lower = message.lower()
        for keyword, files in keyword_map.items():
            if keyword in msg_lower:
                for f in files:
                    if f not in loaded:
                        content = self._load_file(f)
                        if content:
                            context_parts.append(content)
                            loaded.add(f)

        return "\n\n---\n\n".join(context_parts) if context_parts else ""
```

- [ ] **Step 2: Create __init__.py**

`ai-python/src/prompts/__init__.py`:
```python
from .loader import PromptLoader

__all__ = ["PromptLoader"]
```

- [ ] **Step 3: Verify prompt loading**

```bash
cd ai-python && python -c "
from src.prompts.loader import PromptLoader
loader = PromptLoader('instructions')
prompt = loader.build_system_prompt(active_phase='design_frontend')
print(f'Prompt length: {len(prompt)} chars')
print(f'Contains NO MOCK DATA: {\"MOCK\" in prompt}')
print(f'Contains tool usage: {\"write_file\" in prompt}')
"
```

- [ ] **Step 4: Commit**

```bash
git add ai-python/src/prompts/
git commit -m "feat: add PromptLoader for guru_core system prompt + dynamic context"
```

---

## Phase 2: Agent & Integration (Tasks 5-7)

Wire GURU Agent, SSE bridge, and build recovery together.

### Task 5: Agent Factory

**Files:**
- Create: `ai-python/src/agent/factory.py`

- [ ] **Step 1: Implement agent factory**

`ai-python/src/agent/factory.py`:
```python
"""Factory to create the GURU agent with tools and system prompt.

Central wiring point: LiteLLM for multi-provider LLM access (via OpenRouter),
custom tools that proxy file/exec operations to backend-go, and guru_core
system prompt for code generation quality.
"""
import os
import json
import logging
from typing import Optional

from pydantic import SecretStr

from src.tools.base import BackendGoClient
from src.tools.write_file import WriteFileTool
from src.tools.read_file import ReadFileTool
from src.tools.edit_file import EditFileTool
from src.tools.list_files import ListFilesTool
from src.tools.exec_command import ExecCommandTool
from src.tools.add_dependency import AddDependencyTool
from src.tools.complete_phase import CompletePhaseTool
from src.tools.knowledge import KnowledgeSearchTool
from src.prompts.loader import PromptLoader
from src.agent.router import ModelRouter, ModelTier

logger = logging.getLogger(__name__)


class GuruAgent:
    """GURU's AI agent — wraps tool execution and LLM interaction.

    Uses OpenRouter via LiteLLM for model-agnostic LLM calls.
    Tools proxy all file/exec operations to backend-go.
    """

    def __init__(
        self,
        backend_client: BackendGoClient,
        prompt_loader: PromptLoader,
        model_router: ModelRouter,
        knowledge_store=None,
        api_key: Optional[str] = None,
    ):
        self.backend_client = backend_client
        self.prompt_loader = prompt_loader
        self.model_router = model_router
        self.api_key = api_key or os.getenv("OPENROUTER_API_KEY", "")

        # Initialize tools
        self.tools = {
            "write_file": WriteFileTool(backend_client),
            "read_file": ReadFileTool(backend_client),
            "edit_file": EditFileTool(backend_client),
            "list_files": ListFilesTool(backend_client),
            "exec_command": ExecCommandTool(backend_client),
            "add_dependency": AddDependencyTool(backend_client),
            "complete_phase": CompletePhaseTool(backend_client),
        }
        if knowledge_store:
            self.tools["search_knowledge"] = KnowledgeSearchTool(knowledge_store)

    def get_tool_definitions(self) -> list[dict]:
        """Get OpenAI-compatible tool definitions for all registered tools."""
        return [tool.to_openai_tool() for tool in self.tools.values()]

    async def execute_tool(
        self,
        tool_name: str,
        arguments: dict,
        container_id: str,
        auth_token: str,
    ) -> dict:
        """Execute a tool call from the LLM and return the result."""
        tool = self.tools.get(tool_name)
        if not tool:
            return {"error": f"Unknown tool: {tool_name}"}

        # Dynamic dispatch based on tool name
        from src.tools.write_file import WriteFileAction
        from src.tools.read_file import ReadFileAction
        from src.tools.edit_file import EditFileAction
        from src.tools.list_files import ListFilesAction
        from src.tools.exec_command import ExecCommandAction
        from src.tools.add_dependency import AddDependencyAction
        from src.tools.complete_phase import CompletePhaseAction
        from src.tools.knowledge import KnowledgeSearchAction

        action_map = {
            "write_file": WriteFileAction,
            "read_file": ReadFileAction,
            "edit_file": EditFileAction,
            "list_files": ListFilesAction,
            "exec_command": ExecCommandAction,
            "add_dependency": AddDependencyAction,
            "complete_phase": CompletePhaseAction,
            "search_knowledge": KnowledgeSearchAction,
        }

        action_cls = action_map.get(tool_name)
        if not action_cls:
            return {"error": f"No action class for tool: {tool_name}"}

        # Filter arguments to match dataclass fields
        import dataclasses
        valid_fields = {f.name for f in dataclasses.fields(action_cls)}
        filtered_args = {k: v for k, v in arguments.items() if k in valid_fields}
        action = action_cls(**filtered_args)

        result = await tool.execute(container_id, auth_token, action)
        return dataclasses.asdict(result)

    async def build_context(
        self,
        container_id: str,
        auth_token: str,
        message: str,
    ) -> str:
        """Build system prompt with dynamic project context."""
        # Fetch project context from backend-go
        from src.tools.list_files import ListFilesAction
        list_result = await self.tools["list_files"].execute(
            container_id, auth_token, ListFilesAction()
        )

        # Get keyword-triggered extra context
        keyword_context = self.prompt_loader.get_keyword_context(message)

        return self.prompt_loader.build_system_prompt(
            file_tree=list_result.tree,
            extra_context=keyword_context,
        )


def create_agent(
    backend_url: str,
    knowledge_store=None,
) -> GuruAgent:
    """Create a fully configured GURU agent.

    Args:
        backend_url: URL of the backend-go service
        knowledge_store: Optional pgvector knowledge store instance
    """
    backend_client = BackendGoClient(backend_url)
    prompt_loader = PromptLoader(
        os.getenv("INSTRUCTIONS_DIR", "/app/instructions")
    )
    model_router = ModelRouter()

    return GuruAgent(
        backend_client=backend_client,
        prompt_loader=prompt_loader,
        model_router=model_router,
        knowledge_store=knowledge_store,
    )
```

- [ ] **Step 2: Commit**

```bash
git add ai-python/src/agent/factory.py
git commit -m "feat: add GuruAgent factory with tool wiring and context building"
```

---

### Task 6: SSE Bridge

**Files:**
- Create: `ai-python/src/bridge/__init__.py`
- Create: `ai-python/src/bridge/sse.py`

- [ ] **Step 1: Implement SSE bridge**

The SSE bridge must emit events in the EXACT format the frontend expects. This is the backward-compatibility layer.

`ai-python/src/bridge/sse.py`:
```python
"""Bridge between agent execution and SSE stream to frontend.

Emits events in the exact format the frontend expects:
- {"type": "status", "data": {"status": str, "message": str}}
- {"type": "assistant", "data": {"content": str}}
- {"type": "exec_output", "data": {"command": str, "scope": str, "output": str, "exitCode": int, "success": bool}}
- {"type": "phase_update", "data": {"action": str, "key": str|null, "summary": str|null}}
- {"type": "refresh_preview", "data": {"reason": str}}
- {"type": "done", "data": {"id": str, "hasCommands": bool, "commands": int}}
- {"type": "error", "data": {"error": str}}
"""
import json
import uuid
from typing import AsyncGenerator


class SSEBridge:
    """Converts agent actions into SSE events for the frontend."""

    def __init__(self):
        self.command_count = 0

    def _event(self, event_type: str, data: dict) -> str:
        """Format a single SSE event."""
        payload = json.dumps({"type": event_type, "data": data})
        return f"data: {payload}\n\n"

    def status(self, status: str, message: str) -> str:
        return self._event("status", {"status": status, "message": message})

    def assistant(self, content: str) -> str:
        return self._event("assistant", {"content": content})

    def exec_output(
        self, command: str, scope: str, output: str, exit_code: int, success: bool
    ) -> str:
        self.command_count += 1
        return self._event("exec_output", {
            "command": command,
            "scope": scope,
            "output": output,
            "exitCode": exit_code,
            "success": success,
        })

    def phase_update(
        self, action: str, key: str | None = None, summary: str | None = None
    ) -> str:
        return self._event("phase_update", {
            "action": action,
            "key": key,
            "summary": summary,
        })

    def refresh_preview(self, reason: str = "files_changed") -> str:
        return self._event("refresh_preview", {"reason": reason})

    def error(self, error_msg: str) -> str:
        return self._event("error", {"error": error_msg})

    def done(self, session_id: str | None = None) -> str:
        return self._event("done", {
            "id": session_id or str(uuid.uuid4()),
            "hasCommands": self.command_count > 0,
            "commands": self.command_count,
        })

    def done_marker(self) -> str:
        """Final SSE marker that signals end of stream."""
        return "data: [DONE]\n\n"
```

- [ ] **Step 2: Create __init__.py**

`ai-python/src/bridge/__init__.py`:
```python
from .sse import SSEBridge

__all__ = ["SSEBridge"]
```

- [ ] **Step 3: Commit**

```bash
git add ai-python/src/bridge/
git commit -m "feat: add SSE bridge for backward-compatible event streaming"
```

---

### Task 7: Build Recovery

**Files:**
- Create: `ai-python/src/bridge/recovery.py`

- [ ] **Step 1: Implement build recovery**

`ai-python/src/bridge/recovery.py`:
```python
"""Build recovery — detects build errors after file writes and triggers auto-fix.

After writing files, checks if the frontend (Vite) or backend (Go) build is broken.
If so, returns the error for the agent to fix in the next iteration.
"""
import logging
from src.tools.base import BackendGoClient

logger = logging.getLogger(__name__)

MAX_RETRIES = 3


class BuildRecovery:
    """Post-tool-execution build checker.

    Called after WriteFileTool writes files. Checks build status
    and returns error information if the build is broken.
    """

    def __init__(self, backend_client: BackendGoClient):
        self.client = backend_client

    async def check_frontend(
        self, container_id: str, auth_token: str
    ) -> dict | None:
        """Check if frontend Vite build is healthy.

        Returns None if healthy, or {"error": str} if broken.
        """
        try:
            http = await self.client.get_client()
            # Use exec to check for TypeScript/Vite errors
            resp = await http.post(
                f"/containers/{container_id}/exec",
                json={"command": "bun run build 2>&1 | tail -50", "scope": "frontend"},
                headers=self.client._headers(auth_token),
                timeout=60.0,
            )
            if resp.status_code < 400:
                data = resp.json()
                exit_code = data.get("exitCode", 0)
                if exit_code != 0:
                    output = data.get("stdout", "") + data.get("stderr", "")
                    return {"error": output, "scope": "frontend"}
        except Exception as e:
            logger.warning(f"Frontend build check failed: {e}")
        return None

    async def check_backend(
        self, container_id: str, auth_token: str
    ) -> dict | None:
        """Check if Go backend build is healthy.

        Returns None if healthy, or {"error": str} if broken.
        """
        try:
            http = await self.client.get_client()
            resp = await http.get(
                f"/containers/{container_id}/backend/status",
                headers=self.client._headers(auth_token),
            )
            if resp.status_code < 400:
                data = resp.json()
                status = data.get("status") or data.get("data", {}).get("status", "")
                if status == "error" or status == "failed":
                    error = data.get("error") or data.get("data", {}).get("error", "Build failed")
                    return {"error": error, "scope": "backend"}
        except Exception as e:
            logger.warning(f"Backend build check failed: {e}")
        return None

    async def check_preview_loads(
        self, container_id: str, auth_token: str
    ) -> dict | None:
        """Check if the frontend preview actually loads (not just builds).

        Learned from Replit Agent's reflection loop: check that the app
        actually renders, not just that it compiles.
        Returns None if healthy, or {"error": str} if broken.
        """
        try:
            http = await self.client.get_client()
            # Hit the preview endpoint — backend-go proxies to the Vite dev server
            resp = await http.get(
                f"/containers/{container_id}/ready",
                headers=self.client._headers(auth_token),
                timeout=10.0,
            )
            if resp.status_code >= 400:
                return {"error": "Preview not loading — app may have crashed", "scope": "frontend"}
        except Exception as e:
            logger.warning(f"Preview health check failed: {e}")
        return None

    async def check_after_writes(
        self,
        container_id: str,
        auth_token: str,
        file_paths: list[str],
    ) -> dict | None:
        """Check build health after files were written. Batch check — runs once
        after ALL files in a round are written, not per-file.

        Determines scope from file paths and checks the appropriate builds.
        Also checks if the preview actually loads (Replit-style reflection).
        Returns None if OK, or error dict if broken.
        """
        import asyncio
        # Small delay for HMR/Air to pick up changes
        await asyncio.sleep(2)

        scopes = set()
        for fp in file_paths:
            scopes.add("backend" if fp.startswith("backend/") else "frontend")

        for scope in scopes:
            if scope == "backend":
                result = await self.check_backend(container_id, auth_token)
            else:
                result = await self.check_frontend(container_id, auth_token)
            if result:
                return result

        # Additional: check if preview actually loads (not just builds)
        if "frontend" in scopes:
            return await self.check_preview_loads(container_id, auth_token)

        return None
```

- [ ] **Step 2: Commit**

```bash
git add ai-python/src/bridge/recovery.py
git commit -m "feat: add build recovery - post-write build error detection"
```

---

## Phase 3: Main Chat Pipeline (Tasks 8-9)

Replace the chat endpoint with the new agent pipeline.

### Task 8: Rewrite Chat Route

**Files:**
- Modify: `ai-python/src/api/routes.py`
- Modify: `ai-python/src/main.py`

This is the most critical task. The new chat route must:
1. Accept the same request format as before
2. Use ModelRouter to select LLM
3. Build system prompt with PromptLoader
4. Call LLM with tool definitions via LiteLLM
5. Execute tool calls via GuruAgent
6. Stream SSE events via SSEBridge
7. Handle build recovery after file writes

- [ ] **Step 1: Read current routes.py to understand the exact interface**

```bash
cat ai-python/src/api/routes.py
```

- [ ] **Step 2: Read current main.py to understand lifespan/dependency injection**

```bash
cat ai-python/src/main.py
```

- [ ] **Step 3: Rewrite main.py with simplified lifespan**

`ai-python/src/main.py` — new version:
```python
"""GURU AI Python Service — FastAPI application.

Simplified architecture using LiteLLM + native tool-use with multi-model routing.
"""
import os
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from src.agent.factory import create_agent, GuruAgent
from src.agent.router import ModelRouter

logger = logging.getLogger(__name__)
logging.basicConfig(level=logging.INFO)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Initialize and cleanup application resources."""
    logger.info("[startup] Initializing GURU AI service...")

    # Backend-go URL
    backend_url = os.getenv("BACKEND_GO_URL", "http://localhost:9933")
    logger.info(f"[startup] Backend-Go URL: {backend_url}")

    # Knowledge store (optional — only if DB is configured)
    knowledge_store = None
    db_url = os.getenv("DATABASE_URL")
    if db_url:
        try:
            import asyncpg
            pool = await asyncpg.create_pool(db_url, min_size=1, max_size=5)
            # Import existing knowledge store
            from src.knowledge.store import KnowledgeStore
            knowledge_store = KnowledgeStore(pool)
            await knowledge_store.initialize()
            logger.info("[startup] Knowledge store initialized")
        except Exception as e:
            logger.warning(f"[startup] Knowledge store unavailable: {e}")
            pool = None
    else:
        pool = None

    # Create agent
    agent = create_agent(
        backend_url=backend_url,
        knowledge_store=knowledge_store,
    )
    logger.info("[startup] GURU agent created")

    # Store in app state
    app.state.agent = agent
    app.state.db_pool = pool

    logger.info("[startup] GURU AI service ready")
    yield

    # Cleanup
    logger.info("[shutdown] Cleaning up...")
    await agent.backend_client.close()
    if pool:
        await pool.close()
    logger.info("[shutdown] Done")


app = FastAPI(title="GURU AI Service", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Import routes after app is created
from src.api.routes import router
app.include_router(router)
```

- [ ] **Step 4: Rewrite routes.py with new agent pipeline**

`ai-python/src/api/routes.py` — new version:
```python
"""API routes — chat streaming endpoint using new agent pipeline.

Maintains EXACT backward compatibility with frontend SSE event format.
"""
import os
import json
import logging
import asyncio
from typing import Optional

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse

from litellm import acompletion
from pydantic import BaseModel

from src.bridge.sse import SSEBridge
from src.bridge.recovery import BuildRecovery

logger = logging.getLogger(__name__)
router = APIRouter()

# Active streams for cancellation
_active_streams: dict[str, asyncio.Event] = {}

MAX_HISTORY = 50


class ChatRequest(BaseModel):
    container_id: str
    message: str
    attachments: list[dict] = []
    session_id: Optional[str] = None
    pipeline: str = "single"  # kept for backward compat, ignored


async def _load_history(pool, container_id: str) -> list[dict]:
    """Load conversation history from PostgreSQL."""
    if not pool:
        return []
    try:
        rows = await pool.fetch(
            """SELECT role, content FROM chat_messages
               WHERE container_id = $1
               ORDER BY created_at DESC LIMIT $2""",
            container_id, MAX_HISTORY,
        )
        return [{"role": r["role"], "content": r["content"]} for r in reversed(rows)]
    except Exception:
        return []


async def _save_message(pool, container_id: str, role: str, content: str):
    """Persist a message to PostgreSQL (fire-and-forget)."""
    if not pool:
        return
    try:
        await pool.execute(
            """INSERT INTO chat_messages (container_id, role, content, created_at)
               VALUES ($1, $2, $3, NOW())""",
            container_id, role, content,
        )
    except Exception as e:
        logger.warning(f"Failed to persist message: {e}")


def _get_auth_token(request: Request) -> str:
    """Extract Bearer token from request."""
    auth = request.headers.get("Authorization", "")
    if auth.startswith("Bearer "):
        return auth[7:]
    return ""


@router.get("/health")
async def health():
    return {"status": "ok", "service": "guru-ai", "version": "2.0.0"}


@router.post("/api/chat/stream")
async def chat_stream(chat_req: ChatRequest, request: Request):
    """Main chat endpoint — streams SSE events to frontend.

    Flow:
    1. Select model via ModelRouter
    2. Build system prompt with project context
    3. Call LLM with tools via LiteLLM
    4. Execute tool calls, stream results
    5. Check builds after file writes
    6. Loop until LLM responds with text (no more tool calls)
    """
    agent = request.app.state.agent
    auth_token = _get_auth_token(request)
    container_id = chat_req.container_id
    cancel_event = asyncio.Event()
    _active_streams[chat_req.session_id or container_id] = cancel_event

    async def generate():
        sse = SSEBridge()
        recovery = BuildRecovery(agent.backend_client)

        try:
            # 1. Status: starting
            yield sse.status("thinking", "Analyzing your request...")

            # 2. Build context (file_tree fetched in step 4, but prompt built here first pass;
            # on subsequent iterations file_tree is already available)
            keyword_context = agent.prompt_loader.get_keyword_context(chat_req.message)

            # 3. Get conversation history from DB
            pool = request.app.state.db_pool
            history = await _load_history(pool, container_id)

            # Add user message to history + persist
            history.append({"role": "user", "content": chat_req.message})
            asyncio.create_task(_save_message(pool, container_id, "user", chat_req.message))

            # 4. Select model (reuse file_tree from context building)
            from src.tools.list_files import ListFilesAction
            file_tree_result = await agent.tools["list_files"].execute(
                container_id, auth_token, ListFilesAction()
            )
            file_count = file_tree_result.tree.count('"name"')
            model_tier = agent.model_router.select(
                message=chat_req.message,
                file_count=file_count,
            )
            logger.info(f"[chat] Model: {model_tier.model_id} for container {container_id}")

            # 4b. Build system prompt with pre-fetched file tree
            system_prompt = agent.prompt_loader.build_system_prompt(
                file_tree=file_tree_result.tree,
                extra_context=keyword_context,
            )

            # 5. LLM loop: call LLM → execute tools → repeat until text response
            messages = [
                {"role": "system", "content": system_prompt},
                *history[-MAX_HISTORY:],
            ]
            tools = agent.get_tool_definitions()
            retry_count = 0
            max_iterations = 20
            files_written = []

            for iteration in range(max_iterations):
                if cancel_event.is_set():
                    yield sse.status("cancelled", "Stream cancelled")
                    break

                # Re-select model on retry escalation
                if retry_count > 0:
                    model_tier = agent.model_router.select(
                        message=chat_req.message,
                        file_count=file_count,
                        retry_count=retry_count,
                    )

                try:
                    response = await acompletion(
                        model=f"openrouter/{model_tier.model_id}",
                        messages=messages,
                        tools=tools,
                        api_key=agent.api_key,
                        stream=True,
                        max_tokens=16000,
                        temperature=0.1,
                    )
                except Exception as e:
                    logger.error(f"[chat] LLM error: {e}")
                    # Escalate model on LLM failure
                    retry_count += 1
                    if retry_count >= 3:
                        yield sse.error(f"AI service error: {e}")
                        break
                    continue

                # Collect streamed response
                full_content = ""
                tool_calls_data = {}  # id -> {name, arguments_str}

                async for chunk in response:
                    if cancel_event.is_set():
                        break

                    delta = chunk.choices[0].delta if chunk.choices else None
                    if not delta:
                        continue

                    # Stream text content
                    if delta.content:
                        full_content += delta.content
                        yield sse.assistant(delta.content)

                    # Collect tool calls
                    if delta.tool_calls:
                        for tc in delta.tool_calls:
                            tc_id = tc.id or (list(tool_calls_data.keys())[-1] if tool_calls_data else "0")
                            if tc.id:
                                tc_id = tc.id
                                tool_calls_data[tc_id] = {
                                    "name": tc.function.name or "",
                                    "arguments": tc.function.arguments or "",
                                }
                            elif tc_id in tool_calls_data:
                                tool_calls_data[tc_id]["arguments"] += tc.function.arguments or ""

                # If no tool calls, we're done — LLM gave a text response
                if not tool_calls_data:
                    if full_content:
                        history.append({"role": "assistant", "content": full_content})
                    break

                # Execute tool calls
                assistant_msg = {
                    "role": "assistant",
                    "content": full_content or None,
                    "tool_calls": [
                        {
                            "id": tc_id,
                            "type": "function",
                            "function": {
                                "name": tc_data["name"],
                                "arguments": tc_data["arguments"],
                            },
                        }
                        for tc_id, tc_data in tool_calls_data.items()
                    ],
                }
                messages.append(assistant_msg)

                for tc_id, tc_data in tool_calls_data.items():
                    tool_name = tc_data["name"]
                    try:
                        arguments = json.loads(tc_data["arguments"])
                    except json.JSONDecodeError:
                        arguments = {}

                    yield sse.status("executing", f"Running {tool_name}...")

                    result = await agent.execute_tool(
                        tool_name=tool_name,
                        arguments=arguments,
                        container_id=container_id,
                        auth_token=auth_token,
                    )

                    # Emit tool-specific SSE events
                    if tool_name == "write_file":
                        file_path = arguments.get("file_path", "")
                        files_written.append(file_path)
                        yield sse.status("writing", f"Writing {file_path}")
                        yield sse.refresh_preview()

                    elif tool_name == "edit_file":
                        file_path = arguments.get("file_path", "")
                        files_written.append(file_path)
                        yield sse.status("editing", f"Editing {file_path}")
                        yield sse.refresh_preview()

                    elif tool_name == "exec_command":
                        yield sse.exec_output(
                            command=arguments.get("command", ""),
                            scope=arguments.get("scope", "frontend"),
                            output=result.get("stdout", "") + result.get("stderr", ""),
                            exit_code=result.get("exit_code", 0),
                            success=result.get("success", False),
                        )

                    elif tool_name == "complete_phase":
                        yield sse.phase_update(
                            action="complete",
                            key=arguments.get("phase_key"),
                            summary=arguments.get("summary"),
                        )

                    # Add tool result to messages
                    messages.append({
                        "role": "tool",
                        "tool_call_id": tc_id,
                        "content": json.dumps(result),
                    })

                # Build recovery: batch check after ALL file writes in this round
                # (Learned from Bolt: per-file checking is wasteful)
                if files_written:
                    build_error = await recovery.check_after_writes(
                        container_id, auth_token, files_written
                    )
                    if build_error:
                        logger.warning(f"[recovery] Build error: {build_error['error'][:200]}")
                        messages.append({
                            "role": "user",
                            "content": f"BUILD ERROR in {build_error['scope']}: {build_error['error']}\n\nPlease fix the code.",
                        })
                        retry_count += 1
                        yield sse.status("fixing", f"Fixing {build_error['scope']} build error...")
                    files_written.clear()

            # Persist assistant response
            if full_content:
                asyncio.create_task(_save_message(pool, container_id, "assistant", full_content))

            # Done
            yield sse.done(chat_req.session_id)
            yield sse.done_marker()

        except Exception as e:
            logger.exception(f"[chat] Unhandled error: {e}")
            yield sse.error(str(e))
            yield sse.done_marker()
        finally:
            _active_streams.pop(chat_req.session_id or container_id, None)

    return StreamingResponse(
        generate(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
```

- [ ] **Step 5: Test the server starts**

```bash
cd ai-python && BACKEND_GO_URL=http://localhost:9933 OPENROUTER_API_KEY=test python -c "
import uvicorn
from src.main import app
print('App created successfully')
# Don't actually run — just verify import chain works
"
```

- [ ] **Step 6: Commit**

```bash
git add ai-python/src/main.py ai-python/src/api/routes.py
git commit -m "feat: rewrite chat pipeline with LiteLLM + tool-use + SSE bridge"
```

---

### Task 9: WebSocket Updates

**Files:**
- Modify: `ai-python/src/api/websocket.py`

- [ ] **Step 1: Read current websocket.py**

```bash
cat ai-python/src/api/websocket.py
```

- [ ] **Step 2: Update websocket to use new stream registry**

The WebSocket handler mostly stays the same. The key change is that `cancel_stream` now sets an `asyncio.Event` instead of cancelling an asyncio Task. Update the import to use the new `_active_streams` dict from routes.py.

Minimal changes:
- Import `_active_streams` from `src.api.routes`
- `cancel_stream` handler sets the event: `_active_streams[session_id].set()`

- [ ] **Step 3: Commit**

```bash
git add ai-python/src/api/websocket.py
git commit -m "fix: update websocket cancel_stream to use new event-based streams"
```

---

## Phase 4: Cleanup & Dockerfile (Tasks 10-11)

### Task 10: Remove Old Code

**Files:** Delete the following:
- `ai-python/src/llm/` (entire directory)
- `ai-python/src/agents/` (entire directory)
- `ai-python/src/tools/parser.py`
- `ai-python/src/tools/executor.py`
- `ai-python/src/tools/registry.py`
- `ai-python/src/tools/plugins/` (entire directory)
- `ai-python/src/memory/` (entire directory)
- `ai-python/src/ir/` (entire directory)
- `ai-python/src/pipeline/state_machine.py`
- `ai-python/src/events/types.py`
- `ai-python/src/events/bus.py`

- [ ] **Step 1: Verify no imports reference old modules**

```bash
cd ai-python && grep -r "from src.llm" src/main.py src/api/ src/agent/ src/bridge/ src/tools/ src/prompts/ || echo "No old llm imports"
grep -r "from src.agents" src/main.py src/api/ src/agent/ src/bridge/ src/tools/ src/prompts/ || echo "No old agents imports"
grep -r "from src.memory" src/main.py src/api/ src/agent/ src/bridge/ src/tools/ src/prompts/ || echo "No old memory imports"
grep -r "from src.ir" src/main.py src/api/ src/agent/ src/bridge/ src/tools/ src/prompts/ || echo "No old ir imports"
grep -r "from src.events" src/main.py src/api/ src/agent/ src/bridge/ src/tools/ src/prompts/ || echo "No old events imports"
```

All should print "No old ... imports".

- [ ] **Step 2: Delete old files**

```bash
cd ai-python
rm -rf src/llm/
rm -rf src/agents/
rm -f src/tools/parser.py src/tools/executor.py src/tools/registry.py
rm -rf src/tools/plugins/
rm -rf src/memory/
rm -rf src/ir/
rm -f src/pipeline/state_machine.py
rm -f src/events/types.py src/events/bus.py
```

- [ ] **Step 3: Verify the app still imports cleanly**

```bash
cd ai-python && python -c "from src.main import app; print('OK')"
```

- [ ] **Step 4: Commit**

```bash
git add -A ai-python/
git commit -m "chore: remove old agent pipeline, guru-tags parser, session manager, IR system"
```

---

### Task 11: Update Dockerfile

**Files:**
- Modify: `ai-python/Dockerfile`

- [ ] **Step 1: Read current Dockerfile**

```bash
cat ai-python/Dockerfile
```

- [ ] **Step 2: Update Dockerfile**

Key changes:
- Ensure `pip install` picks up new dependencies (litellm)
- Remove any references to tiktoken/tenacity if they were explicitly installed
- Add `MODEL_*` environment variables as defaults
- Keep the instructions/ mount and EXPOSE 8000

- [ ] **Step 3: Commit**

```bash
git add ai-python/Dockerfile
git commit -m "chore: update Dockerfile for LiteLLM dependencies"
```

---

## Phase 5: End-to-End Verification (Task 12)

### Task 12: Manual Integration Test

- [ ] **Step 1: Start backend-go**

```bash
cd backend-go && go run main.go
```

- [ ] **Step 2: Start ai-python**

```bash
cd ai-python && BACKEND_GO_URL=http://localhost:9933 OPENROUTER_API_KEY=<your-key> uvicorn src.main:app --port 8000 --reload
```

- [ ] **Step 3: Test health endpoint**

```bash
curl http://localhost:8000/health
```

Expected: `{"status": "ok", "service": "guru-ai", "version": "2.0.0"}`

- [ ] **Step 4: Test chat stream with a simple edit**

```bash
curl -N -X POST http://localhost:8000/api/chat/stream \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <test-token>" \
  -d '{"container_id": "<test-container>", "message": "Hello, what can you do?", "session_id": "test-1"}'
```

Expected: SSE events with `type: "assistant"` containing a text response, followed by `type: "done"`.

- [ ] **Step 5: Test chat stream with code generation**

```bash
curl -N -X POST http://localhost:8000/api/chat/stream \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <test-token>" \
  -d '{"container_id": "<test-container>", "message": "Tạo app quản lý nhân viên", "session_id": "test-2"}'
```

Expected: SSE events with `type: "status"`, `type: "assistant"`, `type: "exec_output"` for tool calls, `type: "refresh_preview"`, and `type: "done"`.

- [ ] **Step 6: Verify model routing**

Check logs for model selection:
- "Tạo app quản lý nhân viên" → should use `google/gemini-2.5-flash` (default tier)
- A short edit like "Đổi màu sidebar" on existing project → should use `google/gemini-2.0-flash-001` (fast tier)

- [ ] **Step 7: Verify frontend receives events correctly**

Start the frontend and test a full flow through the UI:
```bash
cd frontend-react && bun run dev
```

Open http://localhost:3399, create a project, send a message. Verify:
- Text streams to chat
- File writes trigger preview refresh
- Phase updates show in UI
- No console errors

- [ ] **Step 8: Commit any fixes found during testing**

```bash
git add -A
git commit -m "fix: integration test fixes for ai-python refactor"
```

---

## Summary

| Phase | Tasks | What it delivers |
|---|---|---|
| 1. Foundation | 1-4 | LiteLLM deps, ModelRouter, **8 custom tools** (incl. EditFileTool), PromptLoader |
| 2. Integration | 5-7 | GuruAgent factory, SSE bridge, **enhanced build recovery** (preview health check) |
| 3. Pipeline | 8-9 | Rewritten chat endpoint with **edit_file support**, WebSocket updates |
| 4. Cleanup | 10-11 | Delete old code (~60% reduction), update Dockerfile |
| 5. Verification | 12 | End-to-end manual testing |

**Total: 12 tasks, ~55 steps**

**Enhancements from competitor research (v0, Lovable, Bolt, Base44, Replit):**
- EditFileTool for 60-80% token savings on small edits
- Preview health check (not just build check) for better error detection
- Batch build recovery (once per round, not per file)
- Image/screenshot input support in system prompt
- "Read before write" rule to prevent context degradation

**Key risks to watch:**
- LiteLLM `openrouter/` prefix — verify it routes correctly to OpenRouter
- Tool call streaming format may vary between models (Gemini vs Claude)
- Build recovery timing — may need a small delay after file writes before checking build

---

## Review Fixes (from spec review)

The following fixes MUST be applied during implementation. They address issues found in the code review.

### Fixes 1-3: APPLIED INLINE

- Fix 1 (dead code): Removed `action_class` dict directly in factory.py code above
- Fix 2 (operator precedence): Fixed `tc_id` line directly in routes.py code above
- Fix 3 (conversation persistence): Replaced `_conversations` dict with `_load_history()`/`_save_message()` DB functions directly in routes.py code above

### Fix 3 (reference): Conversation persistence to PostgreSQL

Replace the in-memory `_conversations` dict in `routes.py` with DB-backed storage. Use the existing `asyncpg` pool from `app.state.db_pool`:

```python
# In routes.py — replace module-level dict with DB calls
async def load_history(pool, container_id: str, limit: int = 50) -> list[dict]:
    """Load conversation history from chat_messages table."""
    if not pool:
        return []
    rows = await pool.fetch(
        """SELECT role, content FROM chat_messages
           WHERE container_id = $1
           ORDER BY created_at DESC LIMIT $2""",
        container_id, limit,
    )
    return [{"role": r["role"], "content": r["content"]} for r in reversed(rows)]

async def save_message(pool, container_id: str, role: str, content: str):
    """Save a message to chat_messages table."""
    if not pool:
        return
    await pool.execute(
        """INSERT INTO chat_messages (container_id, role, content, created_at)
           VALUES ($1, $2, $3, NOW())""",
        container_id, role, content,
    )
```

### Fix 4: Add X-Tenant-ID header to BackendGoClient

In `tools/base.py`, update `_headers()`:
```python
def _headers(self, auth_token: str | None = None, tenant_id: str | None = None) -> dict:
    headers = {"Content-Type": "application/json"}
    if auth_token:
        headers["Authorization"] = f"Bearer {auth_token}"
    if tenant_id:
        headers["X-Tenant-ID"] = tenant_id
    return headers
```

Pass `tenant_id` through all tool `execute()` methods.

### Fix 5: Remove duplicate list_files call in chat_stream

Fetch file tree ONCE and reuse for both context building and model routing:
```python
# Fetch once
from src.tools.list_files import ListFilesAction
file_tree_result = await agent.tools["list_files"].execute(
    container_id, auth_token, ListFilesAction()
)
file_count = file_tree_result.tree.count('"name"')

# Use for model routing
model_tier = agent.model_router.select(message=chat_req.message, file_count=file_count)

# Use for context building (pass pre-fetched tree)
system_prompt = agent.prompt_loader.build_system_prompt(file_tree=file_tree_result.tree, ...)
```

### Fix 6: Add examples/ to PromptLoader keyword map

In `prompts/loader.py`, extend the `keyword_map` with example files:
```python
keyword_map = {
    # Context files (existing)
    "backend": ["context/backend_api_documentation.md", "context/golang_api_documentation.md"],
    # ... existing entries ...

    # Example files (NEW)
    "refactor": ["examples/refactoring_examples.md"],
    "component": ["context/component_catalog.md", "examples/component_creation_examples.md"],
    "form": ["examples/component_creation_examples.md"],
    "table": ["examples/component_creation_examples.md"],
    "state": ["examples/state_management_examples.md"],
    "zustand": ["examples/state_management_examples.md"],
    "query": ["examples/state_management_examples.md"],
    "crud": ["examples/backend_api_examples.md", "examples/golang_api_examples.md"],
    "api": ["examples/backend_api_examples.md"],
    "saas": ["context/fullstack_saas_documentation.md", "examples/fullstack_saas_examples.md"],
    "fullstack": ["context/fullstack_saas_documentation.md", "examples/fullstack_saas_examples.md"],
}
```

### Fix 7: AddDependencyTool — pass scope to backend

In `tools/add_dependency.py`, update the request body:
```python
json={
    "packageName": action.package,
    "isDev": action.is_dev,
    "scope": action.scope,
},
```

### Fix 8: CompletePhaseTool — parse next_phase from response

In `tools/complete_phase.py`:
```python
if resp.status_code < 400:
    data = resp.json()
    next_phase = data.get("nextPhase") or data.get("data", {}).get("nextPhase")
    return CompletePhaseResult(success=True, next_phase=next_phase)
```

### Fix 9: Build recovery — batch check after all writes

In `routes.py`, check build ONCE after all tool calls complete in a round, not per file:
```python
# After all tool calls in this iteration
if files_written:
    # Determine scope: if any backend file, check backend; always check frontend
    scopes_to_check = set()
    for fp in files_written:
        scopes_to_check.add("backend" if fp.startswith("backend/") else "frontend")

    for scope in scopes_to_check:
        check_fn = recovery.check_backend if scope == "backend" else recovery.check_frontend
        build_error = await check_fn(container_id, auth_token)
        if build_error:
            # ... inject error for auto-fix
            break
    files_written.clear()
```

### Fix 10: Update Dockerfile references

Change all references from `openhands-sdk` to `litellm`:
```dockerfile
RUN pip install litellm
```

### Fix 11: Update agent/__init__.py in Task 5

When creating factory.py in Task 5, also update `__init__.py`:
```python
from .router import ModelRouter
from .factory import create_agent, GuruAgent

__all__ = ["ModelRouter", "create_agent", "GuruAgent"]
```

---

## Competitor Research — Enhancements Applied

Based on analysis of v0 (Vercel), Lovable, Bolt.new, Base44, and Replit Agent.

### Already integrated into this plan

| Enhancement | From | Where in plan |
|---|---|---|
| **EditFileTool** (diff-based editing) | Lovable | Task 3 Step 9, factory.py, routes.py |
| **Preview health check** (not just build) | Replit Agent | Task 7 recovery.py `check_preview_loads()` |
| **Batch build recovery** (once per round) | Bolt lessons | routes.py build recovery section |
| **"Read before write" rule** | Bolt/Lovable | System prompt EDITING RULES |
| **Image/screenshot input** | Lovable, v0 | System prompt IMAGE INPUT section |
| **Auto-checkpoint** concept | Replit | System prompt AUTO-COMMIT section |

### Future roadmap (not in current plan scope)

| Feature | From | Priority | Description |
|---|---|---|---|
| **Select-and-edit in preview** | Lovable | High | User clicks UI element → highlights → describes change. Requires frontend iframe communication |
| **Git auto-commit per generation** | Replit | High | After successful build, auto-commit to project's git. Enables undo/rollback for free |
| **GitHub sync** | Lovable | Medium | Bidirectional sync — edit in GURU or in IDE. Export code ownership |
| **Plan mode** | Replit Agent | Medium | Show task list to user before executing. "I'll create 5 pages: Dashboard, Products, Orders, Settings, Login. Shall I proceed?" |
| **Enhanced component reference** | v0 | Medium | Include full shadcn/ui props reference in system prompt. v0's key advantage is the model knowing exact component APIs |
| **Template gallery** | v0, Base44 | Low | Pre-built starting points (landing page, dashboard, e-commerce, blog) to reduce generation cost |
| **Streaming preview** | v0 | Low | Preview updates as files stream, not after all files are written. Requires frontend WebSocket changes |
| **Multi-model A/B testing** | Internal | Low | Run same prompt on 2 models, pick better output. Expensive but useful for quality evaluation |
