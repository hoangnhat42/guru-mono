# Codebase Concerns

**Analysis Date:** 2026-03-18

## Tech Debt

**Untyped API Response Parameters:**
- Issue: Multiple API functions accept `any[]` for attachments parameter, losing type safety
- Files: `frontend/src/lib/backend/api.ts` (lines 305, 320), `frontend/src/app/projects/components/WorkspaceDashboard.tsx` (line 599)
- Impact: Runtime errors possible if attachments structure changes; no compile-time validation
- Fix approach: Create strict TypeScript interface for `Attachment` type and use it throughout API layer instead of `any[]`

**Generic Error Throwing:**
- Issue: Multiple functions throw generic `Error` objects with only status text, losing context
- Files: `frontend/src/lib/backend/api.ts` (lines 123, 188, 340), `frontend/src/app/editor/CodeEditor.tsx` (lines 52, 199, 280)
- Impact: Impossible to distinguish error types (401, 404, 500); makes retry logic and user messaging brittle
- Fix approach: Create custom error types (AuthError, NetworkError, ValidationError) with structured error information and codes

**Disabled TypeScript Checks:**
- Issue: `noUnusedLocals` and `noUnusedParameters` disabled in tsconfig.json
- Files: `frontend/tsconfig.json` (lines 16-17)
- Impact: Dead code accumulates; makes refactoring risky; difficult to identify truly unused code vs. intentional stubs
- Fix approach: Enable these checks and audit codebase for unused variables; add `_variable` prefix for intentionally unused parameters

**Stream Parsing Without Complete Validation:**
- Issue: SSE stream parsers skip `:` lines (keepalive) but have minimal error recovery for malformed JSON
- Files: `frontend/src/lib/backend/api.ts` (lines 361-377), `frontend/src/app/projects/components/CreateProjectModal.tsx` (lines 325-359)
- Impact: Partial SSE failures silently drop messages; no queue recovery mechanism; user sees incomplete logs
- Fix approach: Implement buffering with sequence numbers; add retry logic for failed JSON parses; emit structured stream events

**Broad Exception Catching in SSE Processing:**
- Issue: Exception filters use string matching on error messages to differentiate error types (lines 356-358)
- Files: `frontend/src/app/projects/components/CreateProjectModal.tsx` (line 356)
- Impact: Fragile detection; refactoring error messages breaks error handling
- Fix approach: Use error type guards or custom error classes instead of string matching

## Known Bugs

**Token Expiry Buffer Not Applied During Login:**
- Symptoms: Tokens may be treated as fresh immediately after login even if near expiry
- Files: `frontend/src/lib/auth/store.ts` (line 36-63), `frontend/src/lib/auth/api.ts` (line 148)
- Trigger: Login with token that expires within TOKEN_EXPIRY_BUFFER window (5 min)
- Workaround: Token refresh is triggered on first 401; user sees momentary auth failure then auto-recovery
- Impact: Minor UX friction on edge case; authentication is ultimately reliable but timing edge case exists

**Unhandled Promise Rejection in CreateProjectModal:**
- Symptoms: If stream parsing fails, the promise chain may complete without error state transition
- Files: `frontend/src/app/projects/components/CreateProjectModal.tsx` (lines 363-371)
- Trigger: Network interruption during project creation stream; reader errors not caught
- Workaround: User can cancel and retry; state is reset on close
- Impact: User sees spinning loader indefinitely if stream breaks; no error toast shown

**Missing Error Boundary in Workspace:**
- Symptoms: Unhandled errors in React components cause white-screen-of-death in nested routes
- Files: `frontend/src/app/projects/[containerId]/page.tsx`, `frontend/src/app/projects/components/WorkspaceDashboard.tsx`
- Trigger: Runtime error in chat message rendering, file tree, or phase panel
- Workaround: Manual page refresh required
- Impact: Production users cannot recover without reload; errors in console unnoticed

**Floating Promise in WorkspaceDashboard useEffect:**
- Symptoms: Async operations don't wait for completion; cleanup can race with state updates
- Files: `frontend/src/app/projects/components/WorkspaceDashboard.tsx` (line 176+)
- Trigger: Component unmounts during async phase/document fetch
- Workaround: None; potential memory leak via pending requests
- Impact: Memory leak if user rapidly switches projects; stale state updates possible

## Security Considerations

**Sensitive Error Messages Exposed to Client:**
- Risk: API errors may contain backend stack traces or database schema information
- Files: `frontend/src/lib/backend/api.ts` (line 123), `frontend/src/lib/auth/api.ts` (line 38)
- Current mitigation: Backend should sanitize errors; frontend doesn't redact
- Recommendations: Implement error redaction middleware; log full errors server-side only; show generic user messages

