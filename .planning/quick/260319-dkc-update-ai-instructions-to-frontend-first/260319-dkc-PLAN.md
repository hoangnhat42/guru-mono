---
phase: quick
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - ai-python/instructions/guru_core.txt
  - ai-python/instructions/examples/react_vite_examples.md
  - ai-python/instructions/examples/fullstack_saas_examples.md
  - ai-python/instructions/context/fullstack_saas_documentation.md
autonomous: true
requirements: [FRONTEND-FIRST-01]

must_haves:
  truths:
    - "AI instructions tell Guru to analyze user requirements thoroughly before generating any code"
    - "AI instructions tell Guru to generate frontend UI/UX first with mock/demo data"
    - "AI instructions tell Guru NOT to auto-generate backend — only suggest it when frontend is complete or user asks"
    - "AI instructions tell Guru to ask user for confirmation before generating backend code"
    - "AI instructions tell Guru that backend should match the frontend's existing API contract"
    - "Phase pipeline reflects frontend-first flow (ba -> design_frontend -> backend only if needed)"
    - "Examples demonstrate frontend-first generation with beautiful UI and mock data"
  artifacts:
    - path: "ai-python/instructions/guru_core.txt"
      provides: "Core AI instructions with frontend-first strategy"
      contains: "frontend-first"
    - path: "ai-python/instructions/examples/react_vite_examples.md"
      provides: "React examples showing frontend-first with mock data"
      contains: "mock"
    - path: "ai-python/instructions/examples/fullstack_saas_examples.md"
      provides: "SaaS examples showing frontend-first flow"
      contains: "frontend-first"
    - path: "ai-python/instructions/context/fullstack_saas_documentation.md"
      provides: "Architecture docs reflecting frontend-first approach"
      contains: "frontend-first"
  key_links:
    - from: "ai-python/instructions/guru_core.txt"
      to: "ai-python/instructions/examples/react_vite_examples.md"
      via: "Examples must demonstrate the strategy described in core instructions"
      pattern: "mock.*data|demo.*data"
    - from: "ai-python/instructions/guru_core.txt"
      to: "ai-python/instructions/examples/fullstack_saas_examples.md"
      via: "SaaS examples must follow frontend-first generation flow"
      pattern: "frontend.*first|design.*frontend"
---

<objective>
Rewrite AI instructions to implement a frontend-first generation strategy: Guru should analyze requirements, generate beautiful frontend UI/UX with mock data first, and only suggest backend generation after the frontend is complete and user confirms.

Purpose: Currently Guru auto-generates backend for any data app, even simple ones. This leads to unnecessary complexity and slower iteration. The new strategy lets users see and refine UI before committing to backend architecture.

Output: Updated guru_core.txt, updated examples, updated context docs — all aligned on frontend-first.
</objective>

<execution_context>
@/Users/nhn/.claude/get-shit-done/workflows/execute-plan.md
@/Users/nhn/.claude/get-shit-done/templates/summary.md
</execution_context>

<context>
@ai-python/instructions/guru_core.txt
@ai-python/instructions/examples/react_vite_examples.md
@ai-python/instructions/examples/fullstack_saas_examples.md
@ai-python/instructions/context/fullstack_saas_documentation.md
@ai-python/instructions/context/vite_react_documentation.md
</context>

<tasks>

<task type="auto">
  <name>Task 1: Rewrite guru_core.txt for frontend-first strategy</name>
  <files>ai-python/instructions/guru_core.txt</files>
  <action>
Rewrite the following sections of guru_core.txt to implement frontend-first generation:

**1. FULL-STACK INTEGRATION RULES section (lines 36-65):** Replace the "When to generate backend automatically" rules with a new "FRONTEND-FIRST STRATEGY" section:
- REMOVE the rule "Generate BOTH frontend AND backend in the SAME response whenever the app involves..."
- ADD rule: "Always generate frontend first with beautiful UI/UX and realistic mock/demo data"
- ADD rule: "Use useState with well-structured mock data arrays to demonstrate the UI"
- ADD rule: "After frontend is complete, suggest backend only when: (a) user explicitly asks for it, OR (b) AI detects frontend is sufficiently complete and the app would benefit from persistence"
- ADD rule: "When suggesting backend, ASK user for confirmation before proceeding"
- ADD rule: "When generating backend, match the frontend's existing API contract (types, endpoints, response shapes)"

