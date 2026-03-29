"use client";

import { useState } from "react";
import { FileText, ChevronDown, ChevronRight, Check, Copy, Code2, Package, Trash2, Edit3 } from "lucide-react";

interface MessageRendererProps {
  content: string;
  role: "user" | "assistant";
}

// Parse AI response into structured blocks
interface ContentBlock {
  type: "text" | "file-write" | "file-delete" | "file-rename" | "dependency" | "code" | "thinking";
  content: string;
  filePath?: string;
  newPath?: string;
  language?: string;
}

function parseContent(raw: string): ContentBlock[] {
  const blocks: ContentBlock[] = [];
  let remaining = raw;

  // Regex patterns for dec-* tags and markdown code blocks
  const patterns = [
    { regex: /<dec-write\s+(?:path|file_path)="([^"]+)">([\s\S]*?)<\/dec-write>/g, type: "file-write" as const },
    { regex: /<dec-delete\s+(?:path|file_path)="([^"]+)"\s*\/>/g, type: "file-delete" as const },
    { regex: /<dec-rename\s+from="([^"]+)"\s+to="([^"]+)"\s*\/>/g, type: "file-rename" as const },
    { regex: /<dec-add-dependency[^>]*>(.*?)<\/dec-add-dependency>/g, type: "dependency" as const },
    { regex: /<dec-thinking>([\s\S]*?)<\/dec-thinking>/g, type: "thinking" as const },
    { regex: /<dec-code>([\s\S]*?)<\/dec-code>/g, type: "code" as const },
  ];

  // Find all matches with positions
  interface Match { start: number; end: number; block: ContentBlock }
  const allMatches: Match[] = [];

  for (const { regex, type } of patterns) {
    regex.lastIndex = 0;
    let match;
    while ((match = regex.exec(raw)) !== null) {
      const block: ContentBlock = { type, content: "" };
      if (type === "file-write") {
        block.filePath = match[1];
        block.content = match[2];
      } else if (type === "file-delete") {
        block.filePath = match[1];
      } else if (type === "file-rename") {
        block.filePath = match[1];
        block.newPath = match[2];
      } else if (type === "dependency") {
        block.content = match[1] || match[0].replace(/<[^>]+>/g, "").trim();
      } else {
        block.content = match[1];
      }
      allMatches.push({ start: match.index, end: match.index + match[0].length, block });
    }
  }

  // Also find markdown code blocks
  const codeBlockRegex = /```(\w*)\n([\s\S]*?)```/g;
  let cbMatch;
  while ((cbMatch = codeBlockRegex.exec(raw)) !== null) {
    // Only if not inside a dec-* tag
    const isInsideTag = allMatches.some(m => cbMatch!.index >= m.start && cbMatch!.index < m.end);
    if (!isInsideTag) {
      allMatches.push({
        start: cbMatch.index,
        end: cbMatch.index + cbMatch[0].length,
        block: { type: "code", content: cbMatch[2], language: cbMatch[1] || "text" },
      });
    }
  }

  // Sort by position
  allMatches.sort((a, b) => a.start - b.start);

  // Build blocks with text between matches
  let cursor = 0;
  for (const m of allMatches) {
    if (m.start > cursor) {
      const text = raw.slice(cursor, m.start).trim();
      if (text) blocks.push({ type: "text", content: text });
    }
    blocks.push(m.block);
    cursor = m.end;
  }
  if (cursor < raw.length) {
    const text = raw.slice(cursor).trim();
    if (text) blocks.push({ type: "text", content: text });
  }

  return blocks.length > 0 ? blocks : [{ type: "text", content: raw }];
}

// Simple markdown-to-elements (bold, italic, inline code, lists)
function renderMarkdown(text: string) {
  const lines = text.split("\n");
  const elements: React.ReactNode[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Headers
    if (line.startsWith("### ")) {
      elements.push(<h4 key={i} className="font-semibold text-white mt-3 mb-1 text-sm">{line.slice(4)}</h4>);
    } else if (line.startsWith("## ")) {
      elements.push(<h3 key={i} className="font-semibold text-white mt-3 mb-1">{line.slice(3)}</h3>);
    } else if (line.startsWith("# ")) {
      elements.push(<h2 key={i} className="font-bold text-white mt-3 mb-1">{line.slice(2)}</h2>);
    }
    // List items
    else if (line.match(/^[-*]\s/)) {
      elements.push(
        <div key={i} className="flex gap-2 ml-2">
          <span className="text-zinc-500 mt-0.5">•</span>
          <span>{renderInline(line.slice(2))}</span>
        </div>
      );
    } else if (line.match(/^\d+\.\s/)) {
      const num = line.match(/^(\d+)\./)?.[1];
      elements.push(
        <div key={i} className="flex gap-2 ml-2">
          <span className="text-zinc-500 min-w-[1.2em]">{num}.</span>
          <span>{renderInline(line.replace(/^\d+\.\s/, ""))}</span>
        </div>
      );
    }
    // Empty line = paragraph break
    else if (!line.trim()) {
      elements.push(<div key={i} className="h-2" />);
    }
    // Regular text
    else {
      elements.push(<p key={i} className="leading-relaxed">{renderInline(line)}</p>);
    }
  }

  return elements;
}

