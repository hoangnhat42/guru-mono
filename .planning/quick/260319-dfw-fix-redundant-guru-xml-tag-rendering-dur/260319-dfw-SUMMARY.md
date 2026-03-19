---
phase: quick
plan: 260319-dfw
subsystem: ui
tags: [react, streaming, xml-parsing, chat]

provides:
  - unwrapGuruCodeWrappers pre-processor for guru-code tag deduplication
  - overlap detection in parseSpecialTags to prevent double rendering
affects: [chat-message-rendering, streaming-content]

key-files:
  modified:
    - frontend-react/src/app/create/components/ChatMessage.tsx

key-decisions:
  - "Pre-processor approach: unwrap guru-code before regex matching rather than post-filtering duplicates"
  - "Overlap detection uses rendered-range tracking array for O(n) dedup in forEach loop"

requirements-completed: [fix-guru-xml-double-render]

duration: 2min
completed: 2026-03-19
---

# Quick Task 260319-dfw: Fix Redundant Guru XML Tag Rendering Summary

**unwrapGuruCodeWrappers pre-processor eliminates double-rendering of operation tags wrapped in guru-code, with overlap detection as safety net**

## Performance

- **Duration:** 2 min
- **Started:** 2026-03-19T02:45:09Z
- **Completed:** 2026-03-19T02:47:09Z
- **Tasks:** 1
- **Files modified:** 1

## Accomplishments
- Added `unwrapGuruCodeWrappers()` function that strips guru-code wrappers containing only operation tags (guru-write, guru-rename, guru-delete, guru-add-dependency, guru-exec)
- Integrated pre-processor into both `parseSpecialTags` (completed messages) and `StreamingContent` (streaming messages)
- Added overlap detection array in `parseSpecialTags` forEach loop as a safety net against any remaining duplicate matches

## Task Commits

Each task was committed atomically:

1. **Task 1: Add unwrapGuruCodeWrappers pre-processor and integrate into both render paths** - `20cd3b2` (fix)

## Files Created/Modified
- `frontend-react/src/app/create/components/ChatMessage.tsx` - Added unwrapGuruCodeWrappers function, integrated into both render paths, added overlap detection

## Decisions Made
- Used a pre-processor approach (unwrap before regex matching) rather than post-filtering, which is simpler and handles both streaming and completed paths uniformly
- Overlap detection uses a rendered-ranges array checked with `.some()` for each match, providing O(n*m) worst case but practically negligible given small match counts

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered
None

## User Setup Required
None - no external service configuration required.

---
*Plan: quick/260319-dfw*
*Completed: 2026-03-19*