**2. GENERATION MODE SELECTION section (lines 67-117):** Replace the current Mode A/B structure:
- REMOVE "Default mode is FULL-STACK with database" and the auto-detection rules
- ADD new flow:
  - Step 1: Analyze user's description thoroughly — identify entities, relationships, pages, features
  - Step 2: Generate frontend UI/UX with mock data — make it beautiful, functional, interactive
  - Step 3: Do NOT auto-generate backend. Instead, after frontend generation, add a brief message: "Frontend is ready! When you want to add a backend with database persistence, just let me know."
  - Step 4: Only generate backend when user confirms or explicitly asks

**3. FRONTEND RULES section — "No Mock Data" subsection (lines 160-169):** REVERSE this rule completely:
- REMOVE the "Never hardcode fake data arrays" rule
- ADD new rule: "Use realistic mock/demo data to showcase the UI"
- Show example of good mock data: `const [items, setItems] = useState<Item[]>([{ id: '1', name: 'Sample Project', ... }])` with 3-5 realistic entries
- Note: "Mock data makes the UI come alive immediately. Users can see how the app looks with real content, not empty screens."

**4. PHASE PIPELINE section (lines 496-558):** Update phase behavior:
- In "Starting a new project" — keep ba phase, keep design_frontend phase, but change backend phase to auto_advance="false" and add a note that backend phase is OPTIONAL
- Update the guru-plan example to show backend as optional:
  ```xml
  <guru-plan>
    <phase key="ba" label="Business Analysis" auto_advance="true"/>
    <phase key="design_frontend" label="Design Frontend" auto_advance="false"/>
  </guru-plan>
  ```
  Backend phase should only be added when user requests it
- Update "Dynamic phases" to reflect: most apps start with ba + design_frontend only
- Update "Phase-specific behavior" table: design_frontend phase SHOULD include mock data

**5. SAAS GENERATION MODE section (lines 745-812):** Rewrite the "SaaS Generation Flow (STRICT ORDER)":
- Step 1: Analyze and Plan (keep as-is)
- Step 2: Generate Frontend with Mock Data (was "Generate Backend") — generate beautiful UI with realistic mock data, complete with all pages, components, forms, tables, charts
- Step 3: Present to User — show what was built, ask if they want backend persistence
- Step 4: Generate Backend (only after user confirms) — match the frontend's API contract

**6. Keep ALL other sections unchanged:** Backend rules, database rules, tag protocol, path rules, security, available packages — these stay exactly as they are. They are reference material for WHEN backend is generated.

**Key principle throughout:** The AI should be a UI/UX-first designer. Analyze the problem, design the interface, make it beautiful with mock data, and only add infrastructure when the user is ready.
  </action>
  <verify>
    <automated>grep -c "frontend-first\|frontend first\|mock data\|mock/demo" ai-python/instructions/guru_core.txt | xargs test 5 -le</automated>
  </verify>
  <done>guru_core.txt contains frontend-first strategy with: (1) no auto-backend generation, (2) mock data encouraged in frontend, (3) backend only on user request, (4) phase pipeline updated to frontend-first, (5) all backend reference docs preserved for when backend IS needed</done>
</task>

<task type="auto">
  <name>Task 2: Update examples to demonstrate frontend-first generation</name>
  <files>ai-python/instructions/examples/react_vite_examples.md, ai-python/instructions/examples/fullstack_saas_examples.md</files>
  <action>
**react_vite_examples.md:**
- Update "Critical Rules" item 2: Change "No mock data — empty state + user input forms only" to "Use realistic mock data to showcase beautiful UI immediately"
- Update Example 1 (Task Manager): Add 3-5 realistic mock tasks in the initial useState so the UI looks populated and beautiful on first render. Keep the add/delete/toggle functionality.
- Update Example 4 (TanStack Query): Rewrite to show a frontend-first version that uses local mock data with useState, and add a comment showing how to swap to API calls when backend is added
- Add a NEW Example 5: "Frontend-First SaaS Dashboard" showing a beautiful dashboard with mock stats, charts (recharts), and data tables — all with realistic demo data and no backend dependency
- Update "Patterns to Always Follow": Replace "never hide empty state" with "use realistic mock data for initial state; show empty state only when user deletes all items"

