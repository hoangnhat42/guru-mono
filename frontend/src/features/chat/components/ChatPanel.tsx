"use client";

import { useEffect, useRef, useCallback, useState } from "react";
import { useChatStore } from "../store";
import { usePreviewStore } from "@/features/preview/store";
import { useEditorStore } from "@/features/editor/store";
import { useStreamingChat } from "../hooks/useStreamingChat";
import { getChatHistory } from "@/lib/api/client";
import { MessageRenderer } from "./MessageRenderer";
import { Send } from "lucide-react";

interface ChatPanelProps {
  containerId: string;
}

export function ChatPanel({ containerId }: ChatPanelProps) {
  const [inputValue, setInputValue] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { messages, isGenerating, setMessages } = useChatStore();
  const { send } = useStreamingChat(containerId);

  // Clear state and load history when project changes
  useEffect(() => {
    // Clear old project state immediately
    useChatStore.getState().clearMessages();
    usePreviewStore.getState().setContainerUrl(null);
    usePreviewStore.getState().setLoading(true);
    useEditorStore.setState({ openTabs: [], activeTabPath: null });

    async function loadHistory() {
      try {
        const res = await getChatHistory(containerId);
        if (res.messages?.length > 0) {
          setMessages(
            res.messages.map((m) => ({
              ...m,
              isStreaming: false,
            }))
          );
        }
      } catch {
        // No history yet
      }
    }
    loadHistory();
  }, [containerId, setMessages]);

  // Watch for "Ask Guru Fix" messages from preview panel
  const pendingFixMessage = useChatStore((s) => s.pendingFixMessage);
  useEffect(() => {
    if (pendingFixMessage && !isGenerating) {
      send(pendingFixMessage);
      useChatStore.getState().setPendingFixMessage(null);
    }
  }, [pendingFixMessage, isGenerating, send]);

  // Auto-scroll to bottom
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleSend = useCallback(() => {
    const text = inputValue.trim();
    if (!text || isGenerating) return;
    send(text);
    setInputValue("");
  }, [inputValue, isGenerating, send]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        handleSend();
      }
    },
    [handleSend]
  );

  // Auto-resize textarea
  useEffect(() => {
    const textarea = textareaRef.current;
    if (textarea) {
      textarea.style.height = "auto";
      textarea.style.height = Math.min(textarea.scrollHeight, 120) + "px";
    }
  }, [inputValue]);

  return (
    <div className="flex flex-col h-full bg-zinc-950">
      {/* Header */}
      <div className="shrink-0 px-4 py-3 border-b border-zinc-800">
        <h2 className="text-sm font-medium text-zinc-300">Chat</h2>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 min-h-0">
        {messages.length === 0 && (
          <div className="text-center text-zinc-500 text-sm mt-8">
            <p>Describe what you want to build.</p>
            <p className="mt-1 text-zinc-600">AI will help you plan and create it.</p>
          </div>
        )}

        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
          >
            <div
              className={`max-w-[90%] rounded-xl px-3 py-2 ${
                msg.role === "user"
                  ? "bg-blue-600 text-white text-sm"
                  : "bg-zinc-800/50 text-zinc-200"
              }`}
            >
              <MessageRenderer content={msg.content} role={msg.role} />
              {msg.isStreaming && (
                <span className="inline-block w-1.5 h-4 bg-blue-400 animate-pulse ml-0.5" />
              )}
            </div>
          </div>
        ))}
        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      <div className="shrink-0 px-4 py-3 border-t border-zinc-800">
        <div className="flex items-end gap-2">
          <textarea
            ref={textareaRef}
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Describe your app..."
            rows={1}
            disabled={isGenerating}
            className="flex-1 bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-500 resize-none focus:outline-none focus:border-blue-500 disabled:opacity-50"
          />
          <button
            onClick={handleSend}
            disabled={!inputValue.trim() || isGenerating}
            className="shrink-0 p-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-30 disabled:hover:bg-blue-600 rounded-lg transition-colors"
          >
            {isGenerating ? (
              <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            ) : (
              <Send size={16} className="text-white" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
