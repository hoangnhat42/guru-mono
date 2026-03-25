"""Pipeline Orchestrator — coordinates all pipeline steps.

This replaces the simple agent loop in routes.py with a structured,
multi-step pipeline:

  Classify → Spec → Plan → Generate → Validate → Present

Each step uses a focused prompt and produces structured output.
The orchestrator streams SSE events to the frontend as it progresses.
"""
from __future__ import annotations

import asyncio
import json
import logging
from typing import AsyncGenerator, Optional

from src.bridge.sse import SSEBridge
from src.models.spec import AppSpec, parse_spec, empty_spec
from src.pipeline.classifier import classify, Classification
from src.pipeline.spec_engine import generate_spec, update_spec, present_spec_to_user
from src.pipeline.planner import plan_from_spec, deterministic_plan, FilePlan
from src.pipeline.spec_diff import diff_specs, SpecDiff
from src.pipeline.generator import generate_all, GeneratedFile, collect_missing_packages
from src.pipeline.validator import validate_build, format_errors_for_fix, MAX_FIX_ATTEMPTS
from src.pipeline.base import load_prompt, build_messages
from src.pipeline.templates import match_template, get_template
from src.pipeline.trace import PipelineTrace
from src.tools.base import BackendGoClient

logger = logging.getLogger(__name__)


