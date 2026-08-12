import { ChatInput } from "./ChatInput";
import { ChatMessage } from "./ChatMessage";

import type { Message } from "../../../lib/backend/api";

type ChatSidebarProps = {
  messages: Message[];
  inputValue: string;
  setInputValue: (value: string) => void;
  onSendMessage: () => void;
  messagesEndRef: React.RefObject<HTMLDivElement>;
  textareaRef: React.RefObject<HTMLTextAreaElement>;
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  formatMessageContent: (content: string) => React.ReactNode[];
};

export const ChatSidebar = ({
  messages,
  inputValue,
  setInputValue,
  onSendMessage,
  messagesEndRef,
  textareaRef,
  onKeyDown,
  formatMessageContent,
}: ChatSidebarProps) => {
  return (
    <div className="w-80 glass-strong border-r border-[var(--glass-border)] flex flex-col relative">
      {/* Ambient glow effect */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        <div className="absolute -top-20 -left-20 w-40 h-40 rounded-full bg-[var(--guru-accent)]/10 blur-[60px]" />
        <div className="absolute -bottom-10 -right-10 w-32 h-32 rounded-full bg-[var(--guru-glow)]/10 blur-[40px]" />
      </div>
      
      <div className="flex-1 custom-scrollbar overflow-y-auto p-4 relative z-10">
        <div className="space-y-4">
          {messages.map((message) => (
            <ChatMessage
              key={message.id}
              message={message}
              formatMessageContent={formatMessageContent}
            />
          ))}
          <div ref={messagesEndRef} />
        </div>
      </div>

      <div className="relative z-10">
        <ChatInput
          inputValue={inputValue}
          setInputValue={setInputValue}
          onSendMessage={onSendMessage}
          textareaRef={textareaRef}
          onKeyDown={onKeyDown}
        />
      </div>
    </div>
  );
};
