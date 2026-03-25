import {
  BarChart3,
  CheckCircle,
  ChevronDown,
  ChevronLeft,
  Code2,
  Database,
  Download,
  ExternalLink,
  Eye,
  Globe,
  Home,
  Layers,
  Loader2,
  LucideIcon,
  Menu,
  Monitor,
  Package,
  Pencil,
  Receipt,
  RefreshCw,
  Server,
  Settings,
  ShoppingCart,
  Smartphone,
  Terminal,
  TrendingUp,
  Upload,
  Users,
  Warehouse,
  Wrench,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "react-hot-toast";
import {
  getChatHistory,
  Message,
  sendChatMessageStream,
  API_BASE_URL,
  getAuthHeaders,
} from "../../../lib/backend/api";
import { ChatInput } from "../../create/components/ChatInput";
import { type ExcelAnalysis } from "@/lib/excel-analyzer";
import { ChatMessage } from "../../create/components/ChatMessage";
import CodeEditor from "../../editor/CodeEditor";
import { LivePreview } from "./LivePreview";
import { EditProjectModal } from "./EditProjectModal";
import { ConsolePanel } from "./ConsolePanel";
import { PhasePanel } from "./PhasePanel";
import {
  getPhases,
  getDocuments,
  ProjectPhase,
  ProjectDocument,
} from "../../../lib/backend/api";
import { ApprovalCard } from "@/components/ApprovalCard";


const categoryIcons: Record<string, LucideIcon> = {
  procurement: Package,
  warehouse: Warehouse,
  invoice: Receipt,
  inventory: BarChart3,
  crm: Users,
  orders: ShoppingCart,
  manufacturing: Settings,
  quality: CheckCircle,
  maintenance: Wrench,
  analytics: TrendingUp,
  general: Layers,
};

// --- Generation Status Tracking ---
type GenerationStatus =
  | "idle"
  | "analyzing"
  | "planning"
  | "generating_db"
  | "generating_backend"
  | "generating_frontend"
  | "building"
  | "fixing_errors"
  | "ready";

const statusConfig: Record<GenerationStatus, { label: string; color: string; icon: string }> = {
  idle: { label: "Idle", color: "text-gray-400", icon: "" },
  analyzing: { label: "Analyzing requirements...", color: "text-blue-400", icon: "analyze" },
  planning: { label: "Planning architecture...", color: "text-indigo-400", icon: "plan" },
  generating_db: { label: "Creating database schema...", color: "text-purple-400", icon: "db" },
  generating_backend: { label: "Generating backend...", color: "text-orange-400", icon: "backend" },
  generating_frontend: { label: "Generating frontend...", color: "text-cyan-400", icon: "frontend" },
  building: { label: "Building & compiling...", color: "text-yellow-400", icon: "build" },
  fixing_errors: { label: "Auto-fixing errors...", color: "text-red-400", icon: "fix" },
  ready: { label: "Ready", color: "text-green-400", icon: "ready" },
};

const statusOrder: GenerationStatus[] = [
  "analyzing", "planning", "generating_db", "generating_backend",
  "generating_frontend", "building", "fixing_errors", "ready"
];

// --- Extracted sub-components (outside parent to avoid re-mount on every keystroke) ---

const WelcomeMessage = () => (
  <div className="flex flex-col items-start mb-4">
    <div className="flex items-center gap-2 mb-2">
      <img
        className="size-6 rounded"
        src="/logo-no-text-light.png"
        alt="Guru Avatar"
      />
      <span className="text-xs font-medium text-[var(--foreground)]">
        Guru
      </span>
    </div>
    <div className="rounded-xl bg-neutral-50/80 dark:bg-gray-800/30 border border-neutral-200/60 dark:border-gray-700/30 px-3.5 py-3 w-full">
      <p className="text-sm leading-relaxed text-[var(--foreground)] mb-2">
        Welcome to GURU! I&apos;m here to help you build,
        modify, and deploy your application.
      </p>
      <p className="text-sm leading-relaxed text-[var(--muted-foreground)] mb-0">
        Just describe what you&apos;d like to build or change, and I&apos;ll help
        you make it happen!
      </p>
    </div>
  </div>
);

const StatusDot = ({ status }: { status: "offline" | "starting" | "running" | "connected" }) => {
  const colors = {
    offline: "bg-gray-400",
    starting: "bg-yellow-400 animate-pulse",
    running: "bg-green-400",
    connected: "bg-green-400",
  };
  return <span className={`inline-block w-2 h-2 rounded-full ${colors[status]}`} />;
};

const GenerationProgressBar = ({
  generationStatus,
  statusMessage,
}: {
  generationStatus: GenerationStatus;
  statusMessage: string;
}) => {
  if (generationStatus === "idle") return null;

  const currentIndex = statusOrder.indexOf(generationStatus);
  const progress = generationStatus === "ready" ? 100 : Math.max(5, ((currentIndex + 1) / statusOrder.length) * 100);
  const config = statusConfig[generationStatus];

  return (
    <div className="px-4 py-2 bg-white/50 dark:bg-gray-900/50 border-b border-neutral-200 dark:border-gray-800/30">
      <div className="flex items-center justify-between mb-1.5">
        <div className="flex items-center gap-2">
          {generationStatus !== "ready" ? (
            <Loader2 className={`w-3.5 h-3.5 animate-spin ${config.color}`} />
          ) : (
            <CheckCircle className="w-3.5 h-3.5 text-green-400" />
          )}
          <span className={`text-xs font-medium ${config.color}`}>
            {statusMessage || config.label}
          </span>
        </div>
        <span className="text-xs text-gray-400">{Math.round(progress)}%</span>
      </div>
      <div className="w-full h-1 bg-gray-200 dark:bg-gray-800 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-500 ease-out ${
            generationStatus === "ready"
              ? "bg-green-400"
              : generationStatus === "fixing_errors"
              ? "bg-red-400"
              : "bg-gradient-to-r from-blue-400 to-cyan-400"
          }`}
          style={{ width: `${progress}%` }}
        />
      </div>
    </div>
  );
};

interface ProjectInfo {
  name: string;
  description?: string;
  category?: string;
}

interface WorkspaceDashboardProps {
  containerId: string;
}

export const WorkspaceDashboard = ({
  containerId,
}: WorkspaceDashboardProps) => {
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputValue, setInputValue] = useState<string>("");
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [projectInfo, setProjectInfo] = useState<ProjectInfo | null>(null);
  const [isDescriptionExpanded, setIsDescriptionExpanded] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<"preview" | "editor">("preview");
  const [isDesktopView, setIsDesktopView] = useState<boolean>(true);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [containerUrl, setContainerUrl] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [hasProcessedPrompt, setHasProcessedPrompt] = useState<boolean>(false);
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);
  const [isGeneratingFiles, setIsGeneratingFiles] = useState<boolean>(false);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [excelAnalyses, setExcelAnalyses] = useState<ExcelAnalysis[]>([]);
  const [sidebarWidth, setSidebarWidth] = useState<number>(380);
  const [isResizing, setIsResizing] = useState<boolean>(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState<boolean>(false);
  const [exportDropdownOpen, setExportDropdownOpen] = useState<boolean>(false);
  // Generation status tracking
  const [generationStatus, setGenerationStatus] = useState<GenerationStatus>("idle");
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [backendStatus, setBackendStatus] = useState<"offline" | "starting" | "running">("offline");
  const [frontendStatus, setFrontendStatus] = useState<"offline" | "starting" | "running">("offline");
  const [dbStatus, setDbStatus] = useState<"offline" | "connected">("offline");
  // Console panel state
  const [consoleLogs, setConsoleLogs] = useState<Array<{type: string; message: string; timestamp: string}>>([]);
  const [consoleOpen, setConsoleOpen] = useState(false);
  // Phase pipeline state
  const [phases, setPhases] = useState<ProjectPhase[]>([]);
  const [documents, setDocuments] = useState<ProjectDocument[]>([]);
  const [phasePanelOpen, setPhasePanelOpen] = useState(true);
  const [specRefreshKey, setSpecRefreshKey] = useState(0);
  // Files changed during the last generation (diff panel)
  const [changedFiles, setChangedFiles] = useState<Array<{ path: string; size: number }>>([]);
  const [diffPanelOpen, setDiffPanelOpen] = useState(false);
  // Workspace mode state
  const [workspaceMode, setWorkspaceMode] = useState<"generation" | "workspace">("generation");
  // Chat mode: "default" (full pipeline) or "ui" (UI-focused, bypasses pipeline)
  const [chatMode, setChatMode] = useState<"default" | "ui">("ui");
  // Approval state
  const [pendingApproval, setPendingApproval] = useState<{
    state: string;
    title: string;
    summary: string;
    details?: string[];
  } | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const streamCancelRef = useRef<(() => void) | null>(null);
  const sidebarRef = useRef<HTMLDivElement>(null);
  const resizeStartXRef = useRef<number>(0);
  const resizeStartWidthRef = useRef<number>(380);
  const isResizingRef = useRef<boolean>(false);
  const exportDropdownRef = useRef<HTMLDivElement>(null);

  const [uiMode, setUiMode] = useState<boolean>(() => {
    try { return localStorage.getItem("guru_ui_mode") === "true"; } catch { return false; }
  });

  useEffect(() => {
    try { localStorage.setItem("guru_ui_mode", String(uiMode)); } catch {}
  }, [uiMode]);
  const transitionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const prevMessageCountRef = useRef(0);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const scrollRafRef = useRef<number | null>(null);
  const userScrolledUpRef = useRef(false);

  const scrollToBottom = (instant?: boolean) => {
    if (scrollContainerRef.current) {
      const el = scrollContainerRef.current;
      if (instant) {
        el.scrollTop = el.scrollHeight;
      } else {
        el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
      }
      userScrolledUpRef.current = false;
    }
  };

  // Detect if user manually scrolled up (stop auto-scroll)
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const handleScroll = () => {
      const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      userScrolledUpRef.current = distFromBottom > 100;
    };
    el.addEventListener("scroll", handleScroll, { passive: true });
    return () => el.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    const messageCount = messages.length;
    const isNewMessage = messageCount !== prevMessageCountRef.current;

    if (isNewMessage) {
      // New message added → always scroll to bottom
      prevMessageCountRef.current = messageCount;
      userScrolledUpRef.current = false;
      scrollToBottom(false);
    } else if (streamingMessageId && !userScrolledUpRef.current) {
      // Streaming content update → throttle with rAF, use instant scroll
      if (scrollRafRef.current) return; // already scheduled
      scrollRafRef.current = requestAnimationFrame(() => {
        scrollRafRef.current = null;
        if (scrollContainerRef.current) {
          scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
        }
      });
    }
  }, [messages, streamingMessageId]);

  // Cleanup rAF on unmount
  useEffect(() => {
    return () => {
      if (scrollRafRef.current) cancelAnimationFrame(scrollRafRef.current);
    };
  }, []);

  // Close export dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (exportDropdownRef.current && !exportDropdownRef.current.contains(e.target as Node)) {
        setExportDropdownOpen(false);
      }
    };
    if (exportDropdownOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [exportDropdownOpen]);

  // Auto-transition from generation to workspace mode after 3s when ready
  useEffect(() => {
    if (generationStatus === "ready" && workspaceMode === "generation") {
      transitionTimerRef.current = setTimeout(() => {
        setWorkspaceMode("workspace");
      }, 3000);
    }
    return () => {
      if (transitionTimerRef.current) clearTimeout(transitionTimerRef.current);
    };
  }, [generationStatus, workspaceMode]);

  useEffect(() => {
    if (!containerId) return;

    const controller = new AbortController();

    const fetchContainerUrl = async () => {
      try {
        const response = await fetch(`${API_BASE_URL}/containers`, {
          signal: controller.signal,
          headers: getAuthHeaders(),
        });
        const data = await response.json();
        if (data.success) {
          const container = data.containers.find(
            (c: any) => c.id === containerId
          );
          if (container) {
            if (container.url) {
              setContainerUrl(`/containers/${containerId}/preview/`);
              setFrontendStatus("running");
            }
            setProjectInfo({
              name: container.name?.replace("/", "") || `Project ${containerId.slice(0, 8)}`,
              description: container.description,
              category: container.category,
            });
            // Check backend status
            if (container.backendPort) {
              setBackendStatus("running");
            }
          }
        }
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        console.error("Error fetching container URL:", error);
      }
    };

    // Check backend status endpoint
    const fetchBackendStatus = async () => {
      try {
        const response = await fetch(
          `${API_BASE_URL}/containers/${containerId}/backend/status`,
          { signal: controller.signal, headers: getAuthHeaders() }
        );
        const data = await response.json();
        if (data.success && data.status) {
          const s = data.status as string;
          if (s === "running") {
            setBackendStatus("running");
            setDbStatus("connected");
          } else if (s === "starting") {
            setBackendStatus("starting");
          } else if (s === "error") {
            setBackendStatus("offline");
            if (data.error) {
              setConsoleLogs(prev => {
                // Only add once per failure — avoid duplicate entries on poll
                const alreadyLogged = prev.some(l => l.message === data.error);
                if (alreadyLogged) return prev;
                return [...prev, {
                  type: "error",
                  message: `[Backend] Startup failed:\n${data.error}`,
                  timestamp: new Date().toISOString(),
                }];
              });
              setConsoleOpen(true);
            }
          } else {
            setBackendStatus("offline");
          }
        }
      } catch {
        // ignore
      }
    };

    fetchContainerUrl();
    fetchBackendStatus();
    const interval = setInterval(() => {
      fetchContainerUrl();
      fetchBackendStatus();
    }, 10000);
    return () => {
      controller.abort();
      clearInterval(interval);
    };
  }, [containerId]);

  useEffect(() => {
    const loadChatHistory = async () => {
      try {
        const response = await getChatHistory(containerId);
        if (response.success) {
          if (response.messages.length === 0 && !hasProcessedPrompt) {
            const urlParams = new URLSearchParams(window.location.search);
            const promptFromUrl = urlParams.get("prompt");

            if (promptFromUrl) {
              setHasProcessedPrompt(true);
              setIsLoading(true);
              setGenerationStatus("analyzing");

              // Optimistically show user message immediately
              const optimisticMsg: Message = {
                id: `optimistic-prompt-${Date.now()}`,
                role: "user",
                content: promptFromUrl,
                timestamp: new Date().toISOString(),
              };
              setMessages([optimisticMsg]);

              // Use streaming for initial prompt to show live generation
              let initialReceivedMessages = false;
              // Stable ID for the streaming assistant message (backend sends chunks without id)
              const initialStreamingAssistantId = `streaming-initial-${Date.now()}`;
              const cancel = sendChatMessageStream(
                containerId,
                promptFromUrl,
                [],
                (data) => {
                  console.log("[Initial Stream] Received event:", data?.type, data);
                  try {
                    if (data.type === "user") {
                      initialReceivedMessages = true;
                      // Merge backend data into optimistic message (keep role, timestamp, id stable)
                      const userData = data.data;
                      if (userData) {
                        setMessages((prev) =>
                          prev.map((msg) =>
                            msg.id === optimisticMsg.id
                              ? { ...msg, ...userData, id: optimisticMsg.id, role: "user" as const }
                              : msg
                          )
                        );
                      }
                    } else if (data.type === "assistant") {
                      initialReceivedMessages = true;
                      setIsLoading(false);
                      const chunk = data.data;
                      if (!chunk) return;

                      const msgId = chunk.id || initialStreamingAssistantId;
                      setStreamingMessageId(msgId);
                      const deltaContent = chunk.content || "";

                      // Check generation status from accumulated content
                      const contentLower = deltaContent.toLowerCase();
                      if (contentLower.includes("backend/main.go") || contentLower.includes("guru-write file_path=\"backend/")) {
                        setGenerationStatus("generating_backend");
                      } else if (contentLower.includes("src/") || contentLower.includes("guru-write file_path=\"src/")) {
                        setGenerationStatus("generating_frontend");
                      }

                      setMessages((prev) => {
                        const newMessages = [...prev];
                        const existingIndex = newMessages.findIndex((msg) => msg.id === msgId);
                        if (existingIndex >= 0) {
                          // Append delta content to existing message
                          newMessages[existingIndex] = {
                            ...newMessages[existingIndex],
                            content: newMessages[existingIndex].content + deltaContent,
                          };
                        } else {
                          // First chunk — create new assistant message
                          newMessages.push({
                            id: msgId,
                            role: "assistant",
                            content: deltaContent,
                            timestamp: new Date().toISOString(),
                          });
                        }
                        return newMessages;
                      });
                    } else if (data.type === "status") {
                      const status = data.data?.status as GenerationStatus;
                      if (status && statusConfig[status]) {
                        setGenerationStatus(status);
                        if (data.data?.message) setStatusMessage(data.data.message);
                      }
                      // Mark file generation active when writing starts
                      const statusStr = data.data?.status as string;
                      if (statusStr === "writing" || statusStr === "fixing") {
                        setIsGeneratingFiles(true);
                      }
                      setConsoleLogs(prev => [...prev, {
                        type: "info",
                        message: data.data?.message || status,
                        timestamp: new Date().toISOString(),
                      }]);
                    } else if (data.type === "exec_output") {
                      const execData = data.data;
                      setConsoleLogs(prev => [...prev, {
                        type: execData.success ? "success" : "error",
                        message: `$ ${execData.command} (${execData.scope})\n${execData.output}`,
                        timestamp: new Date().toISOString(),
                      }]);
                      setConsoleOpen(true);
                    } else if (data.type === "refresh_preview") {
                      // Suppressed during generation — overlay covers preview.
                      // LivePreview handles the final reload on generation complete.
                    } else if (data.type === "spec_saved") {
                      // Spec was persisted — refresh the spec panel
                      setSpecRefreshKey((k) => k + 1);
                    } else if (data.type === "phase_update") {
                      // Refresh phases and spec from server
                      getPhases(containerId).then(setPhases).catch(() => {});
                      setSpecRefreshKey((k) => k + 1);
                    } else if (data.type === "approval_required") {
                      setPendingApproval(data.data);
                    } else if (data.type === "error") {
                      setStreamingMessageId(null);
                      setIsLoading(false);
                      setGenerationStatus("idle");
                    } else if (data.type === "done") {
                      const doneId = data.data?.id;
                      if (doneId) {
                        setMessages((prev) =>
                          prev.map((msg) =>
                            msg.id === initialStreamingAssistantId
                              ? { ...msg, id: doneId }
                              : msg
                          )
                        );
                      }
                      setStreamingMessageId(null);
                      setIsLoading(false);
                      setGenerationStatus("ready");
                      setStatusMessage("");

                      // Backend already executed file operations — trigger preview refresh
                      const hasCommands = data.data?.hasCommands || data.data?.commands > 0;
                      if (hasCommands) {
                        window.dispatchEvent(
                          new CustomEvent("guru-file-op", {
                            detail: { type: "done", containerId },
                          })
                        );
                      }

                      setTimeout(() => setGenerationStatus("idle"), 5000);
                    }
                  } catch (err) {
                    console.error("[Initial Stream] Error handling event:", err, data);
                  }
                },
                (error) => {
                  console.error("[Initial Stream] Streaming error:", error);
                  setIsLoading(false);
                  setStreamingMessageId(null);
                  setGenerationStatus("idle");
                  // Fallback: reload from history
                  getChatHistory(containerId).then((res) => {
                    if (res.success && res.messages.length > 0) {
                      setMessages(res.messages);
                    }
                  }).catch(() => {});
                },
                () => {
                  console.log("[Initial Stream] Complete. receivedMessages:", initialReceivedMessages);
                  setIsLoading(false);
                  setStreamingMessageId(null);
                  // Fallback: only reload if no streaming messages came through
                  if (!initialReceivedMessages) {
                    console.warn("[Initial Stream] No messages received, falling back to history");
                    getChatHistory(containerId).then((res) => {
                      if (res.success && res.messages.length > 0) {
                        setMessages(res.messages);
                      }
                    }).catch(() => {});
                  }
                },
                chatMode,
                uiMode,
              );
              streamCancelRef.current = cancel;

              window.history.replaceState(
                {},
                document.title,
                window.location.pathname
              );
            }
          } else {
            setMessages(response.messages);
            setWorkspaceMode("workspace"); // Already has messages, go to workspace
          }
        }
      } catch (error) {
        console.error("Failed to load chat history:", error);
      }
    };

    if (containerId) {
      loadChatHistory();
    }
  }, [containerId]);

  // Load phases and documents
  useEffect(() => {
    if (!containerId) return;
    getPhases(containerId).then(setPhases).catch(() => {});
    getDocuments(containerId).then(setDocuments).catch(() => {});
  }, [containerId]);

  const fileToBase64 = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => {
        const result = reader.result as string;
        resolve(result.split(",")[1]);
      };
      reader.onerror = (error) => reject(error);
    });
  };

  const validateFiles = (files: File[], existingFiles: File[] = []): File[] => {
    const maxFileSize = 5 * 1024 * 1024;
    const maxTotalSize = 20 * 1024 * 1024;

    const existingTotalSize = existingFiles.reduce(
      (sum, file) => sum + file.size,
      0
    );
    let newTotalSize = existingTotalSize;
    const validFiles: File[] = [];

    for (const file of files) {
      const isImage = file.type.startsWith("image/");
      const isDocument = [
        "application/pdf",
        "text/plain",
        "application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      ].includes(file.type);

      if (!isImage && !isDocument) {
        toast.error(`${file.name} is not a supported file type`);
        continue;
      }

      if (file.size > maxFileSize) {
        toast.error(`${file.name} is too large (max 5MB per file)`);
        continue;
      }

      if (newTotalSize + file.size > maxTotalSize) {
        toast.error(
          `Cannot add ${file.name}: would exceed total size limit (max 20MB)`
        );
        continue;
      }

      newTotalSize += file.size;
      validFiles.push(file);
    }

    return validFiles;
  };

  const handleSendMessage = async (attachmentsOrMessage?: File[] | string): Promise<void> => {
    // Support being called with a direct string message (e.g. from approval handlers)
    let directMessage: string | undefined;
    let attachments: File[] | undefined;
    if (typeof attachmentsOrMessage === "string") {
      directMessage = attachmentsOrMessage;
    } else {
      attachments = attachmentsOrMessage;
    }

    const allAttachments = [...(attachments || []), ...pendingFiles];

    if (!directMessage && !inputValue.trim() && allAttachments.length === 0 && excelAnalyses.length === 0) return;
    if (isLoading) return;

    const totalSize = allAttachments.reduce((sum, file) => sum + file.size, 0);
    if (totalSize > 20 * 1024 * 1024) {
      toast.error("Total file size exceeds 20MB limit");
      return;
    }

    const userInput = directMessage ?? inputValue;
    if (!directMessage) setInputValue("");
    setPendingFiles([]);
    // Enrich message with Excel analysis context if present
    let enrichedMessage = userInput;
    if (excelAnalyses.length > 0) {
      const analysisContext = excelAnalyses.map(a => a.analysisPrompt).join("\n\n");
      const baseMessage = userInput.trim() || "Please analyze the uploaded Excel data and suggest an app to manage this data.";
      enrichedMessage = `${baseMessage}\n\n<useful-context>\n${analysisContext}\n</useful-context>`;
      setExcelAnalyses([]);
    }
    setIsLoading(true);
    setGenerationStatus("analyzing");
    setChangedFiles([]);
    setDiffPanelOpen(false);

    streamCancelRef.current?.();

    // Optimistically add user message immediately so it shows right away
    const optimisticUserMsg: Message = {
      id: `optimistic-${Date.now()}`,
      role: "user",
      content: userInput.trim() || "Analyze uploaded Excel data and suggest an app",
      timestamp: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUserMsg]);

    let attachmentData: any[] = [];
    if (allAttachments.length > 0) {
      try {
        attachmentData = await Promise.all(
          allAttachments.map(async (file) => {
            const base64 = await fileToBase64(file);
            return {
              type: file.type.startsWith("image/") ? "image" : "document",
              data: base64,
              name: file.name,
              mimeType: file.type,
              size: file.size,
            };
          })
        );
        // Update optimistic message with attachment data for display
        if (attachmentData.length > 0) {
          setMessages((prev) =>
            prev.map((msg) =>
              msg.id === optimisticUserMsg.id
                ? { ...msg, attachments: attachmentData }
                : msg
            )
          );
        }
      } catch (error) {
        console.error("Error processing files:", error);
        toast.error("Error processing files. Please try again.");
        setIsLoading(false);
        setGenerationStatus("idle");
        // Remove optimistic message on error
        setMessages((prev) => prev.filter((msg) => msg.id !== optimisticUserMsg.id));
        return;
      }
    }

    // Track whether any streaming messages were received
    let receivedMessages = false;
    // Stable ID for the streaming assistant message (backend sends chunks without id)
    const streamingAssistantId = `streaming-${Date.now()}`;

    const cancel = sendChatMessageStream(
      containerId,
      enrichedMessage,
      attachmentData,
      (data) => {
        try {
          if (data.type === "user") {
            receivedMessages = true;
            // Merge backend data into optimistic message (keep role, timestamp, id stable)
            const userData = data.data;
            if (userData) {
              setMessages((prev) =>
                prev.map((msg) =>
                  msg.id === optimisticUserMsg.id
                    ? { ...msg, ...userData, id: optimisticUserMsg.id, role: "user" as const }
                    : msg
                )
              );
            }
          } else if (data.type === "assistant") {
            receivedMessages = true;
            setIsLoading(false);
            const chunk = data.data;
            if (!chunk) return;

            // Use backend-provided id if available, otherwise our stable streaming id
            const msgId = chunk.id || streamingAssistantId;
            setStreamingMessageId(msgId);

            // Backend sends delta content (individual chunks), we need to accumulate
            const deltaContent = chunk.content || "";

            setMessages((prev) => {
              const newMessages = [...prev];
              const existingIndex = newMessages.findIndex(
                (msg) => msg.id === msgId
              );

              if (existingIndex >= 0) {
                // Append delta content to existing message
                newMessages[existingIndex] = {
                  ...newMessages[existingIndex],
                  content: newMessages[existingIndex].content + deltaContent,
                };
              } else {
                // First chunk — create new assistant message
                newMessages.push({
                  id: msgId,
                  role: "assistant",
                  content: deltaContent,
                  timestamp: new Date().toISOString(),
                });
              }

              // Infer generation status from accumulated content
              const fullContent = (newMessages.find(m => m.id === msgId)?.content || "").toLowerCase();
              if (fullContent.includes("backend/main.go") || fullContent.includes("guru-write file_path=\"backend/")) {
                setGenerationStatus("generating_backend");
              } else if (fullContent.includes("src/") || fullContent.includes("guru-write file_path=\"src/")) {
                setGenerationStatus("generating_frontend");
              }

              return newMessages;
            });
          } else if (data.type === "status") {
            const status = data.data?.status as GenerationStatus;
            if (status && statusConfig[status]) {
              setGenerationStatus(status);
              if (data.data?.message) {
                setStatusMessage(data.data.message);
              }
            }
            const statusStr2 = data.data?.status as string;
            if (statusStr2 === "writing" || statusStr2 === "fixing") {
              setIsGeneratingFiles(true);
            }
            setConsoleLogs(prev => [...prev, {
              type: "info",
              message: data.data?.message || status,
              timestamp: new Date().toISOString(),
            }]);
          } else if (data.type === "exec_output") {
            const execData = data.data;
            setConsoleLogs(prev => [...prev, {
              type: execData.success ? "success" : "error",
              message: `$ ${execData.command} (${execData.scope})\n${execData.output}`,
              timestamp: new Date().toISOString(),
            }]);
            setConsoleOpen(true);
          } else if (data.type === "file_written") {
            setIsGeneratingFiles(true);
            const fw = data.data as { path: string; size: number };
            if (fw?.path) {
              setChangedFiles(prev => [...prev, { path: fw.path, size: fw.size ?? 0 }]);
            }
          } else if (data.type === "refresh_preview") {
            // Suppressed during generation — overlay covers preview
          } else if (data.type === "spec_saved") {
            // Spec was persisted — refresh the spec panel
            setSpecRefreshKey((k) => k + 1);
          } else if (data.type === "phase_update") {
            // Refresh phases from server
            getPhases(containerId).then(setPhases).catch(() => {});
          } else if (data.type === "approval_required") {
            setPendingApproval(data.data);
          } else if (data.type === "error") {
            setStreamingMessageId(null);
            setIsLoading(false);
            setIsGeneratingFiles(false);
            setGenerationStatus("idle");
            const errorMsg = data.data?.error || "An unexpected error occurred";
            toast.error(errorMsg);
            const errorMessage: Message = {
              id: `error-${Date.now()}`,
              role: "assistant",
              content: `Sorry, I encountered an error: ${errorMsg}`,
              timestamp: new Date().toISOString(),
            };
            setMessages((prev) => [...prev, errorMessage]);
          } else if (data.type === "done") {
            // Done event may contain the real message id
            const doneId = data.data?.id;
            if (doneId) {
              // Update the streaming message with the real backend id
              setMessages((prev) =>
                prev.map((msg) =>
                  msg.id === streamingAssistantId
                    ? { ...msg, id: doneId }
                    : msg
                )
              );
            }
            setStreamingMessageId(null);
            setIsLoading(false);
            setIsGeneratingFiles(false);
            setGenerationStatus("ready");
            setStatusMessage("");

            // Backend has already executed file operations (ExecuteGuruCommands)
            // by the time it sends the done event. Trigger preview refresh.
            const hasCommands = data.data?.hasCommands || data.data?.commands > 0;
            if (hasCommands) {
              window.dispatchEvent(
                new CustomEvent("guru-file-op", {
                  detail: { type: "done", containerId },
                })
              );
            }

            // Auto-open diff panel if files were written
            setChangedFiles(prev => {
              if (prev.length > 0) setDiffPanelOpen(true);
              return prev;
            });

            // Auto-reset to idle after 5s
            setTimeout(() => setGenerationStatus("idle"), 5000);
          }
        } catch (err) {
          console.error("[Chat Stream] Error handling event:", err, data);
        }
      },
      (error) => {
        console.error("[Chat Stream] Streaming error:", error);
        setIsLoading(false);
        setStreamingMessageId(null);
        setGenerationStatus("idle");

        if (error.includes("413") || error.includes("Payload Too Large")) {
          toast.error(
            "Files too large. Please reduce file sizes and try again."
          );
        } else {
          toast.error("Connection error. Please try again.");
        }

        const errorMessage: Message = {
          id: `error-${Date.now()}`,
          role: "assistant",
          content: "Sorry, I encountered an error. Please try again.",
          timestamp: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, errorMessage]);

        // Fallback: reload chat history on error
        getChatHistory(containerId).then((res) => {
          if (res.success && res.messages.length > 0) {
            setMessages(res.messages);
          }
        }).catch(() => {});
      },
      () => {
        console.log("[Chat Stream] Stream complete. receivedMessages:", receivedMessages);
        setIsLoading(false);
        setStreamingMessageId(null);

        // Fallback: only reload from history if no streaming messages came through
        if (!receivedMessages) {
          console.warn("[Chat Stream] No streaming messages received, falling back to history reload");
          getChatHistory(containerId).then((res) => {
            if (res.success && res.messages.length > 0) {
              setMessages(res.messages);
            }
          }).catch(() => {});
        }
      },
      chatMode,
      uiMode,
    );

    streamCancelRef.current = cancel;
  };

  const handleTextareaKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>
  ): void => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragOver) {
      setIsDragOver(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();

    const rect = sidebarRef.current?.getBoundingClientRect();
    if (rect) {
      const { clientX, clientY } = e;
      if (
        clientX < rect.left ||
        clientX > rect.right ||
        clientY < rect.top ||
        clientY > rect.bottom
      ) {
        setIsDragOver(false);
      }
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);

    const droppedFiles = Array.from(e.dataTransfer.files);
    const validFiles = validateFiles(droppedFiles, pendingFiles);

    if (validFiles.length > 0) {
      setPendingFiles((prev) => [...prev, ...validFiles]);
      if (validFiles.length === droppedFiles.length) {
        toast.success(`${validFiles.length} file(s) ready to send!`);
      } else {
        toast.success(
          `${validFiles.length} of ${droppedFiles.length} files added`
        );
      }
    }
  };

  const removePendingFile = (index: number) => {
    setPendingFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const handleResize = useCallback((e: MouseEvent) => {
    if (!isResizingRef.current) return;

    const diff = e.clientX - resizeStartXRef.current;
    const newWidth = resizeStartWidthRef.current + diff;

    const minWidth = 280;
    const maxWidth = 600;

    if (newWidth >= minWidth && newWidth <= maxWidth) {
      setSidebarWidth(newWidth);
    }
  }, []);

  const handleResizeEnd = useCallback(() => {
    setIsResizing(false);
    isResizingRef.current = false;
    document.removeEventListener("mousemove", handleResize);
    document.removeEventListener("mouseup", handleResizeEnd);
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
  }, [handleResize]);

  const handleResizeStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizing(true);
    isResizingRef.current = true;
    resizeStartXRef.current = e.clientX;
    resizeStartWidthRef.current = sidebarWidth;
    document.addEventListener("mousemove", handleResize);
    document.addEventListener("mouseup", handleResizeEnd);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  }, [sidebarWidth, handleResize, handleResizeEnd]);

  useEffect(() => {
    return () => {
      document.removeEventListener("mousemove", handleResize);
      document.removeEventListener("mouseup", handleResizeEnd);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [handleResize, handleResizeEnd]);

  const handleApprove = () => {
    setPendingApproval(null);
    handleSendMessage("Đồng ý, tiếp tục.");
  };

  const handleRequestChanges = () => {
    setPendingApproval(null);
    // Focus the chat input so the user can type their requested changes
    setTimeout(() => textareaRef.current?.focus(), 50);
  };

  const handleRefresh = () => {
    const iframe = document.querySelector("iframe");
    if (iframe) {
      iframe.src = iframe.src;
    }
  };

  const handleExternalLink = () => {
    if (containerUrl) {
      window.open(containerUrl, "_blank", "noopener,noreferrer");
    }
  };

  const handleExport = async (type: "source" | "production") => {
    if (isExporting) return;
    setIsExporting(true);
    setExportDropdownOpen(false);

    const endpoint = type === "production"
      ? `${API_BASE_URL}/containers/${containerId}/export/production`
      : `${API_BASE_URL}/containers/${containerId}/export`;

    const filename = type === "production"
      ? `fullstack-app-${containerId.slice(0, 8)}.zip`
      : `source-${containerId.slice(0, 8)}.zip`;

    try {
      const response = await fetch(endpoint, { headers: getAuthHeaders() });
      if (!response.ok) throw new Error("Export failed");

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
      toast.success(type === "production" ? "Production package exported!" : "Source code exported!");
    } catch (error) {
      console.error("Export failed:", error);
      toast.error("Export failed. Please try again.");
    } finally {
      setIsExporting(false);
    }
  };


  return (
    <div className="flex h-screen bg-background text-foreground relative overflow-hidden">
      <div className="absolute inset-0 bg-linear-to-br from-neutral-200/60 via-background to-background dark:from-gray-900/50 dark:via-black dark:to-black" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,var(--tw-gradient-stops))] from-black/5 via-transparent to-transparent dark:from-white/5" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_bottom_right,var(--tw-gradient-stops))] from-blue-500/10 via-transparent to-transparent dark:from-blue-900/10" />

      <div className="flex flex-col w-full relative z-10">
        {/* Top Navigation Bar */}
        <div className="h-14 bg-white/70 dark:bg-black/70 backdrop-blur-xl border-b border-neutral-200 dark:border-gray-800/50 flex items-center justify-between px-4 relative z-20 overflow-visible">
          <div className="absolute inset-0 bg-linear-to-r from-neutral-900/5 dark:from-gray-700/5 via-transparent to-neutral-900/5 dark:to-gray-700/5" />

          <div className="flex items-center gap-3 relative z-10">

            <Link
              to="/"
            >
              <img
                src='/guru-text.png'
                alt='Guru'
                className='transition-all duration-300 cursor-pointer'
                style={{
                  objectFit: 'contain',
                  width: '100px',
                  height: '40px',
                }}
              />
            </Link>

            <div className="h-6 w-px bg-gray-700/50 mx-2" />

            <button
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className="flex items-center gap-2 text-gray-600 hover:text-gray-900 dark:text-white/70 dark:hover:text-white transition-colors group"
            >
              {(() => {
                const IconComponent = categoryIcons[projectInfo?.category || "general"] || Layers;
                return (
                  <div className="w-8 h-8 bg-gradient-to-br from-[var(--guru-accent)] to-[var(--guru-glow)] rounded-lg flex items-center justify-center shadow-sm">
                    <IconComponent className="w-4 h-4 text-white" />
                  </div>
                );
              })()}
              {sidebarOpen ? (
                <ChevronLeft className="w-4 h-4" />
              ) : (
                <Menu className="w-4 h-4" />
              )}
            </button>
          </div>

          <div className="hidden md:flex items-center gap-2 text-sm text-gray-500 dark:text-white/60 relative z-10">
            <Link
              to="/"
              className="hover:text-gray-900 dark:hover:text-white transition-colors flex items-center gap-1"
            >
              <Home className="w-3.5 h-3.5" />
              <span>Projects</span>
            </Link>
            <span>/</span>
            <div className="flex items-center gap-2">
              <span className="text-gray-900 dark:text-white font-medium truncate max-w-[150px]">
                {projectInfo?.name || containerId.slice(0, 8)}
              </span>
              <button
                onClick={() => setIsEditModalOpen(true)}
                className="p-1 rounded-md text-gray-400 hover:text-gray-700 dark:hover:text-white hover:bg-neutral-100/70 dark:hover:bg-white/5 transition-all"
                title="Edit project"
              >
                <Pencil className="w-3 h-3" />
              </button>
              {projectInfo?.description && (
                <div className="relative flex items-start">
                  <span className={`text-gray-500 dark:text-white/50 text-xs ${isDescriptionExpanded ? 'whitespace-pre-wrap break-all' : 'max-w-[150px] truncate'}`}>
                    {isDescriptionExpanded ? projectInfo.description : `${projectInfo.description.slice(0, 20)}${projectInfo.description.length > 20 ? '...' : ''}`}
                  </span>
                  {projectInfo.description.length > 20 && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsDescriptionExpanded(!isDescriptionExpanded);
                      }}
                      className="ml-1 w-4 h-4 flex items-center justify-center rounded bg-neutral-200/80 dark:bg-gray-700/60 hover:bg-neutral-300 dark:hover:bg-gray-600 text-gray-600 dark:text-white/70 text-xs font-medium transition-colors"
                      title={isDescriptionExpanded ? "Collapse" : "Expand"}
                    >
                      {isDescriptionExpanded ? '−' : '+'}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 relative z-10">
            {workspaceMode === "workspace" && viewMode === "preview" && (
              <button
                onClick={() => setIsDesktopView(!isDesktopView)}
                className="p-1.5 text-gray-500 hover:text-gray-900 hover:bg-neutral-100/70 dark:text-white/60 dark:hover:text-white dark:hover:bg-white/5 rounded-md transition-all backdrop-blur-sm"
                title={
                  isDesktopView
                    ? "Switch to mobile view"
                    : "Switch to desktop view"
                }
              >
                {isDesktopView ? (
                  <Monitor className="w-4 h-4" />
                ) : (
                  <Smartphone className="w-4 h-4" />
                )}
              </button>
            )}

            {workspaceMode === "workspace" && (
              <div className="flex items-center gap-0.5 bg-white/70 dark:bg-gray-800/40 backdrop-blur-md rounded-lg p-0.5 border border-neutral-200 dark:border-gray-700/40">
                <button
                  onClick={() => setViewMode("preview")}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-all ${viewMode === "preview"
                    ? "bg-neutral-100/80 text-gray-900 dark:bg-white/10 dark:text-white shadow-sm backdrop-blur-sm"
                    : "text-gray-600 hover:text-gray-900 hover:bg-neutral-100/70 dark:text-white/60 dark:hover:text-white/80 dark:hover:bg-white/5"
                    }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  Preview
                </button>
                <button
                  onClick={() => setViewMode("editor")}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-all ${viewMode === "editor"
                    ? "bg-neutral-100/80 text-gray-900 dark:bg-white/10 dark:text-white shadow-sm backdrop-blur-sm"
                    : "text-gray-600 hover:text-gray-900 hover:bg-neutral-100/70 dark:text-white/60 dark:hover:text-white/80 dark:hover:bg-white/5"
                    }`}
                >
                  <Code2 className="w-3.5 h-3.5" />
                  Code
                </button>
              </div>
            )}

            <div className="h-4 w-px bg-gray-700/40 mx-1" />

            <button
              onClick={() => setPhasePanelOpen(!phasePanelOpen)}
              className={`p-1.5 rounded-md transition-all backdrop-blur-sm ${
                phasePanelOpen
                  ? "text-[var(--guru-accent)] bg-[var(--guru-accent)]/10"
                  : "text-gray-500 hover:text-gray-900 hover:bg-neutral-100/70 dark:text-white/60 dark:hover:text-white dark:hover:bg-white/5"
              }`}
              title={phasePanelOpen ? "Hide phases panel" : "Show phases panel"}
            >
              <Layers className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={handleRefresh}
              className="p-1.5 text-gray-500 hover:text-gray-900 hover:bg-neutral-100/70 dark:text-white/60 dark:hover:text-white dark:hover:bg-white/5 rounded-md transition-all backdrop-blur-sm"
              disabled={!containerUrl}
              title="Refresh preview"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={handleExternalLink}
              className="p-1.5 text-gray-500 hover:text-gray-900 hover:bg-neutral-100/70 dark:text-white/60 dark:hover:text-white dark:hover:bg-white/5 rounded-md transition-all backdrop-blur-sm"
              disabled={!containerUrl}
              title="Open in new tab"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </button>

            <div className="h-4 w-px bg-gray-700/40 mx-1" />

            {/* Export Dropdown */}
            <div className="relative" ref={exportDropdownRef}>
              <button
                onClick={() => setExportDropdownOpen(!exportDropdownOpen)}
                disabled={isExporting}
                className="flex items-center gap-1.5 px-2.5 py-1.5 bg-white/70 hover:bg-neutral-100/70 disabled:bg-white/40 dark:bg-gray-800/40 dark:hover:bg-gray-700/50 dark:disabled:bg-gray-800/20 text-gray-900/90 hover:text-gray-900 disabled:text-gray-500 dark:text-white/90 dark:hover:text-white dark:disabled:text-white/50 rounded-md text-xs font-medium transition-all border border-neutral-200 hover:border-neutral-300 dark:border-gray-700/40 dark:hover:border-gray-600/50 backdrop-blur-md shadow-sm"
                title="Export project"
              >
                {isExporting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">Export</span>
                <ChevronDown className="w-3 h-3" />
              </button>

              {exportDropdownOpen && (
                <div className="absolute right-0 top-full mt-1 w-56 bg-white dark:bg-gray-900 rounded-lg border border-neutral-200 dark:border-gray-700 shadow-xl z-50 overflow-hidden">
                  <button
                    onClick={() => handleExport("source")}
                    className="w-full flex items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-neutral-50 dark:hover:bg-gray-800 transition-colors"
                  >
                    <Code2 className="w-4 h-4 text-gray-500" />
                    <div>
                      <div className="font-medium text-gray-900 dark:text-white">Source Code</div>
                      <div className="text-xs text-gray-500">Download raw source files</div>
                    </div>
                  </button>
                  <div className="h-px bg-neutral-200 dark:bg-gray-700" />
                  <button
                    onClick={() => handleExport("production")}
                    className="w-full flex items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-neutral-50 dark:hover:bg-gray-800 transition-colors"
                  >
                    <Package className="w-4 h-4 text-blue-500" />
                    <div>
                      <div className="font-medium text-gray-900 dark:text-white">Production Docker</div>
                      <div className="text-xs text-gray-500">With Dockerfile, Nginx, Compose</div>
                    </div>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Main Content Area */}
        {workspaceMode === "generation" ? (
          /* Generation Mode: chat + phase panel + preview */
          <div className="flex min-h-0 flex-1">
            {/* Chat Panel - 28% */}
            <div
              className="w-[28%] min-w-[280px] bg-white/70 dark:bg-black/60 backdrop-blur-xl border-r border-neutral-200 dark:border-gray-800/50 flex flex-col relative shrink-0"
              ref={sidebarRef}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
            >
              <div className="absolute inset-0 bg-linear-to-b from-neutral-900/5 dark:from-gray-700/10 via-transparent to-neutral-900/5 dark:to-gray-700/10" />

              {isDragOver && (
                <div className="absolute inset-0 bg-blue-500/10 backdrop-blur-sm border-2 border-dashed border-blue-400/60 rounded-lg z-50 flex items-center justify-center">
                  <div className="text-center p-8">
                    <div className="inline-flex items-center justify-center w-16 h-16 bg-blue-500/20 rounded-full mb-4">
                      <Upload className="w-8 h-8 text-blue-400" />
                    </div>
                    <div className="text-lg font-medium text-gray-900 dark:text-white mb-2">
                      Drop files here
                    </div>
                    <div className="text-sm text-blue-700 dark:text-blue-200">
                      Images, PDFs, and documents supported
                    </div>
                  </div>
                </div>
              )}

              <div className="flex items-center gap-2.5 h-11 px-4 border-b border-neutral-200 dark:border-gray-800/30 relative z-10">
                <Terminal className="w-3.5 h-3.5 text-gray-500 dark:text-white/60" />
                <span className="text-xs font-medium text-gray-600 dark:text-white/70 uppercase tracking-wider">Chat</span>
              </div>

              <GenerationProgressBar generationStatus={generationStatus} statusMessage={statusMessage} />

              <div ref={scrollContainerRef} className="flex-1 overflow-y-auto p-4 custom-scrollbar relative z-10">
                <div className="space-y-6">
                  {messages.length === 0 && <WelcomeMessage />}

                  {messages.map((message) => (
                    <ChatMessage
                      key={message.id}
                      message={message}
                      formatMessageContent={() => []}
                      containerId={containerId}
                      isStreaming={streamingMessageId === message.id}
                    />
                  ))}
                  {isLoading && !streamingMessageId && (
                    <div className="flex flex-col items-start">
                      <div className="flex items-center gap-2 mb-1.5">
                        <img
                          className="size-6 rounded"
                          src="/logo-no-text-light.png"
                          alt="Guru Avatar"
                        />
                        <span className="text-xs font-medium text-[var(--foreground)]">Guru</span>
                      </div>
                      <div className="rounded-xl bg-neutral-50/80 dark:bg-gray-800/30 border border-neutral-200/60 dark:border-gray-700/30 px-3.5 py-3 w-full">
                        <div className="flex items-center gap-2.5">
                          <span className="relative flex h-2 w-2">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[var(--guru-glow)] opacity-75" />
                            <span className="relative inline-flex rounded-full h-2 w-2 bg-[var(--guru-glow)]" />
                          </span>
                          <span className="text-xs text-[var(--muted-foreground)]">
                            {generationStatus !== "idle"
                              ? statusConfig[generationStatus].label
                              : "Thinking..."}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                  {pendingApproval && (
                    <ApprovalCard
                      title={pendingApproval.title}
                      summary={pendingApproval.summary}
                      details={pendingApproval.details}
                      onApprove={handleApprove}
                      onRequestChanges={handleRequestChanges}
                      isLoading={isLoading}
                    />
                  )}
                  <div ref={messagesEndRef} />
                </div>
              </div>

              <div className="border-t border-neutral-200 dark:border-gray-800/30 relative z-10">
                <ChatInput
                  inputValue={inputValue}
                  setInputValue={setInputValue}
                  onSendMessage={handleSendMessage}
                  textareaRef={textareaRef}
                  onKeyDown={handleTextareaKeyDown}
                  disabled={isLoading}
                  pendingFiles={pendingFiles}
                  onRemovePendingFile={removePendingFile}
                  excelAnalyses={excelAnalyses}
                  onExcelAnalysisAdd={(analysis) => setExcelAnalyses(prev => [...prev, analysis])}
                  onExcelAnalysisRemove={(index) => setExcelAnalyses(prev => prev.filter((_, i) => i !== index))}
                  uiMode={uiMode}
                  onUiModeChange={setUiMode}
                />
              </div>
            </div>

            {/* Phase Pipeline Panel */}
            {phasePanelOpen && (
              <PhasePanel
                containerId={containerId}
                phases={phases}
                documents={documents}
                onPhasesUpdate={setPhases}
                onDocumentsUpdate={setDocuments}
                projectName={projectInfo?.name}
                projectCreatedAt={undefined}
                specRefreshKey={specRefreshKey}
              />
            )}

            {/* Preview Panel */}
            <div className="flex-1 bg-background relative flex flex-col">
              <div className="absolute inset-0 bg-[radial-gradient(circle_at_1px_1px,rgba(148,163,184,0.15)_1px,transparent_0)] bg-size-[32px_32px] opacity-[0.12] dark:opacity-5" />
              <div className="flex-1 min-h-0">
                <div className="h-full p-6 relative z-10">
                  <div className="h-full bg-white/70 dark:bg-gray-900/40 backdrop-blur-sm rounded-xl border border-neutral-200 dark:border-gray-800/40 overflow-hidden shadow-2xl shadow-black/10 dark:shadow-black/20 relative">
                    <LivePreview containerId={containerId} isDesktopView={true} isGenerating={isGeneratingFiles} />
                    {/* Open Workspace button overlay when ready */}
                    {generationStatus === "ready" && (
                      <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-20 animate-in fade-in slide-in-from-bottom-4 duration-500">
                        <button
                          onClick={() => setWorkspaceMode("workspace")}
                          className="flex items-center gap-2 px-6 py-3 bg-gradient-to-r from-green-500 to-emerald-500 hover:from-green-600 hover:to-emerald-600 text-white rounded-xl font-medium shadow-lg shadow-green-500/25 transition-all hover:shadow-xl hover:shadow-green-500/30 hover:-translate-y-0.5"
                        >
                          <Code2 className="w-4 h-4" />
                          Open Workspace
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
              {/* Files Changed Panel */}
              {changedFiles.length > 0 && diffPanelOpen && (
                <div className="border-t border-neutral-200 dark:border-gray-800/50 bg-white/80 dark:bg-gray-900/80 backdrop-blur-xl">
                  <div className="flex items-center justify-between px-4 py-1.5 border-b border-neutral-100 dark:border-gray-800/40">
                    <span className="text-xs font-medium text-gray-600 dark:text-gray-400 flex items-center gap-1.5">
                      <Code2 className="w-3 h-3" />
                      {changedFiles.length} file{changedFiles.length !== 1 ? "s" : ""} changed
                    </span>
                    <button onClick={() => setDiffPanelOpen(false)} className="text-xs text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 px-1">✕</button>
                  </div>
                  <div className="max-h-40 overflow-y-auto px-4 py-2 space-y-0.5">
                    {changedFiles.map((f, i) => (
                      <div key={i} className="flex items-center justify-between text-xs font-mono text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800/40 rounded px-1 py-0.5">
                        <span className="truncate">{f.path}</span>
                        <span className="text-gray-400 shrink-0 ml-2">{(f.size / 1024).toFixed(1)}kb</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {/* Console Panel */}
              <ConsolePanel logs={consoleLogs} isOpen={consoleOpen} onToggle={() => setConsoleOpen(!consoleOpen)} onClear={() => setConsoleLogs([])} />
              {/* Status Bar */}
              <div className="h-7 bg-white/80 dark:bg-gray-900/80 backdrop-blur-xl border-t border-neutral-200 dark:border-gray-800/50 flex items-center px-4 gap-4 relative z-10 shrink-0">
                <div className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
                  <Globe className="w-3 h-3" />
                  <span>FE</span>
                  <StatusDot status={frontendStatus} />
                </div>
                <div className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
                  <Server className="w-3 h-3" />
                  <span>BE</span>
                  <StatusDot status={backendStatus} />
                </div>
                <div className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
                  <Database className="w-3 h-3" />
                  <span>DB</span>
                  <StatusDot status={dbStatus} />
                </div>
                {generationStatus !== "idle" && (
                  <>
                    <div className="h-3 w-px bg-gray-300 dark:bg-gray-700" />
                    <div className={`flex items-center gap-1.5 text-xs ${statusConfig[generationStatus].color}`}>
                      {generationStatus !== "ready" && <Loader2 className="w-3 h-3 animate-spin" />}
                      {generationStatus === "ready" && <CheckCircle className="w-3 h-3" />}
                      <span>{statusConfig[generationStatus].label}</span>
                    </div>
                  </>
                )}
                {changedFiles.length > 0 && !diffPanelOpen && (
                  <>
                    <div className="h-3 w-px bg-gray-300 dark:bg-gray-700" />
                    <button
                      onClick={() => setDiffPanelOpen(true)}
                      className="flex items-center gap-1 text-xs text-blue-500 hover:text-blue-600 dark:text-blue-400 dark:hover:text-blue-300"
                    >
                      <Code2 className="w-3 h-3" />
                      {changedFiles.length} files changed
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        ) : (
          /* Workspace Mode: current layout (resizable sidebar + editor/preview) */
          <div className="flex min-h-0 flex-1">
            {sidebarOpen && (
              <>
                <div
                  ref={sidebarRef}
                  className="bg-white/70 dark:bg-black/60 backdrop-blur-xl border-r border-neutral-200 dark:border-gray-800/50 flex flex-col relative shrink-0"
                  style={{ width: `${sidebarWidth}px` }}
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                >
                  <div className="absolute inset-0 bg-linear-to-b from-neutral-900/5 dark:from-gray-700/10 via-transparent to-neutral-900/5 dark:to-gray-700/10" />

                  {isDragOver && (
                    <div className="absolute inset-0 bg-blue-500/10 backdrop-blur-sm border-2 border-dashed border-blue-400/60 rounded-lg z-50 flex items-center justify-center">
                      <div className="text-center p-8">
                        <div className="inline-flex items-center justify-center w-16 h-16 bg-blue-500/20 rounded-full mb-4">
                          <Upload className="w-8 h-8 text-blue-400" />
                        </div>
                        <div className="text-lg font-medium text-gray-900 dark:text-white mb-2">
                          Drop files here
                        </div>
                        <div className="text-sm text-blue-700 dark:text-blue-200">
                          Images, PDFs, and documents supported
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between h-11 px-4 border-b border-neutral-200 dark:border-gray-800/30 relative z-10">
                    <div className="flex items-center gap-2.5">
                      <Terminal className="w-3.5 h-3.5 text-gray-500 dark:text-white/60" />
                      <span className="text-xs font-medium text-gray-600 dark:text-white/70 uppercase tracking-wider">Chat</span>
                    </div>
                    <div className="flex items-center bg-neutral-100 dark:bg-gray-800/60 rounded-md p-0.5">
                      <button
                        onClick={() => setChatMode("ui")}
                        className={`px-2 py-0.5 text-[10px] font-medium rounded transition-all ${
                          chatMode === "ui"
                            ? "bg-white dark:bg-gray-700 text-blue-600 dark:text-blue-400 shadow-sm"
                            : "text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300"
                        }`}
                      >
                        UI
                      </button>
                      <button
                        onClick={() => setChatMode("default")}
                        className={`px-2 py-0.5 text-[10px] font-medium rounded transition-all ${
                          chatMode === "default"
                            ? "bg-white dark:bg-gray-700 text-blue-600 dark:text-blue-400 shadow-sm"
                            : "text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300"
                        }`}
                      >
                        Full
                      </button>
                    </div>
                  </div>

                  {/* Generation Progress Bar */}
                  <GenerationProgressBar generationStatus={generationStatus} statusMessage={statusMessage} />

                  <div ref={scrollContainerRef} className="flex-1 overflow-y-auto p-4 custom-scrollbar relative z-10">
                    <div className="space-y-6">
                      {messages.length === 0 && <WelcomeMessage />}

                      {messages.map((message) => (
                        <ChatMessage
                          key={message.id}
                          message={message}
                          formatMessageContent={() => []}
                          containerId={containerId}
                          isStreaming={streamingMessageId === message.id}
                        />
                      ))}
                      {isLoading && !streamingMessageId && (
                        <div className="flex flex-col items-start">
                          <div className="flex items-center gap-2 mb-1.5">
                            <img
                              className="size-6 rounded"
                              src="/logo-no-text-light.png"
                              alt="Guru Avatar"
                            />
                            <span className="text-xs font-medium text-[var(--foreground)]">Guru</span>
                          </div>
                          <div className="rounded-xl bg-neutral-50/80 dark:bg-gray-800/30 border border-neutral-200/60 dark:border-gray-700/30 px-3.5 py-3 w-full">
                            <div className="flex items-center gap-2.5">
                              <span className="relative flex h-2 w-2">
                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[var(--guru-glow)] opacity-75" />
                                <span className="relative inline-flex rounded-full h-2 w-2 bg-[var(--guru-glow)]" />
                              </span>
                              <span className="text-xs text-[var(--muted-foreground)]">
                                {generationStatus !== "idle"
                                  ? statusConfig[generationStatus].label
                                  : "Thinking..."}
                              </span>
                            </div>
                          </div>
                        </div>
                      )}
                      {pendingApproval && (
                        <ApprovalCard
                          title={pendingApproval.title}
                          summary={pendingApproval.summary}
                          details={pendingApproval.details}
                          onApprove={handleApprove}
                          onRequestChanges={handleRequestChanges}
                          isLoading={isLoading}
                        />
                      )}
                      <div ref={messagesEndRef} />
                    </div>
                  </div>

                  <div className="border-t border-neutral-200 dark:border-gray-800/30 relative z-10">
                    <ChatInput
                      inputValue={inputValue}
                      setInputValue={setInputValue}
                      onSendMessage={handleSendMessage}
                      textareaRef={textareaRef}
                      onKeyDown={handleTextareaKeyDown}
                      disabled={isLoading}
                      pendingFiles={pendingFiles}
                      onRemovePendingFile={removePendingFile}
                      excelAnalyses={excelAnalyses}
                      onExcelAnalysisAdd={(analysis) => setExcelAnalyses(prev => [...prev, analysis])}
                      onExcelAnalysisRemove={(index) => setExcelAnalyses(prev => prev.filter((_, i) => i !== index))}
                      uiMode={uiMode}
                      onUiModeChange={setUiMode}
                    />
                  </div>
                </div>

                <div
                  className={`w-1 hover:bg-blue-500/20 cursor-col-resize shrink-0 relative group transition-colors ${isResizing ? "bg-blue-500/20" : ""}`}
                  onMouseDown={handleResizeStart}
                >
                  <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-8 flex items-center justify-center">
                    <div className="w-1.5 h-10 bg-gray-400 dark:bg-gray-500 rounded-full opacity-60 group-hover:opacity-100 group-active:opacity-100 transition-opacity" />
                  </div>
                </div>
              </>
            )}

            {phasePanelOpen && (
              <PhasePanel
                containerId={containerId}
                phases={phases}
                documents={documents}
                onPhasesUpdate={setPhases}
                onDocumentsUpdate={setDocuments}
                projectName={projectInfo?.name}
                specRefreshKey={specRefreshKey}
              />
            )}

            <div className="flex-1 bg-background relative flex flex-col">
              <div className="absolute inset-0 bg-[radial-gradient(circle_at_1px_1px,rgba(148,163,184,0.15)_1px,transparent_0)] bg-size-[32px_32px] opacity-[0.12] dark:opacity-5" />

              <div className="flex-1 min-h-0">
                {viewMode === "preview" ? (
                  <div className="h-full p-6 relative z-10">
                    <div className="h-full bg-white/70 dark:bg-gray-900/40 backdrop-blur-sm rounded-xl border border-neutral-200 dark:border-gray-800/40 overflow-hidden shadow-2xl shadow-black/10 dark:shadow-black/20">
                      <LivePreview
                        containerId={containerId}
                        isDesktopView={isDesktopView}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="h-full relative z-10">
                    <CodeEditor containerId={containerId} />
                  </div>
                )}
              </div>

              {/* Files Changed Panel */}
              {changedFiles.length > 0 && diffPanelOpen && (
                <div className="border-t border-neutral-200 dark:border-gray-800/50 bg-white/80 dark:bg-gray-900/80 backdrop-blur-xl">
                  <div className="flex items-center justify-between px-4 py-1.5 border-b border-neutral-100 dark:border-gray-800/40">
                    <span className="text-xs font-medium text-gray-600 dark:text-gray-400 flex items-center gap-1.5">
                      <Code2 className="w-3 h-3" />
                      {changedFiles.length} file{changedFiles.length !== 1 ? "s" : ""} changed
                    </span>
                    <button onClick={() => setDiffPanelOpen(false)} className="text-xs text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 px-1">✕</button>
                  </div>
                  <div className="max-h-40 overflow-y-auto px-4 py-2 space-y-0.5">
                    {changedFiles.map((f, i) => (
                      <div key={i} className="flex items-center justify-between text-xs font-mono text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800/40 rounded px-1 py-0.5">
                        <span className="truncate">{f.path}</span>
                        <span className="text-gray-400 shrink-0 ml-2">{(f.size / 1024).toFixed(1)}kb</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {/* Console Panel */}
              <ConsolePanel logs={consoleLogs} isOpen={consoleOpen} onToggle={() => setConsoleOpen(!consoleOpen)} onClear={() => setConsoleLogs([])} />

              {/* Status Bar */}
              <div className="h-7 bg-white/80 dark:bg-gray-900/80 backdrop-blur-xl border-t border-neutral-200 dark:border-gray-800/50 flex items-center px-4 gap-4 relative z-10 shrink-0">
                <div className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
                  <Globe className="w-3 h-3" />
                  <span>FE</span>
                  <StatusDot status={frontendStatus} />
                </div>
                <div className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
                  <Server className="w-3 h-3" />
                  <span>BE</span>
                  <StatusDot status={backendStatus} />
                </div>
                <div className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
                  <Database className="w-3 h-3" />
                  <span>DB</span>
                  <StatusDot status={dbStatus} />
                </div>
                {generationStatus !== "idle" && (
                  <>
                    <div className="h-3 w-px bg-gray-300 dark:bg-gray-700" />
                    <div className={`flex items-center gap-1.5 text-xs ${statusConfig[generationStatus].color}`}>
                      {generationStatus !== "ready" && <Loader2 className="w-3 h-3 animate-spin" />}
                      {generationStatus === "ready" && <CheckCircle className="w-3 h-3" />}
                      <span>{statusConfig[generationStatus].label}</span>
                    </div>
                  </>
                )}
                {changedFiles.length > 0 && !diffPanelOpen && (
                  <>
                    <div className="h-3 w-px bg-gray-300 dark:bg-gray-700" />
                    <button
                      onClick={() => setDiffPanelOpen(true)}
                      className="flex items-center gap-1 text-xs text-blue-500 hover:text-blue-600 dark:text-blue-400 dark:hover:text-blue-300"
                    >
                      <Code2 className="w-3 h-3" />
                      {changedFiles.length} files changed
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      <EditProjectModal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        containerId={containerId}
        currentName={projectInfo?.name || ""}
        currentDescription={projectInfo?.description}
        currentCategory={projectInfo?.category}
        onProjectUpdated={(data) => {
          setProjectInfo((prev) => prev ? { ...prev, ...data } : { name: data.name, description: data.description, category: data.category });
        }}
      />
    </div>
  );
};
