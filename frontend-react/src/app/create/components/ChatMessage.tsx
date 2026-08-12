import {
  AlertTriangle,
  Brain,
  CheckCircle,
  ChevronDown,
  ChevronRight,
  Edit3,
  File,
  FileText,
  GitBranch,
  Image,
  Navigation,
  Package,
  Terminal,
  Trash2,
} from "lucide-react";
import React, { useEffect, useState, useRef, useMemo } from "react";
import { motion } from "framer-motion";
import {
  messageUser,
  messageAI,
  chunkContainer,
} from "@/lib/motion";
import { API_BASE_URL, getAuthHeaders } from "@/lib/backend/api";

interface Attachment {
  type: "image" | "document";
  data: string;
  name: string;
  mimeType: string;
  size: number;
}

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  attachments?: Attachment[];
}

interface ChatMessageProps {
  message: Message;
  formatMessageContent: (content: string) => React.ReactNode[];
  containerId?: string;
  isStreaming?: boolean;
}

// ═══════════════════════════════════════════════════════════════════════════
// Shared Helpers
// ═══════════════════════════════════════════════════════════════════════════

const getFileExtension = (path: string) => {
  const ext = path.split(".").pop()?.toLowerCase();
  return ext || "txt";
};

const getLanguageColor = (ext: string) => {
  const colors: Record<string, string> = {
    tsx: "text-blue-400",
    ts: "text-blue-400",
    go: "text-cyan-400",
    jsx: "text-yellow-400",
    js: "text-yellow-400",
    css: "text-pink-400",
    scss: "text-pink-400",
    json: "text-green-400",
    md: "text-gray-400",
    html: "text-orange-400",
    mod: "text-cyan-400",
    sum: "text-cyan-300",
    toml: "text-orange-300",
    yaml: "text-red-300",
    yml: "text-red-300",
    env: "text-yellow-300",
  };
  return colors[ext] || "text-gray-400";
};

const getLanguageLabel = (ext: string) => {
  const labels: Record<string, string> = {
    tsx: "TypeScript React",
    ts: "TypeScript",
    go: "Go",
    jsx: "React",
    js: "JavaScript",
    css: "CSS",
    scss: "SCSS",
    json: "JSON",
    md: "Markdown",
    html: "HTML",
    mod: "Go Module",
    toml: "TOML",
    yaml: "YAML",
    yml: "YAML",
    env: "Environment",
  };
  return labels[ext] || ext.toUpperCase();
};

/**
 * Pre-process content to unwrap guru-code tags that ONLY contain operation tags.
 * When guru-code wraps only guru-write/rename/delete/add-dependency/exec tags,
 * the wrapper is removed so the inner operation tags are parsed individually
 * (avoiding double rendering in completed path and invisible tags in streaming).
 * guru-code blocks with real code content are left intact.
 */
const unwrapGuruCodeWrappers = (content: string): string => {
  return content.replace(/<guru-code>([\s\S]*?)<\/guru-code>/g, (_fullMatch, inner: string) => {
    const onlyOps = inner
      .replace(/<guru-write\s+[^>]*>[\s\S]*?<\/guru-write>/g, "")
      .replace(/<guru-rename[^/]*\/>/g, "")
      .replace(/<guru-delete[^/]*\/>/g, "")
      .replace(/<guru-add-dependency[^>]*>[\s\S]*?<\/guru-add-dependency>/g, "")
      .replace(/<guru-exec[^/]*\/>/g, "")
      .trim();
    // If nothing remains after stripping operation tags, unwrap (return inner content only)
    if (onlyOps === "") {
      return inner;
    }
    // Otherwise keep the guru-code wrapper (it has real code)
    return _fullMatch;
  });
};

// ═══════════════════════════════════════════════════════════════════════════
// Code Block Component - Clean, modern design
// ═══════════════════════════════════════════════════════════════════════════

