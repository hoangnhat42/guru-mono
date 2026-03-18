# Technology Stack

**Analysis Date:** 2026-03-18

## Languages

**Primary:**
- TypeScript 5 - Full application (frontend)
- JSX/TSX - React components and pages

**Secondary:**
- JavaScript - Vite configuration and build scripts

## Runtime

**Environment:**
- Node.js v23+ (verified: v23.11.0)
- Browser runtime (React 19 client-side)

**Package Manager:**
- npm v11.6.0+
- Lockfile: `frontend/package-lock.json` (present)

## Frameworks

**Core:**
- React 19.0.0 - UI library and component framework
- React Router DOM 7.6.0 - Client-side routing and navigation
- Vite 6.3.5 - Build tool and dev server (port 3399)

**Styling:**
- Tailwind CSS 4 - Utility-first CSS framework with CSS variables for theming
- Tailwind Merge 3.4.0 - Utility merging for dynamic class composition

**State Management:**
- Zustand 5.0.10 - Lightweight reactive state management (auth store)

**Testing:**
- No testing framework configured

**Build/Dev:**
- Vite 6.3.5 - Development server and production bundler
- Vite React Plugin 4.4.1 - Fast refresh and optimized React builds
- Tailwind CSS Vite Plugin 4.0.0 - Integrated CSS processing

## Key Dependencies

**Critical:**
- @monaco-editor/react 4.7.0 - Code editor component for IDE feature
- jose 6.1.3 - JWT validation and token handling
- js-cookie 3.0.5 - Secure cookie management for auth tokens
- framer-motion 12.29.2 - Animation library for UI transitions
- lucide-react 0.511.0 - Icon library for UI components
- react-hot-toast 2.5.2 - Toast notification system
- react-icons 5.5.0 - Additional icon sets
- xlsx 0.18.5 - Excel spreadsheet parsing/generation

## Configuration

**Environment:**
- Environment variables configured via `VITE_*` prefix (Vite convention)
- Available env vars:
  - `VITE_BACKEND_API_URL` - Backend API base URL (default: `/api/backend`)
  - `VITE_TENANT_ID` - Tenant identifier for API headers (default: `00000000-0000-0000-0000-000000000001`)
- Type definitions: `frontend/src/vite-env.d.ts`

**Build:**
- Vite config: `frontend/vite.config.ts`
- TypeScript config: `frontend/tsconfig.json`
- Path aliases configured: `@/*` → `./src/*`

**Dev Server:**
- Proxy configuration for backend API:
  - `/api/backend/*` → `http://localhost:9933` (or `BACKEND_URL`)
  - `/containers/*` → Backend service (proxied)

## Platform Requirements

**Development:**
- Node.js 23+
- npm 11.6.0+
- VITE_BACKEND_API_URL environment variable (for custom backend URL)
- VITE_TENANT_ID environment variable (optional, has default)

**Production:**
- Modern browser with ES2020+ support
- Client-side routing via React Router
- Static asset serving (Vite build output)

---

*Stack analysis: 2026-03-18*
