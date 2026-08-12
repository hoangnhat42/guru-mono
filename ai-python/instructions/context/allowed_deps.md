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
- @hookform/resolvers (zod resolver for react-hook-form)

### Charts
- recharts (charts and graphs)

## Rules
- Do NOT install packages outside this list with <guru-add-dependency>.
- Do NOT import from packages not in this list.
- If you need functionality not covered, implement it with plain TypeScript code.
- All these packages are pre-installed. You do NOT need to add them as dependencies.
