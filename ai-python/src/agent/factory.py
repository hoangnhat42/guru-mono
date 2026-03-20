"""Factory to create GURU agent using OpenHands SDK.

Uses OpenHands for: agent loop, condenser, stuck detection, event system.
Uses custom tools for: backend-go proxy (write/read/edit/exec files in containers).
Uses ModelRouter for: cost-optimized multi-model selection via OpenRouter.
"""
import os
import asyncio
import logging
import dataclasses
from typing import Optional

from pydantic import Field, SecretStr
from openhands.sdk import (
    Action,
    Agent,
    LLM,
    LLMSummarizingCondenser,
    Observation,
    TextContent,
    Tool,
    ToolDefinition,
    register_tool,
)
from openhands.sdk.tool.tool import ToolExecutor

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

# ---------------------------------------------------------------------------
# OpenHands-compatible Action / Observation models
# ---------------------------------------------------------------------------

class GuruToolObservation(Observation):
    """Shared observation for all GURU tools."""
    content: str = ""

    @property
    def to_llm_content(self):
        return [TextContent(text=self.content)]


class WriteFileOHAction(Action):
    file_path: str = Field(description="Path relative to project root (e.g., 'src/App.tsx')")
    content: str = Field(description="Complete file content to write")

class ReadFileOHAction(Action):
    file_path: str = Field(description="Path relative to project root")

class EditFileOHAction(Action):
    file_path: str = Field(description="Path relative to project root")
    old_content: str = Field(description="Exact text to find (must match including whitespace)")
    new_content: str = Field(description="Text to replace old_content with")

class ListFilesOHAction(Action):
    pass

class ExecCommandOHAction(Action):
    command: str = Field(description="Shell command to execute")
    scope: str = Field(default="frontend", description="'frontend' or 'backend'")

class AddDependencyOHAction(Action):
    package: str = Field(description="Package name to install")
    scope: str = Field(default="frontend", description="'frontend' or 'backend'")
    is_dev: bool = Field(default=False, description="Install as dev dependency")

class CompletePhaseOHAction(Action):
    phase_key: str = Field(description="Phase to complete: ba, design_frontend, backend, testing")
    summary: str = Field(description="Brief summary of what was accomplished")

class KnowledgeSearchOHAction(Action):
    query: str = Field(description="Search query")

# ---------------------------------------------------------------------------
# ToolExecutor bridge: OpenHands sync → GURU async tools
# ---------------------------------------------------------------------------

class GuruToolExecutor(ToolExecutor):
    """Bridges OpenHands sync ToolExecutor to GURU's async backend-go proxy tools."""

    def __init__(self, guru_tool, action_dataclass):
        self.guru_tool = guru_tool
        self.action_dataclass = action_dataclass
        self.container_id: str = ""
        self.auth_token: str = ""

    def __call__(self, action, conversation=None):
        # Convert OpenHands Action (Pydantic) → GURU Action (dataclass)
        action_dict = action.model_dump(exclude_none=True)
        valid_fields = {f.name for f in dataclasses.fields(self.action_dataclass)}
        filtered = {k: v for k, v in action_dict.items() if k in valid_fields}
        guru_action = self.action_dataclass(**filtered)

        try:
            result = asyncio.run(
                self.guru_tool.execute(self.container_id, self.auth_token, guru_action)
            )
        except Exception as e:
            return GuruToolObservation(content=f"Error: {e}", is_error=True)

        result_dict = dataclasses.asdict(result)
        result_str = "\n".join(f"{k}: {v}" for k, v in result_dict.items())
        return GuruToolObservation(content=result_str)


# ---------------------------------------------------------------------------
# Tool registration
# ---------------------------------------------------------------------------

GURU_TOOLS = [
    ("write_file", "Write a complete file to the project. Always write FULL content.",
     WriteFileOHAction, GuruToolObservation, WriteFileTool, WriteFileAction),
    ("read_file", "Read a file from the project. Use before editing.",
     ReadFileOHAction, GuruToolObservation, ReadFileTool, ReadFileAction),
    ("edit_file", "Edit specific part of a file (search-replace). Much cheaper than write_file for small changes.",
     EditFileOHAction, GuruToolObservation, EditFileTool, EditFileAction),
    ("list_files", "List all files in the project as a tree structure.",
     ListFilesOHAction, GuruToolObservation, ListFilesTool, ListFilesAction),
    ("exec_command", "Execute a shell command in the project container.",
     ExecCommandOHAction, GuruToolObservation, ExecCommandTool, ExecCommandAction),
    ("add_dependency", "Add a package dependency (frontend only, from approved list).",
     AddDependencyOHAction, GuruToolObservation, AddDependencyTool, AddDependencyAction),
    ("complete_phase", "Mark a project generation phase as complete.",
     CompletePhaseOHAction, GuruToolObservation, CompletePhaseTool, CompletePhaseAction),
]

