# GURU Stable Generation Pipeline — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reduce build errors from ~40% to >95% success rate by adding constrained stack rules, a deterministic code validator, and an auto-fix loop to the AI generation pipeline.

**Architecture:** Three layers inserted into the existing pipeline: (1) Constrained stack rules + component catalog injected into system prompt, (2) Deterministic validator between guru-tag parsing and execution that fixes common import/dependency errors programmatically, (3) Frontend build check + LLM-powered auto-fix loop after execution, sharing a base class with the existing Go `BuildRecoveryService`.

**Tech Stack:** Python 3.12, FastAPI, asyncio, pytest, structlog. All changes in `ai-python/`.

**Spec:** `docs/superpowers/specs/2026-03-19-autofix-pipeline-design.md`

---

## Task 1: Create Dependency Whitelist Context File

**Files:**
- Create: `ai-python/instructions/context/allowed_deps.md`

- [ ] **Step 1: Create the allowed dependencies file**

```markdown
# Allowed Dependencies

CRITICAL RULE: You may ONLY use packages from this whitelist. Any package not listed here is FORBIDDEN. Use alternatives from this list or implement with plain code.

## Frontend Dependencies (already installed in every project)

### Core
- react, react-dom, react-router-dom

### Styling
- tailwindcss, @tailwindcss/vite, tailwind-merge, clsx

### UI Components (import from @/components/ui/*)
- lucide-react (icons)
- framer-motion (animations)
- sonner (toast notifications)

### Data Fetching & State
- axios (HTTP client — use instance from @/lib/api)
- @tanstack/react-query (server state, caching, loading states)
- zustand (client state management)

### Utilities
- date-fns (date formatting/manipulation)
- zod (schema validation)
- react-hook-form (form state management)

### Charts
- recharts (charts and graphs)

## Rules
- Do NOT install packages outside this list with <guru-add-dependency>.
- Do NOT import from packages not in this list.
- If you need functionality not covered, implement it with plain TypeScript code.
- All these packages are pre-installed. You do NOT need to add them as dependencies.
```

- [ ] **Step 2: Add trigger keywords for the new context file**

Modify: `ai-python/src/prompts/instruction_loader.py` — add entry to `CONTEXT_TRIGGERS` dict (after line 111):

```python
    "allowed_deps.md": [
        "dependency", "package", "install", "import", "library",
        "npm", "bun add", "add-dependency",
    ],
```

- [ ] **Step 3: Verify file loads correctly**

Run: `cd /Users/nhn/Desktop/Work/guru/guru-next-fe/ai-python && python -c "from src.prompts.instruction_loader import InstructionLoader; il = InstructionLoader('instructions'); print('context files:', list(il._context.keys())); assert 'allowed_deps.md' in il._context"`

Expected: `allowed_deps.md` appears in context files list.

- [ ] **Step 4: Commit**

```bash
cd /Users/nhn/Desktop/Work/guru/guru-next-fe
git add ai-python/instructions/context/allowed_deps.md ai-python/src/prompts/instruction_loader.py
git commit -m "feat(ai): add dependency whitelist context file for constrained stack"
```

---

## Task 2: Create Component Catalog Context File

**Files:**
- Create: `ai-python/instructions/context/component_catalog.md`

- [ ] **Step 1: Create the component catalog file**

```markdown
# UI Component Catalog

You MUST use these pre-installed shadcn/ui components. Do NOT create custom components that duplicate this functionality.

## Import Pattern
All components import from `@/components/ui/[component-name]`.
Example: `import { Button } from "@/components/ui/button"`

## Available Components

### Buttons & Actions
- **Button**: `<Button variant="default|destructive|outline|secondary|ghost|link" size="default|sm|lg|icon">Label</Button>`
- **Toggle**: `<Toggle pressed={bool} onPressedChange={fn}>Content</Toggle>`

### Layout & Containers
- **Card**: `<Card><CardHeader><CardTitle>Title</CardTitle><CardDescription>Desc</CardDescription></CardHeader><CardContent>Body</CardContent><CardFooter>Footer</CardFooter></Card>`
- **Separator**: `<Separator orientation="horizontal|vertical" />`
- **ScrollArea**: `<ScrollArea className="h-[200px]">Content<ScrollBar orientation="vertical"/></ScrollArea>`
- **Tabs**: `<Tabs defaultValue="tab1"><TabsList><TabsTrigger value="tab1">Tab 1</TabsTrigger></TabsList><TabsContent value="tab1">Content</TabsContent></Tabs>`
- **Accordion**: `<Accordion type="single|multiple" collapsible><AccordionItem value="item-1"><AccordionTrigger>Title</AccordionTrigger><AccordionContent>Content</AccordionContent></AccordionItem></Accordion>`

### Forms & Inputs
- **Input**: `<Input type="text|email|password|number" placeholder="..." value={val} onChange={fn} />`
- **Label**: `<Label htmlFor="input-id">Label text</Label>`
- **Textarea**: `<Textarea placeholder="..." value={val} onChange={fn} />`
- **Select**: `<Select value={val} onValueChange={fn}><SelectTrigger><SelectValue placeholder="Choose..."/></SelectTrigger><SelectContent><SelectItem value="opt1">Option 1</SelectItem></SelectContent></Select>`
- **Checkbox**: `<Checkbox checked={bool} onCheckedChange={fn} />`
- **Switch**: `<Switch checked={bool} onCheckedChange={fn} />`
- **Slider**: `<Slider value={[num]} onValueChange={fn} min={0} max={100} step={1} />`

### Feedback & Overlays
- **Dialog**: `<Dialog open={bool} onOpenChange={fn}><DialogTrigger asChild><Button>Open</Button></DialogTrigger><DialogContent><DialogHeader><DialogTitle>Title</DialogTitle><DialogDescription>Description</DialogDescription></DialogHeader>Body<DialogFooter><Button>Action</Button></DialogFooter></DialogContent></Dialog>`
- **AlertDialog**: `<AlertDialog><AlertDialogTrigger asChild><Button>Delete</Button></AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Are you sure?</AlertDialogTitle><AlertDialogDescription>This cannot be undone.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction>Continue</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>`
- **Sheet**: `<Sheet><SheetTrigger asChild><Button>Open</Button></SheetTrigger><SheetContent side="right"><SheetHeader><SheetTitle>Title</SheetTitle></SheetHeader>Content</SheetContent></Sheet>`
- **Tooltip**: `<TooltipProvider><Tooltip><TooltipTrigger asChild><Button>Hover me</Button></TooltipTrigger><TooltipContent><p>Tooltip text</p></TooltipContent></Tooltip></TooltipProvider>`
- **Toast**: `import { toast } from "sonner"; toast("Message"); toast.success("Done"); toast.error("Failed");`
- **Badge**: `<Badge variant="default|secondary|destructive|outline">Text</Badge>`
- **Progress**: `<Progress value={percent} />`
- **Skeleton**: `<Skeleton className="h-4 w-[200px]" />`

### Data Display
- **Table**: `<Table><TableHeader><TableRow><TableHead>Col</TableHead></TableRow></TableHeader><TableBody><TableRow><TableCell>Data</TableCell></TableRow></TableBody></Table>`
- **Avatar**: `<Avatar><AvatarImage src="url" alt="name" /><AvatarFallback>AB</AvatarFallback></Avatar>`

### Navigation & Menus
- **DropdownMenu**: `<DropdownMenu><DropdownMenuTrigger asChild><Button>Menu</Button></DropdownMenuTrigger><DropdownMenuContent><DropdownMenuLabel>Actions</DropdownMenuLabel><DropdownMenuSeparator/><DropdownMenuItem>Item</DropdownMenuItem></DropdownMenuContent></DropdownMenu>`

## Utility Function
```typescript
import { cn } from "@/lib/utils"
// Merge Tailwind classes conditionally:
<div className={cn("base-class", isActive && "active-class")} />
```

## Rules
- ALWAYS import components from `@/components/ui/[name]`. These files exist in every project.
- Do NOT recreate Table, Dialog, Form, etc. from scratch. Use the components above.
- For icons, use `lucide-react`: `import { Icon } from "lucide-react"`.
- For animations, use `framer-motion`.
- For toast notifications, use `sonner` (already configured).
```

