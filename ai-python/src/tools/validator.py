"""Deterministic code validator — fixes common errors before execution.

Runs between parser (guru-tag extraction) and executor (file writes).
Fixes missing imports, validates import paths, checks dependency whitelist.
Zero token cost, <200ms.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

import structlog

from src.tools.models import GuruCommand

logger = structlog.get_logger()

# Packages that are always available (pre-installed in container template)
WHITELISTED_PACKAGES: set[str] = {
    "react", "react-dom", "react-router-dom",
    "tailwindcss", "@tailwindcss/vite", "tailwind-merge", "clsx",
    "lucide-react", "framer-motion", "sonner",
    "axios", "@tanstack/react-query", "zustand",
    "date-fns", "zod", "react-hook-form", "@hookform/resolvers",
    "recharts",
}

# React hooks/APIs that need import from "react"
REACT_HOOKS: set[str] = {
    "useState", "useEffect", "useCallback", "useMemo", "useRef",
    "useContext", "useReducer", "useId", "useTransition",
    "useDeferredValue", "useLayoutEffect", "useImperativeHandle",
    "useSyncExternalStore", "useInsertionEffect",
    "createContext", "forwardRef", "memo", "lazy", "Suspense",
    "Fragment", "createElement", "cloneElement",
}

# Regex to extract import statements
IMPORT_RE = re.compile(
    r'^import\s+(?:(?:\{[^}]*\}|\*\s+as\s+\w+|\w+)\s*,?\s*)*\s*from\s+["\']([^"\']+)["\']',
    re.MULTILINE,
)

# Regex to extract named imports: import { X, Y } from "..."
NAMED_IMPORT_RE = re.compile(
    r'^import\s+\{([^}]*)\}\s+from\s+["\']([^"\']+)["\']',
    re.MULTILINE,
)

# Regex to extract default imports: import X from "..."
DEFAULT_IMPORT_RE = re.compile(
    r'^import\s+(\w+)\s+from\s+["\']([^"\']+)["\']',
    re.MULTILINE,
)


@dataclass
class ContainerContext:
    """Context about the container's current state."""
    existing_files: set[str] = field(default_factory=set)
    package_json: dict = field(default_factory=dict)
    template_files: set[str] = field(default_factory=set)


@dataclass
class ValidatorResult:
    """Result of validation pass."""
    commands: list[GuruCommand] = field(default_factory=list)
    fixes_applied: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)


def validate_commands(
    commands: list[GuruCommand],
    context: ContainerContext,
) -> ValidatorResult:
    """Validate and fix parsed guru-tag commands before execution.

    Only modifies 'write' commands. Other command types pass through unchanged.
    """
    result = ValidatorResult()

    # Collect all file paths being written in this batch (for cross-file resolution)
    batch_files: set[str] = set()
    for cmd in commands:
        if cmd.type == "write":
            batch_files.add(cmd.file_path)

    all_known_files = context.existing_files | context.template_files | batch_files

    for cmd in commands:
        if cmd.type != "write" or not cmd.content:
            result.commands.append(cmd)
            continue

        fixed_content = cmd.content
        file_fixes: list[str] = []
        file_warnings: list[str] = []

        # P0: Fix missing commas between array/object elements (most common syntax error)
        fixed_content, comma_fixes = _fix_missing_commas(fixed_content)
        file_fixes.extend(comma_fixes)

        # P0: Fix hooks outside component (most critical bug)
        if cmd.file_path.endswith((".tsx", ".jsx")):
            fixed_content, hook_fixes = _fix_hooks_outside_component(fixed_content)
            file_fixes.extend(hook_fixes)

        # P0: Add missing React hook imports
        fixed_content, react_fixes = _fix_missing_react_imports(fixed_content)
        file_fixes.extend(react_fixes)

        # P0: Fix default/named export mismatch in page components
        if cmd.file_path.endswith((".tsx", ".jsx")) and "/pages/" in cmd.file_path:
            fixed_content, export_fixes = _fix_export_default(fixed_content, cmd.file_path)
            file_fixes.extend(export_fixes)

        # P0: Check import paths exist
        path_warnings = _check_import_paths(fixed_content, all_known_files, cmd.file_path)
        file_warnings.extend(path_warnings)

        # P0: Check for non-whitelisted packages
        pkg_warnings = _check_package_whitelist(fixed_content, context.package_json)
        file_warnings.extend(pkg_warnings)

        # P1: Detect mock data variables
        mock_warnings = _check_mock_data(fixed_content, cmd.file_path)
        file_warnings.extend(mock_warnings)

        # P2: Merge duplicate imports
        fixed_content, dup_fixes = _merge_duplicate_imports(fixed_content)
        file_fixes.extend(dup_fixes)

        if fixed_content != cmd.content:
            fixed_cmd = GuruCommand(
                type=cmd.type,
                file_path=cmd.file_path,
                content=fixed_content,
                old_path=cmd.old_path,
                new_path=cmd.new_path,
                package=cmd.package,
                scope=cmd.scope,
                command=cmd.command,
            )
            result.commands.append(fixed_cmd)
        else:
            result.commands.append(cmd)

        result.fixes_applied.extend(file_fixes)
        result.warnings.extend(file_warnings)

    for fix in result.fixes_applied:
        logger.info("validator_fix", fix=fix)
    for warn in result.warnings:
        logger.warning("validator_warning", warning=warn)

    return result


