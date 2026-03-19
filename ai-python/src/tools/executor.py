"""Tool executor that dispatches parsed guru-tag commands to backend-go APIs."""

from __future__ import annotations

import asyncio

import structlog

from src.clients.backend_go import BackendGoClient
from src.tools.models import ExecResult, GuruCommand

logger = structlog.get_logger()


class ToolExecutor:
    """Executes parsed guru-tag commands via BackendGoClient.

    Write commands run in parallel via asyncio.gather.
    All other command types run sequentially in order.
    Backend is restarted after any write targets a backend/ path.
    """

    def __init__(self, client: BackendGoClient) -> None:
        self._client = client

    async def execute_commands(
        self,
        container_id: str,
        commands: list[GuruCommand],
        auth_token: str = "",
    ) -> list[ExecResult]:
        """Execute a list of guru commands, writes in parallel, others sequentially."""
        writes = [c for c in commands if c.type == "write"]
        others = [c for c in commands if c.type != "write"]

        results: list[ExecResult] = []

        # Execute all writes in parallel (frontend files first for faster HMR pickup)
        if writes:
            writes.sort(key=lambda c: (1 if c.file_path.startswith("backend/") else 0, c.file_path))
            write_results = await asyncio.gather(
                *[self._execute_write(container_id, cmd, auth_token) for cmd in writes]
            )
            results.extend(write_results)

            # Safety net: if pages/ or router written but App.tsx not updated, auto-generate router App.tsx
            written_paths = {cmd.file_path for cmd in writes}
            has_page_writes = any("src/pages/" in p or "src/router" in p for p in written_paths)
            has_app_write = any(p.endswith("App.tsx") or p.endswith("App.jsx") for p in written_paths)
            if has_page_writes and not has_app_write:
                logger.warning("app_tsx_safety_net", container_id=container_id,
                               msg="Pages written but App.tsx not updated — auto-generating router")
                app_tsx = self._generate_router_app(writes)
                if app_tsx:
                    result = await self._client.write_file(container_id, "src/App.tsx", app_tsx, auth_token)
                    results.append(ExecResult(
                        command="write src/App.tsx (auto-generated router)",
                        scope="frontend",
                        output="Auto-generated App.tsx with router for new pages",
                        exit_code=0 if result else 1,
                        success=bool(result),
                    ))

            # Restart backend if any write targeted backend/ files
            if any(cmd.file_path.startswith("backend/") for cmd in writes):
                await self._restart_backend(container_id, auth_token)

        # Execute non-write commands sequentially
        for cmd in others:
            result = await self._execute_command(container_id, cmd, auth_token)
            results.append(result)

        return results

    async def _execute_write(
        self, container_id: str, cmd: GuruCommand, auth_token: str
    ) -> ExecResult:
        """Execute a single write command."""
        scope = "backend" if cmd.file_path.startswith("backend/") else "frontend"
        result = await self._client.write_file(
            container_id, cmd.file_path, cmd.content, auth_token
        )
        success = bool(result)
        return ExecResult(
            command=f"write {cmd.file_path}",
            scope=scope,
            output=result.get("message", "") if result else "write failed",
            exit_code=0 if success else 1,
            success=success,
        )

    async def _execute_command(
        self, container_id: str, cmd: GuruCommand, auth_token: str
    ) -> ExecResult:
        """Execute a single non-write command."""
        if cmd.type == "rename":
            result = await self._client.rename_file(
                container_id, cmd.old_path, cmd.new_path, auth_token
            )
            return ExecResult(
                command=f"rename {cmd.old_path} -> {cmd.new_path}",
                scope=cmd.scope or "frontend",
                output=result.get("message", "") if result else "rename failed",
                exit_code=0 if result else 1,
                success=bool(result),
            )

        if cmd.type == "delete":
            result = await self._client.delete_file(
                container_id, cmd.file_path, auth_token
            )
            return ExecResult(
                command=f"delete {cmd.file_path}",
                scope=cmd.scope or "frontend",
                output=result.get("message", "") if result else "delete failed",
                exit_code=0 if result else 1,
                success=bool(result),
            )

        if cmd.type == "add-dependency":
            if cmd.scope == "backend":
                result = await self._client.exec_command(
                    container_id, f"go get {cmd.package}", "backend", auth_token
                )
            else:
                result = await self._client.add_dependency(
                    container_id, cmd.package, False, auth_token
                )
            return ExecResult(
                command=f"add-dependency {cmd.package}",
                scope=cmd.scope or "frontend",
                output=result.get("output", "") if result else "add-dependency failed",
                exit_code=result.get("exitCode", 0) if result else 1,
                success=bool(result),
            )

        if cmd.type == "exec":
            result = await self._client.exec_command(
                container_id, cmd.command, cmd.scope or "backend", auth_token
            )
            return ExecResult(
                command=f"exec {cmd.command}",
                scope=cmd.scope or "backend",
                output=result.get("output", "") if result else "exec failed",
                exit_code=result.get("exitCode", 0) if result else 1,
                success=bool(result),
            )

        if cmd.type == "db-push":
            await self._restart_backend(container_id, auth_token)
            return ExecResult(
                command="db-push",
                scope=cmd.scope or "backend",
                output="backend restarted for db-push",
                exit_code=0,
                success=True,
            )

        logger.warning("unknown_command_type", type=cmd.type)
        return ExecResult(
            command=f"unknown:{cmd.type}",
            scope=cmd.scope or "unknown",
            output=f"unknown command type: {cmd.type}",
            exit_code=1,
            success=False,
        )

    def _generate_router_app(self, writes: list[GuruCommand]) -> str | None:
        """Generate a basic App.tsx with router for written page files."""
        import re

        pages: list[tuple[str, str, str]] = []  # (component_name, import_path, route_path)
        layout_path: str | None = None

        for cmd in writes:
            if not cmd.file_path.startswith("src/"):
                continue

            # Detect layout component
            if "layout" in cmd.file_path.lower() and cmd.file_path.endswith(".tsx"):
                layout_path = cmd.file_path.replace("src/", "@/").replace(".tsx", "")
                continue

            # Detect page components
            if "src/pages/" in cmd.file_path and cmd.file_path.endswith(".tsx"):
                filename = cmd.file_path.split("/")[-1].replace(".tsx", "")
                import_path = cmd.file_path.replace("src/", "@/").replace(".tsx", "")
                # Convert filename to route: Dashboard -> /, PurchaseOrders -> /purchase-orders
                if filename.lower() == "dashboard":
                    route = "/"
                else:
                    route = "/" + re.sub(r"([A-Z])", r"-\1", filename).lower().lstrip("-")
                pages.append((filename, import_path, route))

        if not pages:
            return None

        # Build imports
        imports = ["import { createBrowserRouter, RouterProvider } from 'react-router-dom'"]
        if layout_path:
            imports.append(f"import Layout from '{layout_path}'")
        for name, path, _ in pages:
            imports.append(f"import {name} from '{path}'")

        # Build routes (MUST have commas between entries)
        if layout_path:
            children = []
            for name, _, route in pages:
                children.append(f"        {{ path: '{route}', element: <{name} /> }},")
            routes = f"""  {{
    path: '/',
    element: <Layout />,
    children: [
{chr(10).join(children)}
    ],
  }}"""
        else:
            route_lines = []
            for name, _, route in pages:
                route_lines.append(f"  {{ path: '{route}', element: <{name} /> }},")
            routes = chr(10).join(route_lines)

        return f"""{chr(10).join(imports)}

const router = createBrowserRouter([
{routes}
], {{
  basename: import.meta.env.BASE_URL,
}})

export default function App() {{
  return <RouterProvider router={{router}} />
}}
"""

    async def _restart_backend(
        self, container_id: str, auth_token: str
    ) -> None:
        """Stop and start the backend service."""
        await self._client.stop_backend(container_id, auth_token)
        await self._client.start_backend(container_id, auth_token)