const CollapsibleCodeBlock = ({
  code,
  filename,
  type = "code",
  defaultExpanded = false,
  isStreaming = false,
}: {
  code: string;
  filename?: string;
  type?: "write" | "code";
  defaultExpanded?: boolean;
  isStreaming?: boolean;
}) => {
  const codeRef = useRef<HTMLDivElement>(null);
  const lineCount = code.split("\n").length;
  const shouldCollapse = !isStreaming && lineCount > 15;
  const [isExpanded, setIsExpanded] = useState(
    isStreaming || defaultExpanded || !shouldCollapse
  );

  const ext = filename ? getFileExtension(filename) : "txt";
  const langLabel = filename ? getLanguageLabel(ext) : "";

  // Auto-scroll during streaming
  useEffect(() => {
    if (isStreaming && codeRef.current) {
      codeRef.current.scrollTop = codeRef.current.scrollHeight;
    }
  }, [code, isStreaming]);

  // Auto-expand during streaming
  useEffect(() => {
    if (isStreaming) setIsExpanded(true);
  }, [isStreaming]);

  return (
    <div className="my-3 rounded-lg overflow-hidden border border-neutral-200/80 dark:border-gray-700/50 bg-white/50 dark:bg-gray-900/50">
      {/* Header */}
      <button
        onClick={() => !isStreaming && shouldCollapse && setIsExpanded(!isExpanded)}
        className={`w-full flex items-center gap-2 px-3 py-2 text-left transition-colors ${
          !isStreaming && shouldCollapse ? "hover:bg-neutral-100/60 dark:hover:bg-gray-800/40 cursor-pointer" : "cursor-default"
        } ${type === "write"
          ? "bg-emerald-50/80 dark:bg-emerald-900/15 border-b border-emerald-200/50 dark:border-emerald-800/30"
          : "bg-neutral-50/80 dark:bg-gray-800/30 border-b border-neutral-200/60 dark:border-gray-700/40"
        }`}
      >
        {!isStreaming && shouldCollapse && (
          <span className="text-[var(--muted-foreground)]">
            {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          </span>
        )}

        {isStreaming && type === "write" && (
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
          </span>
        )}

        <File className={`w-3.5 h-3.5 ${type === "write" ? "text-emerald-500 dark:text-emerald-400" : getLanguageColor(ext)}`} />

        {filename ? (
          <code className="text-xs font-medium text-[var(--foreground)] truncate font-mono">
            {filename}
          </code>
        ) : (
          <span className="text-xs font-medium text-[var(--muted-foreground)]">Code</span>
        )}

        {langLabel && (
          <span className="text-[10px] text-[var(--muted-foreground)] bg-neutral-100/80 dark:bg-gray-700/40 px-1.5 py-0.5 rounded font-mono">
            {langLabel}
          </span>
        )}

        <span className="ml-auto flex items-center gap-2">
          {isStreaming ? (
            <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium animate-pulse">
              Writing...
            </span>
          ) : (
            <span className="text-[10px] text-[var(--muted-foreground)]">
              {lineCount} lines
            </span>
          )}
          {!isStreaming && type === "write" && (
            <span className="text-[10px] text-emerald-600 dark:text-emerald-400 bg-emerald-100/80 dark:bg-emerald-900/30 px-1.5 py-0.5 rounded font-medium">
              ✓ Written
            </span>
          )}
        </span>
      </button>

      {/* Code content */}
      <div className={`transition-all duration-200 ease-in-out overflow-hidden ${isExpanded ? "max-h-[400px] opacity-100" : "max-h-0 opacity-0"}`}>
        <div
          ref={codeRef}
          className="overflow-auto max-h-[380px] bg-neutral-50/50 dark:bg-gray-950/40"
        >
          <pre className="p-3 text-xs leading-5 overflow-x-auto">
            <code className="text-[var(--foreground)] whitespace-pre font-mono">
              {code}
            </code>
          </pre>
        </div>
      </div>

      {/* Collapsed summary */}
      {!isExpanded && shouldCollapse && (
        <div className="px-3 py-1.5 text-[10px] text-[var(--muted-foreground)] bg-neutral-50/30 dark:bg-gray-900/20 border-t border-neutral-100/50 dark:border-gray-800/30">
          Click to expand · {lineCount} lines
        </div>
      )}
    </div>
  );
};

// ═══════════════════════════════════════════════════════════════════════════
// Collapsible Thinking Block
// ═══════════════════════════════════════════════════════════════════════════

const ThinkingBlock = ({ content }: { content: string }) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const preview = content.length > 80 ? content.slice(0, 80) + "..." : content;

  return (
    <div className="my-2 rounded-lg bg-neutral-50/80 dark:bg-gray-800/20 border border-neutral-200/60 dark:border-gray-700/30">
      <button
        onClick={() => setIsExpanded(!isExpanded)}
        className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-neutral-100/50 dark:hover:bg-gray-700/20 transition-colors rounded-lg"
      >
        <Brain className="w-3.5 h-3.5 text-[var(--guru-glow)] shrink-0" />
        <span className="text-[10px] font-medium text-[var(--guru-glow)] uppercase tracking-wider shrink-0">Thinking</span>
        {!isExpanded && (
          <span className="text-[10px] text-[var(--muted-foreground)] truncate ml-1">{preview}</span>
        )}
        <span className="ml-auto text-[var(--muted-foreground)]">
          {isExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
        </span>
      </button>
      {isExpanded && (
        <div className="px-3 pb-3 text-xs text-[var(--muted-foreground)] italic leading-relaxed">
          {content}
        </div>
      )}
    </div>
  );
};

const parseSpecialTags = (
  rawContent: string,
  containerId?: string,
  messageId?: string,
  executeOperations: boolean = true
) => {
  // Strip phase pipeline tags before parsing, then unwrap guru-code wrappers
  // that only contain operation tags (prevents double rendering)
  const content = unwrapGuruCodeWrappers(
    rawContent
      .replace(/<guru-plan>[\s\S]*?<\/guru-plan>/g, "")
      .replace(/<guru-phase-complete[^/]*\/>/g, "")
      .replace(/<guru-phase-start[^/]*\/>/g, "")
      .replace(/<phase[^/]*\/>/g, "")
  );
  const components: React.ReactNode[] = [];
  let currentIndex = 0;

  const patterns = {
    write: /<guru-write\s+(?:path|file_path)="([^"]+)">([\s\S]*?)<\/guru-write>/g,
    rename: /<guru-rename\s+from="([^"]+)"\s+to="([^"]+)"\s*\/>/g,
    delete: /<guru-delete\s+(?:path|file_path)="([^"]+)"\s*\/>/g,
    dependency:
      /<guru-add-dependency(?:\s+name="([^"]+)"(?:\s+version="([^"]+)")?)?>(.*?)<\/guru-add-dependency>/g,
    code: /<guru-code>([\s\S]*?)<\/guru-code>/g,
    thinking: /<guru-thinking>([\s\S]*?)<\/guru-thinking>/g,
    error: /<guru-error>([\s\S]*?)<\/guru-error>/g,
    success: /<guru-success>([\s\S]*?)<\/guru-success>/g,
    responseFormat: /<response_format>([\s\S]*?)<\/response_format>/g,
    userMessage: /<user_message>([\s\S]*?)<\/user_message>/g,
    aiMessage: /<ai_message>([\s\S]*?)<\/ai_message>/g,
    examples: /<examples>([\s\S]*?)<\/examples>/g,
    guidelines: /<guidelines>([\s\S]*?)<\/guidelines>/g,
    consoleLogs: /<console-logs>([\s\S]*?)<\/console-logs>/g,
    usefulContext: /<useful-context>([\s\S]*?)<\/useful-context>/g,
    currentRoute: /<current-route>([\s\S]*?)<\/current-route>/g,
    instructionsReminder:
      /<instructions-reminder>([\s\S]*?)<\/instructions-reminder>/g,
    lastDiff: /<last-diff>([\s\S]*?)<\/last-diff>/g,
  };

  const getExecutedKey = (containerId: string) => `executed_${containerId}`;

  const isMessageExecuted = (containerId: string, messageId: string) => {
    if (typeof window === "undefined") return false;
    const stored = localStorage.getItem(getExecutedKey(containerId));
    const executed = new Set(stored ? JSON.parse(stored) : []);
    return executed.has(messageId);
  };

  const markMessageExecuted = (containerId: string, messageId: string) => {
    if (typeof window === "undefined") return;
    const stored = localStorage.getItem(getExecutedKey(containerId));
    const executed = new Set(stored ? JSON.parse(stored) : []);
    executed.add(messageId);
    localStorage.setItem(
      getExecutedKey(containerId),
      JSON.stringify([...executed])
    );
  };

  const executeFileOperation = async (type: string, match: RegExpExecArray) => {
    if (!containerId || !messageId || !executeOperations) return;
    if (isMessageExecuted(containerId, messageId)) return;

    try {
      let response;

      switch (type) {
        case "write":
          console.log(
            `[FILE OP] Writing file: ${match[1]} (${match[2].trim().length
            } chars)`
          );
          response = await fetch(
            `${API_BASE_URL}/containers/${containerId}/files`,
            {
              method: "PUT",
              headers: { "Content-Type": "application/json", ...getAuthHeaders() },
              body: JSON.stringify({
                path: match[1],
                content: match[2].trim(),
              }),
            }
          );
          console.log(
            `[FILE OP] Write file ${match[1]} - Status: ${response.status}`
          );
          break;
        case "rename":
          console.log(`[FILE OP] Renaming file: ${match[1]} → ${match[2]}`);
          response = await fetch(
            `${API_BASE_URL}/containers/${containerId}/files/rename`,
            {
              method: "PUT",
              headers: { "Content-Type": "application/json", ...getAuthHeaders() },
              body: JSON.stringify({ oldPath: match[1], newPath: match[2] }),
            }
          );
          console.log(
            `[FILE OP] Rename ${match[1]} → ${match[2]} - Status: ${response.status}`
          );
          break;
        case "delete":
          console.log(`[FILE OP] Deleting file: ${match[1]}`);
          response = await fetch(
            `${API_BASE_URL}/containers/${containerId}/files`,
            {
              method: "DELETE",
              headers: { "Content-Type": "application/json", ...getAuthHeaders() },
              body: JSON.stringify({ path: match[1] }),
            }
          );
          console.log(
            `[FILE OP] Delete ${match[1]} - Status: ${response.status}`
          );
          break;
        case "dependency":
          const packageName = match[1] || match[3]?.trim();
          const version = match[2];
          console.log(
            `[FILE OP] Installing dependency: ${packageName} ${version ? `@${version}` : ""
            }`
          );
          response = await fetch(
            `${API_BASE_URL}/containers/${containerId}/dependencies`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json", ...getAuthHeaders() },
              body: JSON.stringify({ packageName, isDev: false }),
            }
          );
          console.log(
            `[FILE OP] Install ${packageName} - Status: ${response.status}`
          );
          break;
      }

      if (response && !response.ok) {
        const errorText = await response.text();
        throw new Error(`HTTP ${response.status}: ${errorText}`);
      }

      console.log(`[FILE OP] ${type} operation completed successfully`);

      // Notify the preview iframe to refresh after file operations
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("guru-file-op", {
            detail: { type, containerId, messageId },
          })
        );
      }

      if (messageId && containerId) {
        markMessageExecuted(containerId, messageId);
      }
    } catch (error) {
      console.error(`[FILE OP] ${type} operation failed:`, error);
    }
  };

  const allMatches: Array<{
    type: string;
    match: RegExpExecArray;
    start: number;
    end: number;
  }> = [];

  Object.entries(patterns).forEach(([type, pattern]) => {
    let match;
    pattern.lastIndex = 0;
    while ((match = pattern.exec(content)) !== null) {
      allMatches.push({
        type,
        match,
        start: match.index,
        end: match.index + match[0].length,
      });
    }
  });

  allMatches.sort((a, b) => a.start - b.start);

  // Track rendered ranges to skip overlapping matches (e.g. guru-code containing guru-write)
  const renderedRanges: Array<{ start: number; end: number }> = [];

  allMatches.forEach((matchData, index) => {
    const { type, match, start, end } = matchData;

    // Skip matches that overlap with already-rendered ranges
    const overlaps = renderedRanges.some(r => start < r.end && end > r.start);
    if (overlaps) { return; }
    renderedRanges.push({ start, end });

    if (start > currentIndex) {
      let beforeContent = content.slice(currentIndex, start);
      // Clean up any stray closing tags
      beforeContent = beforeContent.replace(/<\/guru-code>/g, "");
      beforeContent = beforeContent.replace(/<guru-code>/g, "");
      beforeContent = beforeContent.replace(/<\/guru-write>/g, "");
      if (beforeContent.trim()) {
        components.push(
          <div key={`before-${index}`} className={PROSE_CLASSES}>
            {renderMarkdownBlock(beforeContent, `before-${index}`)}
          </div>
        );
      }
    }

    if (
      ["write", "rename", "delete", "dependency"].includes(type) &&
      executeOperations
    ) {
      executeFileOperation(type, match);
    }

    // Now render the component (removed code skip condition)
    components.push(renderSpecialComponent(type, match, index));
    currentIndex = end;
  });

  if (currentIndex < content.length) {
    let remainingContent = content.slice(currentIndex);

    // Clean up closing tags
    remainingContent = remainingContent.replace(/<\/guru-code>/g, "");
    remainingContent = remainingContent.replace(/<guru-code>/g, "");
    remainingContent = remainingContent.replace(/<\/guru-write>/g, "");

    // Detect partial/streaming guru-write tag (incomplete - still being streamed)
    const partialWriteMatch = remainingContent.match(/<guru-write\s+(?:path|file_path)="([^"]+)">([\s\S]*)?$/);
    if (partialWriteMatch) {
      const filename = partialWriteMatch[1];
      const partialCode = (partialWriteMatch[2] || "").trim();
      components.push(
        <CollapsibleCodeBlock
          key="partial-write"
          code={partialCode || " "}
          filename={filename}
          type="write"
          isStreaming={true}
        />
      );
      // Remove the partial tag from remaining content
      remainingContent = remainingContent.replace(/<guru-write\s+(?:path|file_path)="[^"]+">[\s\S]*$/, "");
    }

    // Detect partial/streaming guru-code tag
    const partialCodeMatch = remainingContent.match(/<guru-code>([\s\S]*)?$/);
    if (partialCodeMatch) {
      const partialCode = (partialCodeMatch[1] || "").trim();
      components.push(
        <CollapsibleCodeBlock
          key="partial-code"
          code={partialCode || " "}
          type="code"
          isStreaming={true}
        />
      );
      remainingContent = remainingContent.replace(/<guru-code>[\s\S]*$/, "");
    }

    // Detect incomplete opening tag being streamed (e.g. "<guru-wri" or "<guru-write ")
    const partialOpenTag = remainingContent.match(/<guru-\w*(?:\s[^>]*)?$/);
    if (partialOpenTag) {
      remainingContent = remainingContent.replace(/<guru-\w*(?:\s[^>]*)?$/, "");
    }

    if (remainingContent.trim()) {
      components.push(
        <div key="remaining" className={PROSE_CLASSES}>
          {renderMarkdownBlock(remainingContent, "remaining")}
        </div>
      );
    }
  }

  return components.length > 0 ? components : null;
};

