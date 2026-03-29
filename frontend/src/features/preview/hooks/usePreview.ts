"use client";

import { useEffect, useCallback } from "react";
import { usePreviewStore } from "../store";
import { getContainers } from "@/lib/api/client";

export function usePreview(containerId: string) {
  const { setContainerUrl, addError, setLoading } = usePreviewStore();

  // Poll for container URL
  useEffect(() => {
    let interval: ReturnType<typeof setInterval>;

    async function checkContainer() {
      try {
        const containers = await getContainers();
        const container = containers.find(
          (c) => c.id === containerId || c.name?.includes(containerId)
        );
        if (container?.url) {
          setContainerUrl(container.url);
        }
      } catch {
        // Will retry
      }
    }

    checkContainer();
    interval = setInterval(checkContainer, 5000);

    return () => clearInterval(interval);
  }, [containerId, setContainerUrl]);

  // Listen for iframe postMessage errors
  useEffect(() => {
    function handleMessage(event: MessageEvent) {
      if (event.data?.type === "preview-error") {
        addError({
          message: event.data.message,
          filename: event.data.filename,
          lineno: event.data.lineno,
        });
      }
    }

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [addError]);

  const refresh = useCallback(() => {
    const iframe = document.querySelector("iframe") as HTMLIFrameElement;
    if (iframe) {
      iframe.src = iframe.src;
    }
  }, []);

  return { refresh };
}
