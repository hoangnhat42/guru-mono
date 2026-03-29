// ============================================================
// DATA FETCHING HOOK — Handles loading, error, and refetch
// ============================================================
// Usage:
//   import { useApi } from "@/hooks/use-api"
//   import type { Todo } from "@/lib/types"
//
//   const { data: todos, loading, error, refetch } = useApi<Todo[]>("/todos")
//
//   if (loading) return <Spinner />
//   if (error) return <p>Error: {error}</p>
//   return <ul>{todos?.map(t => <li key={t.id}>{t.text}</li>)}</ul>
// ============================================================

"use client";

import { useState, useEffect, useCallback } from "react";
import { api } from "@/lib/api";

interface UseApiResult<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  refetch: () => void;
}

export function useApi<T>(path: string | null): UseApiResult<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(!!path);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    setError(null);
    try {
      const result = await api.get<T>(path);
      setData(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load data");
    } finally {
      setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  return { data, loading, error, refetch: fetchData };
}
