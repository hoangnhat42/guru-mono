# Codebase Structure

**Analysis Date:** 2026-03-18

## Directory Layout

```
frontend/
├── src/
│   ├── main.tsx                    # React root entry point
│   ├── App.tsx                     # Router setup, provider wrapping
│   ├── app/                        # Route-organized feature modules
│   │   ├── chat/page.tsx           # Top-level AI chat interface
│   │   ├── projects/
│   │   │   ├── page.tsx            # Projects dashboard
│   │   │   ├── [containerId]/
│   │   │   │   └── page.tsx        # Per-project detail view
│   │   │   └── components/         # Project-specific components
│   │   ├── create/
│   │   │   └── components/         # Create/onboarding flow components
│   │   ├── editor/
│   │   │   ├── CodeEditor.tsx      # Monaco editor wrapper
│   │   │   ├── components/         # Editor UI (FileTree, Sidebar, Code)
│   │   │   └── utils/              # Editor utilities
│   │   ├── deployments/            # Deployment monitoring page
│   │   ├── login/page.tsx          # Auth: login form
│   │   ├── register/page.tsx       # Auth: signup form
│   │   ├── profile/page.tsx        # User profile settings
│   │   ├── globals.css             # Global styles, theme variables, glass classes
│   ├── pages/                      # Page router components (wrapper pages)
│   │   ├── ChatPage.tsx
│   │   ├── ProjectsPage.tsx
│   │   ├── ProjectDetailPage.tsx
│   │   ├── CreatePage.tsx
│   │   ├── LoginPage.tsx
│   │   ├── RegisterPage.tsx
│   │   ├── ProfilePage.tsx
│   │   └── DeploymentsPage.tsx
│   ├── components/
│   │   ├── ui/                     # Reusable glass morphism components
│   │   │   ├── GlassCard.tsx
│   │   │   ├── GlassButton.tsx
│   │   │   ├── GlassInput.tsx
│   │   │   ├── GradientText.tsx
│   │   │   ├── ConfirmDialog.tsx
│   │   │   └── index.ts            # Public exports
│   │   ├── auth/                   # Auth-specific components
│   │   │   ├── AuthGuard.tsx       # Route protection wrapper
│   │   │   ├── LoginForm.tsx
│   │   │   ├── RegisterForm.tsx
│   │   │   └── UserMenu.tsx
│   │   ├── layout/                 # Global layout components
│   │   │   ├── LeftSidebar.tsx
│   │   └── theme-provider.tsx      # Theme system (light/dark)
│   ├── contexts/
│   │   └── AuthContext.tsx         # Auth readiness context
│   ├── hooks/
│   │   └── useAuth.ts              # Custom auth hook
│   ├── lib/
│   │   ├── auth/
│   │   │   ├── api.ts              # Auth API service (login, register, token refresh)
│   │   │   ├── store.ts            # Zustand auth store (isAuthenticated, user, tokens)
│   │   │   ├── token.ts            # Token storage (cookies) + JWT utilities
│   │   │   ├── types.ts            # TS interfaces for auth (User, AuthState, etc.)
│   │   │   └── constants.ts        # Auth endpoints, config
│   │   ├── backend/
│   │   │   └── api.ts              # Backend API service (containers, chat, phases)
│   │   ├── motion/
│   │   │   ├── variants.ts         # Reusable Framer Motion animation variants
│   │   │   └── index.ts
│   │   ├── utils.ts                # General utilities (cn, etc.)
│   │   └── excel.ts                # Excel file parsing
│   ├── vite-env.d.ts               # Vite type definitions
├── vite.config.ts                  # Vite + React + Tailwind config, proxy setup
├── tsconfig.json                   # TypeScript config, @ path alias
├── tailwind.config.js              # Tailwind CSS configuration
├── package.json                    # Dependencies: React, Zustand, Framer Motion, etc.
├── node_modules/                  # Installed dependencies
└── public/                         # Static assets
```

## Directory Purposes

