export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  isStreaming: boolean;
  fileOperations?: FileOperationResult[];
}

export interface FileOperationResult {
  type: string;
  path: string;
  status: "success" | "failed" | "rolled_back";
  error?: string;
}
