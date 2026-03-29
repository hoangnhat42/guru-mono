"use client";

import { useEffect, useRef, useCallback } from "react";
import { useChatStore } from "../store";
import { useStreamingChat } from "../hooks/useStreamingChat";
import { getChatHistory } from "@/lib/api/client";
import { MessageList } from "./MessageList";
import { ChatInput } from "@/app/create/components/ChatInput";
import { useState } from "react";

interface ChatPanelProps {
  containerId: string;
}

export function ChatPanel({ containerId }: ChatPanelProps) {
  const [inputValue, setInputValue] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { messages, isGenerating, setMessages } = useChatStore();
  const { send, cancel } = useStreamingChat(containerId);

  // Load chat history on mount
  useEffect(() => {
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

  const handleSend = useCallback(
    (attachments?: File[]) => {
      const text = inputValue.trim();
      if (!text && !attachments?.length) return;

      // TODO: convert File[] to Attachment[] with base64 encoding
      send(text);
      setInputValue("");
    },
    [inputValue, send]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        handleSend();
      }
    },
    [handleSend]
  );

  const formatMessageContent = useCallback(
    (content: string): React.ReactNode[] => {
      return content
        .split("\n")
        .filter((line) => line.trim())
        .map((line, i) => (
          <p key={i} className="mb-1">
            {line}
          </p>
        ));
    },
    []
  );

  return (
    <div className="flex flex-col h-full bg-surface-primary">
      <div className="p-3 border-b border-border-default">
        <h2 className="text-sm font-medium text-text-primary">Chat</h2>
      </div>

      <MessageList
        containerId={containerId}
        formatMessageContent={formatMessageContent}
      />

      <div className="p-3 border-t border-border-default">
        <ChatInput
          inputValue={inputValue}
          setInputValue={setInputValue}
          onSendMessage={handleSend}
          textareaRef={textareaRef}
          onKeyDown={handleKeyDown}
          disabled={isGenerating}
        />
      </div>
    </div>
  );
}
