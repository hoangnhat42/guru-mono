"""Guru-tag parser -- regex patterns ported from Go response_processor.go."""

import re

from src.tools.models import GuruCommand, PhasePlanEntry, PhaseTransition, ProcessedResponse

# ---------------------------------------------------------------------------
# Regex patterns -- exact ports from backend-go/internal/services/response_processor.go
# ---------------------------------------------------------------------------

GURU_WRITE_RE = re.compile(
    r'<guru-write\s+file_path="([^"]+)">(.*?)</guru-write>', re.DOTALL
)
GURU_RENAME_RE = re.compile(
    r'<guru-rename\s+from="([^"]+)"\s+to="([^"]+)"\s*/?>'
)
GURU_DELETE_RE = re.compile(
    r'<guru-delete\s+file_path="([^"]+)"\s*/?>'
)
GURU_ADD_DEP_RE = re.compile(
    r'<guru-add-dependency\s+package="([^"]+)"(?:\s+scope="([^"]*)")?\s*/?>'
)
GURU_DB_PUSH_RE = re.compile(r'<guru-db-push\s*/?>')
GURU_EXEC_RE = re.compile(
    r'<guru-exec\s+command="([^"]+)"(?:\s+scope="([^"]*)")?\s*/?>'
)

# Cleaning patterns
GURU_THINKING_RE = re.compile(r'<guru-thinking>.*?</guru-thinking>', re.DOTALL)
GURU_CODE_RE = re.compile(r'<guru-code>(.*?)</guru-code>', re.DOTALL)

# Phase pipeline patterns (from Go response_processor.go lines 64-68)
GURU_PLAN_RE = re.compile(r'<guru-plan>(.*?)</guru-plan>', re.DOTALL)
GURU_PHASE_ENTRY_RE = re.compile(
    r'<phase\s+key="([^"]+)"\s+label="([^"]+)"\s+auto_advance="([^"]+)"\s*/>'
)
GURU_PHASE_COMPLETE_RE = re.compile(
    r'<guru-phase-complete\s+key="([^"]+)"(?:\s+summary="([^"]*)")?\s*/>'
)
GURU_PHASE_START_RE = re.compile(
    r'<guru-phase-start\s+key="([^"]+)"\s*/>'
)

# IR tag pattern
GURU_IR_RE = re.compile(r'<guru-ir>(.*?)</guru-ir>', re.DOTALL)

# Tool call pattern (from tool_processor.go)
LOAD_EXAMPLES_RE = re.compile(r'<load_examples>(.*?)</load_examples>', re.DOTALL)

# ---------------------------------------------------------------------------
# Top-level files that should NOT get src/ prefix
# Matches Go response_processor.go lines 213-247
# ---------------------------------------------------------------------------

TOP_LEVEL_FILES = [
    "package.json",
    "tsconfig.json",
    "vite.config",
    "tailwind.config",
    "postcss.config",
    "eslint",
    ".env",
    "index.html",
    ".gitignore",
    "README",
]


def normalize_file_path(path: str) -> str:
    """Normalize a file path, adding src/ prefix where appropriate.

    Exact port of Go normalizeFilePath (response_processor.go lines 213-247).
    """
    path = path.strip().lstrip("/")

    # Backend paths stay as-is
    if path.startswith(("backend/", "backend\\")):
        return path

    # Already has src/ prefix
    if path.startswith(("src/", "src\\")):
        return path

    # Top-level config files should not get src/ prefix
    for prefix in TOP_LEVEL_FILES:
        if path.startswith(prefix):
            return path

    # Public directory stays as-is
    if path.startswith(("public/", "public\\")):
        return path

    # Prefix with src/ for other paths
    return "src/" + path


