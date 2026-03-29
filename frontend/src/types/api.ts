export interface Container {
  id: string;
  name: string;
  status: string;
  image: string;
  created: string;
  assignedPort: number | null;
  url: string | null;
  ports: Array<{ private: number; public: number; type: string }>;
  labels: Record<string, string>;
}

export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  attachments?: Attachment[];
}

export interface Attachment {
  type: "image" | "document";
  data: string;
  name: string;
  mimeType: string;
  size: number;
}

export interface FileOperationResult {
  type: string;
  path: string;
  status: "success" | "failed" | "rolled_back";
  error?: string;
}

export interface StreamEvent {
  type: "user" | "assistant" | "done" | "file_operations" | "error";
  data: unknown;
}
