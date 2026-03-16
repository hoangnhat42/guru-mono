import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import {
  X,
  Package,
  BarChart3,
  Users,
  ShoppingCart,
  Settings,
  CheckCircle,
  Wrench,
  TrendingUp,
  Warehouse,
  Receipt,
  LucideIcon,
} from "lucide-react";
import { API_BASE_URL, getAuthHeaders } from "@/lib/backend/api";

interface CreateProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultCategory?: string;
  onProjectCreated?: (containerId: string, projectId: string) => void;
}

const categories: { id: string; name: string; icon: LucideIcon }[] = [
  { id: "procurement", name: "Procurement", icon: Package },
  { id: "inventory", name: "Inventory", icon: BarChart3 },
  { id: "crm", name: "CRM", icon: Users },
  { id: "orders", name: "Orders", icon: ShoppingCart },
  { id: "manufacturing", name: "Manufacturing", icon: Settings },
  { id: "quality", name: "Quality", icon: CheckCircle },
  { id: "maintenance", name: "Maintenance", icon: Wrench },
  { id: "analytics", name: "Analytics", icon: TrendingUp },
  { id: "warehouse", name: "Warehouse Management", icon: Warehouse },
  { id: "invoice", name: "Invoice Management", icon: Receipt },
];

export const CreateProjectModal = ({
  isOpen,
  onClose,
  defaultCategory,
  onProjectCreated,
}: CreateProjectModalProps) => {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>(
    defaultCategory || ""
  );
  const [isCreating, setIsCreating] = useState(false);
  const [showLoading, setShowLoading] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);
  const [progress, setProgress] = useState(0);
  const [currentStage, setCurrentStage] = useState("");

  useEffect(() => {
    if (defaultCategory) {
      setSelectedCategory(defaultCategory);
    }
  }, [defaultCategory]);

  const handleCreate = async () => {
    if (!name.trim() || !selectedCategory) return;

    setIsCreating(true);
    setShowLoading(true);
    setLogs([]);
    setProgress(0);

    try {
      const response = await fetch(`${API_BASE_URL}/containers/create`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || undefined,
          category: selectedCategory,
          backendType: "golang",
          stream: true,
        }),
      });

      if (!response.ok) {
        throw new Error("Failed to create project");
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
                setLogs((prev) => [...prev, parsed.message]);
              } else if (parsed.type === "progress") {
                setProgress(parsed.progress);
                setCurrentStage(parsed.stage);
              } else if (parsed.type === "complete") {
                setProgress(100);
                setLogs((prev) => [...prev, "Project created successfully! 123"]);
                setTimeout(() => {
                  onProjectCreated?.(parsed.containerId, parsed.projectId);
                  handleClose();
                  navigate(`/projects/${parsed.containerId}`);
                }, 1000);
              } else if (parsed.type === "error") {
                throw new Error(parsed.error);
              }
            } catch (e) {
              console.error("Failed to parse SSE data:", data, e);
            }
          }
        }
      }
    } catch (error) {
      console.error("Failed to create project:", error);
      setLogs((prev) => [
        ...prev,
        `ERROR: ${error instanceof Error ? error.message : "Unknown error"}`,
      ]);
    } finally {
      setIsCreating(false);
    }
  };

  const handleClose = () => {
    if (isCreating) return;
    setName("");
    setDescription("");
    setSelectedCategory(defaultCategory || "");
    setLogs([]);
    setProgress(0);
    setCurrentStage("");
    setShowLoading(false);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col">
        {!showLoading ? (
          <>
            <div className="flex items-center justify-between p-6 border-b border-gray-200 dark:border-gray-800">
              <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
                Create New Project
              </h2>
              <button
                onClick={handleClose}
                className="p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors"
                disabled={isCreating}
              >
                <X className="w-5 h-5 text-gray-500 dark:text-gray-400" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto flex-1">
              <div className="space-y-6">
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    Project Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g Procurement Software"
                    className="w-full px-4 py-2 border border-gray-300 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-500 dark:focus:ring-gray-400"
                    disabled={isCreating}
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    Description
                  </label>
                  <textarea
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Describe what you want to build..."
                    rows={4}
                    className="w-full px-4 py-2 border border-gray-300 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-500 dark:focus:ring-gray-400 resize-none"
                    disabled={isCreating}
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    Category <span className="text-red-500">*</span>
                  </label>
                  <div className="grid grid-cols-3 gap-3 max-h-64 overflow-y-auto">
                    {categories.map((category) => (
                      <button
                        key={category.id}
                        onClick={() => setSelectedCategory(category.id)}
                        disabled={isCreating}
                        className={`p-4 rounded-lg border-2 transition-all ${selectedCategory === category.id
                          ? "border-gray-900 dark:border-white bg-gray-50 dark:bg-gray-800"
                          : "border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600"
                          }`}
                      >
                        <div className="flex items-center justify-center w-10 h-10 rounded-lg bg-gradient-to-br from-[var(--guru-accent)] to-[var(--guru-glow)] text-white mb-1 mx-auto">
                          <category.icon className="w-5 h-5" />
                        </div>
                        <div className="text-sm font-medium text-gray-900 dark:text-white">
                          {category.name}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 p-6 border-t border-gray-200 dark:border-gray-800">
              <button
                onClick={handleClose}
                disabled={isCreating}
                className="px-4 py-2 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                onClick={handleCreate}
                disabled={!name.trim() || !selectedCategory || isCreating}
                className="px-6 py-2 bg-gray-900 dark:bg-white text-white dark:text-gray-900 rounded-lg hover:bg-gray-800 dark:hover:bg-gray-100 transition-colors disabled:opacity-50 disabled:cursor-not-allowed font-medium"
              >
                {isCreating ? "Creating..." : "Create Project"}
              </button>
            </div>
          </>
        ) : (
          <div className="flex flex-col h-full">
            <div className="flex items-center justify-between p-6 border-b border-gray-200 dark:border-gray-800">
              <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
                Creating Project...
              </h2>
              <div className="w-6 h-6 border-2 border-gray-300 dark:border-gray-600 border-t-gray-900 dark:border-t-white rounded-full animate-spin" />
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              <div className="mb-6">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                    {currentStage || "Initializing..."}
                  </span>
                  <span className="text-sm text-gray-500 dark:text-gray-400">
                    {progress}%
                  </span>
                </div>
                <div className="w-full h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gray-900 dark:bg-white transition-all duration-300"
                    style={{ width: `${progress}%` }}
                  />
                </div>
              </div>

              <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-4 font-mono text-sm">
                <div className="space-y-1 max-h-96 overflow-y-auto">
                  {logs.length === 0 ? (
                    <div className="text-gray-400 dark:text-gray-500">
                      Waiting for logs...
                    </div>
                  ) : (
                    logs.map((log, index) => (
                      <div
                        key={index}
                        className={`${log.startsWith("ERROR")
                          ? "text-red-600 dark:text-red-400"
                          : "text-gray-700 dark:text-gray-300"
                          }`}
                      >
                        {log}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