function renderInline(text: string): React.ReactNode {
  // Bold, italic, inline code
  const parts: React.ReactNode[] = [];
  const regex = /(\*\*(.+?)\*\*|`([^`]+)`|\*(.+?)\*)/g;
  let lastIndex = 0;
  let match;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    if (match[2]) parts.push(<strong key={match.index} className="font-semibold text-white">{match[2]}</strong>);
    else if (match[3]) parts.push(<code key={match.index} className="px-1.5 py-0.5 bg-zinc-800 rounded text-[0.8em] text-blue-300 font-mono">{match[3]}</code>);
    else if (match[4]) parts.push(<em key={match.index} className="italic">{match[4]}</em>);
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) parts.push(text.slice(lastIndex));
  return parts.length > 0 ? parts : text;
}

// Collapsible file block (like v0)
function FileBlock({ filePath, content, type }: { filePath: string; content: string; type: string }) {
  const [isOpen, setIsOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const fileName = filePath.split("/").pop() || filePath;
  const lineCount = content.split("\n").length;

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const icon = type === "file-delete" ? <Trash2 size={14} /> :
               type === "file-rename" ? <Edit3 size={14} /> :
               <FileText size={14} />;

  const label = type === "file-write" ? "Created" :
                type === "file-delete" ? "Deleted" :
                type === "file-rename" ? "Renamed" : "";

  return (
    <div className="my-2 border border-zinc-800 rounded-lg overflow-hidden bg-zinc-900/50">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="w-full flex items-center gap-2 px-3 py-2 text-xs hover:bg-zinc-800/50 transition-colors"
      >
        {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        <span className="text-blue-400">{icon}</span>
        <span className="font-mono text-zinc-300 flex-1 text-left truncate">{filePath}</span>
        <span className="text-zinc-600">{label}</span>
        {content && <span className="text-zinc-600">{lineCount} lines</span>}
        {content && (
          <button onClick={handleCopy} className="p-1 hover:bg-zinc-700 rounded" title="Copy">
            {copied ? <Check size={12} className="text-green-400" /> : <Copy size={12} className="text-zinc-500" />}
          </button>
        )}
      </button>
      {isOpen && content && (
        <div className="border-t border-zinc-800 max-h-64 overflow-auto">
          <pre className="p-3 text-xs font-mono text-zinc-300 leading-relaxed whitespace-pre-wrap">
            {content.trim()}
          </pre>
        </div>
      )}
    </div>
  );
}

function DependencyBlock({ name }: { name: string }) {
  return (
    <div className="my-1 flex items-center gap-2 px-3 py-1.5 bg-purple-500/10 border border-purple-500/20 rounded-lg text-xs">
      <Package size={12} className="text-purple-400" />
      <span className="text-purple-300 font-mono">{name}</span>
      <span className="text-zinc-500">installed</span>
    </div>
  );
}

function CodeBlock({ content, language }: { content: string; language?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="my-2 border border-zinc-800 rounded-lg overflow-hidden bg-zinc-900/50">
      <div className="flex items-center justify-between px-3 py-1.5 bg-zinc-800/50 text-xs text-zinc-500">
        <div className="flex items-center gap-1.5">
          <Code2 size={12} />
          <span>{language || "code"}</span>
        </div>
        <button
          onClick={() => { navigator.clipboard.writeText(content); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
          className="p-1 hover:bg-zinc-700 rounded"
        >
          {copied ? <Check size={12} className="text-green-400" /> : <Copy size={12} />}
        </button>
      </div>
      <pre className="p-3 text-xs font-mono text-zinc-300 leading-relaxed overflow-auto max-h-48 whitespace-pre-wrap">
        {content.trim()}
      </pre>
    </div>
  );
}

export function MessageRenderer({ content, role }: MessageRendererProps) {
  if (role === "user") {
    return <div className="whitespace-pre-wrap break-words">{content}</div>;
  }

  const blocks = parseContent(content);

  return (
    <div className="space-y-1 text-sm text-zinc-300">
      {blocks.map((block, i) => {
        switch (block.type) {
          case "text":
            return <div key={i}>{renderMarkdown(block.content)}</div>;
          case "file-write":
          case "file-delete":
          case "file-rename":
            return <FileBlock key={i} filePath={block.filePath!} content={block.content} type={block.type} />;
          case "dependency":
            return <DependencyBlock key={i} name={block.content} />;
          case "code":
            return <CodeBlock key={i} content={block.content} language={block.language} />;
          case "thinking":
            return null; // Hide thinking blocks
          default:
            return <p key={i}>{block.content}</p>;
        }
      })}
    </div>
  );
}
