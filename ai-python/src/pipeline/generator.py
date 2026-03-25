"""Step 3: Generator — produces code for each file in the plan.

Each file gets its own focused LLM call with a narrow prompt containing only
the spec subset and conventions relevant to that file. This replaces the old
monolithic agent loop approach.

Independent files (no depends_on) are generated in parallel batches for speed.
Dependent files are generated sequentially after their prerequisites.
"""
from __future__ import annotations

import asyncio
import json
import logging
from dataclasses import dataclass
from typing import AsyncGenerator, Optional

from litellm import acompletion

from src.models.spec import AppSpec
from src.pipeline.base import load_prompt, load_shared, load_keyword_context, build_messages
from src.pipeline.planner import FileOperation, FilePlan

logger = logging.getLogger(__name__)

# Max concurrent LLM calls during parallel generation
PARALLEL_LIMIT = 4


@dataclass
class GeneratedFile:
    path: str
    content: str
    scope: str  # frontend, backend


async def generate_file(
    operation: FileOperation,
    spec: AppSpec,
    existing_content: Optional[str],
    model_id: str,
    api_key: str,
) -> GeneratedFile:
    """Generate code for a single file.

    Uses a focused prompt with only the relevant spec subset and conventions.
    """
    is_frontend = operation.scope == "frontend"

    # Build focused system prompt
    system_parts = []
    if is_frontend:
        system_parts.append(load_prompt("generate_frontend"))
    else:
        system_parts.append(load_prompt("generate_backend"))
    system_parts.append(load_shared("tech_stack"))
    if is_frontend:
        system_parts.append(load_shared("design_system"))
    system_parts.append(load_shared("security"))
    system_parts.append(load_shared("project_structure"))

    system_prompt = "\n\n".join(p for p in system_parts if p)

    # Build user message with relevant spec context
    spec_json = _relevant_spec_subset(spec, operation)
    user_parts = [
        f"File to generate: {operation.path}",
        f"Action: {operation.action}",
        f"Purpose: {operation.reason}",
        f"\nRelevant spec:\n{spec_json}",
    ]

    if operation.action == "modify" and existing_content:
        user_parts.append(f"\nCurrent file content:\n```\n{existing_content}\n```")
        user_parts.append("\nApply the changes described above. Output the COMPLETE updated file.")
    else:
        user_parts.append("\nGenerate the COMPLETE file content.")

    # Add all screens/endpoints info for router and entry files
    if operation.path in ("src/App.tsx", "src/router.tsx", "backend/main.go"):
        user_parts.append(f"\nFull spec (for routing/wiring):\n{spec.model_dump_json(indent=2, by_alias=True)}")

    user_content = "\n".join(user_parts)

    response = await acompletion(
        model=model_id,
        messages=build_messages(system_prompt, user_content, model_id),
        api_key=api_key,
        max_tokens=16000,
        temperature=0.1,
        stream=False,
    )

    content = response.choices[0].message.content or ""

    # Strip markdown fences if present
    content = _strip_fences(content)

    return GeneratedFile(path=operation.path, content=content, scope=operation.scope)


async def generate_all(
    plan: FilePlan,
    spec: AppSpec,
    read_file_fn,
    model_id: str,
    api_key: str,
) -> AsyncGenerator[GeneratedFile, None]:
    """Generate all files in the plan, yielding each as it's ready.

    Independent files (no depends_on) are generated in parallel batches of
    PARALLEL_LIMIT for speed. Dependent files run sequentially afterward.

    Args:
        plan: The file operation plan
        spec: The application spec
        read_file_fn: async fn(path) -> str|None, reads existing file content
        model_id: LLM model to use
        api_key: API key for LLM
    """
    sorted_ops = _topological_sort(plan.operations)
    planned_paths = {op.path for op in plan.operations}

    # Yield deletes immediately — no LLM needed
    for op in sorted_ops:
        if op.action == "delete":
            yield GeneratedFile(path=op.path, content="", scope=op.scope)

    gen_ops = [op for op in sorted_ops if op.action != "delete"]
    indep_ops = [op for op in gen_ops if not op.depends_on]
    dep_ops = [op for op in gen_ops if op.depends_on]

    # --- Parallel generation of independent files ---
    for i in range(0, len(indep_ops), PARALLEL_LIMIT):
        batch = indep_ops[i : i + PARALLEL_LIMIT]

        # Fetch existing content for "modify" ops in this batch (sequential — fast reads)
        existing_map: dict[str, Optional[str]] = {}
        for op in batch:
            if op.action == "modify":
                existing_map[op.path] = await read_file_fn(op.path)

        # Generate batch in parallel
        tasks = [
            generate_file(op, spec, existing_map.get(op.path), model_id, api_key)
            for op in batch
        ]
        results = await asyncio.gather(*tasks, return_exceptions=True)

        for op, result in zip(batch, results):
            if isinstance(result, Exception):
                logger.error(f"[generator] Failed to generate {op.path}: {result}")
                yield GeneratedFile(
                    path=op.path,
                    content=f"// GENERATION ERROR: {result}",
                    scope=op.scope,
                )
            else:
                result.content = _strip_phantom_imports(result.content, planned_paths)
                logger.info(f"[generator] Generated {op.path} ({len(result.content)} chars)")
                yield result

    # --- Sequential generation of dependent files ---
    for op in dep_ops:
        existing = None
        if op.action == "modify":
            existing = await read_file_fn(op.path)
        try:
            generated = await generate_file(op, spec, existing, model_id, api_key)
            generated.content = _strip_phantom_imports(generated.content, planned_paths)
            logger.info(f"[generator] Generated {op.path} ({len(generated.content)} chars)")
            yield generated
        except Exception as e:
            logger.error(f"[generator] Failed to generate {op.path}: {e}")
            yield GeneratedFile(
                path=op.path,
                content=f"// GENERATION ERROR: {e}",
                scope=op.scope,
            )