class PipelineOrchestrator:
    """Orchestrates the multi-step generation pipeline.

    Manages state across steps and streams SSE events to the frontend.
    """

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
        """Run the full pipeline, yielding SSE events.

        This is the main entry point called from the chat route.
        """
        sse = SSEBridge()
        trace = PipelineTrace(container_id=container_id, message=message)

        try:
            # -----------------------------------------------------------
            # Step 0: Classify intent
            # -----------------------------------------------------------
            yield sse.status("thinking", "Analyzing your request...")
            trace.step_start("classify")

            current_spec = None
            if current_spec_json:
                try:
                    current_spec, errors = parse_spec(current_spec_json)
                    if errors:
                        logger.warning(f"[pipeline] Spec parse warnings: {errors}")
                except Exception as e:
                    logger.error(f"[pipeline] Spec parse failed: {e}")

            has_spec = current_spec is not None and len(current_spec.entities) > 0
            history_summary = self._summarize_history(history)

            classification = await classify(
                message=message,
                has_spec=has_spec,
                history_summary=history_summary,
                model_id=f"openrouter/{self.fast_model}",
                api_key=self.api_key,
            )
            trace.step_end("classify", result=classification)

            if _cancelled(cancel_event):
                yield sse.status("cancelled", "Cancelled")
                return

            # -----------------------------------------------------------
            # Route based on intent
            # -----------------------------------------------------------

            if classification.intent in ("question", "social"):
                trace.step_skip("spec", f"{classification.intent} intent")
                async for event in self._handle_question(message, history, sse):
                    yield event
                trace.finish()
                return

            if classification.intent == "new_project":
                async for event in self._handle_new_project(
                    container_id, auth_token, message, sse, cancel_event, trace,
                ):
                    yield event
                trace.finish()
                return

            if classification.intent == "confirm":
                if current_spec and len(current_spec.entities) > 0:
                    async for event in self._handle_confirm(
                        container_id, auth_token, current_spec, sse, cancel_event, trace,
                    ):
                        yield event
                else:
                    # No spec found — log for debugging and give helpful message
                    logger.warning(
                        f"[pipeline] Confirm intent but no spec. "
                        f"current_spec_json exists: {current_spec_json is not None}, "
                        f"current_spec parsed: {current_spec is not None}"
                    )
                    yield sse.assistant(
                        "I don't have a project plan to confirm yet. "
                        "Please describe what you'd like to build — for example: "
                        "\"Build me a Todo app\" or \"Create an inventory management system\"."
                    )
                    yield sse.done(None)
                    yield sse.done_marker()
                trace.finish()
                return

            if classification.intent in ("edit", "fix_bug"):
                async for event in self._handle_edit(
                    container_id, auth_token, message, current_spec,
                    classification, sse, cancel_event, trace,
                ):
                    yield event
                trace.finish()
                return

            if classification.intent == "generate_tests":
                if current_spec:
                    async for event in self._handle_generate_tests(
                        container_id, auth_token, current_spec, sse, cancel_event, trace,
                    ):
                        yield event
                else:
                    yield sse.assistant("No project spec found. Generate your app first, then I can write tests for it.")
                    yield sse.done(None)
                    yield sse.done_marker()
                trace.finish()
                return

            # Fallback
            yield sse.assistant("I'm not sure what you'd like me to do. Could you rephrase?")
            yield sse.done(None)
            yield sse.done_marker()
            trace.finish()

        except Exception as e:
            logger.exception(f"[pipeline] Unhandled error: {e}")
            yield sse.error(str(e))
            yield sse.done_marker()
            trace.finish("error")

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
        trace: Optional[PipelineTrace] = None,
    ) -> AsyncGenerator[str, None]:
        """Handle new project: generate spec → present to user for confirmation.

        If the message matches a known template (todo, blog, crm, ecommerce),
        the pre-built spec is used directly — skipping the LLM spec generation call.
        """
        yield sse.status("thinking", "Analyzing requirements...")
        if trace:
            trace.step_start("spec")

        # Fast path: try template match before calling LLM
        template_slug = match_template(message)
        template_data = get_template(template_slug) if template_slug else None

        if template_data:
            logger.info(f"[pipeline] Template match: {template_slug}")
            yield sse.status("thinking", f"Using '{template_slug}' template...")
            from src.models.spec import parse_spec
            try:
                spec, _ = parse_spec(template_data)
            except Exception as e:
                logger.warning(f"[pipeline] Template parse failed, falling back to LLM: {e}")
                spec = None
                template_slug = None
        else:
            spec = None

        # Fallback: generate spec via LLM
        if spec is None:
            spec, errors = await generate_spec(
                message=message,
                model_id=f"openrouter/{self.default_model}",
                api_key=self.api_key,
            )

            if not spec or errors:
                if trace:
                    trace.step_end("spec", status="failed", error="; ".join(errors if errors else []))
                error_msg = "; ".join(errors) if errors else "Failed to generate spec"
                yield sse.assistant(f"I had trouble understanding the requirements: {error_msg}\n\nCould you describe your app in more detail?")
                yield sse.done(None)
                yield sse.done_marker()
                return

        if trace:
            trace.step_end("spec", result={"template": template_slug} if template_slug else spec)

        # Save spec to backend-go
        saved = await self._save_spec(container_id, auth_token, spec)
        if not saved:
            logger.error(f"[pipeline] CRITICAL: Spec save failed for {container_id}")
            yield sse.assistant("⚠️ Generated the spec but failed to save it. Please try again.")
            yield sse.done(None)
            yield sse.done_marker()
            return

        # Emit spec_saved event so frontend can update the spec panel
        spec_json = spec.model_dump(by_alias=True, mode="json")
        yield sse.spec_saved(spec_json, spec.version)

        # Present spec to user
        summary = await present_spec_to_user(spec)
        yield sse.assistant(summary)

        # Complete BA phase
        await self._complete_phase(container_id, auth_token, "ba", "Requirements analyzed")
        yield sse.phase_update("complete", "ba", "Requirements analyzed")

        yield sse.done(None)
        yield sse.done_marker()

    async def _handle_confirm(
        self,
        container_id: str,
        auth_token: str,
        spec: AppSpec,
        sse: SSEBridge,
        cancel_event: Optional[asyncio.Event],
        trace: Optional[PipelineTrace] = None,
    ) -> AsyncGenerator[str, None]:
        """Handle confirmation: plan → generate frontend → validate."""
        # Phase enforcement: confirm triggers design_frontend, which requires BA completed
        allowed, reason = await self._check_phase_allowed(
            container_id, auth_token, "design_frontend",
        )
        if not allowed:
            yield sse.assistant(reason)
            yield sse.done(None)
            yield sse.done_marker()
            return

        yield sse.status("thinking", "Planning file structure...")
        if trace:
            trace.step_start("plan")

        # Get file tree
        file_tree = await self._get_file_tree(container_id, auth_token)

        # Use deterministic plan for initial generation — it reliably includes
        # all required files (router.tsx, ErrorBoundary, etc.) whereas LLM plans
        # frequently omit critical wiring files.
        plan = deterministic_plan(spec, file_tree, include_backend=False)
        if trace:
            trace.step_end("plan", result=plan)
        logger.info(f"[pipeline] Plan: {plan.estimated_files} files")

        yield sse.status("writing", f"Generating {plan.estimated_files} files...")
        if trace:
            trace.step_start("generate")

        # Generate and write files
        files_written: list[str] = []
        generated_contents: list[str] = []
        scopes: set[str] = set()
        files_done = 0

        async for generated in generate_all(
            plan=plan,
            spec=spec,
            read_file_fn=lambda p: self._read_file(container_id, auth_token, p),
            model_id=f"openrouter/{self.default_model}",
            api_key=self.api_key,
            include_backend=False,
        ):
            if _cancelled(cancel_event):
                yield sse.status("cancelled", "Cancelled")
                return

            if generated.content.startswith("// GENERATION ERROR"):
                logger.error(f"[pipeline] Generation error for {generated.path}")
                continue

            files_done += 1
            yield sse.status("writing", f"Writing {generated.path} ({files_done}/{plan.estimated_files})")
            await self._write_file(container_id, auth_token, generated.path, generated.content)
            files_written.append(generated.path)
            generated_contents.append(generated.content)
            scopes.add(generated.scope)
            yield sse.file_written(generated.path, len(generated.content))
            yield sse.refresh_preview()

        if not files_written:
            yield sse.assistant("Something went wrong — no files were generated. Please try again.")
            yield sse.done(None)
            yield sse.done_marker()
            return

        if trace:
            trace.step_end("generate", result=len(files_written))

        # Auto-install missing npm packages before build
        await self._install_missing_packages(container_id, auth_token, generated_contents)

        # Validate + multi-attempt fix loop
        yield sse.status("fixing", "Checking build...")
        if trace:
            trace.step_start("validate")
        await asyncio.sleep(2)  # Wait for HMR

        validation = await validate_build(
            container_id, auth_token, self.backend_client, scopes,
        )
        if trace:
            trace.step_end("validate", result=validation)

        async for event in self._run_fix_loop(
            container_id, auth_token, plan, spec, scopes,
            validation, sse, trace, cancel_event,
        ):
            yield event

        # Complete phase
        await self._complete_phase(container_id, auth_token, "design_frontend",
                                   f"Generated {len(files_written)} frontend files")
        yield sse.phase_update("complete", "design_frontend",
                               f"Generated {len(files_written)} files")

        # Present summary
        file_list = "\n".join(f"- `{f}`" for f in files_written)
        yield sse.assistant(
            f"Frontend is ready! I generated {len(files_written)} files:\n\n{file_list}\n\n"
            f"When you want to add a backend with database persistence, just let me know."
        )

        yield sse.done(None)
        yield sse.done_marker()

    async def _handle_edit(
        self,
        container_id: str,
        auth_token: str,
        message: str,
        current_spec: Optional[AppSpec],
        classification: Classification,
        sse: SSEBridge,
        cancel_event: Optional[asyncio.Event],
        trace: Optional[PipelineTrace] = None,
    ) -> AsyncGenerator[str, None]:
        """Handle edit request: update spec → plan → generate affected files → validate."""
        include_backend = classification.scope.get("backend", False)

        # Phase enforcement: backend generation requires design_frontend completed
        if include_backend:
            allowed, reason = await self._check_phase_allowed(
                container_id, auth_token, "backend",
            )
            if not allowed:
                yield sse.assistant(reason)
                yield sse.done(None)
                yield sse.done_marker()
                return

        # ---------------------------------------------------------------
        # Fast path for fix_bug: validate → fix loop → done
        # No need to regenerate from spec — just fix the build errors.
        # ---------------------------------------------------------------
        if classification.intent == "fix_bug" and current_spec:
            yield sse.status("fixing", "Checking build errors...")
            if trace:
                trace.step_start("fix_bug")

            spec = current_spec
            scopes = {"frontend"}
            if include_backend:
                scopes.add("backend")

            # Get the file plan so fix loop can match error hints to operations
            file_tree = await self._get_file_tree(container_id, auth_token)
            plan = await plan_from_spec(
                spec=spec,
                file_tree=file_tree,
                include_backend=include_backend,
                model_id=f"openrouter/{self.fast_model}",
                api_key=self.api_key,
            )

            await asyncio.sleep(2)
            validation = await validate_build(
                container_id, auth_token, self.backend_client, scopes,
            )

            if validation.success:
                yield sse.assistant("Build is passing — no errors found.")
            else:
                async for event in self._run_fix_loop(
                    container_id, auth_token, plan, spec, scopes,
                    validation, sse, trace, cancel_event,
                ):
                    yield event

                # Re-validate after fix loop
                await asyncio.sleep(2)
                final = await validate_build(
                    container_id, auth_token, self.backend_client, scopes,
                )
                if final.success:
                    yield sse.assistant("Build errors fixed!")
                else:
                    error_summary = format_errors_for_fix(final.errors)
                    yield sse.assistant(
                        f"Some build errors remain after auto-fix:\n\n```\n{error_summary[:500]}\n```\n\n"
                        "I'll try a different approach — please describe the issue."
                    )

            if trace:
                trace.step_end("fix_bug")
            yield sse.done(None)
            yield sse.done_marker()
            return

        # ---------------------------------------------------------------
        # Normal edit path: update spec → plan → generate → validate
        # ---------------------------------------------------------------

        # Step 1: Update spec if we have one
        old_spec = current_spec  # Keep reference for diff
        if current_spec:
            yield sse.status("thinking", "Updating spec...")
            if trace:
                trace.step_start("spec")
            updated_spec, errors = await update_spec(
                message=message,
                current_spec=current_spec,
                classification_desc=classification.description,
                model_id=f"openrouter/{self.default_model}",
                api_key=self.api_key,
            )
            if updated_spec and not errors:
                spec = updated_spec
                saved = await self._save_spec(container_id, auth_token, spec)
                if saved:
                    spec_json = spec.model_dump(by_alias=True, mode="json")
                    yield sse.spec_saved(spec_json, spec.version)
                if trace:
                    trace.step_end("spec", result=spec)
            else:
                spec = current_spec
                if trace:
                    trace.step_end("spec", status="failed", error="; ".join(errors))
                logger.warning(f"[pipeline] Spec update failed, using current: {errors}")
        else:
            old_spec = None
            spec = empty_spec("Project")
            if trace:
                trace.step_skip("spec", "no existing spec")

        # Compute spec diff to identify affected entities/screens
        spec_change = diff_specs(old_spec, spec)
        if not spec_change.is_empty:
            logger.info(f"[pipeline] Spec diff: {spec_change.summary()}")

        # Step 2: Plan
        yield sse.status("thinking", "Planning changes...")
        if trace:
            trace.step_start("plan")
        file_tree = await self._get_file_tree(container_id, auth_token)
        plan = await plan_from_spec(
            spec=spec,
            file_tree=file_tree,
            include_backend=include_backend,
            model_id=f"openrouter/{self.fast_model}",
            api_key=self.api_key,
        )

        # Filter plan based on spec diff — only regenerate affected files
        if not spec_change.is_empty and old_spec is not None:
            plan = _filter_plan_by_diff(plan, spec_change)
            logger.info(f"[pipeline] Filtered plan: {plan.estimated_files} files (was {len(plan.operations)})")

        if trace:
            trace.step_end("plan", result=plan)

        # Step 3: Generate
        yield sse.status("writing", f"Generating {plan.estimated_files} files...")
        if trace:
            trace.step_start("generate")
        files_written: list[str] = []
        generated_contents: list[str] = []
        scopes: set[str] = set()
        files_done = 0

        async for generated in generate_all(
            plan=plan,
            spec=spec,
            read_file_fn=lambda p: self._read_file(container_id, auth_token, p),
            model_id=f"openrouter/{self.default_model}",
            api_key=self.api_key,
            include_backend=include_backend,
        ):
            if _cancelled(cancel_event):
                yield sse.status("cancelled", "Cancelled")
                return

            if generated.content.startswith("// GENERATION ERROR"):
                continue

            files_done += 1
            yield sse.status("writing", f"Writing {generated.path} ({files_done}/{plan.estimated_files})")
            await self._write_file(container_id, auth_token, generated.path, generated.content)
            files_written.append(generated.path)
            generated_contents.append(generated.content)
            scopes.add(generated.scope)
            yield sse.file_written(generated.path, len(generated.content))
            yield sse.refresh_preview()

        if trace:
            trace.step_end("generate", result=len(files_written))

        # Auto-install missing npm packages before build
        if generated_contents:
            await self._install_missing_packages(container_id, auth_token, generated_contents)

        # Step 4: Validate + multi-attempt fix loop
        if files_written:
            yield sse.status("fixing", "Checking build...")
            if trace:
                trace.step_start("validate")
            await asyncio.sleep(2)
            validation = await validate_build(
                container_id, auth_token, self.backend_client, scopes,
            )
            if trace:
                trace.step_end("validate", result=validation)

            async for event in self._run_fix_loop(
                container_id, auth_token, plan, spec, scopes,
                validation, sse, trace, cancel_event,
            ):
                yield event

        # Complete backend phase if applicable
        if include_backend:
            await self._complete_phase(container_id, auth_token, "backend",
                                       f"Generated backend with {len([f for f in files_written if f.startswith('backend/')])} files")
            yield sse.phase_update("complete", "backend", "Backend generated")

        # Summary
        if files_written:
            file_list = "\n".join(f"- `{f}`" for f in files_written)
            yield sse.assistant(f"Done! Updated {len(files_written)} files:\n\n{file_list}")
        else:
            yield sse.assistant("No changes were needed.")

        yield sse.done(None)
        yield sse.done_marker()

    async def _handle_question(
        self,
        message: str,
        history: list[dict],
        sse: SSEBridge,
    ) -> AsyncGenerator[str, None]:
        """Handle a question with a single LLM call (no code generation)."""
        from litellm import acompletion

        system_content = (
            "You are GURU, an AI-powered full-stack development platform. "
            "You help users build, modify, and deploy containerized web applications via chat. "
            "Answer the user's question concisely. "
            "IMPORTANT: Always respond in the same language as the user's message. "
            "If the user writes in Vietnamese, respond in Vietnamese. "
            "If the user writes in English, respond in English."
        )
        messages = [
            {"role": "system", "content": system_content},
            *history[-10:],
            {"role": "user", "content": message},
        ]

        try:
            response = await acompletion(
                model=f"openrouter/{self.fast_model}",
                messages=messages,
                api_key=self.api_key,
                max_tokens=2000,
                temperature=0.3,
                stream=True,
            )

            async for chunk in response:
                delta = chunk.choices[0].delta if chunk.choices else None
                if delta and delta.content:
                    yield sse.assistant(delta.content)

        except Exception as e:
            yield sse.error(f"Failed to answer: {e}")

        yield sse.done(None)
        yield sse.done_marker()

    async def _handle_generate_tests(
        self,
        container_id: str,
        auth_token: str,
        spec: AppSpec,
        sse: SSEBridge,
        cancel_event: Optional[asyncio.Event],
        trace: Optional[PipelineTrace] = None,
    ) -> AsyncGenerator[str, None]:
        """Generate test files for the current spec.

        Creates:
        - backend/{entity}_handler_test.go for each entity (Go httptest)
        - src/__tests__/{Screen}.test.tsx for each screen (vitest + RTL)
        """
        from src.pipeline.base import load_prompt
        from src.pipeline.generator import _strip_fences
        from litellm import acompletion

        yield sse.status("writing", "Generating tests...")
        if trace:
            trace.step_start("generate_tests")

        test_prompt = load_prompt("generate_tests")
        files_written: list[str] = []

        # --- Backend tests: one per entity handler ---
        for entity in spec.entities:
            if _cancelled(cancel_event):
                yield sse.status("cancelled", "Cancelled")
                return

            endpoints = [ep for ep in spec.api.endpoints if ep.entity == entity.name]
            if not endpoints:
                continue

            path = f"backend/handlers/{entity.name.lower()}_handler_test.go"
            yield sse.status("writing", f"Writing {path}")

            try:
                _model_id = f"openrouter/{self.default_model}"
                response = await acompletion(
                    model=_model_id,
                    messages=build_messages(test_prompt, (
                        f"Generate Go httptest tests for entity: {entity.name}\n"
                        f"Table: {entity.table}\n"
                        f"Endpoints:\n{json.dumps([ep.model_dump() for ep in endpoints], indent=2)}\n"
                        f"Fields:\n{json.dumps([f.model_dump() for f in entity.fields], indent=2)}\n\n"
                        f"Output the COMPLETE backend/handlers/{entity.name.lower()}_handler_test.go file."
                    ), _model_id),
                    api_key=self.api_key,
                    max_tokens=4000,
                    temperature=0.0,
                    stream=False,
                )
                content = _strip_fences(response.choices[0].message.content or "")
                await self._write_file(container_id, auth_token, path, content)
                files_written.append(path)
                yield sse.file_written(path, len(content))
                yield sse.refresh_preview()
            except Exception as e:
                logger.error(f"[pipeline] Test gen failed for {path}: {e}")

        # --- Frontend tests: one per screen ---
        for screen in spec.screens:
            if _cancelled(cancel_event):
                yield sse.status("cancelled", "Cancelled")
                return

            path = f"src/__tests__/{screen.name}.test.tsx"
            yield sse.status("writing", f"Writing {path}")

            try:
                _model_id = f"openrouter/{self.default_model}"
                response = await acompletion(
                    model=_model_id,
                    messages=build_messages(test_prompt, (
                        f"Generate vitest + React Testing Library tests for page: {screen.name}\n"
                        f"Route: {screen.route}\n"
                        f"Type: {screen.type}\n"
                        f"Entity: {screen.entity or 'none'}\n\n"
                        f"Output the COMPLETE src/__tests__/{screen.name}.test.tsx file."
                    ), _model_id),
                    api_key=self.api_key,
                    max_tokens=2000,
                    temperature=0.0,
                    stream=False,
                )
                content = _strip_fences(response.choices[0].message.content or "")
                await self._write_file(container_id, auth_token, path, content)
                files_written.append(path)
                yield sse.file_written(path, len(content))
            except Exception as e:
                logger.error(f"[pipeline] Test gen failed for {path}: {e}")

        if trace:
            trace.step_end("generate_tests", result=len(files_written))

        if files_written:
            file_list = "\n".join(f"- `{f}`" for f in files_written)
            yield sse.assistant(
                f"Generated {len(files_written)} test files:\n\n{file_list}\n\n"
                f"Backend tests use `net/http/httptest` and skip when `TEST_DATABASE_URL` is not set. "
                f"Frontend tests use Vitest + React Testing Library."
            )
        else:
            yield sse.assistant("No test files were generated — the spec has no entities or screens yet.")

        yield sse.done(None)
        yield sse.done_marker()

    # ------------------------------------------------------------------
    # Backend-Go API helpers
    # ------------------------------------------------------------------

    async def _save_spec(self, container_id: str, auth_token: str, spec: AppSpec) -> bool:
        """Save spec to backend-go via PUT /containers/:id/spec.

        Returns True on success, False on failure.
        Uses mode='json' to ensure datetime objects are serialized properly.
        """
        try:
            spec_json = spec.model_dump(by_alias=True, mode="json")
            async with self.backend_client.create_client() as http:
                resp = await http.put(
                    f"/containers/{container_id}/spec",
                    json={"spec": spec_json},
                    headers=self.backend_client._headers(auth_token),
                )
                if resp.status_code not in (200, 201):
                    logger.error(f"[pipeline] Spec save returned {resp.status_code}: {resp.text}")
                    return False
                return True
        except Exception as e:
            logger.error(f"[pipeline] Failed to save spec: {e}")
            return False

    async def _get_file_tree(self, container_id: str, auth_token: str) -> str:
        """Get file tree from backend-go."""
        try:
            async with self.backend_client.create_client() as http:
                resp = await http.get(
                    f"/containers/{container_id}/file-tree",
                    headers=self.backend_client._headers(auth_token),
                )
                if resp.status_code == 200:
                    return json.dumps(resp.json())
        except Exception as e:
            logger.warning(f"[pipeline] Failed to get file tree: {e}")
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
                    data = resp.json()
                    return data.get("content", "")
        except Exception:
            pass
        return None

    async def _write_file(self, container_id: str, auth_token: str, path: str, content: str):
        """Write a file to the container."""
        async with self.backend_client.create_client() as http:
            await http.put(
                f"/containers/{container_id}/files",
                json={"path": path, "content": content},
                headers=self.backend_client._headers(auth_token),
            )

    async def _install_missing_packages(
        self, container_id: str, auth_token: str, generated_contents: list[str]
    ):
        """Detect npm packages imported in generated code that aren't pre-installed, and bun add them."""
        missing = collect_missing_packages(generated_contents)
        if not missing:
            return
        pkg_list = " ".join(missing)
        logger.info(f"[pipeline] Installing missing packages: {pkg_list}")
        try:
            async with self.backend_client.create_client() as http:
                resp = await http.post(
                    f"/containers/{container_id}/exec",
                    json={"command": f"bun add {pkg_list} 2>&1 | tail -20", "scope": "frontend"},
                    headers=self.backend_client._headers(auth_token),
                    timeout=60.0,
                )
                if resp.status_code < 400:
                    data = resp.json()
                    if data.get("exitCode", 0) != 0:
                        output = data.get("stdout", "") + data.get("stderr", "")
                        logger.warning(f"[pipeline] bun add failed: {output}")
                    else:
                        logger.info(f"[pipeline] Installed: {pkg_list}")
        except Exception as e:
            logger.warning(f"[pipeline] Failed to install packages: {e}")

    async def _complete_phase(self, container_id: str, auth_token: str, phase_key: str, summary: str):
        """Mark a phase as completed."""
        try:
            async with self.backend_client.create_client() as http:
                await http.patch(
                    f"/containers/{container_id}/phases/{phase_key}",
                    json={"summary": summary},
                    headers=self.backend_client._headers(auth_token),
                )
        except Exception as e:
            logger.warning(f"[pipeline] Failed to complete phase: {e}")

    async def _run_fix_loop(
        self,
        container_id: str,
        auth_token: str,
        plan: FilePlan,
        spec: AppSpec,
        scopes: set,
        initial_validation,
        sse: SSEBridge,
        trace: Optional[PipelineTrace],
        cancel_event: Optional[asyncio.Event],
    ) -> AsyncGenerator[str, None]:
        """Retry fix → validate up to MAX_FIX_ATTEMPTS times.

        On each attempt:
          1. Fix every file with a known error hint.
          2. Re-validate to check if errors are resolved.
          3. Stop early if build passes.
        """
        validation = initial_validation

        for attempt in range(1, MAX_FIX_ATTEMPTS + 1):
            if validation.success:
                break

            error_msg = format_errors_for_fix(validation.errors)
            logger.warning(
                f"[pipeline] Build errors (attempt {attempt}/{MAX_FIX_ATTEMPTS}): {error_msg[:200]}"
            )

            suffix = f" (attempt {attempt}/{MAX_FIX_ATTEMPTS})" if attempt > 1 else ""
            yield sse.status("fixing", f"Fixing build errors{suffix}...")

            if trace:
                trace.step_start(f"fix_{attempt}")

            files_fixed = 0
            for error in validation.errors:
                if error.file_hint:
                    for op in plan.operations:
                        if op.path == error.file_hint:
                            try:
                                fixed = await self._fix_file(
                                    container_id, auth_token, op, spec, error.error,
                                )
                                if fixed:
                                    await self._write_file(
                                        container_id, auth_token, fixed.path, fixed.content,
                                    )
                                    yield sse.file_written(fixed.path, len(fixed.content))
                                    yield sse.refresh_preview()
                                    files_fixed += 1
                            except Exception as e:
                                logger.error(
                                    f"[pipeline] Fix attempt {attempt} failed for {op.path}: {e}"
                                )

            if trace:
                trace.step_end(f"fix_{attempt}", result=f"{files_fixed} files fixed")

            # Re-validate if more attempts remain
            if attempt < MAX_FIX_ATTEMPTS:
                await asyncio.sleep(2)
                validation = await validate_build(
                    container_id, auth_token, self.backend_client, scopes,
                )

    async def _fix_file(
        self,
        container_id: str,
        auth_token: str,
        operation,
        spec: AppSpec,
        error: str,
    ) -> Optional[GeneratedFile]:
        """Attempt to fix a file using the fix_errors prompt."""
        from src.pipeline.base import load_prompt, load_shared
        from src.pipeline.generator import generate_file, _strip_fences
        from litellm import acompletion

        current_content = await self._read_file(container_id, auth_token, operation.path)
        if not current_content:
            return None

        system_prompt = load_prompt("fix_errors")

        _model_id = f"openrouter/{self.premium_model}"
        response = await acompletion(
            model=_model_id,
            messages=build_messages(system_prompt, (
                f"File: {operation.path}\n\n"
                f"Current content:\n```\n{current_content}\n```\n\n"
                f"Error:\n{error}\n\n"
                f"Output the corrected COMPLETE file content."
            ), _model_id),
            api_key=self.api_key,
            max_tokens=16000,
            temperature=0.0,
            stream=False,
        )

        content = _strip_fences(response.choices[0].message.content or "")
        return GeneratedFile(path=operation.path, content=content, scope=operation.scope)

    # ------------------------------------------------------------------
    # Phase enforcement
    # ------------------------------------------------------------------

    async def _get_phases(self, container_id: str, auth_token: str) -> list[dict]:
        """Fetch project phases from backend-go."""
        try:
            async with self.backend_client.create_client() as http:
                resp = await http.get(
                    f"/containers/{container_id}/phases",
                    headers=self.backend_client._headers(auth_token),
                )
                if resp.status_code == 200:
                    return resp.json().get("phases", [])
        except Exception as e:
            logger.warning(f"[pipeline] Failed to fetch phases: {e}")
        return []

    async def _check_phase_allowed(
        self,
        container_id: str,
        auth_token: str,
        required_phase: str,
    ) -> tuple[bool, str]:
        """Check if a phase is allowed to proceed.

        Returns (allowed, reason). A phase is allowed if:
        - It is currently 'in_progress', OR
        - All prerequisite phases are 'completed'

        Phase order: ba → design_frontend → backend → testing
        """
        phases = await self._get_phases(container_id, auth_token)
        if not phases:
            return True, ""  # No phases configured, allow everything

        phase_status = {p["phaseKey"]: p.get("status", "locked") for p in phases}
        phase_order = ["ba", "design_frontend", "backend", "testing"]

        # If the phase is already completed or in_progress, allow
        status = phase_status.get(required_phase, "locked")
        if status in ("completed", "in_progress"):
            return True, ""

        # Check if all prerequisite phases are completed
        for prev_phase in phase_order:
            if prev_phase == required_phase:
                break
            prev_status = phase_status.get(prev_phase, "locked")
            if prev_status != "completed":
                return False, (
                    f"Cannot proceed with '{required_phase}' — "
                    f"prerequisite phase '{prev_phase}' is '{prev_status}'. "
                    f"Please complete it first."
                )

        return True, ""

    # ------------------------------------------------------------------
    # Helpers
    # ------------------------------------------------------------------

    def _summarize_history(self, history: list[dict]) -> str:
        """Create a brief summary of conversation history for the classifier."""
        if not history:
            return ""
        # Take last 3 messages
        recent = history[-3:]
        parts = []
        for msg in recent:
            role = msg.get("role", "")
            content = msg.get("content", "")[:200]
            parts.append(f"{role}: {content}")
        return "\n".join(parts)


