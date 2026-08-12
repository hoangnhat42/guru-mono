"""UI Mode Generator — beauty-optimized single-call frontend generation.

Wraps the batching logic from generator.py but uses the UI Mode prompt
(generate_ui_mode.md) instead of generate_frontend.md. Always frontend-only.
"""
from __future__ import annotations

import asyncio
import logging
import re
from typing import AsyncGenerator

from litellm import acompletion

from src.models.spec import AppSpec
from src.pipeline.base import load_prompt, load_shared, build_messages
from src.pipeline.generator import (
    GeneratedFile,
    _deterministic_router,
    _deterministic_app,
    _deterministic_types,
    _strip_fences,
    _strip_phantom_imports,
    _strip_inline_error_boundary,
    _ensure_default_export,
    _topological_sort,
    collect_missing_packages,
)
from src.pipeline.planner import FilePlan, FileOperation

logger = logging.getLogger(__name__)

# Timeout for each LLM call in UI Mode
UI_LLM_TIMEOUT = 90
BATCH_SIZE = 5


async def safe_llm_call(
    model_id: str,
    messages: list[dict],
    api_key: str,
    max_tokens: int = 16000,
    temperature: float = 0.1,
    timeout: int = UI_LLM_TIMEOUT,
) -> str | None:
    """LLM call with retry on transient errors.

    Returns response content string, or None on failure.
    Retries once on timeout, 429, 502, 503 with 3s delay.
    """
    TRANSIENT_CODES = {429, 502, 503}

    for attempt in range(2):  # max 2 attempts (initial + 1 retry)
        try:
            response = await acompletion(
                model=model_id,
                messages=messages,
                api_key=api_key,
                max_tokens=max_tokens,
                temperature=temperature,
                stream=False,
                timeout=timeout,
            )
            return response.choices[0].message.content or ""
        except Exception as e:
            error_str = str(e)
            is_transient = (
                "timeout" in error_str.lower()
                or "timed out" in error_str.lower()
                or any(str(code) in error_str for code in TRANSIENT_CODES)
            )
            if is_transient and attempt == 0:
                logger.warning(f"[ui-generator] Transient error, retrying in 3s: {e}")
                await asyncio.sleep(3)
                continue
            logger.error(f"[ui-generator] LLM call failed: {e}")
            return None

    return None