- [ ] **Step 2: Add trigger keywords for the component catalog**

Modify: `ai-python/src/prompts/instruction_loader.py` — add entry to `CONTEXT_TRIGGERS` dict:

```python
    "component_catalog.md": [
        "component", "ui", "button", "dialog", "form", "table",
        "card", "input", "select", "modal", "toast", "shadcn",
        "layout", "design", "giao diện", "màn hình",
    ],
```

- [ ] **Step 3: Verify file loads correctly**

Run: `cd /Users/nhn/Desktop/Work/guru/guru-next-fe/ai-python && python -c "from src.prompts.instruction_loader import InstructionLoader; il = InstructionLoader('instructions'); print('context files:', list(il._context.keys())); assert 'component_catalog.md' in il._context"`

Expected: `component_catalog.md` appears in context files list.

- [ ] **Step 4: Commit**

```bash
cd /Users/nhn/Desktop/Work/guru/guru-next-fe
git add ai-python/instructions/context/component_catalog.md ai-python/src/prompts/instruction_loader.py
git commit -m "feat(ai): add shadcn/ui component catalog context file"
```

---

## Task 3: Add Constrained Stack Rules to Core Instructions

**Files:**
- Modify: `ai-python/instructions/guru_core.txt`

- [ ] **Step 1: Read current guru_core.txt to find insertion point**

Read the first 50 lines to find where to insert the new rules (after the existing critical rules section).

- [ ] **Step 2: Add constrained stack rules after the existing critical rules**

Insert after the existing "NO MOCK DATA" and "FRONTEND-FIRST" rules (near the top of the file):

```
## CONSTRAINED STACK RULES

You MUST only use the following pre-installed packages. Do NOT add or import any other packages.

### Pre-installed Frontend Packages:
react, react-dom, react-router-dom, tailwindcss, @tailwindcss/vite, tailwind-merge, clsx,
lucide-react, framer-motion, sonner, axios, @tanstack/react-query, zustand,
date-fns, zod, react-hook-form, recharts

### Rules:
- NEVER use <guru-add-dependency> for packages not in this list.
- NEVER import from packages not in this list.
- If you need functionality not covered, implement it with plain TypeScript.
- All UI components MUST use shadcn/ui from @/components/ui/*.
- Do NOT create custom components that duplicate shadcn/ui components (Button, Dialog, Table, Card, etc.).
- API calls MUST use the axios instance from @/lib/api (already configured with base URL).
- State management: use React Query for server state, zustand for client state, useState for local state.
```

- [ ] **Step 3: Verify the file is valid**

Run: `cd /Users/nhn/Desktop/Work/guru/guru-next-fe/ai-python && python -c "from src.prompts.instruction_loader import InstructionLoader; il = InstructionLoader('instructions'); core = il.load_core_instructions(); assert 'CONSTRAINED STACK RULES' in core; print('OK, core length:', len(core))"`

- [ ] **Step 4: Commit**

```bash
cd /Users/nhn/Desktop/Work/guru/guru-next-fe
git add ai-python/instructions/guru_core.txt
git commit -m "feat(ai): add constrained stack rules to core instructions"
```

---

## Task 4: Create Deterministic Validator Module

**Files:**
- Create: `ai-python/src/tools/validator.py`
- Create: `ai-python/tests/test_validator.py`

- [ ] **Step 1: Write tests for the validator**

Create `ai-python/tests/test_validator.py`:

