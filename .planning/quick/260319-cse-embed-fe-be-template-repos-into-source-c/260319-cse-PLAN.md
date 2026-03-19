---
phase: quick
plan: 260319-cse
type: execute
wave: 1
depends_on: []
files_modified:
  - backend-go/templates/react/  # ~70 files copied from guru-react-template repo
  - backend-go/templates/go/     # 8 files copied from guru-go-template repo
  - backend-go/internal/services/process.go
  - backend-go/Dockerfile
  - backend-go/.gitignore
autonomous: true
requirements: [QUICK-CSE]
must_haves:
  truths:
    - "Project creation uses cp instead of git clone for templates"
    - "FE template is pre-configured with basename and vite server config placeholder"
    - "Go template files are embedded and copied locally without network"
    - "No git clone calls remain in process.go"
    - "Docker image includes embedded templates"
  artifacts:
    - path: "backend-go/templates/react/"
      provides: "Pre-configured React template"
    - path: "backend-go/templates/go/"
      provides: "Pre-configured Go template"
    - path: "backend-go/internal/services/process.go"
      provides: "cp-based template provisioning"
  key_links:
    - from: "backend-go/internal/services/process.go"
      to: "backend-go/templates/"
      via: "cp -r for project scaffolding"
      pattern: "cp.*templates"
---

<objective>
Embed the FE (guru-react-template) and BE (guru-go-template) GitHub template repos directly into the backend-go source tree. Replace all `git clone` calls in process.go with local `cp -r` operations for faster, network-independent project creation. Pre-configure the React template so Go patches (BrowserRouter basename, vite config) are no longer needed at runtime.

Purpose: Eliminate network dependency during project creation (git clone takes 5-15s per project), remove fragile post-clone patching logic, and make templates versionable with the main repo.

Output: Embedded templates in backend-go/templates/, simplified process.go, updated Dockerfile.
</objective>

<execution_context>
@/Users/nhn/.claude/get-shit-done/workflows/execute-plan.md
@/Users/nhn/.claude/get-shit-done/templates/summary.md
</execution_context>

<context>
@backend-go/internal/services/process.go
@backend-go/Dockerfile
</context>

<tasks>

