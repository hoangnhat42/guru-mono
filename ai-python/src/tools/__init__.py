"""Custom tools proxying to backend-go."""

from .base import BackendGoClient
from .write_file import WriteFileTool, WriteFileAction, WriteFileResult
from .read_file import ReadFileTool, ReadFileAction, ReadFileResult
from .edit_file import EditFileTool, EditFileAction, EditFileResult
from .list_files import ListFilesTool, ListFilesAction, ListFilesResult
from .exec_command import ExecCommandTool, ExecCommandAction, ExecCommandResult
from .add_dependency import AddDependencyTool, AddDependencyAction, AddDependencyResult
from .complete_phase import CompletePhaseTool, CompletePhaseAction, CompletePhaseResult
from .knowledge import KnowledgeSearchTool, KnowledgeSearchAction, KnowledgeSearchResult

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
    "ALL_TOOLS",
    "WriteFileTool",
    "WriteFileAction",
    "WriteFileResult",
    "ReadFileTool",
    "ReadFileAction",
    "ReadFileResult",
    "EditFileTool",
    "EditFileAction",
    "EditFileResult",
    "ListFilesTool",
    "ListFilesAction",
    "ListFilesResult",
    "ExecCommandTool",
    "ExecCommandAction",
    "ExecCommandResult",
    "AddDependencyTool",
    "AddDependencyAction",
    "AddDependencyResult",
    "CompletePhaseTool",
    "CompletePhaseAction",
    "CompletePhaseResult",
    "KnowledgeSearchTool",
    "KnowledgeSearchAction",
    "KnowledgeSearchResult",
]