**src/**
- Purpose: All source code
- Contains: TypeScript/React components, API services, state management
- Key files: `main.tsx` (entry), `App.tsx` (routing)

**app/**
- Purpose: Route-organized features (mirrors Next.js App Router pattern)
- Contains: Page components, feature-specific UI modules
- Key files: Each subdirectory corresponds to a route path

**components/**
- Purpose: Reusable, non-feature-specific components
- Contains: Glass UI library, auth wrappers, layout elements
- Key files: `ui/` for design system, `auth/` for auth guards/forms

**lib/auth/**
- Purpose: Authentication and token management
- Contains: Auth API client, Zustand store, secure token storage, JWT parsing
- Key files: `store.ts` (core state), `api.ts` (API calls), `token.ts` (storage logic)

**lib/backend/**
- Purpose: Backend integration (containers, chat, deployments, phases)
- Contains: Typed API functions, SSE streaming handlers
- Key files: `api.ts` (all backend endpoints)

**lib/motion/**
- Purpose: Framer Motion animation system
- Contains: Reusable `Variants` objects for consistent animations
- Key files: `variants.ts` (complete motion design system)

**pages/**
- Purpose: Top-level page components for React Router
- Contains: Wrapper components that orchestrate layout and delegate to feature components
- Key files: One per route (ChatPage, ProjectsPage, LoginPage, etc.)

## Key File Locations

**Entry Points:**
- `src/main.tsx`: React root, renders `App` component
- `src/App.tsx`: Route setup with providers (ThemeProvider, AuthProvider, BrowserRouter)

**Configuration:**
- `vite.config.ts`: Vite build, React + Tailwind plugins, dev server proxy for `/api/backend`
- `tsconfig.json`: TypeScript compiler options, `@/*` path alias
- `frontend/src/app/globals.css`: Tailwind imports, CSS variable theme definitions

**Core Logic:**
- `src/lib/auth/store.ts`: Zustand store with login/logout/refresh/token lifecycle
- `src/lib/backend/api.ts`: All backend endpoints (containers, chat, phases, documents)
- `src/contexts/AuthContext.tsx`: Auth initialization on app mount

**Testing:**
- None configured (per CLAUDE.md: "There are no tests configured")

## Naming Conventions

**Files:**
- Page components: `[name]/page.tsx` or `[name]Page.tsx` (e.g., `ChatPage.tsx`, `projects/page.tsx`)
- Feature components: `[ComponentName].tsx` (PascalCase, e.g., `WorkspaceDashboard.tsx`)
- Utilities/services: `[name].ts` (camelCase, e.g., `tokenStorage.ts`, `authApi.ts`)
- Styles: `globals.css` for global, co-located `.css` in component directories

**Directories:**
- Feature modules: `[feature-name]/` (kebab-case, e.g., `projects/`, `create/`)
- UI/Design system: `ui/` (lowercase, e.g., `components/ui/`)
- Utilities: `lib/[category]/` (camelCase subdirs, e.g., `lib/auth/`, `lib/backend/`)
- Shared hooks: `hooks/` (all custom React hooks)

**Functions/Variables:**
- Functions: camelCase (e.g., `getContainers()`, `sendChatMessage()`)
- React components: PascalCase (e.g., `WorkspaceDashboard`, `AuthGuard`)
- Constants: SCREAMING_SNAKE_CASE (e.g., `AUTH_CONFIG`, `API_BASE_URL`)
- Types/Interfaces: PascalCase (e.g., `User`, `Container`, `Message`)

## Where to Add New Code

**New Feature Page:**
- Create directory: `src/app/[feature-name]/`
- Create file: `src/app/[feature-name]/page.tsx` (or `src/pages/[Feature]Page.tsx`)
- Create directory: `src/app/[feature-name]/components/` for feature-specific components
- Register route in `src/App.tsx` with optional `<AuthGuard>` wrapper

**New Reusable Component:**
- Presentation component (UI): `src/components/ui/[ComponentName].tsx`
- Feature-specific component: `src/app/[feature]/components/[ComponentName].tsx`
- Layout component: `src/components/layout/[ComponentName].tsx`
- Auth-related: `src/components/auth/[ComponentName].tsx`
- Export from `src/components/ui/index.ts` if part of public library

**New API Endpoint:**
- Backend-related: Add function to `src/lib/backend/api.ts`
- Auth-related: Add method to auth service class in `src/lib/auth/api.ts`
- Typed return: Define interface in `lib/backend/api.ts` (or `lib/auth/types.ts`)
- Auto-refresh: Use `fetchWithAuth()` helper for protected endpoints

**New Animation:**
- Add `Variants` object to `src/lib/motion/variants.ts`
- Export from `src/lib/motion/index.ts`
- Name: `camelCase` suffix (e.g., `fadeIn`, `slideUp`, `scaleOut`)

**New Utility:**
- General utilities: `src/lib/utils.ts`
- Specific category: `src/lib/[category]/[name].ts` (e.g., `lib/excel.ts`)
- Custom hook: `src/hooks/use[Name].ts` (e.g., `useAuth.ts`)

**New Page Route:**
1. Create page component in `src/pages/[Page]Page.tsx`
2. Add `<Route>` in `src/App.tsx` with path and element
3. Wrap with `<AuthGuard>` if protected
4. Link from navigation: update `LeftSidebar.tsx` or relevant nav component

## Special Directories

**node_modules/**
- Purpose: Installed npm dependencies
- Generated: Yes (by `npm install`)
- Committed: No (in `.gitignore`)

**dist/**
- Purpose: Production build output
- Generated: Yes (by `npm run build`)
- Committed: No (in `.gitignore`)

**src/app/globals.css**
- Purpose: Global styles, theme CSS variables, glass effect utilities
- Generated: No (hand-written)
- Committed: Yes
- Notes: Tailwind v4 imports, defines `--background`, `--foreground`, `--guru-*` colors, dark mode variables

---

*Structure analysis: 2026-03-18*