const renderSpecialComponent = (
  type: string,
  match: RegExpExecArray,
  index: number
): React.ReactNode => {
  switch (type) {
    case "write":
      return (
        <CollapsibleCodeBlock
          key={`write-${index}`}
          code={match[2].trim()}
          filename={match[1]}
          type="write"
        />
      );

    case "rename":
      return (
        <div
          key={`rename-${index}`}
          className="my-2 flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-50/80 dark:bg-amber-900/10 border border-amber-200/60 dark:border-amber-800/30 text-xs"
        >
          <Edit3 className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400 shrink-0" />
          <span className="text-amber-700 dark:text-amber-300 font-medium">Rename</span>
          <code className="font-mono text-amber-600 dark:text-amber-300 bg-amber-100/80 dark:bg-amber-900/20 px-1.5 py-0.5 rounded truncate">
            {match[1]}
          </code>
          <span className="text-amber-400">→</span>
          <code className="font-mono text-amber-600 dark:text-amber-300 bg-amber-100/80 dark:bg-amber-900/20 px-1.5 py-0.5 rounded truncate">
            {match[2]}
          </code>
        </div>
      );

    case "delete":
      return (
        <div
          key={`delete-${index}`}
          className="my-2 flex items-center gap-2 px-3 py-2 rounded-lg bg-red-50/80 dark:bg-red-900/10 border border-red-200/60 dark:border-red-800/30 text-xs"
        >
          <Trash2 className="w-3.5 h-3.5 text-red-500 dark:text-red-400 shrink-0" />
          <span className="text-red-700 dark:text-red-300 font-medium">Delete</span>
          <code className="font-mono text-red-600 dark:text-red-300 bg-red-100/80 dark:bg-red-900/20 px-1.5 py-0.5 rounded truncate">
            {match[1]}
          </code>
        </div>
      );

    case "dependency":
      const packageName = match[1] || match[3]?.trim();
      return (
        <div
          key={`dependency-${index}`}
          className="my-2 flex items-center gap-2 px-3 py-2 rounded-lg bg-violet-50/80 dark:bg-violet-900/10 border border-violet-200/60 dark:border-violet-800/30 text-xs"
        >
          <Package className="w-3.5 h-3.5 text-violet-500 dark:text-violet-400 shrink-0" />
          <span className="text-violet-700 dark:text-violet-300 font-medium">Install</span>
          <code className="font-mono text-violet-600 dark:text-violet-300 bg-violet-100/80 dark:bg-violet-900/20 px-1.5 py-0.5 rounded">
            {packageName}
          </code>
        </div>
      );

    case "code":
      return (
        <CollapsibleCodeBlock
          key={`code-${index}`}
          code={match[1].trim()}
          type="code"
        />
      );

    case "thinking":
      return (
        <ThinkingBlock key={`thinking-${index}`} content={match[1].trim()} />
      );

    case "error":
      return (
        <div
          key={`error-${index}`}
          className="my-2 rounded-lg bg-red-50/80 dark:bg-red-900/10 border border-red-200/60 dark:border-red-800/30 p-3"
        >
          <div className="flex items-center gap-2 mb-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-red-500 dark:text-red-400" />
            <span className="text-xs font-semibold text-red-700 dark:text-red-300">Error</span>
          </div>
          <div className="text-xs text-red-600 dark:text-red-300/90">{match[1].trim()}</div>
        </div>
      );

    case "success":
      return (
        <div
          key={`success-${index}`}
          className="my-2 rounded-lg bg-emerald-50/80 dark:bg-emerald-900/10 border border-emerald-200/60 dark:border-emerald-800/30 p-3"
        >
          <div className="flex items-center gap-2 mb-1.5">
            <CheckCircle className="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400" />
            <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">Success</span>
          </div>
          <div className="text-xs text-emerald-600 dark:text-emerald-300/90">{match[1].trim()}</div>
        </div>
      );

    case "consoleLogs":
      return (
        <div
          key={`console-${index}`}
          className="my-2 rounded-lg overflow-hidden border border-neutral-200/80 dark:border-gray-700/50"
        >
          <div className="flex items-center gap-2 bg-neutral-100/80 dark:bg-gray-800/40 px-3 py-1.5 border-b border-neutral-200/60 dark:border-gray-700/40">
            <Terminal className="w-3.5 h-3.5 text-[var(--muted-foreground)]" />
            <span className="text-[10px] font-medium text-[var(--muted-foreground)] uppercase tracking-wider">Console</span>
          </div>
          <div className="p-3 bg-neutral-50/50 dark:bg-gray-950/40">
            <pre className="text-xs text-emerald-600 dark:text-emerald-400 font-mono leading-5 overflow-x-auto">
              <code>{match[1].trim()}</code>
            </pre>
          </div>
        </div>
      );

    // Internal context tags — hide from user (these are system prompts leaked into response)
    case "examples":
    case "responseFormat":
    case "userMessage":
    case "aiMessage":
    case "guidelines":
    case "usefulContext":
    case "instructionsReminder":
      return <React.Fragment key={`hidden-${index}`} />;

    case "currentRoute":
      return (
        <div
          key={`route-${index}`}
          className="my-2 flex items-center gap-2 px-3 py-2 rounded-lg bg-orange-50/80 dark:bg-orange-900/10 border border-orange-200/60 dark:border-orange-800/30 text-xs"
        >
          <Navigation className="w-3.5 h-3.5 text-orange-500 dark:text-orange-400 shrink-0" />
          <span className="text-orange-700 dark:text-orange-300 font-medium">Route</span>
          <code className="font-mono text-orange-600 dark:text-orange-300 bg-orange-100/80 dark:bg-orange-900/20 px-1.5 py-0.5 rounded">
            {match[1].trim()}
          </code>
        </div>
      );

    case "lastDiff":
      return (
        <div
          key={`diff-${index}`}
          className="my-2 rounded-lg overflow-hidden border border-neutral-200/80 dark:border-gray-700/50"
        >
          <div className="flex items-center gap-2 bg-neutral-100/80 dark:bg-gray-800/40 px-3 py-1.5 border-b border-neutral-200/60 dark:border-gray-700/40">
            <GitBranch className="w-3.5 h-3.5 text-[var(--muted-foreground)]" />
            <span className="text-[10px] font-medium text-[var(--muted-foreground)] uppercase tracking-wider">Changes</span>
          </div>
          <div className="p-3 bg-neutral-50/50 dark:bg-gray-950/40">
            <pre className="text-xs font-mono leading-5 overflow-x-auto text-[var(--foreground)]">
              <code>{match[1].trim()}</code>
            </pre>
          </div>
        </div>
      );

    default:
      return (
        <div
          key={`default-${index}`}
          className="my-3 bg-gray-500/10 border border-gray-500/30 rounded-lg p-3"
        >
          <div className="text-sm text-gray-300">
            {match[1]?.trim() || match[0]}
          </div>
        </div>
      );
  }
};