def _fix_export_default(content: str, file_path: str) -> tuple[str, list[str]]:
    """Fix named export → default export for page components.

    Page components (src/pages/*.tsx) are imported as default in App.tsx:
        import Dashboard from '@/pages/Dashboard'

    But LLM often generates named export:
        export function Dashboard() { ... }

    This fix converts to:
        export default function Dashboard() { ... }
    """
    fixes: list[str] = []

    # Check if there's already a default export
    if re.search(r'export\s+default\s+', content):
        return content, fixes

    # Find named export function (the main component)
    match = re.search(r'^(export\s+)(function\s+\w+)', content, re.MULTILINE)
    if match:
        content = content[:match.start()] + match.group(1) + "default " + match.group(2) + content[match.end():]
        fixes.append(f"Added 'default' to export in {file_path} (required for default import in App.tsx)")

    return content, fixes


def fix_export_default_in_content(content: str) -> str:
    """Standalone function to add 'export default' to a page component.

    Used by the pipeline's post-execution scan to fix pages already written
    to the container that are missing 'export default'.
    """
    if re.search(r'export\s+default\s+', content):
        return content  # already has default

    match = re.search(r'^(export\s+)(function\s+\w+)', content, re.MULTILINE)
    if match:
        return content[:match.start()] + match.group(1) + "default " + match.group(2) + content[match.end():]

    return content


def _fix_missing_commas(content: str) -> tuple[str, list[str]]:
    """Fix missing commas between array elements AND remove stray commas in JSX props.

    Fix 1 — Add missing commas: LLM forgets comma between objects in an array:
        { path: '/a', element: <A /> }
        { path: '/b', element: <B /> }   ← missing comma after }

    Fix 2 — Remove stray commas in JSX: LLM adds comma in JSX attribute:
        <Textarea rows={3}, {...register("x")} />   ← comma WRONG in JSX
    """
    fixes: list[str] = []
    lines = content.split("\n")

    # --- Pass 1: Fix missing commas between array elements ---
    fixed_lines: list[str] = []
    add_count = 0

    # Track if we're inside JSX (between < and >) to avoid adding commas there
    jsx_depth = 0

    for i, line in enumerate(lines):
        fixed_lines.append(line)
        stripped = line.rstrip()
        trimmed = stripped.strip()

        # Simple JSX depth tracking: opening tags increase, closing/self-closing decrease
        # This is approximate but good enough for our use case
        if trimmed.startswith("<") and not trimmed.startswith("</") and not trimmed.startswith("{"):
            jsx_depth += 1
        if trimmed.endswith("/>") or trimmed.startswith("</"):
            jsx_depth = max(0, jsx_depth - 1)
        if trimmed.endswith(">") and not trimmed.endswith("/>") and not trimmed.startswith("<"):
            # Could be closing > of opening tag
            pass

        # Only fix commas when NOT inside JSX tags
        if i + 1 < len(lines) and jsx_depth == 0:
            next_idx = i + 1
            while next_idx < len(lines) and not lines[next_idx].strip():
                next_idx += 1

            if next_idx < len(lines):
                next_stripped = lines[next_idx].strip()

                # Pattern: } followed by { (missing comma between objects in array)
                if stripped.endswith("}") and next_stripped.startswith("{"):
                    if not stripped.endswith(",") and not next_stripped.startswith(("} else", "} catch", "} finally")):
                        fixed_lines[-1] = stripped + ","
                        add_count += 1

    if add_count > 0:
        fixes.append(f"Added {add_count} missing comma(s) between array/object elements")

    content = "\n".join(fixed_lines)

    # --- Pass 2: Remove stray commas in JSX props ---
    # Pattern: prop={value}, followed by another prop or spread
    # e.g., rows={3}, {...register("x")}  →  rows={3} {...register("x")}
    # e.g., rows={3},\n  {...register}  →  rows={3}\n  {...register}
    jsx_comma_pattern = re.compile(
        r'(\w+=\{[^}]*\})\s*,\s*(\n\s*(?:\{\.\.\.|\w+=|/>|>))'
    )
    new_content, remove_count = jsx_comma_pattern.subn(r'\1 \2', content)
    if remove_count == 0:
        # Also try single-line: prop={value}, prop2= or prop={value}, {...
        jsx_comma_inline = re.compile(
            r'(\w+=\{[^}]*\}),(\s+(?:\{\.\.\.|\w+=))'
        )
        new_content, remove_count = jsx_comma_inline.subn(r'\1\2', content)

    if remove_count > 0:
        fixes.append(f"Removed {remove_count} stray comma(s) from JSX props")
        content = new_content

    return content, fixes


