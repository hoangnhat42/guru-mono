---
phase: quick
plan: 260319-dfw
type: execute
wave: 1
depends_on: []
files_modified:
  - frontend-react/src/app/create/components/ChatMessage.tsx
autonomous: true
requirements: [fix-guru-xml-double-render]
must_haves:
  truths:
    - "guru-write tags inside guru-code are rendered exactly once as file-write cards (not duplicated)"
    - "guru-code wrappers around only operation tags produce no visible code block"
    - "guru-code containing real code (non-operation content) still renders as a code block"
    - "Streaming path shows inner operation tags (guru-write, guru-rename, etc.) when wrapped in guru-code"
  artifacts:
    - path: "frontend-react/src/app/create/components/ChatMessage.tsx"
      provides: "unwrapGuruCodeWrappers function + overlap detection in parseSpecialTags"
  key_links:
    - from: "unwrapGuruCodeWrappers"
      to: "parseSpecialTags"
      via: "called before regex parsing"
      pattern: "unwrapGuruCodeWrappers"
    - from: "unwrapGuruCodeWrappers"
      to: "StreamingContent"
      via: "called before GURU_TAG_COMPLETE matching"
      pattern: "unwrapGuruCodeWrappers"
---

<objective>
Fix two bugs in ChatMessage.tsx where guru XML tags render incorrectly when guru-code wraps operation tags (guru-write, guru-rename, guru-delete, guru-add-dependency).

Bug 1 (completed path): Operation tags inside guru-code are matched by BOTH the guru-code regex and the operation-specific regex, causing double rendering.
Bug 2 (streaming path): guru-code consumes inner operation tags in the combined regex, but inner tags are never re-matched individually, making them invisible.

Purpose: Eliminate visual duplication and missing renders of file operations in chat messages.
Output: Fixed ChatMessage.tsx with a shared pre-processing function.
</objective>

<execution_context>
@/Users/nhn/.claude/get-shit-done/workflows/execute-plan.md
@/Users/nhn/.claude/get-shit-done/templates/summary.md
</execution_context>

<context>
@frontend-react/src/app/create/components/ChatMessage.tsx
</context>

<tasks>

<task type="auto">
  <name>Task 1: Add unwrapGuruCodeWrappers pre-processor and integrate into both render paths</name>
  <files>frontend-react/src/app/create/components/ChatMessage.tsx</files>
  <action>
Add a new function `unwrapGuruCodeWrappers(content: string): string` in the "Shared Helpers" section (after line ~99, before the code block component). This function:

1. Uses regex `/<guru-code>([\s\S]*?)<\/guru-code>/g` to find all guru-code blocks
2. For each match, checks if the inner content ONLY contains operation tags (guru-write, guru-rename, guru-delete, guru-add-dependency, guru-exec) and whitespace. Use this test regex on the inner content:
   ```
   const onlyOps = inner
     .replace(/<guru-write\s+[^>]*>[\s\S]*?<\/guru-write>/g, "")
     .replace(/<guru-rename[^/]*\/>/g, "")
     .replace(/<guru-delete[^/]*\/>/g, "")
     .replace(/<guru-add-dependency[^>]*>[\s\S]*?<\/guru-add-dependency>/g, "")
     .replace(/<guru-exec[^/]*\/>/g, "")
     .trim();
   ```
3. If `onlyOps` is empty string, UNWRAP: replace the entire `<guru-code>...</guru-code>` with just the inner content (the operation tags)
4. If `onlyOps` is non-empty, KEEP the guru-code wrapper as-is (it has real code content)
5. Return the modified content string

Then integrate into both render paths:

**parseSpecialTags (line ~262):** After the phase tag stripping (line 262-266), add: `content = unwrapGuruCodeWrappers(content);` — but since `content` is a `const`, change the variable to use a second step or rename. Simplest: after the existing `.replace()` chain, pipe through `unwrapGuruCodeWrappers()`.

Additionally, add overlap detection in the `allMatches.forEach` loop (line 436). Before rendering each match, check if its range [start, end] falls inside a previously rendered range. Track rendered ranges in an array. Skip the match if it overlaps:
```typescript
const renderedRanges: Array<{start: number; end: number}> = [];
// In the forEach:
const overlaps = renderedRanges.some(r => start < r.end && end > r.start);
if (overlaps) { return; } // skip this match
renderedRanges.push({start, end});
```

**StreamingContent (line ~947):** After the `cleaned` variable is created (line 947), add: `const processed = unwrapGuruCodeWrappers(cleaned);` and use `processed` instead of `cleaned` for the rest of the function (the GURU_TAG_COMPLETE matching loop and tail handling).
  </action>
  <verify>
    <automated>cd /Users/nhn/Desktop/Work/guru/guru-next-fe/frontend-react && bun run build 2>&1 | tail -5</automated>
  </verify>
  <done>
- Build succeeds with no TypeScript errors
- unwrapGuruCodeWrappers function exists and is called in both parseSpecialTags and StreamingContent
- Overlap detection array exists in parseSpecialTags forEach loop
- guru-code wrapping only operation tags gets unwrapped before parsing in both paths
- guru-code with mixed content (real code + operations) is preserved
  </done>
</task>

</tasks>

<verification>
- `bun run build` passes
- `bun run lint` passes (or only pre-existing warnings)
- Manual test: In a chat with guru, trigger a response that uses guru-write inside guru-code. The file write card should appear exactly once (not duplicated), and should be visible during streaming.
</verification>

<success_criteria>
- No double-rendering of operation tags in completed messages
- Operation tags inside guru-code are visible during streaming
- guru-code blocks containing real code still render correctly as code blocks
- Build and lint pass
</success_criteria>

<output>
After completion, create `.planning/quick/260319-dfw-fix-redundant-guru-xml-tag-rendering-dur/260319-dfw-SUMMARY.md`
</output>