// ═══════════════════════════════════════════════════════════════════════════
// Inline Markdown Renderer
// ═══════════════════════════════════════════════════════════════════════════

const PROSE_CLASSES =
  "prose prose-sm dark:prose-invert max-w-none [&_h2]:text-[var(--foreground)] [&_h3]:text-[var(--foreground)] [&_h4]:text-[var(--foreground)] [&_strong]:text-[var(--foreground)] [&_code]:bg-[var(--glass-bg-strong)] [&_code]:text-[var(--foreground)] [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:rounded [&_code]:border [&_code]:border-[var(--glass-border)]";

/** Render inline formatting (bold, inline code) */
const renderInlineFormatting = (text: string, keyPrefix: string): React.ReactNode[] => {
  // Process bold and inline code
  const parts: React.ReactNode[] = [];
  // Pattern: **bold** or `code`
  const regex = /(\*\*([^*]+)\*\*)|(`([^`]+)`)/g;
  let lastIndex = 0;
  let match;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    if (match[1]) {
      // Bold
      parts.push(
        <strong key={`${keyPrefix}-b-${match.index}`}>{match[2]}</strong>
      );
    } else if (match[3]) {
      // Inline code
      parts.push(
        <code
          key={`${keyPrefix}-c-${match.index}`}
          className="bg-[var(--glass-bg-strong)] text-[var(--foreground)] px-1.5 py-0.5 rounded border border-[var(--glass-border)] text-xs font-mono"
        >
          {match[4]}
        </code>
      );
    }
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts.length > 0 ? parts : [text];
};

/** Render a block of markdown text into React nodes */
const renderMarkdownBlock = (text: string, keyPrefix: string): React.ReactNode[] => {
  const lines = text.split("\n");
  const nodes: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Empty line
    if (!trimmed) {
      i++;
      continue;
    }

    // Headings
    if (trimmed.startsWith("### ")) {
      nodes.push(
        <h4 key={`${keyPrefix}-${i}`} className="text-base font-semibold mt-3 mb-1 text-[var(--foreground)]">
          {renderInlineFormatting(trimmed.substring(4), `${keyPrefix}-${i}`)}
        </h4>
      );
      i++;
      continue;
    }
    if (trimmed.startsWith("## ")) {
      nodes.push(
        <h3 key={`${keyPrefix}-${i}`} className="text-lg font-semibold mt-4 mb-2 text-[var(--foreground)]">
          {renderInlineFormatting(trimmed.substring(3), `${keyPrefix}-${i}`)}
        </h3>
      );
      i++;
      continue;
    }
    if (trimmed.startsWith("# ")) {
      nodes.push(
        <h2 key={`${keyPrefix}-${i}`} className="text-xl font-semibold mt-4 mb-2 text-[var(--foreground)]">
          {renderInlineFormatting(trimmed.substring(2), `${keyPrefix}-${i}`)}
        </h2>
      );
      i++;
      continue;
    }

    // Fenced code blocks
    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // skip closing ```
      nodes.push(
        <CollapsibleCodeBlock
          key={`${keyPrefix}-code-${i}`}
          code={codeLines.join("\n")}
          filename={lang || undefined}
          type="code"
        />
      );
      continue;
    }

    // Unordered list items
    if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
      const listItems: React.ReactNode[] = [];
      while (i < lines.length && (lines[i].trim().startsWith("- ") || lines[i].trim().startsWith("* "))) {
        const itemText = lines[i].trim().substring(2);
        listItems.push(
          <li key={`${keyPrefix}-li-${i}`} className="ml-4 list-disc">
            {renderInlineFormatting(itemText, `${keyPrefix}-li-${i}`)}
          </li>
        );
        i++;
      }
      nodes.push(<ul key={`${keyPrefix}-ul-${i}`} className="my-2">{listItems}</ul>);
      continue;
    }

    // Ordered list items
    if (/^\d+\.\s/.test(trimmed)) {
      const listItems: React.ReactNode[] = [];
      while (i < lines.length && /^\d+\.\s/.test(lines[i].trim())) {
        const itemText = lines[i].trim().replace(/^\d+\.\s*/, "");
        listItems.push(
          <li key={`${keyPrefix}-oli-${i}`} className="ml-4 list-decimal">
            {renderInlineFormatting(itemText, `${keyPrefix}-oli-${i}`)}
          </li>
        );
        i++;
      }
      nodes.push(<ol key={`${keyPrefix}-ol-${i}`} className="my-2">{listItems}</ol>);
      continue;
    }

    // Regular paragraph
    nodes.push(
      <p key={`${keyPrefix}-p-${i}`} className="mb-2">
        {renderInlineFormatting(trimmed, `${keyPrefix}-p-${i}`)}
      </p>
    );
    i++;
  }

  return nodes;
};