def _fix_hooks_outside_component(content: str) -> tuple[str, list[str]]:
    """Move useState/useEffect/etc calls from module scope into the component function.

    Detects the pattern:
        const [x, setX] = useState(...)   // module scope
        export function Component() {      // component starts here

    Moves hook lines inside the function body.
    """
    fixes: list[str] = []
    lines = content.split("\n")

    # Find the first exported component function
    component_line_idx = None
    for i, line in enumerate(lines):
        stripped = line.strip()
        if re.match(r'^export\s+(default\s+)?function\s+\w+', stripped):
            component_line_idx = i
            break

    if component_line_idx is None:
        return content, fixes

    # Find hook calls BEFORE the component function
    hook_pattern = re.compile(r'^\s*(?:const\s+\[.*\]\s*=\s*use\w+|use\w+\s*\()')
    hook_lines: list[int] = []
    # Also grab computed values that depend on hook state (common pattern)
    computed_pattern = re.compile(r'^\s*const\s+\w+\s*=\s*\w+\.')

    for i in range(component_line_idx):
        stripped = lines[i].strip()
        if not stripped or stripped.startswith("//") or stripped.startswith("import "):
            continue
        if stripped.startswith("interface ") or stripped.startswith("type ") or stripped.startswith("enum "):
            continue
        if hook_pattern.match(lines[i]):
            hook_lines.append(i)
        elif computed_pattern.match(lines[i]) and hook_lines:
            # Computed values after hooks — likely derived from hook state
            hook_lines.append(i)

    if not hook_lines:
        return content, fixes

    # Extract hook lines
    moved_lines = [lines[i] for i in hook_lines]

    # Remove from original positions (reverse order to preserve indices)
    for i in sorted(hook_lines, reverse=True):
        lines.pop(i)
        # Adjust component_line_idx
        if i < component_line_idx:
            component_line_idx -= 1

    # Find the opening brace of the component function
    # The component function line should contain "{"
    func_line = lines[component_line_idx]
    brace_idx = func_line.find("{")
    if brace_idx == -1:
        # Opening brace might be on next line
        if component_line_idx + 1 < len(lines) and "{" in lines[component_line_idx + 1]:
            insert_at = component_line_idx + 2
        else:
            return "\n".join(lines), fixes
    else:
        insert_at = component_line_idx + 1

    # Insert moved lines inside the component function with proper indentation
    indented = ["  " + line.strip() for line in moved_lines if line.strip()]
    for j, line in enumerate(indented):
        lines.insert(insert_at + j, line)

    fixes.append(f"Moved {len(hook_lines)} hook/state declarations inside component function")
    return "\n".join(lines), fixes


_MOCK_PATTERN = re.compile(
    r'\b(?:mock\w+|MOCK_\w+|fake\w+|dummy\w+|sample\w+|placeholder\w+)\b',
    re.IGNORECASE,
)


def _check_mock_data(content: str, file_path: str) -> list[str]:
    """Warn if mock/fake/dummy data variables are detected."""
    warnings: list[str] = []
    for i, line in enumerate(content.split("\n"), 1):
        stripped = line.strip()
        # Skip comments and imports
        if stripped.startswith("//") or stripped.startswith("import "):
            continue
        matches = _MOCK_PATTERN.findall(stripped)
        if matches:
            warnings.append(
                f"Mock data detected in {file_path} line {i}: {', '.join(set(matches))}. "
                f"Use empty state instead (NO MOCK DATA rule)."
            )
    return warnings


