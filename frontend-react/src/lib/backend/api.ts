import { tokenStorage } from '../auth/token';

export const API_BASE_URL = import.meta.env.VITE_BACKEND_API_URL || "/api/backend";

export function getAuthHeaders(): Record<string, string> {
  const token = tokenStorage.getAccessToken();
  return token ? { 'Authorization': `Bearer ${token}` } : {};
}

export interface Container {
  id: string;
  name: string;
  status: string;
  image: string;
  created: string;
  assignedPort: number | null;
  url: string | null;
  ports: Array<{
    private: number;
    public: number;
    type: string;
  }>;
  labels: Record<string, string>;
  description?: string;
  category?: string;
  projectId?: string;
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

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

export interface CreateContainerResponse {
  containerId: string;
  projectId?: string;
  container: {
    id: string;
    containerId: string;
    status: string;
    port: number;
    url: string;
    createdAt: string;
    type: string;
  };
}

export interface CreateProjectOptions {
  name: string;
  description?: string;
  category: string;
  stream?: boolean;
}

export interface StartContainerResponse {
  containerId: string;
  port: number;
  url: string;
  status: string;
  message: string;
}

export interface StopContainerResponse {
  containerId: string;
  status: string;
  message: string;
}

export interface DeleteContainerResponse {
  containerId: string;
  message: string;
}

export interface ChatResponse {
  success: boolean;
  userMessage: Message;
  assistantMessage: Message;
}

export interface ChatHistoryResponse {
  success: boolean;
  messages: Message[];
  sessionId: string;
}

async function fetchApi<T>(
  endpoint: string,
  options?: RequestInit
): Promise<T> {
  const token = tokenStorage.getAccessToken();
  const authHeaders: Record<string, string> = {};
  if (token) {
    authHeaders['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...authHeaders,
      ...options?.headers,
    },
  });

  if (!response.ok) {
    throw new Error(`API request failed: ${response.statusText}`);
  }

  return response.json();
}

// Overload with signal support
async function fetchApiWithSignal<T>(
  endpoint: string,
  signal?: AbortSignal,
  options?: RequestInit
): Promise<T> {
  return fetchApi<T>(endpoint, { ...options, signal });
}

export async function getContainers(signal?: AbortSignal): Promise<Container[]> {
  const response = await fetchApiWithSignal<{
    success: boolean;
    containers: Container[];
  }>("/containers", signal);
  return response.containers;
}

export async function createContainer(
  options?: CreateProjectOptions
): Promise<CreateContainerResponse> {
  const response = await fetchApi<
    { success: boolean } & CreateContainerResponse
  >("/containers/create", {
    method: "POST",
    body: JSON.stringify({
      name: options?.name || "Untitled Project",
      description: options?.description,
      category: options?.category || "general",
      stream: options?.stream || false,
    }),
  });
  return response;
}

export function createProjectStream(
  options: CreateProjectOptions,
  onLog: (log: string) => void,
  onProgress: (progress: number, stage: string) => void,
  onComplete: (data: CreateContainerResponse) => void,
  onError: (error: string) => void
): () => void {
  const abortController = new AbortController();

  const token = tokenStorage.getAccessToken();

  fetch(`${API_BASE_URL}/containers/create`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      ...options,
      stream: true,
    }),
    signal: abortController.signal,
  })
    .then(async (response) => {
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const reader = response.body?.getReader();
      if (!reader) throw new Error("No reader available");

      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (line.startsWith("data: ")) {
            const data = line.slice(6).trim();
            if (!data) continue;

            try {
              const parsed = JSON.parse(data);

              if (parsed.type === "log") {
                onLog(parsed.message);
              } else if (parsed.type === "progress") {
                onProgress(parsed.progress, parsed.stage);
              } else if (parsed.type === "complete") {
                onComplete(parsed);
              } else if (parsed.type === "error") {
                onError(parsed.error);
              }
            } catch (e) {
              console.error("Failed to parse SSE data:", data, e);
            }
          }
        }
      }
    })
    .catch((error) => {
      if (error instanceof Error && error.name === "AbortError") {
        return;
      }
      onError(error.message || "Connection error");
    });

  return () => {
    abortController.abort();
  };
}

export async function startContainer(
  containerId: string
): Promise<StartContainerResponse> {
  const response = await fetchApi<
    { success: boolean } & StartContainerResponse
  >(`/containers/${containerId}/start`, { method: "POST" });
  return response;
}

export async function stopContainer(
  containerId: string
): Promise<StopContainerResponse> {
  const response = await fetchApi<{ success: boolean } & StopContainerResponse>(
    `/containers/${containerId}/stop`,
    { method: "POST" }
  );
  return response;
}

export async function deleteContainer(
  containerId: string
): Promise<DeleteContainerResponse> {
  const response = await fetchApi<
    { success: boolean } & DeleteContainerResponse
  >(`/containers/${containerId}`, { method: "DELETE" });
  return response;
}

export interface UpdateProjectInput {
  name?: string;
  description?: string;
  category?: string;
}

export interface UpdateProjectResponse {
  success: boolean;
  project: {
    id: string;
    name: string;
    description?: string;
    category: string;
    containerId: string;
    createdAt: string;
    updatedAt: string;
  };
}

