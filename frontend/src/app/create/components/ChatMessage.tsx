import {
  AlertTriangle,
  BookOpen,
  Brain,
  CheckCircle,
  ChevronDown,
  ChevronRight,
  Code,
  Edit3,
  File,
  FileText,
  GitBranch,
  Image,
  Info,
  Navigation,
  Package,
  Terminal,
  Trash2,
} from "lucide-react";
import React, { useEffect, useState, useRef, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  messageUser,
  messageAI,
  springTransition,
  chunkContainer,
  chunkItem,
  TypingIndicator,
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

// Collapsible Code Block Component - v0/lovable style
const CollapsibleCodeBlock = ({
  code,
  filename,
  type = "code",
  defaultExpanded = false,
}: {
  code: string;
  filename?: string;
  type?: "write" | "code";
  defaultExpanded?: boolean;
}) => {
  const lineCount = code.split("\n").length;
  const shouldCollapse = lineCount > 1;
  const [isExpanded, setIsExpanded] = useState(
    defaultExpanded || !shouldCollapse
  );

  const getFileExtension = (path: string) => {
    const ext = path.split(".").pop()?.toLowerCase();
    return ext || "txt";
  };

  const getLanguageColor = (ext: string) => {
    const colors: Record<string, string> = {
      tsx: "text-blue-400",
      ts: "text-blue-400",
      jsx: "text-yellow-400",
      js: "text-yellow-400",
      css: "text-pink-400",
      scss: "text-pink-400",
      json: "text-green-400",
      md: "text-gray-400",
      html: "text-orange-400",
    };
    return colors[ext] || "text-gray-400";
  };

  const ext = filename ? getFileExtension(filename) : "txt";

  return (
    <div className="my-3 glass border border-[var(--glass-border)] rounded-lg overflow-hidden">
      {/* Header - Always visible */}
      <button
        onClick={() => shouldCollapse && setIsExpanded(!isExpanded)}
        className={`w-full flex items-center gap-2 px-3 py-2.5 border-b border-[var(--glass-border)] transition-colors ${shouldCollapse
          ? "hover:bg-[var(--glass-bg-strong)] cursor-pointer"
          : "cursor-default"
          } ${type === "write"
            ? "bg-[var(--guru-accent)]/20"
            : "bg-[var(--glass-bg-strong)]"
          }`}
      >
        {shouldCollapse && (
          <span className="text-[var(--muted-foreground)]">
            {isExpanded ? (
              <ChevronDown className="w-4 h-4" />
            ) : (
              <ChevronRight className="w-4 h-4" />
            )}
          </span>
        )}
        <File
          className={`w-4 h-4 ${type === "write" ? "text-[var(--guru-glow)]" : getLanguageColor(ext)
            }`}
        />
        {filename ? (
          <code className="text-xs font-medium text-[var(--foreground)] truncate">
            {filename}
          </code>
        ) : (
          <span className="text-sm font-medium text-[var(--muted-foreground)]">
            Code Block
          </span>
        )}
        <span className="ml-auto flex items-center gap-2">
          <span className="text-xs text-[var(--muted-foreground)] bg-[var(--glass-bg)] px-2 py-0.5 rounded-full">
            {lineCount} lines
          </span>
          {type === "write" && (
            <span className="text-xs text-[var(--guru-glow)] bg-[var(--guru-accent)]/30 px-2 py-0.5 rounded-full">
              {isExpanded ? "Created" : "View Code"}
            </span>
          )}
        </span>
      </button>

      {/* Code content - Collapsible */}
      <div
        className={`transition-all duration-300 ease-in-out overflow-hidden ${isExpanded ? "max-h-[400px] opacity-100" : "max-h-0 opacity-0"
          }`}
      >
        <div className="p-3 overflow-auto max-h-[380px]">
          <pre className="glass-subtle rounded p-3 text-xs overflow-x-auto">
            <code className="text-[var(--foreground)] whitespace-pre">
              {code}
            </code>
          </pre>
        </div>
      </div>
    </div>
  );
};

const parseSpecialTags = (
  content: string,
  containerId?: string,
  messageId?: string,
  executeOperations: boolean = true
) => {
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

  allMatches.forEach((matchData, index) => {
    const { type, match, start, end } = matchData;

    if (start > currentIndex) {
      let beforeContent = content.slice(currentIndex, start);
      // Clean up any stray closing tags
      beforeContent = beforeContent.replace(/<\/guru-code>/g, "");
      beforeContent = beforeContent.replace(/<\/guru-write>/g, "");
      if (beforeContent.trim()) {
        components.push(
          <div
            key={`before-${index}`}
            className="prose prose-sm prose-invert max-w-none"
          >
            {beforeContent
              .split("\n")
              .filter((line) => line.trim())
              .map((line, i) => (
                <p key={i} className="mb-1">
                  {line}
                </p>
              ))}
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
    remainingContent = remainingContent.replace(/<\/guru-write>/g, "");

    // Detect partial/streaming guru-write tag (incomplete - still being streamed)
    const partialWriteMatch = remainingContent.match(/<guru-write\s+(?:path|file_path)="([^"]+)">([\s\S]*)?$/);
    if (partialWriteMatch) {
      const filename = partialWriteMatch[1];
      const partialCode = (partialWriteMatch[2] || "").trim();
      if (partialCode) {
        components.push(
          <CollapsibleCodeBlock
            key="partial-write"
            code={partialCode}
            filename={filename}
            type="write"
          />
        );
      }
      // Remove the partial tag from remaining content
      remainingContent = remainingContent.replace(/<guru-write\s+(?:path|file_path)="[^"]+">[\s\S]*$/, "");
    }

    // Detect partial/streaming guru-code tag
    const partialCodeMatch = remainingContent.match(/<guru-code>([\s\S]*)?$/);
    if (partialCodeMatch) {
      const partialCode = (partialCodeMatch[1] || "").trim();
      if (partialCode) {
        components.push(
          <CollapsibleCodeBlock
            key="partial-code"
            code={partialCode}
            type="code"
          />
        );
      }
      remainingContent = remainingContent.replace(/<guru-code>[\s\S]*$/, "");
    }

    // Also hide any raw code-like content (lines starting with common code patterns)
    remainingContent = remainingContent
      .split("\n")
      .filter((line) => {
        const trimmed = line.trim();
        // Filter out lines that look like code
        if (trimmed.startsWith("import ")) return false;
        if (trimmed.startsWith("export ")) return false;
        if (trimmed.startsWith("const ")) return false;
        if (trimmed.startsWith("function ")) return false;
        if (trimmed.startsWith("<") && !trimmed.startsWith("<guru")) return false;
        if (trimmed.startsWith("}")) return false;
        if (trimmed.startsWith("{")) return false;
        if (trimmed.startsWith("return (")) return false;
        if (trimmed.startsWith("className=")) return false;
        return true;
      })
      .join("\n");

    if (remainingContent.trim()) {
      components.push(
        <div key="remaining" className="prose prose-sm prose-invert max-w-none">
          {remainingContent
            .split("\n")
            .filter((line) => line.trim())
            .map((line, i) => (
              <p key={i} className="mb-1">
                {line}
              </p>
            ))}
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
          className="my-3 bg-yellow-500/10 border border-yellow-500/30 rounded-lg p-3"
        >
          <div className="flex items-center gap-2 mb-2">
            <Edit3 className="w-4 h-4 text-yellow-400" />
            <span className="text-sm font-medium text-yellow-400">
              Rename File
            </span>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <code className="bg-yellow-500/20 text-yellow-300 px-2 py-1 rounded">
              {match[1]}
            </code>
            <span className="text-yellow-400">→</span>
            <code className="bg-yellow-500/20 text-yellow-300 px-2 py-1 rounded">
              {match[2]}
            </code>
          </div>
        </div>
      );

    case "delete":
      return (
        <div
          key={`delete-${index}`}
          className="my-3 bg-red-500/10 border border-red-500/30 rounded-lg p-3"
        >
          <div className="flex items-center gap-2">
            <Trash2 className="w-4 h-4 text-red-400" />
            <span className="text-sm font-medium text-red-400">
              Delete File
            </span>
            <code className="ml-auto text-xs text-red-300 bg-red-500/20 px-2 py-0.5 rounded">
              {match[1]}
            </code>
          </div>
        </div>
      );

    case "dependency":
      const packageName = match[1] || match[3]?.trim();
      return (
        <div
          key={`dependency-${index}`}
          className="my-3 glass border border-[var(--guru-glow)]/30 rounded-lg p-3"
        >
          <div className="flex items-center gap-2">
            <Package className="w-4 h-4 text-[var(--guru-glow)]" />
            <span className="text-sm font-medium text-[var(--guru-glow)]">
              Add Dependency
            </span>
            <code className="text-xs text-[var(--guru-light)] bg-[var(--guru-accent)]/20 px-2 py-0.5 rounded">
              {packageName}
            </code>
          </div>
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
        <div
          key={`thinking-${index}`}
          className="my-3 glass border border-[var(--guru-accent)]/30 rounded-lg p-3"
        >
          <div className="flex items-center gap-2 mb-2">
            <Brain className="w-4 h-4 text-[var(--guru-glow)]" />
            <span className="text-sm font-medium text-[var(--guru-glow)]">
              Thinking Process
            </span>
          </div>
          <div className="text-sm text-[var(--muted-foreground)] italic">
            {match[1].trim()}
          </div>
        </div>
      );

    case "error":
      return (
        <div
          key={`error-${index}`}
          className="my-3 bg-red-500/10 border border-red-500/30 rounded-lg p-3"
        >
          <div className="flex items-center gap-2 mb-2">
            <AlertTriangle className="w-4 h-4 text-red-400" />
            <span className="text-sm font-medium text-red-400">Error</span>
          </div>
          <div className="text-sm text-red-300">{match[1].trim()}</div>
        </div>
      );

    case "success":
      return (
        <div
          key={`success-${index}`}
          className="my-3 bg-green-500/10 border border-green-500/30 rounded-lg p-3"
        >
          <div className="flex items-center gap-2 mb-2">
            <CheckCircle className="w-4 h-4 text-green-400" />
            <span className="text-sm font-medium text-green-400">Success</span>
          </div>
          <div className="text-sm text-green-300">{match[1].trim()}</div>
        </div>
      );

    case "consoleLogs":
      return (
        <div
          key={`console-${index}`}
          className="my-4 glass border border-[var(--glass-border)] rounded-lg overflow-hidden"
        >
          <div className="flex items-center gap-2 bg-[var(--glass-bg-strong)] px-3 py-2 border-b border-[var(--glass-border)]">
            <Terminal className="w-4 h-4 text-[var(--muted-foreground)]" />
            <span className="text-sm font-medium text-[var(--muted-foreground)]">
              Console Output
            </span>
          </div>
          <div className="p-3">
            <pre className="text-xs text-emerald-400 font-mono">
              <code>{match[1].trim()}</code>
            </pre>
          </div>
        </div>
      );

    case "examples":
      return (
        <div
          key={`examples-${index}`}
          className="my-4 bg-cyan-500/10 border border-cyan-500/30 rounded-lg p-3"
        >
          <div className="flex items-center gap-2 mb-2">
            <BookOpen className="w-4 h-4 text-cyan-400" />
            <span className="text-sm font-medium text-cyan-400">Examples</span>
          </div>
          <div className="text-sm text-cyan-300">
            <pre className="bg-cyan-500/10 rounded p-2 text-xs overflow-x-auto">
              <code>{match[1].trim()}</code>
            </pre>
          </div>
        </div>
      );

    case "currentRoute":
      return (
        <div
          key={`route-${index}`}
          className="my-3 bg-orange-500/10 border border-orange-500/30 rounded-lg p-3"
        >
          <div className="flex items-center gap-2">
            <Navigation className="w-4 h-4 text-orange-400" />
            <span className="text-sm font-medium text-orange-400">
              Current Route
            </span>
            <code className="ml-auto text-xs text-orange-300 bg-orange-500/20 px-2 py-0.5 rounded">
              {match[1].trim()}
            </code>
          </div>
        </div>
      );

    case "lastDiff":
      return (
        <div
          key={`diff-${index}`}
          className="my-4 bg-pink-500/10 border border-pink-500/30 rounded-lg overflow-hidden"
        >
          <div className="flex items-center gap-2 bg-pink-500/20 px-3 py-2 border-b border-pink-500/30">
            <GitBranch className="w-4 h-4 text-pink-400" />
            <span className="text-sm font-medium text-pink-400">
              Recent Changes
            </span>
          </div>
          <div className="p-3">
            <pre className="bg-gray-800/60 rounded p-3 text-xs overflow-x-auto">
              <code className="text-gray-300">{match[1].trim()}</code>
            </pre>
          </div>
        </div>
      );

    case "instructionsReminder":
      return (
        <div
          key={`instructions-${index}`}
          className="my-3 bg-teal-500/10 border border-teal-500/30 rounded-lg p-3"
        >
          <div className="flex items-center gap-2 mb-2">
            <Info className="w-4 h-4 text-teal-400" />
            <span className="text-sm font-medium text-teal-400">
              Instructions
            </span>
          </div>
          <div className="text-sm text-teal-300">{match[1].trim()}</div>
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

  useEffect(() => {
    if (
      isStreaming &&
      message.role === "assistant" &&
      streamRef.current
    ) {
      streamRef.current.scrollTop = streamRef.current.scrollHeight;
    }
  }, [message.content, isStreaming, message.role]);

  useEffect(() => {
    if (
      !isStreaming &&
      !hasExecutedOperations &&
      hasSpecialTags &&
      containerId
    ) {
      parseSpecialTags(message.content, containerId, message.id, true);
      setHasExecutedOperations(true);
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
    // Messages with special tags use the existing parseSpecialTags renderer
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
    if (!isStreaming && chunks.length > 0) {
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

    // Streaming plain prose → render markdown progressively
    return (
      <div className={PROSE_CLASSES}>
        {renderMarkdownBlock(message.content, "stream")}
      </div>
    );
  };

  return (
    <motion.div
      className={`flex flex-col ${message.role === "user" ? "items-end" : "items-start"
        }`}
      variants={message.role === "user" ? messageUser : messageAI}
      initial="initial"
      animate="animate"
    >

      {message.role === "assistant" && (
        <div className="flex items-center gap-2 mb-2 w-full">
          <div className="relative">
            <img
              className="size-8 rounded"
              src="/logo-no-text-light.png"
              alt="Guru Avatar"
            />
          </div>
          <span className="text-sm font-medium text-[var(--foreground)]">Guru</span>
          <span className="text-xs text-[var(--muted-foreground)] ml-auto">
            {formatTimestamp(message.timestamp)}
          </span>
        </div>
      )}

      <div
        className={`rounded-xl px-4 py-3 text-sm leading-relaxed backdrop-blur-md border shadow-sm relative overflow-hidden ${message.role === "user"
          ? "glass bg-[var(--guru-accent)]/15 border-[var(--guru-accent)]/30 text-[var(--foreground)] ml-8 max-w-[85%]"
          : "glass border-[var(--glass-border)] text-[var(--foreground)] w-full"
          }`}
      >
        {/* Gradient overlay */}
        {message.role === "assistant" && (
          <div className="absolute inset-0 bg-gradient-to-br from-[var(--guru-mid)]/5 via-transparent to-[var(--guru-accent)]/5 rounded-xl pointer-events-none" />
        )}
        {message.role === "user" && (
          <div className="absolute inset-0 bg-gradient-to-br from-[var(--guru-accent)]/10 via-transparent to-[var(--guru-glow)]/10 rounded-xl pointer-events-none" />
        )}

        <div className="relative z-10">
          {message.attachments && message.attachments.length > 0 && (
            <div className="mb-3 flex flex-wrap gap-2">
              {message.attachments.map((attachment, index) => (
                <div
                  key={index}
                  className="flex items-center gap-2 glass-subtle rounded-lg px-3 py-2 border border-[var(--glass-border)]"
                >
                  {attachment.type === "image" ? (
                    <>
                      <Image className="w-4 h-4 text-emerald-400" />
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

          {message.role === "user" ? (
            <div>{message.content}</div>
          ) : (
            /* ── Assistant content: progressive stream or completed ── */
            <div>
              <div ref={streamRef} className={isStreaming ? "overflow-y-auto max-h-[60vh] pr-1" : ""}>
                {renderFormattedContent()}
              </div>
              {isStreaming && (
                <div className="flex items-center gap-2 mt-3 pt-3 border-t border-[var(--glass-border)]">
                  <TypingIndicator size="sm" particles={false} />
                  <span className="text-xs text-[var(--muted-foreground)] animate-pulse">Generating...</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {message.role === "user" && (
        <span className="text-xs text-[var(--muted-foreground)] mt-1.5 mr-2">
          {formatTimestamp(message.timestamp)}
        </span>
      )}
    </motion.div>
  );
};
