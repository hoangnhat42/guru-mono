"""UI Mode Pipeline — streamlined 2-step orchestrator for frontend-only generation.

Flow: Spec → Generate → Validate (max 2 fix attempts)
Uses safe_llm_call for error resilience. SSE stream always closes cleanly.
"""
from __future__ import annotations

import asyncio
import json
import logging
import re
from typing import AsyncGenerator, Optional

from src.bridge.sse import SSEBridge
from src.models.spec import AppSpec, parse_spec
from src.pipeline.base import load_prompt, load_shared, extract_json, build_messages
from src.pipeline.generator import (
    GeneratedFile,
    collect_missing_packages,
    _strip_fences,
    _strip_phantom_imports,
    _strip_inline_error_boundary,
    _ensure_default_export,
)
from src.pipeline.planner import deterministic_plan
from src.pipeline.spec_engine import present_spec_to_user
from src.pipeline.templates import match_template, get_template
from src.pipeline.trace import PipelineTrace
from src.pipeline.ui_generator import ui_generate_all_single_call, safe_llm_call
from src.pipeline.validator import validate_build, format_errors_for_fix
from src.tools.base import BackendGoClient

logger = logging.getLogger(__name__)

# Confirmation patterns — lightweight intent detection
CONFIRM_PATTERNS = re.compile(
    r"^(yes|ok|confirm|go|đồng ý|tiếp tục|looks good|let'?s go|build it|generate|ship it|do it|xác nhận|được)\b",
    re.IGNORECASE,
)

UI_MODE_MAX_FIX_ATTEMPTS = 2


