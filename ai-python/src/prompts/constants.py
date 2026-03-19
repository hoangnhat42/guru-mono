"""Go-equivalent constants for context building.

Values are ported directly from backend-go/internal/services/llm.go and
context_loader.go to ensure identical behaviour between the Go and Python
AI services.
"""

MAX_CONTEXT_CHARS = 30_000
MAX_SINGLE_FILE_CHARS = 6_000
MAX_FILE_TREE_CHARS = 4_000
CONTEXT_CACHE_TTL = 300  # seconds (write-based invalidation handles freshness)
MAX_CONTEXT_CACHE_ITEMS = 10

PRIORITY_FILES = [
    "src/App.tsx",
    "src/App.jsx",
    "src/main.tsx",
    "src/main.jsx",
    "src/index.tsx",
    "src/index.jsx",
    "package.json",
    "tsconfig.json",
    "vite.config.ts",
    "vite.config.js",
    "tailwind.config.ts",
    "tailwind.config.js",
    "next.config.ts",
    "next.config.js",
    "next.config.mjs",
    "backend/main.go",
    "backend/go.mod",
]

FORBIDDEN_PATTERNS = [
    "node_modules",
    ".next",
    ".git/",
    "dist/",
    "build/",
    ".cache",
    ".turbo",
    "coverage/",
    ".env",
    "package-lock.json",
    "bun.lockb",
    "bun.lock",
    "pnpm-lock",
    "yarn.lock",
    "go.sum",
    "tmp/main",
    ".ico",
    ".svg",
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".woff",
    ".woff2",
    ".ttf",
    ".eot",
]