export async function updateProject(
  containerId: string,
  updates: UpdateProjectInput
): Promise<UpdateProjectResponse> {
  const response = await fetchApi<UpdateProjectResponse>(
    `/containers/${containerId}`,
    {
      method: "PATCH",
      body: JSON.stringify(updates),
    }
  );
  return response;
}

export async function sendChatMessage(
  containerId: string,
  message: string,
  attachments?: any[]
): Promise<ChatResponse> {
  const response = await fetchApi<ChatResponse>(
    `/chat/${containerId}/messages`,
    {
      method: "POST",
      body: JSON.stringify({ message, attachments }),
    }
  );
  return response;
}

export function sendChatMessageStream(
  containerId: string,
  message: string,
  attachments: any[] = [],
  onMessage: (data: any) => void,
  onError?: (error: string) => void,
  onComplete?: () => void,
  mode: "default" | "ui" = "default",
  uiMode?: boolean
): () => void {
  let abortController = new AbortController();

  const token = tokenStorage.getAccessToken();

  fetch(`${API_BASE_URL}/chat/${containerId}/messages`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ message, attachments, stream: true, mode, uiMode: uiMode || false }),
    signal: abortController.signal,
  })
    .then(async (response) => {
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const reader = response.body?.getReader();
      if (!reader) throw new Error("No reader available");

      const decoder = new TextDecoder();
      let buffer = "";

      let receivedDone = false;

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";

          for (const line of lines) {
            // Skip SSE comments (keepalive lines)
            if (line.startsWith(":")) continue;

            if (line.startsWith("data: ")) {
              const data = line.slice(6).trim();
              if (data === "[DONE]") {
                receivedDone = true;
                onComplete?.();
                return;
              }
              if (data) {
                let parsed: any;
                try {
                  parsed = JSON.parse(data);
                } catch (e) {
                  console.error("Failed to parse SSE JSON:", data, e);
                  continue;
                }
                try {
                  onMessage(parsed);
                } catch (e) {
                  console.error("Error in onMessage callback:", e);
                }
              }
            }
          }
        }
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") {
          return;
        }
        throw error;
      }

      // Stream ended without [DONE] — still call onComplete to reset loading state
      if (!receivedDone) {
        console.warn("Stream ended without [DONE] signal");
        onComplete?.();
      }
    })
    .catch((error) => {
      if (error instanceof Error && error.name === "AbortError") {
        return;
      }
      console.error("Stream error:", error);
      onError?.(error.message || "Connection error");
    });

  return () => {
    abortController.abort();
  };
}

export async function getChatHistory(
  containerId: string
): Promise<ChatHistoryResponse> {
  const response = await fetchApi<ChatHistoryResponse>(
    `/chat/${containerId}/messages`
  );
  return response;
}

// --- Phase Pipeline ---

export interface ProjectPhase {
  id: string;
  projectId: string;
  phaseKey: string;
  phaseLabel: string;
  phaseOrder: number;
  status: "locked" | "in_progress" | "completed";
  autoAdvance: boolean;
  summary: string;
  createdAt: string;
  completedAt?: string;
}

export interface ProjectDocument {
  id: string;
  projectId: string;
  name: string;
  mimeType: string;
  size: number;
  createdAt: string;
}

export async function getPhases(containerId: string): Promise<ProjectPhase[]> {
  const response = await fetchApi<{ success: boolean; phases: ProjectPhase[] }>(
    `/containers/${containerId}/phases`
  );
  return response.phases || [];
}

export async function completePhase(
  containerId: string,
  phaseKey: string
): Promise<ProjectPhase[]> {
  const response = await fetchApi<{ success: boolean; phases: ProjectPhase[] }>(
    `/containers/${containerId}/phases/${phaseKey}`,
    { method: "PATCH" }
  );
  return response.phases || [];
}

export async function getDocuments(containerId: string): Promise<ProjectDocument[]> {
  const response = await fetchApi<{ success: boolean; documents: ProjectDocument[] }>(
    `/containers/${containerId}/documents`
  );
  return response.documents || [];
}

export async function uploadDocument(
  containerId: string,
  file: File
): Promise<ProjectDocument> {
  const token = tokenStorage.getAccessToken();
  const formData = new FormData();
  formData.append("file", file);

  const response = await fetch(`${API_BASE_URL}/containers/${containerId}/documents`, {
    method: "POST",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: formData,
  });

  if (!response.ok) throw new Error("Upload failed");
  const data = await response.json();
  return data.document;
}

export async function deleteDocument(
  containerId: string,
  docId: string
): Promise<void> {
  await fetchApi(`/containers/${containerId}/documents/${docId}`, {
    method: "DELETE",
  });
}

// ---------------------------------------------------------------------------
// Project Spec (IR)
// ---------------------------------------------------------------------------

export interface ProjectSpecResponse {
  spec: Record<string, unknown> | null;
  version: number;
  updatedAt?: string;
}

export async function getProjectSpec(containerId: string): Promise<ProjectSpecResponse> {
  const data = await fetchApi<ProjectSpecResponse>(`/containers/${containerId}/spec`);
  return data;
}

export async function updateProjectSpec(
  containerId: string,
  spec: Record<string, unknown>
): Promise<ProjectSpecResponse> {
  const data = await fetchApi<ProjectSpecResponse>(`/containers/${containerId}/spec`, {
    method: "PUT",
    body: JSON.stringify({ spec }),
  });
  return data;
}
