"""Factory to create GURU agent manager.

Uses LiteLLM for multi-provider LLM access (via OpenRouter).
Custom tools proxy file/exec operations to backend-go containers.
ModelRouter selects cost-optimized model tier per request.
"""
import os
import logging
import dataclasses

from src.tools.base import BackendGoClient
from src.tools.write_file import WriteFileTool, WriteFileAction
from src.tools.read_file import ReadFileTool, ReadFileAction
from src.tools.edit_file import EditFileTool, EditFileAction
from src.tools.list_files import ListFilesTool, ListFilesAction
from src.tools.exec_command import ExecCommandTool, ExecCommandAction
from src.tools.add_dependency import AddDependencyTool, AddDependencyAction
from src.tools.complete_phase import CompletePhaseTool, CompletePhaseAction
from src.tools.knowledge import KnowledgeSearchTool, KnowledgeSearchAction
from src.prompts.loader import PromptLoader
from src.agent.router import ModelRouter

logger = logging.getLogger(__name__)

# Tool name → (ToolClass, ActionDataclass)
TOOL_REGISTRY = {
    "write_file": (WriteFileTool, WriteFileAction),
    "read_file": (ReadFileTool, ReadFileAction),
    "edit_file": (EditFileTool, EditFileAction),
    "list_files": (ListFilesTool, ListFilesAction),
    "exec_command": (ExecCommandTool, ExecCommandAction),
    "add_dependency": (AddDependencyTool, AddDependencyAction),
    "complete_phase": (CompletePhaseTool, CompletePhaseAction),
    "search_knowledge": (KnowledgeSearchTool, KnowledgeSearchAction),
}


class GuruToolDispatcher:
    """Dispatches LLM function calls to GURU's async backend-go proxy tools."""

    def __init__(self, backend_client: BackendGoClient, knowledge_store=None):
        self.tools = {}
        for name, (tool_cls, _) in TOOL_REGISTRY.items():
            if name == "search_knowledge" and knowledge_store:
                self.tools[name] = tool_cls(knowledge_store)
            elif name != "search_knowledge":
                self.tools[name] = tool_cls(backend_client)

    async def execute(self, tool_name: str, arguments: dict, container_id: str, auth_token: str) -> dict:
        """Execute a tool call and return result as dict."""
        tool = self.tools.get(tool_name)
        if not tool:
            return {"error": f"Unknown tool: {tool_name}"}

        _, action_cls = TOOL_REGISTRY.get(tool_name, (None, None))
        if not action_cls:
            return {"error": f"No action class for: {tool_name}"}

        # Build action from arguments, filtering to valid fields
        valid_fields = {f.name for f in dataclasses.fields(action_cls)}
        filtered = {k: v for k, v in arguments.items() if k in valid_fields}
        action = action_cls(**filtered)

        result = await tool.execute(container_id, auth_token, action)
        return dataclasses.asdict(result)

    def get_openai_tools(self) -> list[dict]:
        """Get all tool definitions in OpenAI function-calling format."""
        return [tool.to_openai_tool() for tool in self.tools.values()]