<task type="auto">
  <name>Task 1: Copy template repos into backend-go/templates/ and pre-configure</name>
  <files>
    backend-go/templates/react/* (all files from guru-react-template minus .git, node_modules, pnpm-lock.yaml, README.md, .dockerignore, Dockerfile, nginx.conf)
    backend-go/templates/go/* (all files from guru-go-template minus .git, README.md)
    backend-go/.gitignore
  </files>
  <action>
    1. Create `backend-go/templates/react/` and `backend-go/templates/go/` directories.

    2. Copy the React template from `/tmp/guru-react-template` (already cloned) into `backend-go/templates/react/`, EXCLUDING: `.git/`, `node_modules/`, `pnpm-lock.yaml`, `README.md`, `.dockerignore`, `Dockerfile`, `nginx.conf` (these are deployment artifacts not needed for sandbox projects).

    3. Pre-configure the React template to eliminate runtime patching:

       a. **vite.config.ts** - Replace with a version that uses `__GURU_CONTAINER_ID__` placeholder for the base path and includes server config:
       ```typescript
       import path from "path";
       import tailwindcss from "@tailwindcss/vite";
       import react from "@vitejs/plugin-react";
       import { defineConfig } from "vite";

       export default defineConfig({
         plugins: [react(), tailwindcss()],
         resolve: {
           alias: {
             "@": path.resolve(__dirname, "./src"),
           },
         },
         base: "/containers/__GURU_CONTAINER_ID__/preview/",
         server: {
           port: parseInt(process.env.PORT ?? "3000"),
           strictPort: true,
           host: "0.0.0.0",
           allowedHosts: true,
         },
       });
       ```

       b. **src/App.tsx** - The current template App.tsx does NOT use BrowserRouter (it's a plain component), so no basename patch needed. Leave as-is. The basename patching in process.go was only needed if BrowserRouter was present, which is a pattern the AI might introduce later (handled by instructions).

       c. Add `.env.local.template` file containing:
       ```
       VITE_API_BASE=/containers/__GURU_CONTAINER_ID__/preview
       ```

    4. Copy the Go template from `/tmp/guru-go-template` into `backend-go/templates/go/`, EXCLUDING: `.git/`, `README.md`.
       Files to copy: `.air.toml`, `.env.example`, `.gitignore`, `go.mod`, `go.sum`, `main.go`, `migrate.go`

    5. Update `backend-go/.gitignore` to NOT ignore the templates directory (ensure `templates/` is not gitignored). Also add `templates/react/node_modules/` and `templates/react/bun.lock` entries since bun.lock should be included (speeds up bun install).

    Actually, DO include `bun.lock` in the react template (it's already there from the repo clone). This ensures `bun install` uses the lockfile for deterministic, faster installs.
  </action>
  <verify>
    ls backend-go/templates/react/package.json backend-go/templates/react/vite.config.ts backend-go/templates/react/src/App.tsx backend-go/templates/go/main.go backend-go/templates/go/.air.toml && grep "__GURU_CONTAINER_ID__" backend-go/templates/react/vite.config.ts
  </verify>
  <done>Both template directories exist with all required files. React template vite.config.ts has __GURU_CONTAINER_ID__ placeholder. Go template has all 7 files.</done>
</task>

<task type="auto">
  <name>Task 2: Replace git clone with cp in process.go and update Dockerfile</name>
  <files>
    backend-go/internal/services/process.go
    backend-go/Dockerfile
  </files>
  <action>
    **process.go changes:**

    1. Remove the `FrontendTemplateURL` and `GolangTemplateURL` constants (lines 30-31).

    2. Add a new constant for the embedded template path:
       ```go
       TemplatesDir = "/app/templates"  // Embedded templates copied at build time
       ```
       Note: In Docker, the binary runs from /app. For local dev, use a fallback to detect templates relative to the executable or working directory.

       Actually, better approach: add two constants:
       ```go
       ReactTemplateDir  = "/app/templates/react"
       GoTemplateDir     = "/app/templates/go"
       ```

    3. Create a helper function `copyDir(src, dst string) error` that recursively copies a directory using os.ReadDir/os.ReadFile/os.WriteFile (pure Go, no exec). Must handle:
       - Recursive directory creation
       - File permission preservation (use 0755 for dirs, copy source file mode)
       - Skip `.git` directory if somehow present

    4. Replace `CreateProcess` frontend clone logic (lines 301-310):
       - Remove: `exec.CommandContext(ctx, "git", "clone", FrontendTemplateURL, ".")`
       - Replace with: `copyDir(ReactTemplateDir, projectDir)`
       - After copy, do a simple string replace on `vite.config.ts` to replace `__GURU_CONTAINER_ID__` with the actual container `id`
       - After copy, write `.env.local` by reading `.env.local.template` and replacing `__GURU_CONTAINER_ID__` with `id`, then writing as `.env.local`
       - REMOVE the entire BrowserRouter basename patching block (lines 344-363) since the template is pre-configured and App.tsx doesn't use BrowserRouter
       - REMOVE the createBrowserRouter warning block
       - Keep the vite.config.ts overwrite but simplify: just do the `__GURU_CONTAINER_ID__` -> `id` replacement on the copied file instead of writing a whole new file. This preserves template changes.

    5. Replace `cloneGolangTemplate` function:
       - Remove git clone logic
       - Replace with: `copyDir(GoTemplateDir, backendDir)` with same no-clobber check (if main.go exists, skip)
       - Keep the no-clobber logic for missing files (cloneTemplateMissingFiles), but rewrite to copy from `GoTemplateDir` instead of cloning to temp dir. This is MUCH simpler: just iterate GoTemplateDir entries and copy missing ones.

    6. Remove the `cloneTemplateMissingFiles` function entirely. Replace with a simpler `copyMissingFiles(srcDir, dstDir string) error` that reads srcDir entries and copies only files that don't exist in dstDir.

    7. Remove the `"os/exec"` import if no longer needed (check if it's used elsewhere in the file first - it likely IS used for `bun install` and docker commands, so keep it).

    **Dockerfile changes:**

    Add a COPY line to include templates in the Docker image, BEFORE the CMD line:
    ```dockerfile
    COPY templates ./templates
    ```
    This goes after `COPY --from=builder /build/server .` and `COPY --from=builder /build/migrations ./migrations`.

    The templates directory will be at `/app/templates/` inside the container, matching the `TemplatesDir` constant.
  </action>
  <verify>
    cd backend-go && go build ./... 2>&1 | head -20
  </verify>
  <done>process.go compiles with no git clone calls. Uses copyDir for template provisioning. Dockerfile copies templates into image. `grep -c "git clone" backend-go/internal/services/process.go` returns 0.</done>
</task>

</tasks>

<verification>
- `grep "git clone" backend-go/internal/services/process.go` returns nothing
- `grep "FrontendTemplateURL\|GolangTemplateURL" backend-go/internal/services/process.go` returns nothing
- `grep "__GURU_CONTAINER_ID__" backend-go/templates/react/vite.config.ts` finds the placeholder
- `cd backend-go && go build ./...` succeeds
- `ls backend-go/templates/react/package.json backend-go/templates/go/main.go` both exist
- `grep "COPY templates" backend-go/Dockerfile` finds the new COPY line
</verification>

<success_criteria>
- Zero git clone calls in process.go
- Templates embedded in backend-go/templates/ (react: ~70 files, go: 7 files)
- React template pre-configured with __GURU_CONTAINER_ID__ placeholder in vite.config.ts
- Go backend compiles successfully
- Dockerfile includes COPY templates directive
- BrowserRouter patching code removed from process.go
</success_criteria>

<output>
After completion, create `.planning/quick/260319-cse-embed-fe-be-template-repos-into-source-c/260319-cse-SUMMARY.md`
</output>
