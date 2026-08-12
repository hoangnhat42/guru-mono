
import { useCallback, useEffect, useRef, useState } from "react";
import { Container, getContainers, API_BASE_URL, getAuthHeaders } from "../../../lib/backend/api";
import AISystemArchitecture from "../../create/components/AISystemArchitecture";

interface LivePreviewProps {
  containerId: string;
  isDesktopView?: boolean;
  /** When true, preview is covered by a generation overlay. Refreshes are suppressed. */
  isGenerating?: boolean;
}

/**
 * Build the preview URL.
 * Uses a relative path so the iframe loads through the frontend origin
 * (React rewrite forwards /containers/:path* to the backend).
 */
const buildPreviewUrl = (containerId: string): string => {
  return `/containers/${containerId}/preview/`;
};

export const LivePreview = ({
  containerId,
  isDesktopView = true,
  isGenerating = false,
}: LivePreviewProps) => {
  const [container, setContainer] = useState<Container | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isServerReady, setIsServerReady] = useState(false);
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const readyPollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Generation gating: keep overlay visible during gen + clean-build check
  const [isWaitingForCleanBuild, setIsWaitingForCleanBuild] = useState(false);
  const prevIsGenerating = useRef(isGenerating);

  // When isGenerating transitions true→false, poll /ready then do single reload
  useEffect(() => {
    if (prevIsGenerating.current && !isGenerating) {
      setIsWaitingForCleanBuild(true);
      let cancelled = false;

      const pollCleanBuild = async () => {
        // Wait for Vite to finish processing last file writes
        await new Promise((r) => setTimeout(r, 2000));
        const maxAttempts = 20;
        for (let i = 0; i < maxAttempts && !cancelled; i++) {
          try {
            const res = await fetch(
              `${API_BASE_URL}/containers/${containerId}/ready`,
              { headers: getAuthHeaders() }
            );
            const data = await res.json();
            if (data.ready) {
              if (!cancelled && iframeRef.current) {
                setIframeLoaded(false);
                iframeRef.current.src = buildPreviewUrl(containerId);
              }
              if (!cancelled) setIsWaitingForCleanBuild(false);
              return;
            }
          } catch {
            /* keep trying */
          }
          await new Promise((r) => setTimeout(r, 1500));
        }
        // Timeout — clear overlay, reload anyway
        if (!cancelled) {
          setIsWaitingForCleanBuild(false);
          if (iframeRef.current) {
            iframeRef.current.src = buildPreviewUrl(containerId);
          }
        }
      };

      pollCleanBuild();
      return () => { cancelled = true; };
    }
    prevIsGenerating.current = isGenerating;
  }, [isGenerating, containerId]);

  // Fetch container metadata — freeze during generation to prevent re-renders
  useEffect(() => {
    if (isGenerating || isWaitingForCleanBuild) return;

    const controller = new AbortController();

    const fetchContainer = async () => {
      try {
        setError(null);
        const containers = await getContainers(controller.signal);
        const found = containers.find((c) => c.id === containerId);
        if (!found) {
          setError("Container not found");
          return;
        }
        setContainer(found);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Failed to fetch container");
      } finally {
        setIsLoading(false);
      }
    };

    fetchContainer();
    const interval = setInterval(fetchContainer, 5000);
    return () => {
      controller.abort();
      clearInterval(interval);
    };
  }, [containerId, isGenerating, isWaitingForCleanBuild]);

  // Poll /ready endpoint until the dev server is actually accepting connections
  // Freeze during generation — the clean-build poll handles readiness after gen
  useEffect(() => {
    if (isGenerating || isWaitingForCleanBuild) return;
    if (!container || container.status !== "running" || !container.url) return;
    if (isServerReady) return;

    const controller = new AbortController();

    const poll = async () => {
      try {
        const res = await fetch(
          `${API_BASE_URL}/containers/${containerId}/ready`,
          { signal: controller.signal, headers: getAuthHeaders() }
        );
        const data = await res.json();
        if (data.ready) {
          setIsServerReady(true);
          if (readyPollRef.current) clearInterval(readyPollRef.current);
        }
      } catch {
        // aborted or backend unreachable, keep trying
      }
    };

    poll(); // immediate first check
    readyPollRef.current = setInterval(poll, 1500);
    return () => {
      controller.abort();
      if (readyPollRef.current) clearInterval(readyPollRef.current);
    };
  }, [container, containerId, isServerReady, isGenerating, isWaitingForCleanBuild]);

  // Guard: if the iframe navigates outside the preview prefix (e.g. to "/"),
  // reset it back to the correct preview URL so it doesn't show the parent app.
  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe || !isServerReady) return;

    const expectedPrefix = `/containers/${containerId}/preview`;

    const onLoad = () => {
      try {
        const iframePath = iframe.contentWindow?.location.pathname;
        if (iframePath && !iframePath.startsWith(expectedPrefix)) {
          // Iframe escaped the preview — reset it
          iframe.src = buildPreviewUrl(containerId);
        }
      } catch {
        // cross-origin — can't inspect, that's fine
      }
    };

    iframe.addEventListener("load", onLoad);
    return () => iframe.removeEventListener("load", onLoad);
  }, [containerId, isServerReady]);

  // Refresh iframe when file operations complete.
  // Debounced to avoid multiple reloads when batch operations fire.
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refreshPreview = useCallback(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;

    // Debounce: only reload once even if multiple events fire in quick succession
    if (refreshTimerRef.current) {
      clearTimeout(refreshTimerRef.current);
    }

    refreshTimerRef.current = setTimeout(() => {
      refreshTimerRef.current = null;
      if (!iframeRef.current) return;
      try {
        // Try postMessage first (same-origin HMR nudge)
        iframeRef.current.contentWindow?.postMessage("__guru_refresh__", "*");
      } catch {
        // cross-origin — ignore
      }
      // Force reload to pick up file changes (HMR may not cover all cases)
      iframeRef.current.src = iframeRef.current.src;
    }, 1500);
  }, []);

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      // During generation, suppress all refreshes — overlay covers the iframe
      // Only respond to "generation-complete" which triggers the clean-build poll
      if (isGenerating && detail?.type !== "generation-complete") return;
      if (!isGenerating) refreshPreview();
    };
    window.addEventListener("guru-file-op", handler);
    return () => {
      window.removeEventListener("guru-file-op", handler);
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    };
  }, [refreshPreview, isGenerating]);

  // ─── Render states ───

  if (isLoading) {
    return (
      <div className="w-full h-full flex items-center justify-center relative overflow-hidden">
        <AISystemArchitecture compact />
      </div>
    );
  }

  if (error) {
    return (
      <div className="w-full h-full bg-white/70 dark:bg-gray-800/60 backdrop-blur-sm rounded-lg border border-neutral-200 dark:border-gray-700/40 flex items-center justify-center relative">
        <div className="text-center relative z-10">
          <div className="text-red-400 text-lg font-semibold mb-2">Preview Error</div>
          <div className="text-gray-600 dark:text-white/60">{error}</div>
        </div>
      </div>
    );
  }

  if (!container) {
    return (
      <div className="w-full h-full bg-white/70 dark:bg-gray-800/60 backdrop-blur-sm rounded-lg border border-neutral-200 dark:border-gray-700/40 flex items-center justify-center">
        <div className="text-gray-600 dark:text-white/60 text-lg">Container not found</div>
      </div>
    );
  }

  if (container.status !== "running" || !container.url) {
    return (
      <div className="w-full h-full bg-white/70 dark:bg-gray-800/60 backdrop-blur-sm rounded-lg border border-neutral-200 dark:border-gray-700/40 flex items-center justify-center relative">
        <div className="text-center max-w-md relative z-10">
          <div className="w-16 h-16 bg-neutral-100 dark:bg-gray-700/60 rounded-full mx-auto mb-6 flex items-center justify-center border border-neutral-200 dark:border-gray-600/40 shadow-sm">
            <svg className="w-8 h-8 text-gray-500 dark:text-white/50" fill="currentColor" viewBox="0 0 20 20">
              <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd" />
            </svg>
          </div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-4">Container Not Running</h1>
          <p className="text-gray-600 dark:text-white/60 mb-6">Start the container to see the live preview</p>
          <div className="text-sm text-gray-600 dark:text-white/40 bg-white/60 dark:bg-gray-700/40 px-3 py-2 rounded-lg border border-neutral-200 dark:border-gray-600/40">
            Status: <span className="font-mono">{container.status}</span>
          </div>
        </div>
      </div>
    );
  }

  const previewUrl = buildPreviewUrl(containerId);

  // Show overlay during: server boot, generation, or clean-build check
  const showLoadingOverlay = !isServerReady || !iframeLoaded;
  const showGeneratingOverlay = isGenerating || isWaitingForCleanBuild;
  const showOverlay = showLoadingOverlay || showGeneratingOverlay;
  const overlayText = isWaitingForCleanBuild
    ? "Finalizing build..."
    : isGenerating
    ? "Generating your app..."
    : "Starting preview...";

  // During generation: detach iframe from preview URL to kill Vite HMR connection.
  // This prevents error overlays from flashing while files are being written.
  const iframeSrc = (isGenerating || isWaitingForCleanBuild)
    ? "about:blank"
    : isServerReady
    ? previewUrl
    : "about:blank";

  const iframeElement = (
    <iframe
      ref={iframeRef}
      src={iframeSrc}
      className="w-full h-full border-0 relative z-10"
      title={`Preview of ${container.name || container.id}`}
      sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
      onLoad={() => {
        if (isServerReady && !isGenerating && !isWaitingForCleanBuild) setIframeLoaded(true);
      }}
    />
  );

  const previewContainer = (
    <div className="w-full h-full bg-white rounded-lg border border-zinc-300/20 overflow-hidden shadow-2xl relative">
      {/* Browser chrome */}
      <div className="bg-zinc-100/20 backdrop-blur-sm border-b border-zinc-300/20 px-4 py-3 flex items-center justify-between relative z-20">
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 bg-red-500 rounded-full shadow-sm" />
          <div className="w-3 h-3 bg-yellow-500 rounded-full shadow-sm" />
          <div className="w-3 h-3 bg-green-500 rounded-full shadow-sm" />
        </div>
        <div className="text-sm text-zinc-600 font-mono bg-white/80 backdrop-blur-sm px-3 py-1 rounded border border-zinc-300/30 shadow-sm">
          {container.name || container.id}
        </div>
        <div className="flex items-center gap-2">
          <div className={`w-2 h-2 rounded-full shadow-sm ${isServerReady ? "bg-green-500 animate-pulse" : "bg-yellow-500 animate-pulse"}`} />
          <span className="text-xs text-zinc-600 font-medium">
            {isServerReady ? "Live" : "Starting..."}
          </span>
        </div>
      </div>

      {/* Loading / generating overlay */}
      {showOverlay && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-gradient-to-br from-slate-900 via-blue-950/95 to-slate-900 transition-opacity duration-700">
          <AISystemArchitecture compact />
          <div className="mt-4 text-sm text-blue-300/80 animate-pulse">
            {overlayText}
          </div>
        </div>
      )}

      {/* Iframe — always mounted once server is ready so it loads in background */}
      <div className={`w-full h-[calc(100%-52px)] transition-opacity duration-500 ${showOverlay ? "opacity-0" : "opacity-100"}`}>
        {iframeElement}
      </div>
    </div>
  );

  if (isDesktopView) {
    return previewContainer;
  }

  return (
    <div className="w-full h-full bg-neutral-100/70 dark:bg-zinc-900/20 flex items-center justify-center p-6">
      <div
        className="bg-white dark:bg-gray-800 rounded-[2.5rem] p-3 shadow-2xl border border-neutral-200 dark:border-gray-700/50 relative"
        style={{ width: "320px", height: "680px", maxHeight: "calc(100vh - 140px)" }}
      >
        <div className="absolute inset-0 bg-linear-to-br from-neutral-900/5 dark:from-gray-600/10 via-transparent to-neutral-900/5 dark:to-gray-700/10 rounded-[2.5rem]" />
        <div className="w-full h-full bg-transparent rounded-[1.8rem] overflow-hidden relative z-10">
          <div className="absolute top-0 left-1/2 transform -translate-x-1/2 w-28 h-5 bg-white dark:bg-gray-800 rounded-b-2xl z-10" />

          {showOverlay && (
            <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-gradient-to-br from-slate-900 via-blue-950/95 to-slate-900 rounded-[1.8rem]">
              <AISystemArchitecture compact />
              <div className="mt-4 text-xs text-blue-300/80 animate-pulse">
                {overlayText}
              </div>
            </div>
          )}

          <div className={`w-full h-full transition-opacity duration-500 ${showOverlay ? "opacity-0" : "opacity-100"}`}>
            <iframe
              ref={iframeRef}
              src={iframeSrc}
              className="w-full h-full border-0 rounded-[1.8rem]"
              title={`Mobile Preview of ${container.name || container.id}`}
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
              onLoad={() => {
                if (isServerReady && !isGenerating && !isWaitingForCleanBuild) setIframeLoaded(true);
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