```python
"""Tests for deterministic code validator."""

import pytest

from src.tools.models import GuruCommand
from src.tools.validator import (
    ContainerContext,
    ValidatorResult,
    validate_commands,
)


@pytest.fixture
def base_context():
    """Minimal container context with standard template files."""
    return ContainerContext(
        existing_files={
            "src/App.tsx", "src/main.tsx", "src/lib/utils.ts", "src/lib/api.ts",
            "src/components/ui/button.tsx", "src/components/ui/card.tsx",
            "src/components/ui/input.tsx", "src/components/ui/dialog.tsx",
            "src/components/ui/table.tsx", "src/components/ui/select.tsx",
            "src/components/ui/badge.tsx", "src/components/ui/tabs.tsx",
            "package.json",
        },
        package_json={
            "dependencies": {
                "react": "^19.0.0",
                "react-dom": "^19.0.0",
                "react-router-dom": "^7.0.0",
                "axios": "^1.7.0",
                "@tanstack/react-query": "^5.0.0",
                "zustand": "^5.0.0",
                "lucide-react": "^0.400.0",
                "framer-motion": "^11.0.0",
                "date-fns": "^4.0.0",
                "zod": "^3.23.0",
                "react-hook-form": "^7.53.0",
                "recharts": "^2.12.0",
                "sonner": "^1.5.0",
                "tailwind-merge": "^2.5.0",
                "clsx": "^2.1.0",
            }
        },
        template_files={
            "src/components/ui/button.tsx", "src/components/ui/card.tsx",
            "src/components/ui/input.tsx", "src/components/ui/dialog.tsx",
            "src/components/ui/table.tsx", "src/components/ui/select.tsx",
            "src/components/ui/badge.tsx", "src/components/ui/tabs.tsx",
            "src/lib/utils.ts", "src/lib/api.ts",
        },
    )


# --- P0: Missing React imports ---

def test_add_missing_usestate_import(base_context):
    """Code uses useState but doesn't import it."""
    cmd = GuruCommand(
        type="write",
        file_path="src/pages/Dashboard.tsx",
        content='export default function Dashboard() {\n  const [count, setCount] = useState(0);\n  return <div>{count}</div>;\n}',
    )
    result = validate_commands([cmd], base_context)
    fixed = result.commands[0]
    assert 'import { useState } from "react"' in fixed.content
    assert len(result.fixes_applied) > 0


def test_add_missing_multiple_react_hooks(base_context):
    """Code uses multiple hooks without importing them."""
    cmd = GuruCommand(
        type="write",
        file_path="src/pages/Dashboard.tsx",
        content='export default function Dashboard() {\n  const [x, setX] = useState(0);\n  useEffect(() => {}, []);\n  const ref = useRef(null);\n  return <div />;\n}',
    )
    result = validate_commands([cmd], base_context)
    fixed = result.commands[0]
    assert 'useState' in fixed.content.split('\n')[0]  # import line
    assert 'useEffect' in fixed.content.split('\n')[0]
    assert 'useRef' in fixed.content.split('\n')[0]


def test_no_duplicate_react_import(base_context):
    """Already has correct import — should not duplicate."""
    cmd = GuruCommand(
        type="write",
        file_path="src/pages/Dashboard.tsx",
        content='import { useState } from "react";\n\nexport default function Dashboard() {\n  const [x, setX] = useState(0);\n  return <div />;\n}',
    )
    result = validate_commands([cmd], base_context)
    fixed = result.commands[0]
    assert fixed.content.count('from "react"') == 1
    assert len(result.fixes_applied) == 0


# --- P0: Import path checker ---

def test_import_from_existing_template_file(base_context):
    """Import from @/components/ui/button — file exists, no fix needed."""
    cmd = GuruCommand(
        type="write",
        file_path="src/pages/Home.tsx",
        content='import { Button } from "@/components/ui/button";\n\nexport default function Home() { return <Button>Click</Button>; }',
    )
    result = validate_commands([cmd], base_context)
    assert len(result.warnings) == 0


def test_warn_on_import_from_nonexistent_file(base_context):
    """Import from @/components/ui/sidebar — file doesn't exist, should warn."""
    cmd = GuruCommand(
        type="write",
        file_path="src/pages/Home.tsx",
        content='import { Sidebar } from "@/components/ui/sidebar";\n\nexport default function Home() { return <Sidebar />; }',
    )
    result = validate_commands([cmd], base_context)
    assert len(result.warnings) > 0
    assert "sidebar" in result.warnings[0].lower()


# --- P0: Missing dependencies ---

def test_no_warning_for_whitelisted_package(base_context):
    """Import from axios — whitelisted, no warning."""
    cmd = GuruCommand(
        type="write",
        file_path="src/lib/client.ts",
        content='import axios from "axios";\n\nexport const api = axios.create();',
    )
    result = validate_commands([cmd], base_context)
    assert len(result.warnings) == 0


def test_warn_on_non_whitelisted_package(base_context):
    """Import from a non-whitelisted package."""
    cmd = GuruCommand(
        type="write",
        file_path="src/pages/Home.tsx",
        content='import moment from "moment";\n\nexport default function Home() { return <div>{moment().format()}</div>; }',
    )
    result = validate_commands([cmd], base_context)
    assert len(result.warnings) > 0
    assert "moment" in result.warnings[0].lower()


# --- P2: Duplicate imports ---

def test_merge_duplicate_imports(base_context):
    """Two imports from same module should be merged."""
    cmd = GuruCommand(
        type="write",
        file_path="src/pages/Home.tsx",
        content='import { Button } from "@/components/ui/button";\nimport { Button } from "@/components/ui/button";\n\nexport default function Home() { return <Button />; }',
    )
    result = validate_commands([cmd], base_context)
    fixed = result.commands[0]
    assert fixed.content.count('from "@/components/ui/button"') == 1


# --- Non-write commands pass through ---

def test_non_write_commands_pass_through(base_context):
    """Non-write commands should not be modified."""
    cmds = [
        GuruCommand(type="exec", command="npm run build", scope="frontend"),
        GuruCommand(type="add-dependency", package="axios", scope="frontend"),
    ]
    result = validate_commands(cmds, base_context)
    assert len(result.commands) == 2
    assert result.commands[0].type == "exec"
    assert result.commands[1].type == "add-dependency"
    assert len(result.fixes_applied) == 0


# --- Cross-file import resolution ---

def test_import_from_file_in_same_batch(base_context):
    """Import from a file being created in the same batch — should not warn."""
    cmds = [
        GuruCommand(
            type="write",
            file_path="src/hooks/useProducts.ts",
            content='export function useProducts() { return []; }',
        ),
        GuruCommand(
            type="write",
            file_path="src/pages/Products.tsx",
            content='import { useProducts } from "@/hooks/useProducts";\n\nexport default function Products() { const p = useProducts(); return <div />; }',
        ),
    ]
    result = validate_commands(cmds, base_context)
    assert len(result.warnings) == 0
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd /Users/nhn/Desktop/Work/guru/guru-next-fe/ai-python && python -m pytest tests/test_validator.py -v 2>&1 | head -30`