// ═══════════════════════════════════════════════════════════════════════════
// Collapsible Prose
// ═══════════════════════════════════════════════════════════════════════════

const COLLAPSE_LINE_THRESHOLD = 8;

const CollapsibleProse = ({ content, keyPrefix }: { content: string; keyPrefix: string }) => {
  const lineCount = content.split("\n").filter((l) => l.trim()).length;
  const shouldCollapse = lineCount > COLLAPSE_LINE_THRESHOLD;
  const [isExpanded, setIsExpanded] = useState(!shouldCollapse);

  const rendered = renderMarkdownBlock(content, keyPrefix);

  return (
    <div className={PROSE_CLASSES}>
      <div
        className={`transition-all duration-300 overflow-hidden ${!isExpanded && shouldCollapse ? "max-h-[12em]" : ""
          }`}
      >
        {rendered}
      </div>
      {shouldCollapse && (
        <button
          onClick={() => setIsExpanded(!isExpanded)}
          className="mt-1 text-xs font-medium text-[var(--guru-glow)] hover:text-[var(--guru-light)] transition-colors flex items-center gap-1"
        >
          {isExpanded ? (
            <>
              <ChevronDown className="w-3 h-3" />
              Collapse
            </>
          ) : (
            <>
              <ChevronRight className="w-3 h-3" />
              Show more
            </>
          )}
        </button>
      )}
    </div>
  );
};

// ═══════════════════════════════════════════════════════════════════════════
// Chunk Splitting
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Split a message into 2-5 logical display chunks.
 * Special tags get their own chunks; prose is split at paragraph/heading boundaries.
 */
const splitIntoChunks = (content: string): string[] => {
  // If content has special tags, the existing parseSpecialTags handles rendering.
  // We only chunk plain prose content.
  const paragraphs = content.split(/\n{2,}/).filter((p) => p.trim());

  if (paragraphs.length <= 2) return paragraphs.length === 0 ? [content] : paragraphs;
  if (paragraphs.length <= 5) return paragraphs;

  // Merge paragraphs into ~5 chunks
  const chunkCount = Math.min(5, paragraphs.length);
  const perChunk = Math.ceil(paragraphs.length / chunkCount);
  const chunks: string[] = [];

  for (let i = 0; i < paragraphs.length; i += perChunk) {
    chunks.push(paragraphs.slice(i, i + perChunk).join("\n\n"));
  }

  return chunks;
};

