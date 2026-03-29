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

// Project endpoints (file-based)
export async function createProject(input: {
  name: string;
  description?: string;
  projectType: string;
}) {
  return fetchApi<{ data: { id: string; name: string; previewUrl: string; buildStatus: string } }>(
    "/api/v1/projects",
    {
      method: "POST",
      body: JSON.stringify(input),
    }
  );
}

export async function getProjects() {
  const res = await fetchApi<{ data: Array<{ id: string; name: string; projectType: string; phase: string; buildStatus: string; previewUrl: string | null; createdAt: string }> }>(
    "/api/v1/projects"
  );
  return res.data;
}

export async function getProject(id: string) {
  const res = await fetchApi<{ data: { id: string; name: string; phase: string; buildStatus: string; previewUrl: string | null } }>(
    `/api/v1/projects/${id}`
  );
  return res.data;
}

export async function confirmPlan(projectId: string) {
  return fetchApi<{ data: { phase: string } }>(
    `/api/v1/projects/${projectId}/phase/confirm-plan`,
    { method: "POST" }
  );
}

export async function requestBackend(projectId: string) {
  return fetchApi<{ data: { phase: string } }>(
    `/api/v1/projects/${projectId}/phase/request-backend`,
    { method: "POST" }
  );
}

export async function confirmBackend(projectId: string) {
  return fetchApi<{ data: { phase: string } }>(
    `/api/v1/projects/${projectId}/phase/confirm-backend`,
    { method: "POST" }
  );
}

export async function completeProject(projectId: string) {
  return fetchApi<{ data: { phase: string } }>(
    `/api/v1/projects/${projectId}/phase/complete`,
    { method: "POST" }
  );
}

export async function deleteProject(projectId: string) {
  return fetchApi<{ data: { id: string } }>(
    `/api/v1/projects/${projectId}`,
    { method: "DELETE" }
  );
}

export async function getBuildStatus(projectId: string) {
  const res = await fetchApi<{ data: { buildStatus: string; buildError: string | null; previewUrl: string | null; updatedAt: string } }>(
    `/api/v1/projects/${projectId}/build/status`
  );
  return res.data;
}

export async function triggerBuild(projectId: string) {
  return fetchApi<{ data: { message: string } }>(
    `/api/v1/projects/${projectId}/build`,
    { method: "POST" }
  );
}

// Legacy container endpoints (backward compat)
export async function getContainers() {
  const res = await fetchApi<{ success: boolean; containers: import("@/types/api").Container[] }>(
    "/containers"
  );
  return res.containers;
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