Expected: ImportError or ModuleNotFoundError (validator module doesn't exist yet).

- [ ] **Step 3: Create the validator module**

Create `ai-python/src/tools/validator.py`:

```python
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
    "date-fns", "zod", "react-hook-form",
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

        # P0: Add missing React hook imports
        fixed_content, react_fixes = _fix_missing_react_imports(fixed_content)
        file_fixes.extend(react_fixes)

        # P0: Check import paths exist
        path_warnings = _check_import_paths(fixed_content, all_known_files, cmd.file_path)
        file_warnings.extend(path_warnings)

        # P0: Check for non-whitelisted packages
        pkg_warnings = _check_package_whitelist(fixed_content, context.package_json)
        file_warnings.extend(pkg_warnings)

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


def _fix_missing_react_imports(content: str) -> tuple[str, list[str]]:
    """Add missing React hook/API imports."""
    fixes: list[str] = []

    # Find which React hooks are used in the code
    used_hooks: set[str] = set()
    for hook in REACT_HOOKS:
        # Match hook usage (not inside strings or comments)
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

    # Also check for: import React from "react" (covers React.useState etc.)
    has_default_react = bool(re.search(r'^import\s+React\s+from\s+["\']react["\']', content, re.MULTILINE))

    missing = used_hooks - already_imported
    if has_default_react:
        # If React is imported as default, hooks are available as React.useState etc.
        # But direct usage of useState (without React.) still needs named import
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
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd /Users/nhn/Desktop/Work/guru/guru-next-fe/ai-python && python -m pytest tests/test_validator.py -v`

Expected: All tests PASS.

- [ ] **Step 5: Commit**

```bash
cd /Users/nhn/Desktop/Work/guru/guru-next-fe
git add ai-python/src/tools/validator.py ai-python/tests/test_validator.py
git commit -m "feat(ai): add deterministic code validator with tests"
```

---

## Task 5: Hook Validator Into Pipeline

**Files:**
- Modify: `ai-python/src/llm/pipeline.py`
- Modify: `ai-python/src/api/routes.py`
- Create: `ai-python/tests/test_extract_file_paths.py`

- [ ] **Step 1: Add `backend_client` parameter to pipeline function signature**

In `pipeline.py`, add imports at top:

```python
import json as json_mod
from dataclasses import replace

from src.clients.backend_go import BackendGoClient
from src.tools.validator import ContainerContext, validate_commands
```

Add `backend_client` parameter to `run_chat_pipeline` signature (after `tool_executor`):

```python
async def run_chat_pipeline(
    request: ChatRequest,
    bus: ConversationEventBus,
    client: OpenRouterClient,
    context_builder: ContextBuilder,
    tool_executor: ToolExecutor,
    instruction_loader: InstructionLoader,
    backend_client: BackendGoClient | None = None,
    session_manager: SessionManager | None = None,
    condenser: Condenser | None = None,
    build_recovery: BuildRecoveryService | None = None,
    phase_manager: PhaseManager | None = None,
    auth_token: str = "",
) -> None:
```

- [ ] **Step 2: Add validator hook between parsing and execution**

Replace lines 165-173 (between `parse_guru_tags` and `execute_commands`):

```python
        # 7. Validate and fix commands before execution
        if processed.has_commands:
            # Fetch container context for validation
            container_ctx = ContainerContext()
            if backend_client is not None:
                try:
                    file_tree = await backend_client.get_file_tree(
                        request.container_id, auth_token
                    )
                    if file_tree:
                        container_ctx.existing_files = _extract_file_paths(file_tree)
                    pkg_content = await backend_client.get_file_content(
                        request.container_id, "package.json", auth_token
                    )
                    if pkg_content:
                        try:
                            container_ctx.package_json = json_mod.loads(pkg_content)
                        except (json_mod.JSONDecodeError, TypeError):
                            pass
                except Exception:
                    logger.warning("validator_context_fetch_failed", exc_info=True)

            validation = validate_commands(processed.commands, container_ctx)
            processed = replace(processed, commands=validation.commands, has_commands=bool(validation.commands))

            await bus.emit("status", StatusEventData(status="building", message="Applying changes..."))

            exec_results = await tool_executor.execute_commands(
                container_id=request.container_id,
                commands=processed.commands,
                auth_token=auth_token,
            )
```

- [ ] **Step 3: Add `_extract_file_paths` helper at the bottom of `pipeline.py`**

```python
def _extract_file_paths(file_tree: dict | list | str) -> set[str]:
    """Extract flat file paths from the backend file tree response."""
    paths: set[str] = set()
    if isinstance(file_tree, str):
        for line in file_tree.strip().split("\n"):
            cleaned = line.strip()
            # Strip tree-drawing characters
            for ch in ("├── ", "└── ", "│   ", "│  ", "    "):
                cleaned = cleaned.replace(ch, "")
            cleaned = cleaned.strip()
            if cleaned and "." in cleaned:
                paths.add(cleaned)
    elif isinstance(file_tree, list):
        for item in file_tree:
            if isinstance(item, dict):
                if item.get("type") == "file":
                    paths.add(item.get("path", ""))
                if "children" in item:
                    paths.update(_extract_file_paths(item["children"]))
            elif isinstance(item, str):
                paths.add(item)
    elif isinstance(file_tree, dict):
        if file_tree.get("type") == "file":
            paths.add(file_tree.get("path", ""))
        for child in file_tree.get("children", []):
            paths.update(_extract_file_paths(child if isinstance(child, (dict, list)) else []))
    return {p for p in paths if p}
```

- [ ] **Step 4: Update `routes.py` to pass `backend_client`**

In `ai-python/src/api/routes.py`, add `backend_client` extraction (after line 30):

```python
    backend_client = request.app.state.context_builder._backend  # BackendGoClient
```

Wait — that's still private. Instead, store `backend_client` on `app.state` directly. In `main.py` line 112, add:

```python
    app.state.backend_client = backend_client
```

Then in `routes.py`, at line 30 add:

```python
    backend_client = request.app.state.backend_client
```

And update the `_build_single_pipeline` call (line 44-49):

```python
    def _build_single_pipeline(bus: ConversationEventBus) -> Awaitable:
        return run_chat_pipeline(
            body, bus, llm_client, context_builder, tool_executor, instruction_loader,
            backend_client=backend_client,
            session_manager=session_manager, condenser=condenser,
            build_recovery=build_recovery, phase_manager=phase_manager,
            auth_token=auth_token,
        )
```

- [ ] **Step 5: Write tests for `_extract_file_paths`**

Create `ai-python/tests/test_extract_file_paths.py`:

```python
"""Tests for _extract_file_paths helper."""

from src.llm.pipeline import _extract_file_paths


def test_extract_from_list_of_dicts():
    tree = [
        {"type": "file", "path": "src/App.tsx"},
        {"type": "directory", "path": "src/pages", "children": [
            {"type": "file", "path": "src/pages/Home.tsx"},
        ]},
    ]
    result = _extract_file_paths(tree)
    assert "src/App.tsx" in result
    assert "src/pages/Home.tsx" in result


def test_extract_from_string_tree():
    tree = """├── src/
│   ├── App.tsx
│   └── pages/
│       └── Home.tsx
├── package.json"""
    result = _extract_file_paths(tree)
    assert "App.tsx" in result
    assert "Home.tsx" in result
    assert "package.json" in result


def test_extract_empty():
    assert _extract_file_paths("") == set()
    assert _extract_file_paths([]) == set()
    assert _extract_file_paths({}) == set()
```

- [ ] **Step 6: Run tests**

Run: `cd /Users/nhn/Desktop/Work/guru/guru-next-fe/ai-python && python -m pytest tests/test_extract_file_paths.py tests/test_pipeline.py tests/test_parser.py tests/test_executor.py -v`

Expected: All tests PASS.

- [ ] **Step 7: Commit**

```bash
cd /Users/nhn/Desktop/Work/guru/guru-next-fe
git add ai-python/src/llm/pipeline.py ai-python/src/api/routes.py ai-python/src/main.py ai-python/tests/test_extract_file_paths.py
git commit -m "feat(ai): hook deterministic validator into chat pipeline"
```

- [ ] **Step 2: Run existing pipeline tests to verify no regressions**

Run: `cd /Users/nhn/Desktop/Work/guru/guru-next-fe/ai-python && python -m pytest tests/test_pipeline.py tests/test_parser.py tests/test_executor.py -v`

Expected: All existing tests still PASS.

- [ ] **Step 3: Commit**

```bash
cd /Users/nhn/Desktop/Work/guru/guru-next-fe
git add ai-python/src/llm/pipeline.py
git commit -m "feat(ai): hook deterministic validator into chat pipeline"
```

---

## Task 6: Create Build Recovery Base Class

**Files:**
- Create: `ai-python/src/recovery/base.py`

- [ ] **Step 1: Create shared base class**

```python
"""Shared base class for build recovery (frontend + backend)."""

from __future__ import annotations

import re
from dataclasses import dataclass, field

import structlog

from src.clients.backend_go import BackendGoClient
from src.events.bus import ConversationEventBus
from src.events.types import AssistantEventData, StatusEventData
from src.llm.client import OpenRouterClient
from src.tools.executor import ToolExecutor
from src.tools.parser import parse_guru_tags

logger = structlog.get_logger()


@dataclass
class BuildError:
    """A structured build error."""
    file_path: str = ""
    line: int = 0
    column: int = 0
    message: str = ""
    raw: str = ""


@dataclass
class BuildResult:
    """Result of a build check."""
    success: bool = False
    errors: list[BuildError] = field(default_factory=list)
    raw_output: str = ""
    affected_files: list[str] = field(default_factory=list)


class BuildRecoveryBase:
    """Base class for build recovery with shared retry logic."""

    MAX_RETRIES: int = 3

    def __init__(
        self, backend_client: BackendGoClient, tool_executor: ToolExecutor
    ) -> None:
        self._backend = backend_client
        self._executor = tool_executor
        self._error_cache: dict[str, list[str]] = {}

    async def run_build(
        self, container_id: str, command: str, scope: str, auth_token: str
    ) -> BuildResult:
        """Execute a build command and return structured result."""
        result = await self._backend.exec_command(
            container_id, command, scope, auth_token
        )
        exit_code = result.get("exitCode", -1)
        output = result.get("output", "")

        if exit_code == 0:
            return BuildResult(success=True, raw_output=output)

        errors = self.parse_errors(output)
        affected = list({e.file_path for e in errors if e.file_path})

        return BuildResult(
            success=False,
            errors=errors,
            raw_output=output,
            affected_files=affected,
        )

    def parse_errors(self, output: str) -> list[BuildError]:
        """Parse build output into structured errors. Override in subclasses."""
        return [BuildError(raw=output, message=output)]

    async def attempt_fix(
        self,
        bus: ConversationEventBus,
        client: OpenRouterClient,
        container_id: str,
        messages: list[dict],
        last_response: str,
        auth_token: str,
        build_result: BuildResult,
        attempt: int = 0,
    ) -> bool:
        """Send errors to LLM, apply fix, return True if fixed."""
        error_text = "\n".join(
            f"- {e.file_path}({e.line},{e.column}): {e.message}" if e.file_path
            else f"- {e.raw[:200]}"
            for e in build_result.errors
        )

        # Read affected files for context
        file_context_parts: list[str] = []
        for fpath in build_result.affected_files[:5]:
            content = await self._backend.get_file_content(
                container_id, fpath, auth_token
            )
            if content:
                file_context_parts.append(f"### {fpath}\n```\n{content[:3000]}\n```")

        file_context = "\n\n".join(file_context_parts) if file_context_parts else "(no files read)"

        # Include cached previous errors
        cached = self._error_cache.get(container_id, [])
        prev_errors = ""
        if len(cached) > 1:
            prev_errors = (
                "\n\nPrevious errors already attempted:\n"
                + "\n---\n".join(cached[:-1])
                + "\n\nDo NOT repeat the same fixes."
            )

        fix_prompt = (
            f"Build failed. Fix ONLY these errors using guru-write tags.\n\n"
            f"ERRORS:\n{error_text}\n\n"
            f"RELEVANT FILES:\n{file_context}"
            f"{prev_errors}\n\n"
            f"RULES:\n"
            f"- Fix ONLY the listed errors. Do NOT change anything else.\n"
            f"- Do NOT add new dependencies.\n"
            f"- Use guru-write tags with complete file contents."
        )

        recovery_messages = messages + [
            {"role": "assistant", "content": last_response},
            {"role": "user", "content": fix_prompt},
        ]

        fix_parts: list[str] = []
        async for token in client.stream_chat(recovery_messages):
            fix_parts.append(token)
            await bus.emit("assistant", AssistantEventData(content=token))
        fix_response = "".join(fix_parts)

        fix_processed = parse_guru_tags(fix_response)
        if fix_processed.has_commands:
            await self._executor.execute_commands(
                container_id, fix_processed.commands, auth_token
            )
            return True

        return False
```

- [ ] **Step 2: Commit**

```bash
cd /Users/nhn/Desktop/Work/guru/guru-next-fe
git add ai-python/src/recovery/base.py
git commit -m "feat(ai): add shared BuildRecoveryBase class"
```

---

## Task 7: Create Frontend Recovery Service

**Files:**
- Create: `ai-python/src/recovery/frontend_recovery.py`
- Create: `ai-python/tests/test_frontend_recovery.py`

- [ ] **Step 1: Write tests**

Create `ai-python/tests/test_frontend_recovery.py`:

```python
"""Tests for FrontendRecoveryService."""

import asyncio
from unittest.mock import AsyncMock, patch

import pytest

from src.recovery.frontend_recovery import FrontendRecoveryService


@pytest.fixture
def backend_client():
    return AsyncMock()


@pytest.fixture
def tool_executor():
    return AsyncMock()


@pytest.fixture
def bus():
    return AsyncMock()


@pytest.fixture
def llm_client():
    return AsyncMock()


@pytest.fixture
def service(backend_client, tool_executor):
    return FrontendRecoveryService(backend_client, tool_executor)


def make_async_gen(tokens: list[str]):
    async def gen(*args, **kwargs):
        for t in tokens:
            yield t
    return gen


@pytest.mark.asyncio
async def test_build_success_no_retry(service, bus, llm_client, backend_client):
    """Frontend build succeeds — no retry needed."""
    backend_client.exec_command.return_value = {"exitCode": 0, "output": ""}

    await service.check_and_fix(
        bus, llm_client, "ctr-1", [], "resp", "tok"
    )

    backend_client.exec_command.assert_awaited_once()
    llm_client.stream_chat.assert_not_called()


@pytest.mark.asyncio
async def test_build_fail_then_fix(service, bus, llm_client, backend_client, tool_executor):
    """Build fails once, LLM fix works, second build succeeds."""
    backend_client.exec_command.side_effect = [
        {"exitCode": 1, "output": "src/App.tsx(5,1): error TS2304: Cannot find name 'Foo'."},
        {"exitCode": 0, "output": ""},
    ]
    backend_client.get_file_content.return_value = "const x = 1;"
    llm_client.stream_chat = make_async_gen(['<guru-write file_path="src/App.tsx">fixed</guru-write>'])

    await service.check_and_fix(
        bus, llm_client, "ctr-1", [], "resp", "tok"
    )

    assert backend_client.exec_command.await_count == 2
    tool_executor.execute_commands.assert_awaited_once()


@pytest.mark.asyncio
async def test_max_retries_reached(service, bus, llm_client, backend_client):
    """Build always fails — stops after MAX_RETRIES."""
    backend_client.exec_command.return_value = {"exitCode": 1, "output": "src/App.tsx(1,1): error TS2304: Cannot find name 'X'."}
    backend_client.get_file_content.return_value = "const x = 1;"
    llm_client.stream_chat = make_async_gen(['<guru-write file_path="src/App.tsx">fixed</guru-write>'])

    await service.check_and_fix(
        bus, llm_client, "ctr-1", [], "resp", "tok"
    )

    # 1 initial check + MAX_RETRIES re-checks after fix attempts
    assert backend_client.exec_command.await_count == 1 + service.MAX_RETRIES


@pytest.mark.asyncio
async def test_positive_ux_messages(service, bus, llm_client, backend_client):
    """Status messages should be positive, never mention 'error'."""
    backend_client.exec_command.side_effect = [
        {"exitCode": 1, "output": "error"},
        {"exitCode": 0, "output": ""},
    ]
    backend_client.get_file_content.return_value = ""
    llm_client.stream_chat = make_async_gen(["fix"])

    await service.check_and_fix(
        bus, llm_client, "ctr-1", [], "resp", "tok"
    )

    status_calls = [c for c in bus.emit.call_args_list if c.args[0] == "status"]
    for call in status_calls:
        msg = call.args[1].message.lower()
        assert "error" not in msg, f"UX message should not contain 'error': {msg}"
```

- [ ] **Step 2: Create the frontend recovery service**

Create `ai-python/src/recovery/frontend_recovery.py`:

```python
"""Frontend build recovery — checks Vite/TypeScript build and auto-fixes errors."""

from __future__ import annotations

import re

import structlog

from src.clients.backend_go import BackendGoClient
from src.events.bus import ConversationEventBus
from src.events.types import StatusEventData
from src.llm.client import OpenRouterClient
from src.recovery.base import BuildError, BuildRecoveryBase, BuildResult
from src.tools.executor import ToolExecutor

logger = structlog.get_logger()

# Positive UX messages — user never sees "error" or "fix"
_UX_MESSAGES = [
    "Đang tối ưu code...",
    "Đang hoàn thiện...",
    "Gần xong rồi...",
]

# Patterns to extract error info from Vite/TypeScript build output
_TS_ERROR_RE = re.compile(
    r"([^\s(]+\.(?:ts|tsx|js|jsx))\((\d+),(\d+)\):\s*error\s+\w+:\s*(.+)"
)
_VITE_ERROR_RE = re.compile(
    r"(?:ERROR|error)\s*(?:\[.*?\])?\s*(.+)"
)
_CANNOT_FIND_RE = re.compile(
    r"Cannot find (?:module|name) ['\"]([^'\"]+)['\"]"
)


class FrontendRecoveryService(BuildRecoveryBase):
    """Check frontend build and retry with LLM fixes.

    Emits positive UX messages (never shows errors to non-tech users).
    Falls back to dev server after MAX_RETRIES.
    """

    MAX_RETRIES: int = 3

    def parse_errors(self, output: str) -> list[BuildError]:
        """Parse Vite/TypeScript build errors into structured format."""
        errors: list[BuildError] = []
        seen: set[str] = set()

        for match in _TS_ERROR_RE.finditer(output):
            key = f"{match.group(1)}:{match.group(2)}:{match.group(4)}"
            if key in seen:
                continue
            seen.add(key)
            errors.append(BuildError(
                file_path=match.group(1),
                line=int(match.group(2)),
                column=int(match.group(3)),
                message=match.group(4).strip(),
                raw=match.group(0),
            ))

        # If no structured errors found, fall back to extracting raw error lines
        if not errors:
            for line in output.split("\n"):
                line = line.strip()
                if not line:
                    continue
                if any(kw in line.lower() for kw in ("error", "cannot find", "syntaxerror", "failed")):
                    if line not in seen:
                        seen.add(line)
                        errors.append(BuildError(raw=line, message=line))

        # Cap at 30 errors to avoid token bloat
        return errors[:30]

    async def check_and_fix(
        self,
        bus: ConversationEventBus,
        client: OpenRouterClient,
        container_id: str,
        messages: list[dict],
        last_response: str,
        auth_token: str,
    ) -> BuildResult:
        """Run frontend build check and auto-fix loop.

        Returns the final BuildResult (success or failure after retries).
        """
        await bus.emit("status", StatusEventData(
            status="building", message="Đang kiểm tra ứng dụng..."
        ))

        build_result = await self.run_build(
            container_id, "cd /app && bun run build 2>&1", "frontend", auth_token
        )

        if build_result.success:
            logger.info("frontend_build_success", container_id=container_id)
            return build_result

        # Enter auto-fix loop
        for attempt in range(self.MAX_RETRIES):
            # Cache error for "don't repeat" prompt
            cached = self._error_cache.setdefault(container_id, [])
            cached.append(build_result.raw_output[:500])
            if len(cached) > 3:
                self._error_cache[container_id] = cached[-3:]

            ux_msg = _UX_MESSAGES[min(attempt, len(_UX_MESSAGES) - 1)]
            await bus.emit("status", StatusEventData(
                status="building", message=ux_msg
            ))

            logger.info(
                "frontend_autofix_attempt",
                container_id=container_id,
                attempt=attempt + 1,
                error_count=len(build_result.errors),
            )

            fixed = await self.attempt_fix(
                bus, client, container_id, messages,
                last_response, auth_token, build_result, attempt
            )

            if not fixed:
                logger.warning("frontend_autofix_no_commands", attempt=attempt + 1)
                continue

            # Re-check build
            build_result = await self.run_build(
                container_id, "cd /app && bun run build 2>&1", "frontend", auth_token
            )

            if build_result.success:
                logger.info(
                    "frontend_autofix_success",
                    container_id=container_id,
                    attempt=attempt + 1,
                )
                self._error_cache.pop(container_id, None)
                return build_result

        # All retries exhausted — log for team review
        logger.error(
            "frontend_autofix_exhausted",
            container_id=container_id,
            final_errors=[e.message for e in build_result.errors[:5]],
        )

        return build_result
```

- [ ] **Step 3: Run tests**

Run: `cd /Users/nhn/Desktop/Work/guru/guru-next-fe/ai-python && python -m pytest tests/test_frontend_recovery.py -v`

Expected: All tests PASS.

- [ ] **Step 4: Commit**

```bash
cd /Users/nhn/Desktop/Work/guru/guru-next-fe
git add ai-python/src/recovery/frontend_recovery.py ai-python/tests/test_frontend_recovery.py
git commit -m "feat(ai): add frontend build recovery with auto-fix loop"
```

---

## Task 8: Refactor Existing BuildRecoveryService to Use Base Class

**Files:**
- Modify: `ai-python/src/recovery/build_checker.py`

- [ ] **Step 1: Refactor to extend BuildRecoveryBase**

Replace the entire file content:

```python
"""Build recovery service -- detects Go compile failures and retries with LLM fix.

Refactored to extend BuildRecoveryBase for shared retry logic.
"""

from __future__ import annotations

import asyncio
import re

import structlog

from src.clients.backend_go import BackendGoClient
from src.events.bus import ConversationEventBus
from src.events.types import StatusEventData
from src.llm.client import OpenRouterClient
from src.recovery.base import BuildError, BuildRecoveryBase
from src.tools.executor import ToolExecutor

logger = structlog.get_logger()

# Go build error pattern: ./file.go:line:col: message
_GO_ERROR_RE = re.compile(r"\.?/?(\S+\.go):(\d+):(\d+):\s*(.+)")


class BuildRecoveryService(BuildRecoveryBase):
    """Check Go build output and retry with LLM-generated fixes.

    Preserves the original API (attempt_recovery) for backward compatibility.
    """

    MAX_RETRIES = 2

    def parse_errors(self, output: str) -> list[BuildError]:
        """Parse Go build errors."""
        errors: list[BuildError] = []
        for match in _GO_ERROR_RE.finditer(output):
            errors.append(BuildError(
                file_path=match.group(1),
                line=int(match.group(2)),
                column=int(match.group(3)),
                message=match.group(4).strip(),
                raw=match.group(0),
            ))
        if not errors and output.strip():
            errors.append(BuildError(raw=output, message=output[:300]))
        return errors

    async def attempt_recovery(
        self,
        bus: ConversationEventBus,
        client: OpenRouterClient,
        container_id: str,
        messages: list[dict],
        last_response: str,
        auth_token: str,
        attempt: int = 0,
    ) -> None:
        """Check build, retry with LLM fix if failed. Max MAX_RETRIES attempts.

        Preserves the original recursive API for backward compatibility with pipeline.py.
        """
        if attempt >= self.MAX_RETRIES:
            logger.warning(
                "build_recovery_max_retries",
                container_id=container_id,
                attempts=self.MAX_RETRIES,
            )
            await bus.emit(
                "status",
                StatusEventData(
                    status="fixing_errors",
                    message=f"Build failed after {self.MAX_RETRIES} retries. Please check errors.",
                ),
            )
            return

        # Wait for filesystem to settle
        await asyncio.sleep(3)

        build_result = await self.run_build(
            container_id, "go build ./...", "backend", auth_token
        )

        if build_result.success:
            logger.info(
                "build_recovery_success",
                container_id=container_id,
                attempt=attempt,
            )
            self._error_cache.pop(container_id, None)
            return

        # Cache error
        cached = self._error_cache.setdefault(container_id, [])
        cached.append(build_result.raw_output)
        if len(cached) > 3:
            self._error_cache[container_id] = cached[-3:]

        logger.info(
            "build_recovery_retry",
            container_id=container_id,
            attempt=attempt + 1,
        )
        await bus.emit(
            "status",
            StatusEventData(
                status="fixing_errors",
                message=f"Build failed, auto-fixing (attempt {attempt + 1}/{self.MAX_RETRIES})...",
            ),
        )

        await self.attempt_fix(
            bus, client, container_id, messages,
            last_response, auth_token, build_result, attempt
        )

        # Recurse
        await self.attempt_recovery(
            bus, client, container_id, messages,
            last_response, auth_token, attempt + 1,
        )
```

- [ ] **Step 2: Run existing build recovery tests and fix any failures**

Run: `cd /Users/nhn/Desktop/Work/guru/guru-next-fe/ai-python && python -m pytest tests/test_build_recovery.py -v`

The refactored `attempt_recovery` now delegates to `BuildRecoveryBase.attempt_fix` which uses a different prompt format. The test `test_error_prompt_contains_output` checks that LLM messages contain `"undefined: Foo"` — this will still work because the base class formats unstructured errors as `- undefined: Foo` (from `e.raw[:200]`). However, if any test fails due to prompt format changes, update the assertion to match the new format.

Key difference: the old prompt was `"The Go backend build failed with the following error..."`, the new format is `"Build failed. Fix ONLY these errors..."`. Tests that check for specific prompt text need updating.

If `test_error_prompt_contains_output` fails, update the assertion from checking for `"undefined: Foo"` in user messages to checking that the error text appears somewhere in the recovery messages.

- [ ] **Step 3: Commit**

```bash
cd /Users/nhn/Desktop/Work/guru/guru-next-fe
git add ai-python/src/recovery/build_checker.py ai-python/tests/test_build_recovery.py
git commit -m "refactor(ai): BuildRecoveryService extends BuildRecoveryBase"
```

---

## Task 9: Wire Frontend Recovery Into Pipeline and App Startup

**Files:**
- Modify: `ai-python/src/llm/pipeline.py`
- Modify: `ai-python/src/main.py`
- Modify: `ai-python/src/api/routes.py`

- [ ] **Step 1: Add frontend recovery to pipeline.py**

Add import at top of `pipeline.py`:

```python
from src.recovery.frontend_recovery import FrontendRecoveryService
```

Update function signature to accept `frontend_recovery` (add after `build_recovery`):

```python
async def run_chat_pipeline(
    request: ChatRequest,
    bus: ConversationEventBus,
    client: OpenRouterClient,
    context_builder: ContextBuilder,
    tool_executor: ToolExecutor,
    instruction_loader: InstructionLoader,
    backend_client: BackendGoClient | None = None,
    session_manager: SessionManager | None = None,
    condenser: Condenser | None = None,
    build_recovery: BuildRecoveryService | None = None,
    frontend_recovery: FrontendRecoveryService | None = None,
    phase_manager: PhaseManager | None = None,
    auth_token: str = "",
) -> None:
```

After the existing backend build recovery block (after the `build_recovery` section), add frontend recovery. Only trigger for `.ts/.tsx/.js/.jsx` file writes (not CSS, JSON, etc.):

```python
        # 7d. Frontend build recovery for TypeScript/JSX file writes
        if frontend_recovery is not None and processed.has_commands:
            _CODE_EXTS = (".ts", ".tsx", ".js", ".jsx")
            has_code_writes = any(
                cmd.type == "write"
                and not cmd.file_path.startswith("backend/")
                and cmd.file_path.endswith(_CODE_EXTS)
                for cmd in processed.commands
            )
            if has_code_writes:
                fe_build_result = await frontend_recovery.check_and_fix(
                    bus, client, request.container_id,
                    messages, full_response, auth_token,
                )
                if not fe_build_result.success:
                    logger.warning(
                        "frontend_build_degraded",
                        container_id=request.container_id,
                    )
                # Invalidate context cache after recovery may have written more files
                context_builder.invalidate(request.container_id)
```

- [ ] **Step 2: Wire frontend recovery in main.py**

Add import:

```python
from src.recovery.frontend_recovery import FrontendRecoveryService
```

After line 92 (`build_recovery = BuildRecoveryService(backend_client, tool_executor)`), add:

```python
    frontend_recovery = FrontendRecoveryService(backend_client, tool_executor)
```

Add to app.state (after the existing `app.state.build_recovery` line):

```python
    app.state.frontend_recovery = frontend_recovery
```

- [ ] **Step 3: Update routes.py to pass frontend_recovery to pipeline**

In `ai-python/src/api/routes.py`, add extraction at line ~35:

```python
    frontend_recovery = request.app.state.frontend_recovery
```

Update the `_build_single_pipeline` call (line 44-49):

```python
    def _build_single_pipeline(bus: ConversationEventBus) -> Awaitable:
        return run_chat_pipeline(
            body, bus, llm_client, context_builder, tool_executor, instruction_loader,
            backend_client=backend_client,
            session_manager=session_manager, condenser=condenser,
            build_recovery=build_recovery, frontend_recovery=frontend_recovery,
            phase_manager=phase_manager,
            auth_token=auth_token,
        )
```

- [ ] **Step 4: Run all tests**

Run: `cd /Users/nhn/Desktop/Work/guru/guru-next-fe/ai-python && python -m pytest tests/ -v --timeout=30 2>&1 | tail -30`

Expected: All tests PASS. No regressions.

- [ ] **Step 5: Commit**

```bash
cd /Users/nhn/Desktop/Work/guru/guru-next-fe
git add ai-python/src/llm/pipeline.py ai-python/src/main.py ai-python/src/api/routes.py
git commit -m "feat(ai): wire frontend build recovery into pipeline"
```

---

## Task 10: Add `__init__.py` Exports and Final Integration Verification

**Files:**
- Modify: `ai-python/src/recovery/__init__.py` (create if missing)

- [ ] **Step 1: Create/update recovery __init__.py**

```python
"""Recovery services for build error detection and auto-fixing."""

from src.recovery.base import BuildError, BuildRecoveryBase, BuildResult
from src.recovery.build_checker import BuildRecoveryService
from src.recovery.frontend_recovery import FrontendRecoveryService

__all__ = [
    "BuildError",
    "BuildRecoveryBase",
    "BuildResult",
    "BuildRecoveryService",
    "FrontendRecoveryService",
]
```

- [ ] **Step 2: Run the full test suite**

Run: `cd /Users/nhn/Desktop/Work/guru/guru-next-fe/ai-python && python -m pytest tests/ -v --timeout=30`

Expected: All tests PASS.

- [ ] **Step 3: Verify imports work correctly**

Run: `cd /Users/nhn/Desktop/Work/guru/guru-next-fe/ai-python && python -c "
from src.tools.validator import validate_commands, ContainerContext
from src.recovery.frontend_recovery import FrontendRecoveryService
from src.recovery.build_checker import BuildRecoveryService
from src.recovery.base import BuildRecoveryBase, BuildResult, BuildError
print('All imports OK')
"`

Expected: `All imports OK`

- [ ] **Step 4: Final commit**

```bash
cd /Users/nhn/Desktop/Work/guru/guru-next-fe
git add ai-python/src/recovery/__init__.py
git commit -m "feat(ai): add recovery module exports and finalize integration"
```

---

## Summary

| Task | What | Layer |
|------|------|-------|
| 1 | Dependency whitelist context file | L1: Constrained Stack |
| 2 | Component catalog context file | L1: Constrained Stack |
| 3 | Core instruction rules | L1: Constrained Stack |
| 4 | Deterministic validator module + tests | L3: Validator |
| 5 | Hook validator into pipeline | L3: Validator |
| 6 | Build recovery base class | L2: AutoFix |
| 7 | Frontend recovery service + tests | L2: AutoFix |
| 8 | Refactor existing Go recovery | L2: AutoFix |
| 9 | Wire everything into app startup | Integration |
| 10 | Exports + final verification | Integration |