// ═══════════════════════════════════════════════════════════════════════════
// StreamingContent — lightweight renderer for active streams
// Splits content into completed guru-tags (rendered as blocks) and trailing
// text (rendered as simple pre-formatted text). No markdown parsing during
// streaming to avoid flicker.
// ═══════════════════════════════════════════════════════════════════════════

const GURU_TAG_COMPLETE = /<guru-write\s+(?:path|file_path)="([^"]+)">([\s\S]*?)<\/guru-write>|<guru-code>([\s\S]*?)<\/guru-code>|<guru-rename\s+from="([^"]+)"\s+to="([^"]+)"\s*\/>|<guru-delete\s+(?:path|file_path)="([^"]+)"\s*\/>|<guru-add-dependency(?:\s+name="([^"]+)"(?:\s+version="([^"]+)")?)?>(.*?)<\/guru-add-dependency>|<guru-thinking>([\s\S]*?)<\/guru-thinking>|<guru-error>([\s\S]*?)<\/guru-error>|<guru-success>([\s\S]*?)<\/guru-success>|<console-logs>([\s\S]*?)<\/console-logs>/g;

// Tags that should be hidden (system context leaked into response)
const HIDDEN_TAG = /<(?:response_format|user_message|ai_message|examples|guidelines|useful-context|current-route|instructions-reminder|last-diff|guru-plan)>[\s\S]*?<\/(?:response_format|user_message|ai_message|examples|guidelines|useful-context|current-route|instructions-reminder|last-diff|guru-plan)>/g;

const PHASE_TAG = /<guru-phase-complete[^/]*\/>|<guru-phase-start[^/]*\/>|<phase[^/]*\/>/g;

const StreamingContent = ({ content }: { content: string }) => {
  const endRef = useRef<HTMLDivElement>(null);

  // Strip hidden system tags and phase tags first, then unwrap guru-code
  // wrappers that only contain operation tags (makes inner tags visible during streaming)
  const cleaned = content.replace(HIDDEN_TAG, "").replace(PHASE_TAG, "");
  const processed = unwrapGuruCodeWrappers(cleaned);

  // Split into segments: completed guru-tags vs prose
  const segments: React.ReactNode[] = [];
  let lastIndex = 0;
  let segKey = 0;

  // Find all complete guru tags
  GURU_TAG_COMPLETE.lastIndex = 0;
  let m;
  while ((m = GURU_TAG_COMPLETE.exec(processed)) !== null) {
    // Prose before this tag
    if (m.index > lastIndex) {
      const prose = processed.slice(lastIndex, m.index).trim();
      if (prose) {
        segments.push(
          <StreamingProse key={`p-${segKey++}`} text={prose} />
        );
      }
    }

    // Render the completed tag
    if (m[1] !== undefined) {
      // guru-write
      segments.push(
        <CollapsibleCodeBlock key={`w-${segKey++}`} code={m[2].trim()} filename={m[1]} type="write" />
      );
    } else if (m[3] !== undefined) {
      // guru-code — skip if it only wraps guru-write/guru-rename/guru-delete tags (they render separately)
      const codeContent = m[3].trim();
      const stripped = codeContent
        .replace(/<guru-write\s+[^>]*>[\s\S]*?<\/guru-write>/g, "")
        .replace(/<guru-rename[^/]*\/>/g, "")
        .replace(/<guru-delete[^/]*\/>/g, "")
        .replace(/<guru-add-dependency[^/]*\/>/g, "")
        .replace(/<guru-exec[^/]*\/>/g, "")
        .replace(/<guru-phase-complete[^/]*\/>/g, "")
        .replace(/<guru-phase-start[^/]*\/>/g, "")
        .replace(/<guru-plan>[\s\S]*?<\/guru-plan>/g, "")
        .trim();
      if (stripped.length > 0) {
        segments.push(
          <CollapsibleCodeBlock key={`c-${segKey++}`} code={codeContent} type="code" />
        );
      }
    } else if (m[4] !== undefined) {
      // guru-rename
      segments.push(
        <div key={`r-${segKey++}`} className="my-2 flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-50/80 dark:bg-amber-900/10 border border-amber-200/60 dark:border-amber-800/30 text-xs">
          <Edit3 className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400 shrink-0" />
          <span className="text-amber-700 dark:text-amber-300 font-medium">Rename</span>
          <code className="font-mono text-amber-600 dark:text-amber-300 bg-amber-100/80 dark:bg-amber-900/20 px-1.5 py-0.5 rounded truncate">{m[4]}</code>
          <span className="text-amber-400">→</span>
          <code className="font-mono text-amber-600 dark:text-amber-300 bg-amber-100/80 dark:bg-amber-900/20 px-1.5 py-0.5 rounded truncate">{m[5]}</code>
        </div>
      );
    } else if (m[6] !== undefined) {
      // guru-delete
      segments.push(
        <div key={`d-${segKey++}`} className="my-2 flex items-center gap-2 px-3 py-2 rounded-lg bg-red-50/80 dark:bg-red-900/10 border border-red-200/60 dark:border-red-800/30 text-xs">
          <Trash2 className="w-3.5 h-3.5 text-red-500 dark:text-red-400 shrink-0" />
          <span className="text-red-700 dark:text-red-300 font-medium">Delete</span>
          <code className="font-mono text-red-600 dark:text-red-300 bg-red-100/80 dark:bg-red-900/20 px-1.5 py-0.5 rounded truncate">{m[6]}</code>
        </div>
      );
    } else if (m[7] !== undefined || m[9] !== undefined) {
      // guru-add-dependency
      const pkgName = m[7] || m[9]?.trim();
      segments.push(
        <div key={`dep-${segKey++}`} className="my-2 flex items-center gap-2 px-3 py-2 rounded-lg bg-violet-50/80 dark:bg-violet-900/10 border border-violet-200/60 dark:border-violet-800/30 text-xs">
          <Package className="w-3.5 h-3.5 text-violet-500 dark:text-violet-400 shrink-0" />
          <span className="text-violet-700 dark:text-violet-300 font-medium">Install</span>
          <code className="font-mono text-violet-600 dark:text-violet-300 bg-violet-100/80 dark:bg-violet-900/20 px-1.5 py-0.5 rounded">{pkgName}</code>
        </div>
      );
    } else if (m[10] !== undefined) {
      // guru-thinking
      segments.push(
        <ThinkingBlock key={`t-${segKey++}`} content={m[10].trim()} />
      );
    } else if (m[11] !== undefined) {
      // guru-error
      segments.push(
        <div key={`e-${segKey++}`} className="my-2 rounded-lg bg-red-50/80 dark:bg-red-900/10 border border-red-200/60 dark:border-red-800/30 p-3">
          <div className="flex items-center gap-2 mb-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-red-500 dark:text-red-400" />
            <span className="text-xs font-semibold text-red-700 dark:text-red-300">Error</span>
          </div>
          <div className="text-xs text-red-600 dark:text-red-300/90">{m[11].trim()}</div>
        </div>
      );
    } else if (m[12] !== undefined) {
      // guru-success
      segments.push(
        <div key={`s-${segKey++}`} className="my-2 rounded-lg bg-emerald-50/80 dark:bg-emerald-900/10 border border-emerald-200/60 dark:border-emerald-800/30 p-3">
          <div className="flex items-center gap-2 mb-1.5">
            <CheckCircle className="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400" />
            <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">Success</span>
          </div>
          <div className="text-xs text-emerald-600 dark:text-emerald-300/90">{m[12].trim()}</div>
        </div>
      );
    } else if (m[13] !== undefined) {
      // console-logs
      segments.push(
        <div key={`cl-${segKey++}`} className="my-2 rounded-lg overflow-hidden border border-neutral-200/80 dark:border-gray-700/50">
          <div className="flex items-center gap-2 bg-neutral-100/80 dark:bg-gray-800/40 px-3 py-1.5 border-b border-neutral-200/60 dark:border-gray-700/40">
            <Terminal className="w-3.5 h-3.5 text-[var(--muted-foreground)]" />
            <span className="text-[10px] font-medium text-[var(--muted-foreground)] uppercase tracking-wider">Console</span>
          </div>
          <div className="p-3 bg-neutral-50/50 dark:bg-gray-950/40">
            <pre className="text-xs text-emerald-600 dark:text-emerald-400 font-mono leading-5 overflow-x-auto">
              <code>{m[13].trim()}</code>
            </pre>
          </div>
        </div>
      );
    }

    lastIndex = m.index + m[0].length;
  }

  // Trailing content (still being streamed)
  if (lastIndex < processed.length) {
    let tail = processed.slice(lastIndex);

    // Detect partial guru-write being streamed
    const partialWrite = tail.match(/<guru-write\s+(?:path|file_path)="([^"]+)">([\s\S]*)?$/);
    if (partialWrite) {
      // Prose before the partial tag
      const beforeTag = tail.slice(0, tail.indexOf("<guru-write"));
      if (beforeTag.trim()) {
        segments.push(<StreamingProse key={`pt-${segKey++}`} text={beforeTag.trim()} />);
      }
      segments.push(
        <CollapsibleCodeBlock
          key={`pw-${segKey++}`}
          code={partialWrite[2]?.trim() || " "}
          filename={partialWrite[1]}
          type="write"
          isStreaming={true}
        />
      );
    } else {
      // Detect partial guru-code being streamed
      const partialCode = tail.match(/<guru-code>([\s\S]*)?$/);
      if (partialCode) {
        const beforeTag = tail.slice(0, tail.indexOf("<guru-code"));
        if (beforeTag.trim()) {
          segments.push(<StreamingProse key={`pt-${segKey++}`} text={beforeTag.trim()} />);
        }
        segments.push(
          <CollapsibleCodeBlock
            key={`pc-${segKey++}`}
            code={partialCode[1]?.trim() || " "}
            type="code"
            isStreaming={true}
          />
        );
      } else {
        // Strip any partial opening tags like "<guru-wri" or "<guru-add-dep"
        tail = tail.replace(/<guru-\w*(?:\s[^>]*)?$/, "");
        // Strip any partial hidden tags
        tail = tail.replace(/<(?:response_format|user_message|ai_message|examples|guidelines|useful-context|current-route|instructions-reminder|last-diff)\b[\s\S]*$/, "");
        if (tail.trim()) {
          segments.push(<StreamingProse key={`tail-${segKey++}`} text={tail.trim()} />);
        }
      }
    }
  }

  return (
    <div className="space-y-1">
      {segments}
      <div ref={endRef} />
    </div>
  );
};