KNOWLEDGE_TOOL = (
    "search_knowledge", "Search the project's uploaded knowledge base documents.",
    KnowledgeSearchOHAction, GuruToolObservation, KnowledgeSearchTool, KnowledgeSearchAction
)


# ---------------------------------------------------------------------------
# GuruAgentManager
# ---------------------------------------------------------------------------

class GuruAgentManager:
    def __init__(self, backend_client, prompt_loader, model_router, knowledge_store=None):
        self.backend_client = backend_client
        self.prompt_loader = prompt_loader
        self.model_router = model_router
        self.api_key = os.getenv("OPENROUTER_API_KEY", "")
        self.knowledge_store = knowledge_store

        self.executors: dict[str, GuruToolExecutor] = {}
        self.tool_names: list[str] = []

        all_tools = list(GURU_TOOLS)
        if knowledge_store:
            all_tools.append(KNOWLEDGE_TOOL)

        for name, desc, oh_action, oh_obs, guru_cls, guru_action_cls in all_tools:
            if name == "search_knowledge":
                guru_tool = guru_cls(knowledge_store)
            else:
                guru_tool = guru_cls(backend_client)

            executor = GuruToolExecutor(guru_tool, guru_action_cls)
            self.executors[name] = executor
            self.tool_names.append(name)

            _desc, _action, _obs, _exec = desc, oh_action, oh_obs, executor

            def _make_factory(d, a, o, e, n):
                cls_name = f"{n.title().replace('_', '')}ToolDef"
                tool_def_cls = type(cls_name, (ToolDefinition,), {
                    'create': classmethod(lambda cls, *args, **kwargs: [cls(
                        description=d, action_type=a, observation_type=o, executor=e,
                    )])
                })
                return tool_def_cls

            try:
                tool_def_cls = _make_factory(desc, oh_action, oh_obs, executor, name)
                register_tool(name, tool_def_cls)
            except Exception:
                pass

    def set_request_context(self, container_id: str, auth_token: str):
        for executor in self.executors.values():
            executor.container_id = container_id
            executor.auth_token = auth_token

    def create_agent_for_request(self, model_id, system_prompt, container_id, auth_token):
        self.set_request_context(container_id, auth_token)

        llm = LLM(
            model=f"openrouter/{model_id}",
            api_key=SecretStr(self.api_key),
            temperature=0.1,
            timeout=120,
        )

        tools = [Tool(name=name) for name in self.tool_names]

        # Create a custom Agent subclass that uses guru_core as system prompt
        # instead of OpenHands' default system_prompt.j2 template
        _guru_prompt = system_prompt

        class GuruAgent(Agent):
            """Agent with guru_core.txt as system prompt instead of OpenHands default."""

            @property
            def static_system_message(self) -> str:
                return _guru_prompt

        return GuruAgent(
            llm=llm,
            tools=tools,
            include_default_tools=[],  # Disable FinishTool/ThinkTool — we use our own tools only
            condenser=LLMSummarizingCondenser(llm=llm),
        )

    async def build_context(self, container_id, auth_token, message):
        list_tool_executor = self.executors.get("list_files")
        if list_tool_executor:
            list_tool_executor.container_id = container_id
            list_tool_executor.auth_token = auth_token

        guru_tool = list_tool_executor.guru_tool if list_tool_executor else None
        if guru_tool:
            list_result = await guru_tool.execute(container_id, auth_token, ListFilesAction())
            file_tree = list_result.tree
        else:
            file_tree = "[]"

        keyword_context = self.prompt_loader.get_keyword_context(message)
        system_prompt = self.prompt_loader.build_system_prompt(
            file_tree=file_tree, extra_context=keyword_context,
        )
        file_count = file_tree.count('"name"')
        return system_prompt, file_count


def create_agent_manager(backend_url, knowledge_store=None):
    return GuruAgentManager(
        backend_client=BackendGoClient(backend_url),
        prompt_loader=PromptLoader(os.getenv("INSTRUCTIONS_DIR", "/app/instructions")),
        model_router=ModelRouter(),
        knowledge_store=knowledge_store,
    )