class GuruAgentManager:
    """Manages GURU agent — tool dispatch, prompt loading, model routing."""

    def __init__(self, backend_client, prompt_loader, model_router, knowledge_store=None):
        self.backend_client = backend_client
        self.prompt_loader = prompt_loader
        self.model_router = model_router
        self.api_key = os.getenv("OPENROUTER_API_KEY", "")
        self.dispatcher = GuruToolDispatcher(backend_client, knowledge_store)

    async def build_ui_context(self, container_id: str, auth_token: str) -> tuple[str, int]:
        """Build system prompt for UI mode — includes full file contents like December."""
        import json

        # Fetch full file content tree from backend-go
        file_content_tree = "[]"
        try:
            async with self.backend_client.create_client() as http:
                headers = self.backend_client._headers(auth_token)
                resp = await http.get(
                    f"/containers/{container_id}/file-content-tree",
                    headers=headers,
                    timeout=30.0,
                )
                if resp.status_code == 200:
                    data = resp.json()
                    tree = data.get("fileContentTree", [])
                    if tree:
                        file_content_tree = json.dumps(tree, ensure_ascii=False)
        except Exception as e:
            logger.warning(f"[ui-context] Failed to fetch file content tree: {e}")

        # Load UI-focused prompt
        ui_prompt_path = self.prompt_loader.instructions_dir / "ui_generation.txt"
        if ui_prompt_path.exists():
            base_prompt = ui_prompt_path.read_text(encoding="utf-8")
        else:
            logger.warning("[ui-context] ui_generation.txt not found, falling back to core prompt")
            base_prompt = self.prompt_loader.core_prompt

        # Append full codebase context
        system_prompt = f"{base_prompt}\n\n{file_content_tree}"

        # Append tool usage section
        system_prompt += "\n\n" + self.prompt_loader.TOOL_USAGE_SECTION

        file_count = file_content_tree.count('"name"')
        return system_prompt, file_count

    async def build_context(self, container_id: str, auth_token: str, message: str) -> tuple[str, int]:
        """Build system prompt + return file count for model routing."""
        # Fetch file tree from backend-go
        list_tool = self.dispatcher.tools.get("list_files")
        if list_tool:
            list_result = await list_tool.execute(container_id, auth_token, ListFilesAction())
            file_tree = list_result.tree
        else:
            file_tree = "[]"

        # Fetch phases from backend-go to determine active phase
        active_phase = None
        phase_list = None
        try:
            async with self.backend_client.create_client() as http:
                headers = self.backend_client._headers(auth_token)
                resp = await http.get(f"/containers/{container_id}/phases", headers=headers)
                if resp.status_code == 200:
                    data = resp.json()
                    phases = data.get("phases", [])
                    if phases:
                        completed = [p["phaseKey"] for p in phases if p.get("status") == "completed"]
                        in_progress = [p for p in phases if p.get("status") == "in_progress"]
                        locked = [p["phaseKey"] for p in phases if p.get("status") == "locked"]

                        if in_progress:
                            current = in_progress[0]
                            active_phase = f'Active phase: {current["phaseKey"]} — "{current.get("phaseLabel", current["phaseKey"])}"'
                            if completed:
                                active_phase += f'\nCompleted phases: {", ".join(completed)}'
                            if locked:
                                active_phase += f'\nRemaining phases: {", ".join(locked)}'
                        elif locked:
                            first_locked = next((p for p in phases if p.get("status") == "locked"), None)
                            if first_locked:
                                active_phase = f'Active phase: {first_locked["phaseKey"]} — "{first_locked.get("phaseLabel", first_locked["phaseKey"])}"'
                                if completed:
                                    active_phase += f'\nCompleted phases: {", ".join(completed)}'
                        elif completed:
                            active_phase = f'All phases completed: {", ".join(completed)}'

                        phase_list = ", ".join(
                            f'{p["phaseKey"]}({p.get("status", "?")})' for p in phases
                        )
        except Exception as e:
            logger.warning(f"[context] Failed to fetch phases: {e}")

        # Fetch project spec (IR) from backend-go
        spec_context = None
        try:
            async with self.backend_client.create_client() as http:
                headers = self.backend_client._headers(auth_token)
                resp = await http.get(f"/containers/{container_id}/spec", headers=headers)
                if resp.status_code == 200:
                    data = resp.json()
                    spec = data.get("spec")
                    if spec and isinstance(spec, dict) and spec.get("entities"):
                        import json
                        spec_context = (
                            "## PROJECT SPEC (IR)\n"
                            "This project has a structured spec. Follow it when generating code.\n"
                            f"```json\n{json.dumps(spec, indent=2)}\n```"
                        )
        except Exception as e:
            logger.warning(f"[context] Failed to fetch spec: {e}")

        # Build system prompt with dynamic context
        keyword_context = self.prompt_loader.get_keyword_context(message)
        system_prompt = self.prompt_loader.build_system_prompt(
            file_tree=file_tree,
            active_phase=active_phase,
            phase_list=phase_list,
            spec_context=spec_context,
            extra_context=keyword_context,
        )
        file_count = file_tree.count('"name"')
        return system_prompt, file_count


def create_agent_manager(backend_url: str, knowledge_store=None) -> GuruAgentManager:
    """Create a fully configured GURU agent manager."""
    return GuruAgentManager(
        backend_client=BackendGoClient(backend_url),
        prompt_loader=PromptLoader(os.getenv("INSTRUCTIONS_DIR", "/app/instructions")),
        model_router=ModelRouter(),
        knowledge_store=knowledge_store,
    )