def _cancelled(event: Optional[asyncio.Event]) -> bool:
    return event is not None and event.is_set()


def _filter_plan_by_diff(plan: FilePlan, diff: SpecDiff) -> FilePlan:
    """Filter a file plan to only include operations for changed entities/screens.

    Always includes "wiring" files (App.tsx, router.tsx, main.go, types/index.ts)
    since they may need to reflect new/removed entities or screens.
    """
    import re

    # Files that always need updating when spec changes
    ALWAYS_INCLUDE = {
        "src/App.tsx", "src/router.tsx", "src/types/index.ts",
        "backend/main.go",
    }

    affected = diff.affected_entities | diff.affected_screens

    def is_affected(op) -> bool:
        # Always include wiring files
        if op.path in ALWAYS_INCLUDE:
            return True

        # Layout/sidebar may need nav updates for added/removed screens
        if "layout" in op.path.lower() or "sidebar" in op.path.lower():
            if diff.added_screens or diff.removed_screens:
                return True

        # Check if operation path mentions any affected entity/screen
        path_lower = op.path.lower()
        for name in affected:
            # Convert PascalCase to check both forms
            snake = re.sub(r'(?<!^)(?=[A-Z])', '_', name).lower()
            if snake in path_lower or name.lower() in path_lower:
                return True

        # Migration files for affected entities
        if "migrations" in op.path:
            for entity_name in diff.added_entities + diff.modified_entities:
                entity = re.sub(r'(?<!^)(?=[A-Z])', '_', entity_name).lower()
                if entity in op.path.lower():
                    return True

        return False

    filtered_ops = [op for op in plan.operations if is_affected(op)]

    return FilePlan(
        operations=filtered_ops,
        build_order=plan.build_order,
        estimated_files=len(filtered_ops),
    )