**fullstack_saas_examples.md:**
- Rewrite the introduction to reflect frontend-first approach
- Update Example 1 (Order Management): Show the FRONTEND generation first with mock data (mock products, mock customers, mock orders). The backend section should be marked as "Generated after user confirms backend needed"
- Update "Generation Checklist": Flip the order — Frontend Generation Order comes first, Backend Generation Order comes second with a note "Only when user requests persistence"
- Update "Verification Steps": Add step 0: "Frontend renders with mock data and looks production-ready"
  </action>
  <verify>
    <automated>grep -c "mock" ai-python/instructions/examples/react_vite_examples.md | xargs test 3 -le && grep -c "frontend.*first\|mock" ai-python/instructions/examples/fullstack_saas_examples.md | xargs test 3 -le</automated>
  </verify>
  <done>Both example files demonstrate frontend-first generation: react_vite_examples.md shows mock data in all examples, fullstack_saas_examples.md shows frontend generation before backend with clear separation</done>
</task>

<task type="auto">
  <name>Task 3: Update fullstack SaaS documentation for frontend-first architecture</name>
  <files>ai-python/instructions/context/fullstack_saas_documentation.md</files>
  <action>
**fullstack_saas_documentation.md:**

1. Update the Overview: Change "patterns for generating production-ready SaaS applications" to reflect frontend-first approach: "patterns for generating beautiful frontend-first SaaS applications with optional backend persistence"

2. Reorder sections: Move "2. Frontend Architecture" to BEFORE "1. Backend Architecture" (frontend-first in documentation order too)

3. Add a new section "Frontend Mock Data Patterns" after the Frontend Architecture section:
   - Show how to structure realistic mock data for different entity types
   - Pattern for mock data with TypeScript types:
     ```typescript
     const MOCK_PRODUCTS: Product[] = [
       { id: '1', name: 'Wireless Headphones', price: 79.99, stock: 42, ... },
       { id: '2', name: 'USB-C Hub', price: 49.99, stock: 15, ... },
       // 3-5 realistic entries
     ]
     const [products, setProducts] = useState<Product[]>(MOCK_PRODUCTS)
     ```
   - Pattern for mock dashboard stats
   - Pattern for mock chart data (recharts)
   - Note: "Mock data should be realistic and varied — use real product names, plausible numbers, diverse categories"

4. Update "5. Full-Stack Consistency Rules" section:
   - Add rule 0: "Frontend-First: Generate frontend with mock data first. Backend comes later to match the frontend's contract."
   - Keep existing rules 1-5 but frame them as "When backend is added..."

5. Keep ALL backend-specific content (Go patterns, pgx queries, schema patterns) — this is reference material for when backend IS generated.
  </action>
  <verify>
    <automated>grep -c "mock\|frontend-first\|Frontend Mock" ai-python/instructions/context/fullstack_saas_documentation.md | xargs test 3 -le</automated>
  </verify>
  <done>fullstack_saas_documentation.md reflects frontend-first architecture with mock data patterns, reordered sections (frontend before backend), and clear guidance on when backend is added</done>
</task>

</tasks>

<verification>
After all tasks complete:
1. Read guru_core.txt and verify: no "always generate full-stack" language remains, "frontend-first" strategy is clear, mock data is encouraged, backend is opt-in
2. Read examples and verify: they show frontend-first with mock data, backend sections are clearly marked as optional/on-request
3. Read context docs and verify: frontend-first ordering, mock data patterns present
4. Ensure all backend reference documentation is preserved (Go patterns, pgx, database rules) — these are needed when backend IS requested
</verification>

<success_criteria>
- guru_core.txt implements the 5 key principles: (1) analyze first, (2) frontend-first with mock data, (3) no auto-backend, (4) ask before backend, (5) backend matches frontend contract
- All example files demonstrate frontend-first generation
- All context docs reflect frontend-first architecture
- Backend documentation is preserved as reference material
- No broken cross-references between instruction files
</success_criteria>

<output>
After completion, create `.planning/quick/260319-dkc-update-ai-instructions-to-frontend-first/260319-dkc-SUMMARY.md`
</output>
