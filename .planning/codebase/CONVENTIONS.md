# Coding Conventions

**Analysis Date:** 2026-03-18

## Naming Patterns

**Files:**
- Components: PascalCase (e.g., `LoginForm.tsx`, `GlassCard.tsx`)
- Hooks: camelCase prefixed with `use` (e.g., `useAuth.ts`)
- Utilities: camelCase (e.g., `api.ts`, `token.ts`, `utils.ts`)
- Types/Constants: PascalCase for types, SCREAMING_SNAKE_CASE for constants (e.g., `types.ts`, `constants.ts`)
- Directories: kebab-case (e.g., `auth/`, `backend/`, `components/`)

**Functions:**
- Component functions: PascalCase for exports (e.g., `export function LoginForm()`)
- Hooks: camelCase starting with `use` (e.g., `useAuth`, `useAuthStore`)
- Utility/API functions: camelCase (e.g., `createContainer()`, `login()`, `getContainers()`)
- Private/internal functions: camelCase (e.g., `handleResponse()`, `getHeaders()`)

**Variables:**
- State variables: camelCase (e.g., `email`, `isSubmitting`, `focusedField`)
- Constants: SCREAMING_SNAKE_CASE (e.g., `TRIAL_EMAIL`, `maxFileSize`)
- React refs: camelCase with `Ref` suffix (e.g., `fileInputRef`, `textareaRef`, `objectUrlsRef`)
- Objects/Maps: camelCase (e.g., `variantClasses`, `authHeaders`)

**Types:**
- Interfaces: PascalCase (e.g., `GlassCardProps`, `AuthContextType`, `Container`)
- Type aliases: PascalCase (e.g., `AuthStore`, `AuthResponse`)
- Props types: [ComponentName]Props convention (e.g., `ChatInputProps`, `EditProjectModalProps`)
- Response types: [Action]Response convention (e.g., `CreateContainerResponse`, `UpdateProjectResponse`)

## Code Style

**Formatting:**
- No explicit linter/formatter configured (no .eslintrc or .prettierrc detected)
- TypeScript strict mode enabled (`"strict": true`)
- Target: ES2020
- Module: ESNext
- Indentation: 2 spaces (observed in all files)
- Line length: 100-120 characters (observed, no hard limit enforced)

**Linting:**
- TypeScript strict checking enabled
- `noUnusedLocals` disabled in tsconfig
- `noUnusedParameters` disabled in tsconfig
- `noFallthroughCasesInSwitch` enabled

## Import Organization

**Order:**
1. React and external libraries (e.g., `import { useState } from 'react'`)
2. Third-party packages (e.g., `from 'zustand'`, `from 'framer-motion'`)
3. Internal utilities and helpers (e.g., `from '@/lib/utils'`)
4. Types and constants (e.g., `from '@/lib/auth/types'`, `from '@/lib/auth/constants'`)

**Path Aliases:**
- `@/*` maps to `frontend/src/*` (configured in `tsconfig.json`)
- Consistently used across all files (e.g., `@/lib/auth/api`, `@/components/ui/GlassCard`)

**Example from `src/components/auth/LoginForm.tsx`:**
```typescript
import { useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import toast from 'react-hot-toast';
import { FiMail, FiLock, FiEye, FiEyeOff, FiCopy } from 'react-icons/fi';
import { motion } from 'framer-motion';
```

## Error Handling

**Patterns:**
- Try-catch blocks for async operations with specific error messages
- Error propagation via return objects: `{ success: boolean; error?: string }`
- Auth errors trigger automatic logout on 401/UNAUTHENTICATED (see `src/lib/auth/api.ts` lines 52-111)
- Stream errors logged to console with descriptive messages (e.g., "Failed to parse SSE data")
- No global error boundary detected; errors handled per-component

**Example from `src/lib/auth/api.ts` (token refresh with fallback):**
```typescript
if (!this.isRefreshing) {
  this.isRefreshing = true;
  this.refreshPromise = this.refreshToken(refreshToken);
}

try {
  const refreshResult = await this.refreshPromise!;
  this.isRefreshing = false;
  this.refreshPromise = null;

  if (refreshResult.data?.tokens) {
    // Retry with new token
    return this.fetchWithAuth<T>(url, { ...options, headers: newHeaders }, false);
  } else {
    tokenStorage.clearTokens();
    return { error: { code: 'UNAUTHENTICATED', message: 'Session expired.' } };
  }
} catch (error) {
  this.isRefreshing = false;
  tokenStorage.clearTokens();
  return { error: { code: 'UNAUTHENTICATED', message: 'Session expired.' } };
}
```

## Logging

**Framework:** Vanilla `console` (no centralized logging library)

