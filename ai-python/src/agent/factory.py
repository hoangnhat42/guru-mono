"""Factory to create GURU agent using OpenHands SDK.

Uses OpenHands for: agent loop, condenser, stuck detection, event system.
Uses custom tools for: backend-go proxy (write/read/edit/exec files in containers).
Uses ModelRouter for: cost-optimized multi-model selection via OpenRouter.

OpenHands SDK requires tools to be registered via register_tool() with proper
ToolDefinition (Action, Observation, ToolExecutor). Our tools proxy to backend-go,
so we need to inject container_id and auth_token per-request into the executors.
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
# OpenHands-compatible Action / Observation models (Pydantic, not dataclass)
# ---------------------------------------------------------------------------

class WriteFileOHAction(Action):
    file_path: str = Field(description="Path relative to project root (e.g., 'src/App.tsx')")
    content: str = Field(description="Complete file content to write")

class WriteFileOHObservation(Observation):
    content: str = ""
    @property
    def to_llm_content(self):
        return [TextContent(text=self.content)]

class ReadFileOHAction(Action):
    file_path: str = Field(description="Path relative to project root")

class ReadFileOHObservation(Observation):
    content: str = ""
    @property
    def to_llm_content(self):
        return [TextContent(text=self.content)]

class EditFileOHAction(Action):
    file_path: str = Field(description="Path relative to project root")
    old_content: str = Field(description="Exact text to find (must match including whitespace)")
    new_content: str = Field(description="Text to replace old_content with")

class EditFileOHObservation(Observation):
    content: str = ""
    @property
    def to_llm_content(self):
        return [TextContent(text=self.content)]

class ListFilesOHAction(Action):
    pass

class ListFilesOHObservation(Observation):
    content: str = ""
    @property
    def to_llm_content(self):
        return [TextContent(text=self.content)]

class ExecCommandOHAction(Action):
    command: str = Field(description="Shell command to execute")
    scope: str = Field(default="frontend", description="'frontend' or 'backend'")

class ExecCommandOHObservation(Observation):
    content: str = ""
    @property
    def to_llm_content(self):
        return [TextContent(text=self.content)]

class AddDependencyOHAction(Action):
    package: str = Field(description="Package name to install")
    scope: str = Field(default="frontend", description="'frontend' or 'backend'")
    is_dev: bool = Field(default=False, description="Install as dev dependency")

class AddDependencyOHObservation(Observation):
    content: str = ""
    @property
    def to_llm_content(self):
        return [TextContent(text=self.content)]

class CompletePhaseOHAction(Action):
    phase_key: str = Field(description="Phase to complete: ba, design_frontend, backend, testing")
    summary: str = Field(description="Brief summary of what was accomplished")

class CompletePhaseOHObservation(Observation):
    content: str = ""
    @property
    def to_llm_content(self):
        return [TextContent(text=self.content)]

class KnowledgeSearchOHAction(Action):
    query: str = Field(description="Search query")

class KnowledgeSearchOHObservation(Observation):
    content: str = ""
    @property
    def to_llm_content(self):
        return [TextContent(text=self.content)]

# ---------------------------------------------------------------------------
# Generic executor that bridges OpenHands ToolExecutor → GURU's async tools
# ---------------------------------------------------------------------------

class GuruToolExecutor(ToolExecutor):
    """Bridges OpenHands sync ToolExecutor to GURU's async backend-go proxy tools.

    Per-request state (container_id, auth_token) is set before the agent runs.
    The executor runs the async tool.execute() in an event loop.
    """

    def __init__(self, guru_tool, action_dataclass):
        self.guru_tool = guru_tool
        self.action_dataclass = action_dataclass
        # Per-request state — set by GuruAgentManager before each request
        self.container_id: str = ""
        self.auth_token: str = ""

    def __call__(self, action, conversation=None):
        """Called by OpenHands Agent when it wants to execute this tool."""
        # Convert OpenHands Action (Pydantic) → GURU Action (dataclass)
        action_dict = action.model_dump(exclude_none=True)
        valid_fields = {f.name for f in dataclasses.fields(self.action_dataclass)}
        filtered = {k: v for k, v in action_dict.items() if k in valid_fields}
        guru_action = self.action_dataclass(**filtered)

        # Run async tool in event loop
        try:
            loop = asyncio.get_event_loop()
            if loop.is_running():
                import concurrent.futures
                with concurrent.futures.ThreadPoolExecutor() as pool:
                    result = pool.submit(
                        asyncio.run,
                        self.guru_tool.execute(self.container_id, self.auth_token, guru_action)
                    ).result()
            else:
                result = loop.run_until_complete(
                    self.guru_tool.execute(self.container_id, self.auth_token, guru_action)
                )
        except Exception as e:
            # Return error as observation
            obs_cls = type(action).__name__.replace("Action", "Observation").replace("OH", "OH")
            return type('ErrorObs', (Observation,), {
                'content': f"Error: {e}",
                'is_error': True,
                'to_llm_content': property(lambda self: [TextContent(text=self.content)])
            })()

        # Convert result dataclass → string for observation
        result_dict = dataclasses.asdict(result)
        result_str = "\n".join(f"{k}: {v}" for k, v in result_dict.items())

        # Return appropriate observation type
        return self._make_observation(result_str)

    def _make_observation(self, content: str):
        """Create a generic observation with the result content."""
        # We need to return a proper Observation subclass
        obs = type('ToolObs', (Observation,), {
            '__annotations__': {'content': str},
            'to_llm_content': property(lambda self: [TextContent(text=self.content)])
        })(content=content)
        return obs


# ---------------------------------------------------------------------------
# Tool registration map
# ---------------------------------------------------------------------------

GURU_TOOLS = [
    ("write_file", "Write a complete file to the project. Always write FULL content.",
     WriteFileOHAction, WriteFileOHObservation, WriteFileTool, WriteFileAction),
    ("read_file", "Read a file from the project. Use before editing.",
     ReadFileOHAction, ReadFileOHObservation, ReadFileTool, ReadFileAction),
    ("edit_file", "Edit specific part of a file (search-replace). Much cheaper than write_file for small changes.",
     EditFileOHAction, EditFileOHObservation, EditFileTool, EditFileAction),
    ("list_files", "List all files in the project as a tree structure.",
     ListFilesOHAction, ListFilesOHObservation, ListFilesTool, ListFilesAction),
    ("exec_command", "Execute a shell command in the project container.",
     ExecCommandOHAction, ExecCommandOHObservation, ExecCommandTool, ExecCommandAction),
    ("add_dependency", "Add a package dependency (frontend only, from approved list).",
     AddDependencyOHAction, AddDependencyOHObservation, AddDependencyTool, AddDependencyAction),
    ("complete_phase", "Mark a project generation phase as complete.",
     CompletePhaseOHAction, CompletePhaseOHObservation, CompletePhaseTool, CompletePhaseAction),
]

# Knowledge tool handled separately (different constructor)
KNOWLEDGE_TOOL = (
    "search_knowledge", "Search the project's uploaded knowledge base documents.",
    KnowledgeSearchOHAction, KnowledgeSearchOHObservation, KnowledgeSearchTool, KnowledgeSearchAction
)


# ---------------------------------------------------------------------------
# GuruAgentManager
# ---------------------------------------------------------------------------

class GuruAgentManager:
    """Manages GURU agent lifecycle with OpenHands SDK.

    Creates per-request agents with properly registered tools.
    Tools proxy operations to backend-go containers.
    """

    def __init__(
        self,
        backend_client: BackendGoClient,
        prompt_loader: PromptLoader,
        model_router: ModelRouter,
        knowledge_store=None,
    ):
        self.backend_client = backend_client
        self.prompt_loader = prompt_loader
        self.model_router = model_router
        self.api_key = os.getenv("OPENROUTER_API_KEY", "")
        self.knowledge_store = knowledge_store

        # Create GURU tool instances + executors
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

            # Register with OpenHands SDK using factory function
            # (avoids need for concrete ToolDefinition subclass)
            def _make_factory(_desc, _action, _obs, _exec, _name):
                """Create a factory function that returns ToolDefinition instances."""
                # Dynamically create a unique ToolDefinition subclass per tool
                cls_name = f"{_name.title().replace('_', '')}ToolDef"
                tool_def_cls = type(cls_name, (ToolDefinition,), {
                    'create': classmethod(lambda cls, *args, **kwargs: [cls(
                        description=_desc,
                        action_type=_action,
                        observation_type=_obs,
                        executor=_exec,
                    )])
                })
                return tool_def_cls

            try:
                tool_def_cls = _make_factory(desc, oh_action, oh_obs, executor, name)
                register_tool(name, tool_def_cls)
            except Exception:
                pass  # Already registered

    def set_request_context(self, container_id: str, auth_token: str):
        """Set per-request context on all tool executors."""
        for executor in self.executors.values():
            executor.container_id = container_id
            executor.auth_token = auth_token

    def create_agent_for_request(
        self,
        model_id: str,
        system_prompt: str,
        container_id: str,
        auth_token: str,
    ) -> Agent:
        """Create an OpenHands Agent for a single chat request."""
        # Inject per-request context into executors
        self.set_request_context(container_id, auth_token)

        llm = LLM(
            model=f"openrouter/{model_id}",
            api_key=SecretStr(self.api_key),
            temperature=0.1,
            timeout=120,
        )

        tools = [Tool(name=name) for name in self.tool_names]

        return Agent(
            llm=llm,
            tools=tools,
            system_message=system_prompt,
            condenser=LLMSummarizingCondenser(llm=llm),
        )

    async def build_context(
        self, container_id: str, auth_token: str, message: str
    ) -> tuple[str, int]:
        """Build system prompt + return file count for model routing."""
        list_tool = self.executors.get("list_files")
        if list_tool:
            list_tool.container_id = container_id
            list_tool.auth_token = auth_token

        guru_tool = list_tool.guru_tool if list_tool else None
        if guru_tool:
            list_result = await guru_tool.execute(container_id, auth_token, ListFilesAction())
            file_tree = list_result.tree
        else:
            file_tree = "[]"

        keyword_context = self.prompt_loader.get_keyword_context(message)
        system_prompt = self.prompt_loader.build_system_prompt(
            file_tree=file_tree,
            extra_context=keyword_context,
        )
        file_count = file_tree.count('"name"')
        return system_prompt, file_count


def create_agent_manager(
    backend_url: str,
    knowledge_store=None,
) -> GuruAgentManager:
    """Create a fully configured GURU agent manager."""
    return GuruAgentManager(
        backend_client=BackendGoClient(backend_url),
        prompt_loader=PromptLoader(os.getenv("INSTRUCTIONS_DIR", "/app/instructions")),
        model_router=ModelRouter(),
        knowledge_store=knowledge_store,
    )
