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

# --- P0: Export default for pages ---

def test_fix_named_export_to_default(base_context):
    """Page component with named export should get 'default' added."""
    cmd = GuruCommand(
        type="write",
        file_path="src/pages/Dashboard.tsx",
        content='import { useState } from "react";\n\nexport function Dashboard() {\n  return <div>Hi</div>;\n}',
    )
    result = validate_commands([cmd], base_context)
    fixed = result.commands[0]
    assert "export default function Dashboard" in fixed.content
    assert len(result.fixes_applied) > 0


def test_no_double_default_export(base_context):
    """Already has default export — don't add another."""
    cmd = GuruCommand(
        type="write",
        file_path="src/pages/Dashboard.tsx",
        content='export default function Dashboard() {\n  return <div>Hi</div>;\n}',
    )
    result = validate_commands([cmd], base_context)
    fixed = result.commands[0]
    assert fixed.content.count("export default") == 1
    export_fixes = [f for f in result.fixes_applied if "default" in f.lower()]
    assert len(export_fixes) == 0


def test_no_default_fix_for_non_page_files(base_context):
    """Non-page components should NOT be auto-defaulted."""
    cmd = GuruCommand(
        type="write",
        file_path="src/components/Button.tsx",
        content='export function Button() {\n  return <button>Click</button>;\n}',
    )
    result = validate_commands([cmd], base_context)
    fixed = result.commands[0]
    assert "export default" not in fixed.content


# --- P0: Missing commas ---

def test_fix_missing_comma_in_router_array(base_context):
    """Missing comma between route objects — most common syntax error."""
    cmd = GuruCommand(
        type="write",
        file_path="src/App.tsx",
        content='const router = createBrowserRouter([\n  { path: "/a", element: <A /> }\n  { path: "/b", element: <B /> }\n])',
    )
    result = validate_commands([cmd], base_context)
    fixed = result.commands[0]
    assert '{ path: "/a", element: <A /> },' in fixed.content
    assert len(result.fixes_applied) > 0


def test_fix_missing_comma_between_objects(base_context):
    """Missing comma between objects in array."""
    cmd = GuruCommand(
        type="write",
        file_path="src/pages/Dashboard.tsx",
        content='const items = [\n  { name: "a", value: 1 }\n  { name: "b", value: 2 }\n]',
    )
    result = validate_commands([cmd], base_context)
    fixed = result.commands[0]
    assert '{ name: "a", value: 1 },' in fixed.content


def test_no_false_comma_after_last_element(base_context):
    """Don't add comma when } is followed by ] (last element)."""
    cmd = GuruCommand(
        type="write",
        file_path="src/App.tsx",
        content='const arr = [\n  { a: 1 },\n  { b: 2 }\n]',
    )
    result = validate_commands([cmd], base_context)
    # No comma fixes needed — last element before ] doesn't need comma
    comma_fixes = [f for f in result.fixes_applied if "comma" in f.lower()]
    assert len(comma_fixes) == 0


def test_no_comma_between_if_else(base_context):
    """Don't add comma between } and else/catch."""
    cmd = GuruCommand(
        type="write",
        file_path="src/utils.ts",
        content='if (x) {\n  doA()\n} else {\n  doB()\n}',
    )
    result = validate_commands([cmd], base_context)
    comma_fixes = [f for f in result.fixes_applied if "comma" in f.lower()]
    assert len(comma_fixes) == 0


def test_remove_stray_comma_in_jsx_prop(base_context):
    """Remove comma after JSX prop value: rows={3}, → rows={3}"""
    cmd = GuruCommand(
        type="write",
        file_path="src/pages/Form.tsx",
        content='export function Form() {\n  return (\n    <Textarea\n      rows={3},\n      {...register("desc")}\n    />\n  )\n}',
    )
    result = validate_commands([cmd], base_context)
    fixed = result.commands[0]
    assert "rows={3}," not in fixed.content
    assert "rows={3}" in fixed.content


def test_no_comma_added_in_jsx_attributes(base_context):
    """Don't add comma between JSX spread props like {...x} followed by {something}."""
    cmd = GuruCommand(
        type="write",
        file_path="src/pages/Form.tsx",
        content='export function Form() {\n  return <Input value={x}\n    {...register("name")}\n  />\n}',
    )
    result = validate_commands([cmd], base_context)
    fixed = result.commands[0]
    # Should NOT have added a comma after value={x}
    assert "value={x}," not in fixed.content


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


# --- P0: Hooks outside component ---

def test_fix_usestate_outside_component(base_context):
    """useState called at module scope should be moved inside component."""
    cmd = GuruCommand(
        type="write",
        file_path="src/pages/Dashboard.tsx",
        content='import { useState } from "react";\n\nconst [count, setCount] = useState(0);\n\nexport function Dashboard() {\n  return <div>{count}</div>;\n}',
    )
    result = validate_commands([cmd], base_context)
    fixed = result.commands[0]
    # The useState should now be inside the function
    lines = fixed.content.split("\n")
    func_started = False
    hook_inside = False
    for line in lines:
        if "export function Dashboard" in line or "export default function Dashboard" in line:
            func_started = True
        if func_started and "useState" in line and "import" not in line:
            hook_inside = True
    assert hook_inside, "useState should be inside the component function"
    assert len(result.fixes_applied) > 0


def test_no_fix_when_hooks_already_inside(base_context):
    """Hooks already inside component — no fix needed."""
    cmd = GuruCommand(
        type="write",
        file_path="src/pages/Home.tsx",
        content='import { useState } from "react";\n\nexport function Home() {\n  const [x, setX] = useState(0);\n  return <div>{x}</div>;\n}',
    )
    result = validate_commands([cmd], base_context)
    # Should have no hooks-related fixes (may have 0 total fixes)
    hook_fixes = [f for f in result.fixes_applied if "hook" in f.lower() or "moved" in f.lower()]
    assert len(hook_fixes) == 0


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