class UIPipeline:
    """Streamlined pipeline for UI Mode — frontend-only, beauty-optimized."""

    def __init__(
        self,
        backend_client: BackendGoClient,
        api_key: str,
        fast_model: str,
        default_model: str,
        premium_model: str,
    ):
        self.backend_client = backend_client
        self.api_key = api_key
        self.fast_model = fast_model
        self.default_model = default_model
        self.premium_model = premium_model

    async def run(
        self,
        container_id: str,
        auth_token: str,
        message: str,
        current_spec_json: Optional[dict],
        history: list[dict],
        cancel_event: Optional[asyncio.Event] = None,
    ) -> AsyncGenerator[str, None]:
        """Run the UI Mode pipeline, yielding SSE events.

        SSE stream is GUARANTEED to close cleanly — top-level try/except
        always emits done events.
        """
        sse = SSEBridge()
        trace = PipelineTrace(container_id=container_id, message=message)

        try:
            # Parse existing spec if any
            current_spec = None
            if current_spec_json:
                try:
                    current_spec, _ = parse_spec(current_spec_json)
                except Exception as e:
                    logger.error(f"[ui-pipeline] Spec parse failed: {e}")

            # Lightweight intent detection
            has_spec = current_spec is not None and len(current_spec.entities) > 0
            is_confirm = bool(CONFIRM_PATTERNS.match(message.strip()))

            if is_confirm and has_spec:
                # Turn 2: confirmation → generate
                async for event in self._handle_confirm(
                    container_id, auth_token, current_spec, sse, cancel_event, trace,
                ):
                    yield event
            elif has_spec and not is_confirm:
                # Edit existing project
                async for event in self._handle_edit(
                    container_id, auth_token, message, current_spec, sse, cancel_event, trace,
                ):
                    yield event
            else:
                # Turn 1: new project → generate spec
                async for event in self._handle_new_project(
                    container_id, auth_token, message, sse, cancel_event, trace,
                ):
                    yield event

            trace.finish()

        except Exception as e:
            logger.exception(f"[ui-pipeline] Unhandled error: {e}")
            yield sse.error(str(e))
            trace.finish("error")
        finally:
            # GUARANTEE: always close the stream cleanly
            yield sse.done(None)
            yield sse.done_marker()

    # ------------------------------------------------------------------
    # Intent handlers
    # ------------------------------------------------------------------

    async def _handle_new_project(
        self,
        container_id: str,
        auth_token: str,
        message: str,
        sse: SSEBridge,
        cancel_event: Optional[asyncio.Event],
        trace: PipelineTrace,
    ) -> AsyncGenerator[str, None]:
        """Step 1: Generate UI-focused spec and present for confirmation."""
        yield sse.status("analyzing", "Analyzing your UI requirements...")
        trace.step_start("spec")

        # Try template match first
        template_slug = match_template(message)
        template_data = get_template(template_slug) if template_slug else None
        spec = None

        if template_data:
            logger.info(f"[ui-pipeline] Template match: {template_slug}")
            yield sse.status("analyzing", f"Using '{template_slug}' template...")
            try:
                spec, _ = parse_spec(template_data)
                # Strip backend parts for UI Mode
                if spec:
                    spec.auth.enabled = False
                    spec.api.endpoints = []
            except Exception as e:
                logger.warning(f"[ui-pipeline] Template parse failed: {e}")
                spec = None

        # Fallback: generate spec via LLM with UI-focused prompt
        if spec is None:
            system_parts = [
                load_prompt("spec_ui_mode"),
                load_shared("tech_stack"),
            ]
            system_prompt = "\n\n".join(p for p in system_parts if p)

            raw_text = await safe_llm_call(
                model_id=f"openrouter/{self.default_model}",
                messages=build_messages(system_prompt, f"User requirement:\n{message}", f"openrouter/{self.default_model}"),
                api_key=self.api_key,
                max_tokens=8000,
            )

            if raw_text is None:
                trace.step_end("spec", status="failed", error="LLM call failed")
                yield sse.assistant(
                    "I'm having trouble generating right now. Please try again in a moment."
                )
                return

            data = extract_json(raw_text)
            if not data:
                trace.step_end("spec", status="failed", error="Invalid JSON from LLM")
                yield sse.assistant(
                    "I had trouble understanding the requirements. Could you describe your app in more detail?"
                )
                return

            spec, errors = parse_spec(data)
            if not spec or errors:
                trace.step_end("spec", status="failed", error="; ".join(errors or []))
                yield sse.assistant(
                    f"I had trouble with the spec: {'; '.join(errors or [])}. Could you try rephrasing?"
                )
                return

            # Ensure UI Mode constraints
            spec.auth.enabled = False
            spec.api.endpoints = []

        trace.step_end("spec", result=spec)

        # Save spec with ui_mode flag
        saved = await self._save_spec(container_id, auth_token, spec, ui_mode=True)
        if not saved:
            yield sse.assistant("Generated the spec but failed to save it. Please try again.")
            return

        # Emit spec_saved event
        spec_json = spec.model_dump(by_alias=True, mode="json")
        yield sse.spec_saved(spec_json, spec.version)

        # Present spec to user
        summary = await present_spec_to_user(spec)
        yield sse.assistant(summary)

    async def _handle_confirm(
        self,
        container_id: str,
        auth_token: str,
        spec: AppSpec,
        sse: SSEBridge,
        cancel_event: Optional[asyncio.Event],
        trace: PipelineTrace,
    ) -> AsyncGenerator[str, None]:
        """Step 2: Generate frontend code from confirmed spec."""
        yield sse.status("generating_frontend", "Planning file structure...")
        trace.step_start("plan")

        # Get file tree
        file_tree = await self._get_file_tree(container_id, auth_token)

        # Deterministic plan — frontend only
        plan = deterministic_plan(spec, file_tree, include_backend=False)
        trace.step_end("plan", result=plan)
        logger.info(f"[ui-pipeline] Plan: {plan.estimated_files} files")

        yield sse.status("generating_frontend", f"Generating {plan.estimated_files} files...")
        trace.step_start("generate")

        # Generate files
        files_written: list[str] = []
        generated_contents: list[str] = []
        files_done = 0

        async for generated in ui_generate_all_single_call(
            plan=plan,
            spec=spec,
            model_id=f"openrouter/{self.default_model}",
            api_key=self.api_key,
        ):
            if cancel_event and cancel_event.is_set():
                yield sse.status("cancelled", "Cancelled")
                return

            if generated.content.startswith("// GENERATION ERROR"):
                logger.error(f"[ui-pipeline] Generation error for {generated.path}")
                continue

            files_done += 1
            yield sse.status("generating_frontend", f"Writing {generated.path} ({files_done}/{plan.estimated_files})")
            await self._write_file(container_id, auth_token, generated.path, generated.content)
            files_written.append(generated.path)
            generated_contents.append(generated.content)
            yield sse.file_written(generated.path, len(generated.content))
            yield sse.refresh_preview()

        if not files_written:
            yield sse.assistant("Something went wrong — no files were generated. Please try again.")
            return

        trace.step_end("generate", result=len(files_written))

        # Auto-install missing packages
        await self._install_missing_packages(container_id, auth_token, generated_contents)

        # Validate + fix loop (max 2 attempts)
        yield sse.status("building", "Checking build...")
        trace.step_start("validate")
        await asyncio.sleep(2)  # Wait for HMR

        validation = await validate_build(
            container_id, auth_token, self.backend_client, {"frontend"},
        )

        fix_attempt = 0
        while not validation.success and fix_attempt < UI_MODE_MAX_FIX_ATTEMPTS:
            fix_attempt += 1
            yield sse.status("fixing_errors", f"Auto-fixing errors (attempt {fix_attempt}/{UI_MODE_MAX_FIX_ATTEMPTS})...")

            error_summary = format_errors_for_fix(validation.errors)
            fix_result = await self._fix_errors(
                container_id, auth_token, spec, error_summary,
                f"openrouter/{self.default_model}",
            )

            if fix_result:
                await asyncio.sleep(2)
                validation = await validate_build(
                    container_id, auth_token, self.backend_client, {"frontend"},
                )
            else:
                break

        trace.step_end("validate", result=validation.success)

        if validation.success:
            yield sse.status("ready", "Your app is ready!")
            yield sse.assistant(
                f"Your app is ready! I generated {len(files_written)} files with a polished UI. "
                f"Check the preview to see your app in action."
            )
        else:
            yield sse.status("ready", "Generated with some warnings")
            remaining = [e.error for e in validation.errors[:3]]
            yield sse.assistant(
                f"Generated {len(files_written)} files. There are some build warnings "
                f"that I couldn't auto-fix:\n\n"
                + "\n".join(f"- {e}" for e in remaining)
                + "\n\nYou can ask me to fix specific issues."
            )

        # Complete phase
        await self._complete_phase(container_id, auth_token, "design_frontend", "UI generated")
        yield sse.phase_update("complete", "design_frontend", "UI generated")

    async def _handle_edit(
        self,
        container_id: str,
        auth_token: str,
        message: str,
        spec: AppSpec,
        sse: SSEBridge,
        cancel_event: Optional[asyncio.Event],
        trace: PipelineTrace,
    ) -> AsyncGenerator[str, None]:
        """Handle edit requests — read all frontend files, single LLM call."""
        yield sse.status("generating_frontend", "Reading current files...")
        trace.step_start("edit")

        # Read all frontend files
        file_tree = await self._get_file_tree(container_id, auth_token)
        frontend_files: dict[str, str] = {}

        for line in file_tree.strip().split("\n"):
            file_path = line.strip()
            if not file_path:
                continue
            # Read all src/ TypeScript files (pages, components, types, hooks, lib)
            if file_path.startswith("src/") and file_path.endswith((".tsx", ".ts")):
                content = await self._read_file(container_id, auth_token, file_path)
                if content:
                    frontend_files[file_path] = content

        if not frontend_files:
            yield sse.assistant("No frontend files found to edit. Try generating your app first.")
            return

        # Build context with all files
        files_context = "\n\n".join(
            f"### {path}\n```tsx\n{content}\n```"
            for path, content in frontend_files.items()
        )

        system_parts = [
            load_prompt("generate_ui_mode"),
            load_shared("tech_stack"),
            load_shared("design_system"),
        ]
        system_prompt = "\n\n".join(p for p in system_parts if p)

        user_content = (
            f"## Edit Request\n{message}\n\n"
            f"## Current Files\n{files_context}\n\n"
            f"## Output format\n"
            f"For EACH file that needs changes, output:\n"
            f"===FILE: path/to/file.tsx===\n"
            f"<complete updated file content>\n"
            f"===END===\n\n"
            f"Only output files that need changes. Each file must be COMPLETE."
        )

        yield sse.status("generating_frontend", "Applying changes...")

        raw_output = await safe_llm_call(
            model_id=f"openrouter/{self.default_model}",
            messages=build_messages(system_prompt, user_content, f"openrouter/{self.default_model}"),
            api_key=self.api_key,
            max_tokens=16000,
        )

        if raw_output is None:
            yield sse.assistant("I'm having trouble right now. Please try again in a moment.")
            trace.step_end("edit", status="failed")
            return

        # Parse file blocks
        file_blocks = re.findall(
            r'===FILE:\s*(.+?)\s*===\s*\n(.*?)===END===',
            raw_output,
            re.DOTALL,
        )

        planned_paths = set(frontend_files.keys())
        files_written = []

        for path, content in file_blocks:
            path = path.strip()
            content = content.strip()
            if not path or not content:
                continue
            content = _strip_fences(content)
            content = _strip_phantom_imports(content, planned_paths)
            content = _ensure_default_export(content, path)

            await self._write_file(container_id, auth_token, path, content)
            files_written.append(path)
            yield sse.file_written(path, len(content))
            yield sse.refresh_preview()

        if not files_written:
            # Maybe the LLM responded with text instead of file blocks
            yield sse.assistant(raw_output)
        else:
            # Validate after edit
            yield sse.status("building", "Checking build...")
            await asyncio.sleep(2)
            validation = await validate_build(
                container_id, auth_token, self.backend_client, {"frontend"},
            )

            if not validation.success:
                # One fix attempt for edits
                error_summary = format_errors_for_fix(validation.errors)
                await self._fix_errors(
                    container_id, auth_token, spec, error_summary,
                    f"openrouter/{self.default_model}",
                )
                await asyncio.sleep(2)

            yield sse.status("ready", "Changes applied!")
            yield sse.assistant(f"Updated {len(files_written)} file(s): {', '.join(files_written)}")

        trace.step_end("edit", result=len(files_written))

    # ------------------------------------------------------------------
    # Shared helpers
    # ------------------------------------------------------------------

    async def _save_spec(self, container_id: str, auth_token: str, spec: AppSpec, ui_mode: bool = False) -> bool:
        """Save spec to backend-go with optional ui_mode metadata."""
        try:
            spec_data = spec.model_dump(by_alias=True, mode="json")
            if ui_mode:
                spec_data["_ui_mode"] = True
            async with self.backend_client.create_client() as http:
                resp = await http.put(
                    f"/containers/{container_id}/spec",
                    json={"spec": spec_data, "version": spec.version},
                    headers=self.backend_client._headers(auth_token),
                )
                return resp.status_code == 200
        except Exception as e:
            logger.error(f"[ui-pipeline] Spec save failed: {e}")
            return False

    async def _get_file_tree(self, container_id: str, auth_token: str) -> str:
        """Get file tree from backend-go as JSON string.

        Returns a JSON string (not a list) — matches deterministic_plan's expected input.
        """
        try:
            async with self.backend_client.create_client() as http:
                resp = await http.get(
                    f"/containers/{container_id}/file-tree",
                    headers=self.backend_client._headers(auth_token),
                )
                if resp.status_code == 200:
                    return json.dumps(resp.json())
        except Exception as e:
            logger.error(f"[ui-pipeline] File tree failed: {e}")
        return "[]"

    async def _read_file(self, container_id: str, auth_token: str, path: str) -> Optional[str]:
        """Read a file from the container."""
        try:
            async with self.backend_client.create_client() as http:
                resp = await http.get(
                    f"/containers/{container_id}/file",
                    params={"path": path},
                    headers=self.backend_client._headers(auth_token),
                )
                if resp.status_code == 200:
                    return resp.json().get("content", "")
        except Exception:
            pass
        return None

    async def _write_file(self, container_id: str, auth_token: str, path: str, content: str):
        """Write a file to the container."""
        try:
            async with self.backend_client.create_client() as http:
                await http.put(
                    f"/containers/{container_id}/files",
                    json={"path": path, "content": content},
                    headers=self.backend_client._headers(auth_token),
                )
        except Exception as e:
            logger.error(f"[ui-pipeline] File write failed for {path}: {e}")

    async def _install_missing_packages(self, container_id: str, auth_token: str, contents: list[str]):
        """Install any npm packages not in the template."""
        missing = collect_missing_packages(contents)
        if not missing:
            return
        logger.info(f"[ui-pipeline] Installing packages: {missing}")
        try:
            async with self.backend_client.create_client() as http:
                await http.post(
                    f"/containers/{container_id}/exec",
                    json={"command": f"cd /app && bun add {' '.join(missing)}", "scope": "frontend"},
                    headers=self.backend_client._headers(auth_token),
                    timeout=60,
                )
        except Exception as e:
            logger.error(f"[ui-pipeline] Package install failed: {e}")

    async def _fix_errors(
        self,
        container_id: str,
        auth_token: str,
        spec: AppSpec,
        error_summary: str,
        model_id: str,
    ) -> bool:
        """Attempt to fix build errors. Returns True if fix was applied."""
        system_parts = [
            load_prompt("generate_ui_mode"),
            load_shared("tech_stack"),
        ]
        system_prompt = "\n\n".join(p for p in system_parts if p)

        user_content = (
            f"Fix these build errors. Keep the design beautiful and polished.\n\n"
            f"## Errors\n{error_summary}\n\n"
            f"## Output format\n"
            f"For EACH file that needs fixing, output:\n"
            f"===FILE: path/to/file.tsx===\n"
            f"<complete fixed file content>\n"
            f"===END===\n\n"
            f"Each file must be COMPLETE."
        )

        raw_output = await safe_llm_call(
            model_id=model_id,
            messages=build_messages(system_prompt, user_content, model_id),
            api_key=self.api_key,
            max_tokens=16000,
            timeout=60,
        )

        if raw_output is None:
            return False

        file_blocks = re.findall(
            r'===FILE:\s*(.+?)\s*===\s*\n(.*?)===END===',
            raw_output,
            re.DOTALL,
        )

        if not file_blocks:
            return False

        for path, content in file_blocks:
            path = path.strip()
            content = _strip_fences(content.strip())
            if path and content:
                await self._write_file(container_id, auth_token, path, content)

        return True

    async def _complete_phase(self, container_id: str, auth_token: str, phase: str, message: str):
        """Mark a pipeline phase as complete."""
        try:
            async with self.backend_client.create_client() as http:
                await http.post(
                    f"/containers/{container_id}/phases/{phase}/complete",
                    json={"message": message},
                    headers=self.backend_client._headers(auth_token),
                )
        except Exception as e:
            logger.error(f"[ui-pipeline] Phase complete failed: {e}")
