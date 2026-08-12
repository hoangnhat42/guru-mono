"""KnowledgeSearchTool — search the knowledge store for relevant context."""
from dataclasses import dataclass
from typing import Any, List, Optional


@dataclass
class KnowledgeSearchAction:
    query: str


@dataclass
class KnowledgeSearchResult:
    results: List[dict]


class KnowledgeSearchTool:
    name = "knowledge_search"
    description = (
        "Search the project's knowledge base for relevant context. "
        "Returns matching documents ranked by relevance score."
    )

    def __init__(self, knowledge_store: Any):
        self.knowledge_store = knowledge_store

    async def execute(
        self,
        container_id: str,
        auth_token: Optional[str],
        action: KnowledgeSearchAction,
    ) -> KnowledgeSearchResult:
        try:
            results = await self.knowledge_store.search_similar(
                action.query, top_k=3
            )
            return KnowledgeSearchResult(
                results=[
                    {"content": r.get("content", ""), "score": r.get("score", 0.0)}
                    for r in results
                ]
            )
        except Exception:
            return KnowledgeSearchResult(results=[])

    @staticmethod
    def to_openai_tool() -> dict:
        return {
            "type": "function",
            "function": {
                "name": KnowledgeSearchTool.name,
                "description": KnowledgeSearchTool.description,
                "parameters": {
                    "type": "object",
                    "properties": {
                        "query": {
                            "type": "string",
                            "description": "The search query to find relevant knowledge.",
                        },
                    },
                    "required": ["query"],
                },
            },
        }