**JWT Token Storage in Cookies:**
- Risk: Vulnerable to CSRF if SameSite=Lax not properly set; vulnerable to XSS if cookies not HttpOnly
- Files: `frontend/src/lib/auth/token.ts` (lines 34-41)
- Current mitigation: SameSite=Lax set; secure flag set on HTTPS
- Recommendations: Migrate to HttpOnly cookies (requires backend support); implement CSRF tokens; consider rotating tokens on sensitive operations

**No Rate Limiting on Client:**
- Risk: Malicious scripts or users can spam API with requests
- Files: `frontend/src/lib/backend/api.ts` (all fetch calls), `frontend/src/lib/auth/api.ts` (all fetch calls)
- Current mitigation: Backend should implement rate limits
- Recommendations: Add client-side request debouncing; implement exponential backoff on 429 responses; track request timing

**localStorage Persistence of User Data:**
- Risk: User profile data persisted to localStorage; accessible to any script in same origin
- Files: `frontend/src/lib/auth/store.ts` (line 213) via Zustand persist middleware
- Current mitigation: Only user metadata stored, not sensitive tokens
- Recommendations: Audit what gets persisted; consider sessionStorage for sensitive UI state; implement localStorage encryption

**JWT Parsing Without Verification:**
- Risk: Token format assumed correct; no signature validation on client
- Files: `frontend/src/lib/auth/token.ts` (lines 52-87)
- Current mitigation: Backend verifies; client only checks expiry and extracts data
- Recommendations: Consider adding HMAC verification of token signature on client for defense-in-depth

## Performance Bottlenecks

**Unoptimized Message Rendering in WorkspaceDashboard:**
- Problem: All chat messages re-render on every new message; no memoization
- Files: `frontend/src/app/projects/components/WorkspaceDashboard.tsx` (line 114)
- Cause: Messages array in state; `ChatMessage` component not memoized with `React.memo`
- Improvement path: Memoize ChatMessage; virtualize list for 100+ messages; debounce scroll events

**Stream Buffering in Memory:**
- Problem: SSE events parsed and stored in `setLogs()` without cleanup; long-running projects accumulate logs
- Files: `frontend/src/app/projects/components/CreateProjectModal.tsx` (line 334), `frontend/src/app/projects/components/WorkspaceDashboard.tsx` (line 139)
- Cause: Array grows unbounded; no circular buffer or log rotation
- Improvement path: Limit logs to last 500 entries; implement circular buffer; add pagination or download feature

**Simultaneous Token Refresh Requests:**
- Problem: Multiple 401 errors trigger concurrent refresh requests; only first result used
- Files: `frontend/src/lib/auth/api.ts` (lines 67-76)
- Cause: `isRefreshing` flag prevents true race but promise reuse is complex
- Improvement path: Implement request deduplication middleware; queue retry requests until refresh completes

**No Lazy Loading for Large Component Trees:**
- Problem: CodeEditor and LivePreview always mounted even when not visible
- Files: `frontend/src/app/projects/components/WorkspaceDashboard.tsx`
- Cause: All view modes rendered; only visibility toggled with CSS
- Improvement path: Use React.lazy and Suspense for editor/preview; conditionally mount on tab selection

## Fragile Areas

**SSE Stream Parsing Architecture:**
- Files: `frontend/src/lib/backend/api.ts` (lines 163-239, 317-412)
- Why fragile: Multiple implementations of same SSE parsing logic; inconsistent error handling; buffer management complex
- Safe modification: Extract stream parsing into reusable utility function; add comprehensive tests for malformed input; document SSE protocol expectations
- Test coverage: Gaps in edge cases (incomplete JSON, rapid reconnects, timeout handling)

**Auth Store Initialization:**
- Files: `frontend/src/lib/auth/store.ts` (lines 153-209)
- Why fragile: Relies on token parsing which can throw; multiple fallback paths make flow hard to follow; refresh token may not exist
- Safe modification: Wrap token parsing in try-catch; add explicit state logging; consider breaking into smaller functions
- Test coverage: No test for race between initialize() and concurrent login attempts

**Sidebar Resize Logic:**
- Files: `frontend/src/app/projects/components/WorkspaceDashboard.tsx` (lines 886-920)
- Why fragile: Uses refs and manual event listeners; potential memory leaks if unmount during drag; calculateed widths with magic numbers
- Safe modification: Use CSS Grid columns instead of manual resize; implement using React hooks with proper cleanup
- Test coverage: No resize functionality tested; RTL/responsive breaks easily

**CreateProjectModal Stream Completion Detection:**
- Files: `frontend/src/app/projects/components/CreateProjectModal.tsx` (lines 282-372)
- Why fragile: Relies on specific SSE event ordering; no timeout if `[DONE]` never arrives; setTimeout for navigation is hardcoded
- Safe modification: Add explicit timeout with user notification; wait for actual completion before navigation; add error recovery state
- Test coverage: Happy path only; no tests for timeout, network failure, or cancelled creation

## Scaling Limits