def _relevant_spec_subset(spec: AppSpec, op: FileOperation) -> str:
    """Extract only the spec parts relevant to this file operation."""
    # For type definitions, include all entities
    if op.path.endswith("types/index.ts") or op.path == "src/types/index.ts":
        return json.dumps(
            {"entities": [e.model_dump() for e in spec.entities]},
            indent=2,
        )

    # For page files, find matching screen + entity
    for screen in spec.screens:
        if screen.name in op.path:
            subset: dict = {"screen": screen.model_dump()}
            if screen.entity:
                entity = spec.get_entity(screen.entity)
                if entity:
                    subset["entity"] = entity.model_dump()
                # Include related entity endpoints
                subset["endpoints"] = [
                    ep.model_dump()
                    for ep in spec.api.endpoints
                    if ep.entity == screen.entity
                ]
            return json.dumps(subset, indent=2)

    # For handler/model files, find matching entity
    for entity in spec.entities:
        snake = _to_snake(entity.name)
        if snake in op.path:
            subset = {
                "entity": entity.model_dump(),
                "endpoints": [
                    ep.model_dump()
                    for ep in spec.api.endpoints
                    if ep.entity == entity.name
                ],
            }
            return json.dumps(subset, indent=2)

    # For layout, include all screens (for nav)
    if "layout" in op.path.lower() or "sidebar" in op.path.lower():
        return json.dumps(
            {"screens": [s.model_dump() for s in spec.screens]},
            indent=2,
        )

    # For migration files
    for entity in spec.entities:
        if entity.table in op.path:
            return json.dumps({"entity": entity.model_dump()}, indent=2)

    # Fallback: minimal spec
    return json.dumps({
        "project": spec.project.model_dump(),
        "entities": [e.name for e in spec.entities],
        "screens": [s.name for s in spec.screens],
    }, indent=2)


def _strip_fences(text: str) -> str:
    """Remove markdown code fences from LLM output."""
    text = text.strip()
    if text.startswith("```"):
        lines = text.split("\n")
        lines = lines[1:]  # Remove opening fence
        if lines and lines[-1].strip().startswith("```"):
            lines = lines[:-1]  # Remove closing fence
        text = "\n".join(lines)
    return text


def _strip_phantom_imports(content: str, planned_paths: set[str]) -> str:
    """Remove import lines that reference @/ paths not in the plan or known libs.

    The LLM often generates imports to files that don't exist (e.g.
    @/contexts/AuthContext when auth is disabled). This strips those lines
    to prevent build failures.
    """
    import re

    # Known safe @/ imports (UI components, libs that exist in the template)
    SAFE_PREFIXES = (
        "@/components/ui/",
        "@/lib/",
        "@/hooks/",
    )

    # Build a set of @/ paths that ARE in the plan
    plan_aliases = set()
    for p in planned_paths:
        if p.startswith("src/"):
            # src/contexts/AuthContext.tsx → @/contexts/AuthContext
            alias = "@/" + p[4:]  # strip "src/"
            alias = re.sub(r"\.tsx?$", "", alias)  # strip extension
            plan_aliases.add(alias)

    lines = content.split("\n")
    filtered = []
    for line in lines:
        # Match: import ... from "@/..."
        m = re.match(r'^import\s+.*from\s+["\'](@/[^"\']+)["\'];?\s*$', line)
        if m:
            import_path = m.group(1)
            # Allow safe prefixes (ui components, libs)
            if any(import_path.startswith(sp) for sp in SAFE_PREFIXES):
                filtered.append(line)
                continue
            # Allow if the imported path is in the plan
            if import_path in plan_aliases:
                filtered.append(line)
                continue
            # Strip this phantom import
            logger.warning(f"[generator] Stripped phantom import: {line.strip()}")
            continue
        filtered.append(line)

    return "\n".join(filtered)


def _topological_sort(operations: list[FileOperation]) -> list[FileOperation]:
    """Sort operations so dependencies come first."""
    # Simple: no-deps first, then deps. Not a full topo sort but works for
    # our shallow dependency graph.
    no_deps = [op for op in operations if not op.depends_on]
    with_deps = [op for op in operations if op.depends_on]
    return no_deps + with_deps


def _to_snake(name: str) -> str:
    """Convert PascalCase to snake_case."""
    import re
    return re.sub(r'(?<!^)(?=[A-Z])', '_', name).lower()