**Patterns:**
- `console.log()` for info/debug messages
- `console.error()` for errors (e.g., `console.error("Failed to parse SSE data:", data, e)`)
- `console.warn()` for warnings (e.g., `console.warn("Stream ended without [DONE] signal")`)
- Toast notifications via `react-hot-toast` for user-facing messages (e.g., `toast.error()`, `toast.success()`)

**Example from `src/app/create/components/ChatInput.tsx`:**
```typescript
console.log("FINAL PARSED CONTENT for " + file.name + ":\n", parsedContent);
console.error("Failed to parse Excel file:", error);
toast.error(`Failed to parse ${file.name} content`);
```

## Comments

**When to Comment:**
- JSDoc-style comments for exported functions and components
- Inline comments for non-obvious logic or workarounds
- Mark API quirks (e.g., `// ⚠️ API requires "passWord" not "password"` in `src/lib/auth/types.ts:51`)

**JSDoc/TSDoc:**
- Used selectively for complex components and utilities
- Example from `src/components/ui/GlassCard.tsx`:
```typescript
/**
 * GlassCard - A premium glassmorphism card component
 *
 * Features:
 * - Configurable blur intensity (subtle, default, strong)
 * - Optional gradient border with accent colors
 * - Noise texture overlay for premium depth
 * - Hover glow and float animations
 */
```

- Example from `src/lib/motion/variants.ts`:
```typescript
/**
 * GURU Motion Design System
 *
 * Spring-based animations optimized for performance (GPU-accelerated).
 * All animations use transform and opacity to avoid layout thrash.
 */
```

## Function Design

**Size:**
- Most functions 30-80 lines (acceptable range)
- Streaming functions (SSE) larger due to complexity (see `src/lib/backend/api.ts:163-239`)
- Component lifecycle and state management contained within React components

**Parameters:**
- Props interfaces passed as single object (e.g., `ChatInputProps` in `ChatInput.tsx`)
- Optional parameters marked with `?` in types (e.g., `onRemovePendingFile?: (index: number) => void`)
- Callback functions passed as named props (e.g., `onSendMessage`, `onMessage`, `onError`, `onComplete`)

**Return Values:**
- API functions return typed response objects: `Promise<ResponseType>`
- Async actions return status objects: `{ success: boolean; error?: string }`
- Hooks return arrays (e.g., `[state, setState]`) or objects with mixed values
- Stream functions return abort controller function: `() => void`

**Example from `src/lib/backend/api.ts`:**
```typescript
export async function createContainer(
  options?: CreateProjectOptions
): Promise<CreateContainerResponse> {
  const response = await fetchApi<
    { success: boolean } & CreateContainerResponse
  >("/containers/create", {
    method: "POST",
    body: JSON.stringify({...}),
  });
  return response;
}

export function createProjectStream(
  options: CreateProjectOptions,
  onLog: (log: string) => void,
  onProgress: (progress: number, stage: string) => void,
  onComplete: (data: CreateContainerResponse) => void,
  onError: (error: string) => void
): () => void {
  // Implementation returns abort function
  return () => {
    abortController.abort();
  };
}
```

## Module Design

**Exports:**
- Named exports preferred for functions and types (e.g., `export function useAuth()`, `export const GlassCard`)
- `export const authApi = new AuthApiService()` for singleton instances
- Default exports used for main page components (e.g., `export default GlassCard`)

**Barrel Files:**
- Not consistently used; most imports are direct from specific files
- Example structure: `/src/lib/auth/` exports individual modules (`api.ts`, `store.ts`, `token.ts`, `types.ts`)
- Components have local index files only in specific cases (e.g., `/src/components/ui/`)

**File Structure:**
- API services: Class-based singletons (e.g., `AuthApiService` in `src/lib/auth/api.ts`)
- State management: Zustand stores with persist middleware (e.g., `useAuthStore` in `src/lib/auth/store.ts`)
- React components: Function components with hooks (arrow function preferred in some areas, named functions in others)
- Utilities: Pure functions with clear input/output (e.g., `cn()` in `src/lib/utils.ts`)

## Type Strictness

**General Patterns:**
- All interfaces defined separately in dedicated type files (e.g., `src/lib/auth/types.ts`)
- Props types always defined as interfaces (not inline)
- API response types explicitly typed with generics (e.g., `Promise<CreateContainerResponse>`)
- Zustand stores typed with union type combining state and actions (e.g., `type AuthStore = AuthState & AuthActions`)
- Generic type parameters used for reusable API wrappers (e.g., `fetchApi<T>()`)

**Optional Fields:**
- Marked with `?` in interfaces (e.g., `description?: string`, `avatar?: string`)
- Used liberally for response objects and configuration

---

*Convention analysis: 2026-03-18*