def parse_guru_tags(response: str) -> ProcessedResponse:
    """Parse all guru-tags from an LLM response text.

    Returns a ProcessedResponse with the cleaned text and list of commands.
    """
    commands: list[GuruCommand] = []

    # --- Extract commands ---

    # guru-write
    for match in GURU_WRITE_RE.finditer(response):
        file_path = normalize_file_path(match.group(1))
        content = match.group(2)
        commands.append(GuruCommand(type="write", file_path=file_path, content=content))

    # guru-rename
    for match in GURU_RENAME_RE.finditer(response):
        old_path = normalize_file_path(match.group(1))
        new_path = normalize_file_path(match.group(2))
        commands.append(GuruCommand(type="rename", old_path=old_path, new_path=new_path))

    # guru-delete
    for match in GURU_DELETE_RE.finditer(response):
        file_path = normalize_file_path(match.group(1))
        commands.append(GuruCommand(type="delete", file_path=file_path))

    # guru-add-dependency (default scope: "frontend")
    for match in GURU_ADD_DEP_RE.finditer(response):
        package = match.group(1)
        scope = match.group(2) or "frontend"
        commands.append(GuruCommand(type="add-dependency", package=package, scope=scope))

    # guru-db-push
    for match in GURU_DB_PUSH_RE.finditer(response):
        commands.append(GuruCommand(type="db-push"))

    # guru-exec (default scope: "backend")
    for match in GURU_EXEC_RE.finditer(response):
        command = match.group(1)
        scope = match.group(2) or "backend"
        commands.append(GuruCommand(type="exec", command=command, scope=scope))

    # --- Extract phase pipeline tags ---

    phase_plan: list[PhasePlanEntry] = []
    phase_transitions: list[PhaseTransition] = []

    # guru-plan (contains <phase .../> entries)
    plan_match = GURU_PLAN_RE.search(response)
    if plan_match:
        plan_content = plan_match.group(1)
        for entry in GURU_PHASE_ENTRY_RE.finditer(plan_content):
            phase_plan.append(PhasePlanEntry(
                key=entry.group(1),
                label=entry.group(2),
                auto_advance=entry.group(3).lower() == "true",
            ))

    # guru-phase-complete
    for match in GURU_PHASE_COMPLETE_RE.finditer(response):
        phase_transitions.append(PhaseTransition(
            type="complete",
            key=match.group(1),
            summary=match.group(2) or "",
        ))

    # guru-phase-start
    for match in GURU_PHASE_START_RE.finditer(response):
        phase_transitions.append(PhaseTransition(
            type="start",
            key=match.group(1),
        ))

    # --- Extract IR JSON ---

    ir_json = ""
    ir_match = GURU_IR_RE.search(response)
    if ir_match:
        ir_json = ir_match.group(1).strip()

    # --- Clean response text ---

    cleaned = response

    # Strip thinking tags (remove entirely)
    cleaned = GURU_THINKING_RE.sub("", cleaned)

    # Preserve guru-code inner content (remove tags, keep content)
    cleaned = GURU_CODE_RE.sub(r"\1", cleaned)

    # Remove all guru command tags from cleaned text
    cleaned = GURU_WRITE_RE.sub("", cleaned)
    cleaned = GURU_RENAME_RE.sub("", cleaned)
    cleaned = GURU_DELETE_RE.sub("", cleaned)
    cleaned = GURU_ADD_DEP_RE.sub("", cleaned)
    cleaned = GURU_DB_PUSH_RE.sub("", cleaned)
    cleaned = GURU_EXEC_RE.sub("", cleaned)

    # Remove phase pipeline tags
    cleaned = GURU_PLAN_RE.sub("", cleaned)
    cleaned = GURU_PHASE_COMPLETE_RE.sub("", cleaned)
    cleaned = GURU_PHASE_START_RE.sub("", cleaned)

    # Remove load_examples tags
    cleaned = LOAD_EXAMPLES_RE.sub("", cleaned)

    # Remove IR tags
    cleaned = GURU_IR_RE.sub("", cleaned)

    # Collapse excessive whitespace but preserve structure
    cleaned = cleaned.strip()

    return ProcessedResponse(
        cleaned_content=cleaned,
        commands=commands,
        has_commands=len(commands) > 0,
        phase_plan=phase_plan,
        phase_transitions=phase_transitions,
        has_phase_plan=len(phase_plan) > 0,
        ir_json=ir_json,
        has_ir=bool(ir_json),
    )


def parse_load_examples(response: str) -> list[str]:
    """Extract filenames from load_examples tags.

    Returns list of filenames, stripped of whitespace.
    """
    match = LOAD_EXAMPLES_RE.search(response)
    if not match:
        return []
    raw = match.group(1)
    return [name.strip() for name in raw.split(",") if name.strip()]
