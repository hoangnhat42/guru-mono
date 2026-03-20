"""Factory to create GURU agent using OpenHands SDK.

Uses OpenHands for: agent loop, condenser, stuck detection, event system.
Uses custom tools for: backend-go proxy (write/read/edit/exec files in containers).
Uses ModelRouter for: cost-optimized multi-model selection via OpenRouter.
"""
import os
import json
import logging
import dataclasses
from typing import Optional

from pydantic import SecretStr
from openhands.sdk import Agent, LLM, Tool
from openhands.sdk.condenser import LLMSummarizingCondenser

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
    """Dispatches tool calls to GURU's custom backend-go proxy tools."""

    def __init__(self, backend_client: BackendGoClient, knowledge_store=None):
        self.tools = {}
        for name, (tool_cls, _) in TOOL_REGISTRY.items():
            if name == "search_knowledge" and knowledge_store:
                self.tools[name] = tool_cls(knowledge_store)
            elif name != "search_knowledge":
                self.tools[name] = tool_cls(backend_client)

    async def execute(self, tool_name: str, arguments: dict, container_id: str, auth_token: str) -> dict:
        tool = self.tools.get(tool_name)
        if not tool:
            return {"error": f"Unknown tool: {tool_name}"}
        _, action_cls = TOOL_REGISTRY.get(tool_name, (None, None))
        if not action_cls:
            return {"error": f"No action class for: {tool_name}"}
        valid_fields = {f.name for f in dataclasses.fields(action_cls)}
        filtered = {k: v for k, v in arguments.items() if k in valid_fields}
        action = action_cls(**filtered)
        result = await tool.execute(container_id, auth_token, action)
        return dataclasses.asdict(result)

    def get_openai_tools(self) -> list[dict]:
        return [tool.to_openai_tool() for tool in self.tools.values()]


def create_openhands_llm(model_id: str, api_key: str) -> LLM:
    return LLM(model=f"openrouter/{model_id}", api_key=SecretStr(api_key), temperature=0.1, timeout=120)


def create_openhands_agent(llm: LLM, system_message: str, tool_definitions: list[dict]) -> Agent:
    tools = [Tool(name=td["function"]["name"]) for td in tool_definitions]
    return Agent(llm=llm, tools=tools, system_message=system_message, condenser=LLMSummarizingCondenser(llm=llm))


class GuruAgentManager:
    def __init__(self, backend_client: BackendGoClient, prompt_loader: PromptLoader, model_router: ModelRouter, knowledge_store=None):
        self.backend_client = backend_client
        self.prompt_loader = prompt_loader
        self.model_router = model_router
        self.api_key = os.getenv("OPENROUTER_API_KEY", "")
        self.dispatcher = GuruToolDispatcher(backend_client, knowledge_store)

    def create_agent_for_request(self, model_id: str, system_prompt: str) -> Agent:
        llm = create_openhands_llm(model_id, self.api_key)
        return create_openhands_agent(llm=llm, system_message=system_prompt, tool_definitions=self.dispatcher.get_openai_tools())

    async def build_context(self, container_id: str, auth_token: str, message: str) -> tuple[str, int]:
        list_result = await self.dispatcher.tools["list_files"].execute(container_id, auth_token, ListFilesAction())
        keyword_context = self.prompt_loader.get_keyword_context(message)
        system_prompt = self.prompt_loader.build_system_prompt(file_tree=list_result.tree, extra_context=keyword_context)
        file_count = list_result.tree.count('"name"')
        return system_prompt, file_count


def create_agent_manager(backend_url: str, knowledge_store=None) -> GuruAgentManager:
    return GuruAgentManager(
        backend_client=BackendGoClient(backend_url),
        prompt_loader=PromptLoader(os.getenv("INSTRUCTIONS_DIR", "/app/instructions")),
        model_router=ModelRouter(),
        knowledge_store=knowledge_store,
    )