def _fix_missing_react_imports(content: str) -> tuple[str, list[str]]:
    """Add missing React hook/API imports."""
    fixes: list[str] = []

    # Find which React hooks are used in the code
    used_hooks: set[str] = set()
    for hook in REACT_HOOKS:
        if re.search(rf'\b{re.escape(hook)}\b', content):
            used_hooks.add(hook)

    if not used_hooks:
        return content, fixes

    # Find existing React imports
    already_imported: set[str] = set()
    react_import_match = re.search(
        r'^import\s+\{([^}]*)\}\s+from\s+["\']react["\']',
        content,
        re.MULTILINE,
    )
    if react_import_match:
        already_imported = {
            name.strip() for name in react_import_match.group(1).split(",") if name.strip()
        }

    # Also check for: import React from "react"
    has_default_react = bool(re.search(r'^import\s+React\s+from\s+["\']react["\']', content, re.MULTILINE))

    missing = used_hooks - already_imported
    if has_default_react:
        pass

    if not missing:
        return content, fixes

    if react_import_match:
        # Extend existing import
        all_imports = sorted(already_imported | missing)
        new_import_line = f'import {{ {", ".join(all_imports)} }} from "react"'
        content = content[:react_import_match.start()] + new_import_line + content[react_import_match.end():]
    else:
        # Add new import at top of file
        sorted_missing = sorted(missing)
        new_import = f'import {{ {", ".join(sorted_missing)} }} from "react";\n'
        content = new_import + content

    fixes.append(f"Added missing React imports: {', '.join(sorted(missing))}")
    return content, fixes


def _check_import_paths(content: str, known_files: set[str], current_file: str) -> list[str]:
    """Check that @/ imports point to files that exist."""
    warnings: list[str] = []

    for match in IMPORT_RE.finditer(content):
        module_path = match.group(1)

        # Only check @/ (alias) imports
        if not module_path.startswith("@/"):
            continue

        # Convert @/components/ui/button → src/components/ui/button
        fs_path_base = module_path.replace("@/", "src/")

        # Check with common extensions
        found = False
        for ext in ("", ".ts", ".tsx", ".js", ".jsx", "/index.ts", "/index.tsx"):
            if f"{fs_path_base}{ext}" in known_files:
                found = True
                break

        if not found:
            warnings.append(
                f"Import path '{module_path}' in {current_file} may not exist "
                f"(checked: {fs_path_base}.ts/.tsx)"
            )

    return warnings


def _check_package_whitelist(content: str, package_json: dict) -> list[str]:
    """Warn about imports from non-whitelisted npm packages."""
    warnings: list[str] = []
    deps = set(package_json.get("dependencies", {}).keys())
    dev_deps = set(package_json.get("devDependencies", {}).keys())
    all_deps = deps | dev_deps | WHITELISTED_PACKAGES

    for match in IMPORT_RE.finditer(content):
        module_path = match.group(1)

        # Skip relative and alias imports
        if module_path.startswith(".") or module_path.startswith("@/"):
            continue

        # Extract package name (handle scoped packages like @tanstack/react-query)
        if module_path.startswith("@"):
            parts = module_path.split("/")
            pkg_name = "/".join(parts[:2]) if len(parts) >= 2 else module_path
        else:
            pkg_name = module_path.split("/")[0]

        if pkg_name not in all_deps:
            warnings.append(
                f"Package '{pkg_name}' is not in the allowed dependency whitelist. "
                f"Use an alternative from the whitelist or implement with plain code."
            )

    return warnings


def _merge_duplicate_imports(content: str) -> tuple[str, list[str]]:
    """Merge duplicate import lines from the same module."""
    fixes: list[str] = []
    lines = content.split("\n")

    # Track imports by module path
    import_map: dict[str, list[tuple[int, set[str]]]] = {}

    for i, line in enumerate(lines):
        match = NAMED_IMPORT_RE.match(line.strip())
        if match:
            names = {n.strip() for n in match.group(1).split(",") if n.strip()}
            module = match.group(2)
            import_map.setdefault(module, []).append((i, names))

    # Find modules with duplicate imports
    lines_to_remove: set[int] = set()
    for module, entries in import_map.items():
        if len(entries) <= 1:
            continue

        # Merge all names into first import
        all_names: set[str] = set()
        for _, names in entries:
            all_names.update(names)

        # Keep first line, remove rest
        first_line_idx = entries[0][0]
        sorted_names = ", ".join(sorted(all_names))
        lines[first_line_idx] = f'import {{ {sorted_names} }} from "{module}";'

        for line_idx, _ in entries[1:]:
            lines_to_remove.add(line_idx)

        fixes.append(f"Merged duplicate imports from '{module}'")

    if lines_to_remove:
        content = "\n".join(line for i, line in enumerate(lines) if i not in lines_to_remove)

    return content, fixes