/** Simple prose renderer for streaming — no markdown parsing, just clean text display.
 *  Detects code-like lines and renders them in a code block instead of prose.
 *  Filters out very short meaningless fragments (e.g. single "{" or "}") that appear
 *  during early streaming. */
const StreamingProse = ({ text }: { text: string }) => {
  // Clean up stray guru tags (both opening and closing)
  let clean = text
    .replace(/<\/guru-\w+>/g, "")
    .replace(/<guru-code>/g, "")
    .replace(/<guru-thinking>[\s\S]*?(<\/guru-thinking>|$)/g, "")
    .replace(/<\/console-logs>/g, "")
    .replace(/<guru-plan>[\s\S]*?<\/guru-plan>/g, "")
    .replace(/<guru-phase-complete[^/]*\/>/g, "")
    .replace(/<guru-phase-start[^/]*\/>/g, "")
    .replace(/<phase[^/]*\/>/g, "")
    .trim();

  if (!clean) return null;

  // Filter out very short fragments that are just noise during streaming
  // (e.g. "{", "}", single brackets, partial JSON, etc.)
  if (clean.length <= 3 && /^[\s{}\[\](),:;`'"<>\/\\]+$/.test(clean)) {
    return null;
  }

  // Detect if this looks like code (multiple lines starting with code patterns)
  const lines = clean.split("\n");
  const codePatterns = /^\s*(import |export |const |let |var |func |function |if |else |for |return |package |type |struct |switch |case |\/\/|\/\*|\*\/|{|}|\)|\(|<[A-Z]|<\/[A-Za-z]|module\.|require\(|from ['"]|err :?=|log\.|fmt\.|defer |go |nil)/;
  const codeLineCount = lines.filter(l => codePatterns.test(l.trim())).length;
  const isLikelyCode = lines.length > 1 && codeLineCount / lines.length > 0.4;

  if (isLikelyCode) {
    return (
      <div className="my-2 rounded-lg overflow-hidden border border-neutral-200/80 dark:border-gray-700/50 bg-neutral-50/50 dark:bg-gray-950/40">
        <pre className="p-3 text-xs leading-5 overflow-x-auto">
          <code className="text-[var(--foreground)] whitespace-pre font-mono">{clean}</code>
        </pre>
      </div>
    );
  }

  return (
    <div className="text-sm leading-relaxed text-[var(--foreground)] whitespace-pre-wrap break-words">
      {clean}
    </div>
  );
};

// ═══════════════════════════════════════════════════════════════════════════
// ChatMessage Component
// ═══════════════════════════════════════════════════════════════════════════

export const ChatMessage: React.FC<ChatMessageProps> = ({
  message,
  formatMessageContent,
  containerId,
  isStreaming = false,
}) => {
  const [hasExecutedOperations, setHasExecutedOperations] = useState(false);
  const streamRef = useRef<HTMLDivElement | null>(null);

  const formatTimestamp = (timestamp: string) => {
    const date = new Date(timestamp);
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  };

  const formatFileSize = (bytes: number) => {
    if (bytes === 0) return "0 B";
    const k = 1024;
    const sizes = ["B", "KB", "MB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
  };

  const hasSpecialTags =
    /<guru-|<response_format|<user_message|<ai_message|<examples|<guidelines|<console-logs|<useful-context|<current-route|<instructions-reminder|<last-diff/.test(
      message.content
    );

  // Split content into animated chunks (memoized)
  const chunks = useMemo(
    () => (!isStreaming && !hasSpecialTags ? splitIntoChunks(message.content) : []),
    [isStreaming, hasSpecialTags, message.content]
  );

  // No internal scroll during streaming — parent container handles scrolling

  // NOTE: File operations (write, rename, delete, dependency) are executed by the
  // backend in ExecuteGuruCommands() after streaming completes. The frontend should
  // NOT re-execute them. We only dispatch a refresh event so the preview iframe reloads.
  useEffect(() => {
    if (
      !isStreaming &&
      !hasExecutedOperations &&
      hasSpecialTags &&
      containerId
    ) {
      setHasExecutedOperations(true);
      // Notify preview to refresh (backend already wrote the files)
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("guru-file-op", {
            detail: { type: "batch-complete", containerId, messageId: message.id },
          })
        );
      }
    }
  }, [
    isStreaming,
    hasExecutedOperations,
    hasSpecialTags,
    containerId,
    message.content,
    message.id,
  ]);

  // ── Render formatted content (shared between streaming & completed) ──
  const renderFormattedContent = () => {
    // ── STREAMING: lightweight renderer to avoid flicker ──
    if (isStreaming) {
      return <StreamingContent content={message.content} />;
    }

    // ── COMPLETED: full parse with special tags ──
    if (hasSpecialTags) {
      return (
        <div className="space-y-1">
          {parseSpecialTags(message.content, containerId, message.id, false) || (
            <div className={PROSE_CLASSES}>
              {renderMarkdownBlock(message.content, "fallback")}
            </div>
          )}
        </div>
      );
    }

    // Plain prose → split into chunks
    if (chunks.length > 0) {
      return (
        <motion.div
          className="space-y-1"
          variants={chunkContainer}
          initial={false}
          animate="animate"
        >
          {chunks.map((chunk, idx) => (
            <motion.div key={idx}>
              <CollapsibleProse content={chunk} keyPrefix={`chunk-${idx}`} />
            </motion.div>
          ))}
        </motion.div>
      );
    }

    return (
      <div className={PROSE_CLASSES}>
        {renderMarkdownBlock(message.content, "completed")}
      </div>
    );
  };

  return (
    <motion.div
      className={`flex flex-col ${message.role === "user" ? "items-end" : "items-start"}`}
      variants={message.role === "user" ? messageUser : messageAI}
      initial={false}
      animate="animate"
    >
      {/* ── User message ── */}
      {message.role === "user" && (
        <>
          <div className="flex items-center gap-1.5 mb-1.5 mr-1">
            <span className="text-[10px] font-medium text-[var(--muted-foreground)]">You</span>
            <span className="text-[10px] text-[var(--muted-foreground)]">
              {formatTimestamp(message.timestamp)}
            </span>
          </div>

          <div className="text-sm leading-relaxed relative overflow-hidden rounded-2xl rounded-tr-sm px-4 py-2.5 bg-[var(--guru-accent)] text-white ml-12 max-w-[85%] shadow-sm">
            {message.attachments && message.attachments.length > 0 && (
              <div className="mb-3 flex flex-wrap gap-2">
                {message.attachments.map((attachment, index) => (
                  <div
                    key={index}
                    className="flex items-center gap-2 rounded-lg px-3 py-2 bg-white/15 border border-white/20"
                  >
                    {attachment.type === "image" ? (
                      <>
                        <Image className="w-4 h-4 text-white/80" />
                        <img
                          src={`data:${attachment.mimeType};base64,${attachment.data}`}
                          alt={attachment.name}
                          className="max-w-32 max-h-20 rounded object-cover"
                        />
                      </>
                    ) : (
                      <FileText className="w-4 h-4 text-white/80" />
                    )}
                    <div className="flex flex-col">
                      <span className="text-xs font-medium truncate max-w-24 text-white">
                        {attachment.name}
                      </span>
                      <span className="text-xs text-white/60">
                        {formatFileSize(attachment.size)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="relative z-10">{message.content}</div>
          </div>
        </>
      )}

      {/* ── Assistant message ── */}
      {message.role === "assistant" && (
        <>
          <div className="flex items-center gap-2 mb-1.5 w-full">
            <img className="size-6 rounded" src="/logo-no-text-light.png" alt="Guru" />
            <span className="text-xs font-medium text-[var(--foreground)]">Guru</span>
            <span className="text-[10px] text-[var(--muted-foreground)] ml-auto">
              {formatTimestamp(message.timestamp)}
            </span>
          </div>

          <div className="text-sm leading-relaxed relative overflow-hidden w-full rounded-xl bg-neutral-50/80 dark:bg-gray-800/30 border border-neutral-200/60 dark:border-gray-700/30 px-3.5 py-3">
            {message.attachments && message.attachments.length > 0 && (
              <div className="mb-3 flex flex-wrap gap-2">
                {message.attachments.map((attachment, index) => (
                  <div
                    key={index}
                    className="flex items-center gap-2 rounded-lg px-3 py-2 bg-neutral-100/60 dark:bg-gray-800/40 border border-neutral-200/60 dark:border-gray-700/40"
                  >
                    {attachment.type === "image" ? (
                      <>
                        <Image className="w-4 h-4 text-emerald-500" />
                        <img
                          src={`data:${attachment.mimeType};base64,${attachment.data}`}
                          alt={attachment.name}
                          className="max-w-32 max-h-20 rounded object-cover"
                        />
                      </>
                    ) : (
                      <FileText className="w-4 h-4 text-[var(--guru-glow)]" />
                    )}
                    <div className="flex flex-col">
                      <span className="text-xs font-medium truncate max-w-24">
                        {attachment.name}
                      </span>
                      <span className="text-xs text-[var(--muted-foreground)]">
                        {formatFileSize(attachment.size)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div ref={streamRef} className="">
              {renderFormattedContent()}
            </div>
            {isStreaming && (
              <div className="flex items-center gap-2 mt-2 pt-2 border-t border-neutral-200/40 dark:border-gray-700/30">
                <span className="relative flex h-1.5 w-1.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[var(--guru-glow)] opacity-75" />
                  <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-[var(--guru-glow)]" />
                </span>
                <span className="text-[10px] text-[var(--muted-foreground)]">Generating...</span>
              </div>
            )}
          </div>
        </>
      )}
    </motion.div>
  );
};
