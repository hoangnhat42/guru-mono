const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

export { API_BASE_URL };

async function fetchApi<T>(
  endpoint: string,
  options?: RequestInit
): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    headers: {
      "Content-Type": "application/json",
      ...options?.headers,
    },
    ...options,
  });

  if (!response.ok) {
    const text = await response.text().catch(() => response.statusText);
    throw new Error(`API ${response.status}: ${text}`);
  }

  return response.json();
}

// Container endpoints
export async function getContainers() {
  const res = await fetchApi<{ success: boolean; containers: import("@/types/api").Container[] }>(
    "/containers"
  );
  return res.containers;
}

export async function createContainer() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 120_000); // 2min timeout for Docker build

  try {
    return await fetchApi<{ success: boolean; containerId: string; container: Record<string, unknown> }>(
      "/containers/create",
      { method: "POST", signal: controller.signal }
    );
  } finally {
    clearTimeout(timeout);
  }
}

export async function startContainer(containerId: string) {
  return fetchApi<{ success: boolean; port: number; url: string }>(
    `/containers/${containerId}/start`,
    { method: "POST" }
  );
}

export async function stopContainer(containerId: string) {
  return fetchApi<{ success: boolean }>(
    `/containers/${containerId}/stop`,
    { method: "POST" }
  );
}

export async function deleteContainer(containerId: string) {
  return fetchApi<{ success: boolean }>(
    `/containers/${containerId}`,
    { method: "DELETE" }
  );
}

export async function getChatHistory(containerId: string) {
  return fetchApi<{
    success: boolean;
    messages: import("@/types/api").Message[];
    sessionId: string;
  }>(`/chat/${containerId}/messages`);
}

export async function exportProject(containerId: string): Promise<Blob> {
  const response = await fetch(
    `${API_BASE_URL}/containers/${containerId}/export`
  );
  if (!response.ok) throw new Error("Export failed");
  return response.blob();
}

export async function writeFile(
  containerId: string,
  path: string,
  content: string
) {
  return fetchApi<{ success: boolean }>(
    `/containers/${containerId}/files`,
    {
      method: "PUT",
      body: JSON.stringify({ path, content }),
    }
  );
}

export async function undoLastChange(containerId: string) {
  return fetchApi<{ success: boolean; restored: string[]; failed: string[] }>(
    `/containers/${containerId}/undo`,
    { method: "POST" }
  );
}
