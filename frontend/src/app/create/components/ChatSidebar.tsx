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
    <div className="w-80 bg-white dark:bg-gray-900 border-r border-neutral-200 dark:border-gray-800 flex flex-col">
      <div className="flex-1 custom-scrollbar overflow-y-auto p-4">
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

      <ChatInput
        inputValue={inputValue}
        setInputValue={setInputValue}
        onSendMessage={onSendMessage}
        textareaRef={textareaRef}
        onKeyDown={onKeyDown}
      />
    </div>
  );
};
