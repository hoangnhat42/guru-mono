// ============================================================
// API CLIENT — Pre-built, handles path resolution automatically
// ============================================================
// Usage:
//   import { api } from "@/lib/api"
//   const todos = await api.get<Todo[]>("/todos")
//   await api.post("/todos", { text: "New todo" })
//   await api.put("/todos/1", { text: "Updated" })
//   await api.delete("/todos/1")
// ============================================================

function getApiBase(): string {
  if (typeof window === "undefined") return "";
  return window.location.pathname.replace(/\/$/, "");
}

class ApiError extends Error {
  constructor(
    message: string,
    public status: number
  ) {
    super(message);
  }
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  // Strip leading /api if AI accidentally includes it — prevents /api/api/... double prefix
  const cleanPath = path.startsWith("/api/") ? path.slice(4) : path;
  const url = `${getApiBase()}/api${cleanPath}`;
  const res = await fetch(url, {
    headers: {
      "Content-Type": "application/json",
      ...options?.headers,
    },
    ...options,
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    const errorMsg = body.error || `Request failed: ${res.status}`;

    // Report API error to parent frame (Guru platform) for error overlay
    if (typeof window !== "undefined" && window.parent !== window) {
      window.parent.postMessage({
        type: "api-error",
        method: options?.method || "GET",
        url,
        status: res.status,
        error: errorMsg,
      }, "*");
    }

    throw new ApiError(errorMsg, res.status);
  }

  // Handle empty responses (204, etc.)
  const text = await res.text();
  return text ? JSON.parse(text) : ({} as T);
}

export const api = {
  get: <T>(path: string) => request<T>(path),

  post: <T>(path: string, data?: unknown) =>
    request<T>(path, {
      method: "POST",
      body: data ? JSON.stringify(data) : undefined,
    }),

  put: <T>(path: string, data?: unknown) =>
    request<T>(path, {
      method: "PUT",
      body: data ? JSON.stringify(data) : undefined,
    }),

  patch: <T>(path: string, data?: unknown) =>
    request<T>(path, {
      method: "PATCH",
      body: data ? JSON.stringify(data) : undefined,
    }),

  delete: <T>(path: string) => request<T>(path, { method: "DELETE" }),
};

export { ApiError };
