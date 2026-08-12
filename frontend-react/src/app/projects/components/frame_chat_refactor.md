I have an existing webchat that currently streams tokens from an LLM (like a terminal). I want to redesign the UI so that:

- The user never sees raw token streaming.
- The assistant shows a short typing indicator, then reveals the message as 2–5 animated chunks.
- Long messages and code blocks are collapsible with "Show more / Collapse".
- The overall look & feel should be similar to modern AI coding UIs like Lovable or v0.dev (clean, IDE-like, minimal, with subtle motion).

Using React + TypeScript + Tailwind + optional Framer Motion, generate a reusable <ChatMessage> component that:
- Accepts a full message string and internally splits it into chunks.
- Animates chunk appearance with staggered fade-in/slide-up.
- Renders markdown (headings, lists, code blocks).
- Collapses long content and tall code blocks.

Focus only on this message component and its CSS/animation; ignore backend and LLM logic.