**Console Logs Array Growth:**
- Current capacity: Unbounded memory growth as logs accumulate
- Limit: Browser memory exhaustion after ~10K logs (approx 50MB on avg system)
- Scaling path: Implement circular buffer (fixed 500-log limit); add log export before purge; streaming logs to IndexedDB for history

**Chat Message History:**
- Current capacity: All messages loaded into DOM on component mount
- Limit: 1000+ messages causes noticeable frame drops; infinite scroll not implemented
- Scaling path: Implement virtual scrolling; paginate message fetch; add "load more" button for history

**Sidebar Width Adjustment Performance:**
- Current capacity: Resize events fire at 60fps without debounce
- Limit: Reflow/repaint on every mousemove during sidebar drag causes jank
- Scaling path: Debounce resize events; use `transform` instead of width changes; implement RAF-based layout updates

## Dependencies at Risk

**Zustand 5.0.10 - Store Persistence:**
- Risk: Zustand persist middleware couples state to localStorage; no migration path for schema changes
- Impact: Breaking changes to store shape require manual localStorage cleanup or migration code
- Migration plan: Wrap persist with versioning logic; implement store migration utilities before breaking changes

**React 19.0.0 - Concurrent Features Not Used:**
- Risk: Upgrading to full concurrent mode may expose race conditions in useEffect cleanup
- Impact: Unhandled state updates during unmount; potential console warnings in strict mode
- Migration plan: Audit useEffect dependencies; add AbortController to all async operations; test with React.StrictMode enabled

**Tailwind CSS v4 - CSS Variables for Theming:**
- Risk: CSS variable names (`--guru-accent`, etc.) hardcoded throughout components; renaming breaks styling
- Impact: No centralized theme management; difficult to add dark mode or theme switching without component edits
- Migration plan: Create theme context; centralize color variables in CSS module; use CSS-in-JS for dynamic themes

**Monaco Editor 4.7.0 - Large Bundle Impact:**
- Risk: Editor loaded even for preview-only users; adds ~400KB to bundle
- Impact: Slow initial page load if user never edits code
- Migration plan: Lazy load editor component; provide lightweight code viewer alternative; measure impact with dynamic imports

## Missing Critical Features

**No Offline Support:**
- Problem: All features require backend connection; no service worker or IndexedDB caching
- Blocks: PWA requirements; mobile usability in poor connectivity
- Workaround: None; graceful degradation not implemented

**No Undo/Redo in Code Editor:**
- Problem: Editor state not tracked; no history management
- Blocks: Users cannot recover from accidental bulk edits
- Workaround: Manual selection and retype; reload to discard changes

**No Session Recovery:**
- Problem: If page reloads during project creation, all progress lost
- Blocks: Reliable project creation for users with poor connectivity
- Workaround: Retry from scratch; manual backend check for orphaned projects

**No Progress Export During Creation:**
- Problem: Logs visible only while modal open; no way to resume or review later
- Blocks: Debugging failed creations; audit trail for platform
- Workaround: Screenshots; manual log collection from console

## Test Coverage Gaps

**Token Refresh Race Condition:**
- What's not tested: Multiple 401 responses during token refresh; concurrent request queuing
- Files: `frontend/src/lib/auth/api.ts` (lines 44-114)
- Risk: Hidden bugs in authentication timing; user gets force-logout on race condition
- Priority: High

**SSE Stream Malformed Input:**
- What's not tested: Incomplete JSON, truncated lines, rapid reconnects, timeout handling
- Files: `frontend/src/lib/backend/api.ts` (lines 206-227, 361-377)
- Risk: Project creation or chat fails silently; incomplete logs shown
- Priority: High

**Error Boundary Missing:**
- What's not tested: Component crashes don't have error fallback UI
- Files: `frontend/src/app/projects/components/WorkspaceDashboard.tsx`
- Risk: Any rendering error causes white screen in production
- Priority: High

**Async Operation Cleanup:**
- What's not tested: Unmount during fetch; state updates on unmounted components
- Files: `frontend/src/app/projects/components/WorkspaceDashboard.tsx` (lines 176-209+)
- Risk: Memory leaks; stale state updates; React warnings
- Priority: Medium

**API Error Handling Edge Cases:**
- What's not tested: 500 errors, timeouts, invalid JSON responses, missing headers
- Files: `frontend/src/lib/backend/api.ts` (lines 103-127)
- Risk: Unhandled promise rejections; generic error UI doesn't explain actual problem
- Priority: Medium

**Attachment Upload File Size Limits:**
- What's not tested: Upload fails silently if file > server limit; no client-side validation
- Files: `frontend/src/lib/backend/api.ts` (lines 472-491)
- Risk: User uploads large file, waits for progress, then gets error with no recovery option
- Priority: Medium

**Theme Provider Fallback:**
- What's not tested: useTheme hook called outside provider; SSR hydration mismatch
- Files: `frontend/src/components/theme-provider.tsx` (line 91)
- Risk: Runtime error if hook misused; no type-safe provider boundary
- Priority: Low

---

*Concerns audit: 2026-03-18*
