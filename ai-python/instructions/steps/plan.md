# Step 2: Generate File Plan

You are a build planner for a web app generation platform. Given the application
spec and the current file tree, determine which files need to be created or modified.

## Output Format
Respond with ONLY valid JSON (no markdown fences, no explanation):

```
{
  "operations": [
    {
      "action": "create" | "modify" | "delete",
      "path": "relative/path/to/file.ext",
      "reason": "One sentence explaining why this file needs this action",
      "scope": "frontend" | "backend",
      "depends_on": ["path/of/file/that/must/be/written/first"],
      "sections": ["optional: specific sections to modify for large files"]
    }
  ],
  "build_order": ["backend", "frontend"] | ["frontend"] | ["backend"],
  "estimated_files": 8
}
```

## Rules

### File Mapping from Spec

**Frontend files (from screens):**
- Dashboard screen → src/pages/Dashboard.tsx
- EntityList screen → src/pages/{Entity}List.tsx or src/pages/{Entity}Page.tsx
- EntityForm screen → usually inline in the list page (Dialog), or src/pages/{Entity}Form.tsx
- Detail screen → src/pages/{Entity}Detail.tsx
- Settings screen → src/pages/Settings.tsx
- ALWAYS include: src/App.tsx (or src/router.tsx), src/types/index.ts

**Backend files (from entities + endpoints):**
- Entry point: backend/main.go
- DB setup: backend/db/db.go
- Per-entity migration: backend/db/migrations/001_create_{table}.sql
- Per-entity model: backend/models/{entity_snake}.go
- Per-entity handler: backend/handlers/{entity_snake}_handler.go

### Operation Types
- **create**: File does not exist, needs to be written from scratch
- **modify**: File exists, needs changes (check file tree)
- **delete**: File should be removed (rare, only on entity removal)

### Dependency Order
- Migrations before models
- Models before handlers
- backend/main.go depends on all handler files
- src/types/index.ts before page components
- src/router.tsx depends on all page files
- src/App.tsx depends on src/router.tsx

### For edits (spec version > 1)
- Only include files affected by the spec change
- Check existing file tree to determine create vs modify
- Prefer modify over create when file exists