async def ui_generate_all_single_call(
    plan: FilePlan,
    spec: AppSpec,
    model_id: str,
    api_key: str,
) -> AsyncGenerator[GeneratedFile, None]:
    """Generate ALL frontend pages using UI Mode beauty-optimized prompt.

    Same batching strategy as generate_all_single_call but with:
    - UI Mode prompt (generate_ui_mode.md) instead of generate_frontend.md
    - Always include_backend=False
    - safe_llm_call for error resilience
    """
    sorted_ops = _topological_sort(plan.operations)
    planned_paths = {op.path for op in plan.operations}

    # 1. Yield deterministic wiring files immediately
    for op in sorted_ops:
        if op.action == "delete":
            yield GeneratedFile(path=op.path, content="", scope=op.scope)
            continue
        if op.path == "src/router.tsx":
            yield GeneratedFile(path=op.path, content=_deterministic_router(spec), scope=op.scope)
            continue
        if op.path == "src/App.tsx":
            yield GeneratedFile(path=op.path, content=_deterministic_app(spec), scope=op.scope)
            continue
        if op.path == "src/types/index.ts":
            yield GeneratedFile(path=op.path, content=_deterministic_types(spec), scope=op.scope)
            continue

    # 2. Collect all LLM-generated frontend files
    llm_ops = [
        op for op in sorted_ops
        if op.action != "delete"
        and op.path not in ("src/router.tsx", "src/App.tsx", "src/types/index.ts")
        and op.scope == "frontend"
    ]

    if not llm_ops:
        return

    # 3. Build UI Mode system prompt
    system_parts = [
        load_prompt("generate_ui_mode"),
        load_shared("tech_stack"),
        load_shared("design_system"),
    ]
    system_prompt = "\n\n".join(p for p in system_parts if p)
    spec_json = spec.model_dump_json(indent=2, by_alias=True)

    data_strategy = (
        "Backend is NOT available. Use localStorage for ALL data persistence. "
        "Seed 3-5 realistic sample items on first load if localStorage is empty. "
        "Use useState + localStorage directly. "
        "For unique IDs use Math.random().toString(36).substring(2, 15) — NEVER crypto.randomUUID()."
    )

    # 4. Generate in batches
    all_generated_paths: set[str] = set()
    batches = [llm_ops[i:i + BATCH_SIZE] for i in range(0, len(llm_ops), BATCH_SIZE)]
    logger.info(f"[ui-generator] Generating {len(llm_ops)} files in {len(batches)} batch(es)")

    for batch_idx, batch in enumerate(batches):
        file_list = "\n".join(f"- {op.path}: {op.reason}" for op in batch)
        all_files_summary = "\n".join(f"- {op.path}" for op in llm_ops)

        user_content = (
            f"Generate these files for the application.\n\n"
            f"## Files to generate in this batch:\n{file_list}\n\n"
            f"## All pages in this app (for context — only generate the ones listed above):\n{all_files_summary}\n\n"
            f"## Full application spec:\n{spec_json}\n\n"
            f"## Data strategy:\n{data_strategy}\n\n"
            f"## Output format\n"
            f"For EACH file, output:\n"
            f"===FILE: path/to/file.tsx===\n"
            f"<complete file content>\n"
            f"===END===\n\n"
            f"Each file must be COMPLETE — no placeholders.\n"
            f"Make all files visually stunning with Framer Motion animations, "
            f"beautiful empty states, skeleton loading, and polished micro-interactions.\n"
            f"Make sure all files are consistent with each other (shared types, imports, navigation)."
        )

        raw_output = await safe_llm_call(
            model_id=model_id,
            messages=build_messages(system_prompt, user_content, model_id),
            api_key=api_key,
            max_tokens=16000,
        )

        if raw_output is None:
            logger.error(f"[ui-generator] Batch {batch_idx+1} failed after retries")
            for op in batch:
                yield GeneratedFile(path=op.path, content=f"// GENERATION ERROR: LLM call failed after retries", scope=op.scope)
                all_generated_paths.add(op.path)
            continue

        # Parse ===FILE: ...=== blocks
        file_blocks = re.findall(
            r'===FILE:\s*(.+?)\s*===\s*\n(.*?)===END===',
            raw_output,
            re.DOTALL,
        )

        for path, content in file_blocks:
            path = path.strip()
            content = content.strip()
            if not path or not content:
                continue
            content = _strip_fences(content)
            content = _strip_phantom_imports(content, planned_paths)
            content = _strip_inline_error_boundary(content, path)
            content = _ensure_default_export(content, path)
            logger.info(f"[ui-generator] Generated {path} ({len(content)} chars)")
            yield GeneratedFile(path=path, content=content, scope="frontend")
            all_generated_paths.add(path)

        # Generate individually any files missed in this batch
        for op in batch:
            if op.path not in all_generated_paths:
                logger.warning(f"[ui-generator] File {op.path} missed, generating individually")
                user_content_single = (
                    f"Generate this file:\n- {op.path}: {op.reason}\n\n"
                    f"Spec:\n{spec_json}\n\n"
                    f"Data strategy:\n{data_strategy}\n\n"
                    f"Output ONLY the complete file content. No fences. Make it visually stunning."
                )
                single_output = await safe_llm_call(
                    model_id=model_id,
                    messages=build_messages(system_prompt, user_content_single, model_id),
                    api_key=api_key,
                )
                if single_output:
                    single_output = _strip_fences(single_output)
                    single_output = _strip_phantom_imports(single_output, planned_paths)
                    single_output = _strip_inline_error_boundary(single_output, op.path)
                    single_output = _ensure_default_export(single_output, op.path)
                    yield GeneratedFile(path=op.path, content=single_output, scope="frontend")
                else:
                    yield GeneratedFile(path=op.path, content=f"// GENERATION ERROR: individual fallback failed", scope=op.scope)
                all_generated_paths.add(op.path)
