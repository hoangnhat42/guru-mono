// API client for communicating with the backend
// AI: import { api } from "@/lib/api" then use api.get("/notes"), api.post("/notes", data)

function getApiBase(): string {
  if (typeof window === "undefined") return "";
  return window.location.pathname.replace(/\/$/, "");
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const url = `${getApiBase()}/api${path}`;
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json", ...options?.headers },
    ...options,
  });
  if (!res.ok) {
    const error = await res.text().catch(() => res.statusText);
    throw new Error(error);
  }
  return res.json();
}

export const api = {
  get: <T>(path: string) => request<T>(path),

  post: <T>(path: string, data: unknown) =>
    request<T>(path, { method: "POST", body: JSON.stringify(data) }),

  put: <T>(path: string, data: unknown) =>
    request<T>(path, { method: "PUT", body: JSON.stringify(data) }),

  patch: <T>(path: string, data: unknown) =>
    request<T>(path, { method: "PATCH", body: JSON.stringify(data) }),

  delete: <T>(path: string) =>
    request<T>(path, { method: "DELETE" }),
};
