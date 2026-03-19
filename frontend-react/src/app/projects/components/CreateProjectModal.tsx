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
  Sparkles,
  ArrowLeft,
  ArrowRight,
  Shield,
  LayoutDashboard,
  Languages,
  Bell,
  Pencil,
  Layers,
} from "lucide-react";
import { API_BASE_URL, getAuthHeaders } from "@/lib/backend/api";

interface CreateProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultCategory?: string;
  onProjectCreated?: (containerId: string, projectId: string) => void;
}

// --- App Template definitions ---
interface AppTemplate {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  icon: LucideIcon;
  category: string;
  prompt: string;
}

const appTemplates: AppTemplate[] = [
  {
    id: "order-management",
    name: "Order Management",
    subtitle: "Order Management System",
    description: "Products, customers, orders with dashboard stats",
    icon: ShoppingCart,
    category: "orders",
    prompt: `Build a full-stack Order Management application with the following features:

**Entities:**
- Product (name, sku, price, stock, category, description, image_url)
- Customer (name, email, phone, address, company)
- Order (order_number, customer_id, status, total_amount, notes, order_date)
- OrderItem (order_id, product_id, quantity, unit_price, subtotal)

**Backend API endpoints:**
- CRUD for all entities
- GET /api/orders with filters by status, customer, date range
- GET /api/dashboard/stats (total orders, revenue, best-selling products)
- Auto-generate order_number (ORD-YYYYMMDD-XXX)
- Automatically calculate total_amount from OrderItems

**Frontend pages:**
- Dashboard: overview statistics (cards + charts)
- Products: list + add/edit form
- Customers: list + add/edit form
- Orders: list + create new order (select customer, add products, auto-calc total)
- Order Detail: view order details + item list

**UI:** shadcn/ui components, Tailwind CSS, responsive layout, sidebar navigation`,
  },
  {
    id: "ecommerce-mini",
    name: "E-commerce Mini",
    subtitle: "Mini E-commerce Platform",
    description: "Product catalog, shopping cart, checkout flow",
    icon: Package,
    category: "orders",
    prompt: `Build a full-stack Mini E-commerce application with the following features:

**Entities:**
- Category (name, slug, description, image_url)
- Product (name, slug, price, compare_price, stock, category_id, description, images, featured)
- User (name, email, phone, address, role)
- Cart (user_id, status)
- CartItem (cart_id, product_id, quantity)
- Order (user_id, status, total, shipping_address, payment_method, notes)
- OrderItem (order_id, product_id, quantity, price)

**Backend API endpoints:**
- CRUD for all entities
- GET /api/products with filters by category, price range, search, sort
- GET /api/products/featured — featured products
- POST /api/cart/add, DELETE /api/cart/remove, GET /api/cart
- POST /api/checkout — create order from cart
- GET /api/orders/my — user's orders

**Frontend pages:**
- Home: banner + featured products + categories
- Catalog: product grid + sidebar filter (category, price range, search)
- Product Detail: images, description, price, Add to Cart button
- Cart: item list, quantity +/-, total amount, Checkout button
- Checkout: address form + payment method selection
- My Orders: order history

**UI:** shadcn/ui, Tailwind CSS, responsive, modern e-commerce layout`,
  },
  {
    id: "inventory",
    name: "Inventory System",
    subtitle: "Inventory Management System",
    description: "Warehouse, stock tracking, import/export logs",
    icon: Warehouse,
    category: "warehouse",
    prompt: `Build a full-stack Inventory Management application with the following features:

**Entities:**
- Warehouse (name, location, capacity, manager)
- Category (name, description)
- Product (name, sku, category_id, unit, min_stock, description)
- StockEntry (product_id, warehouse_id, quantity, type [import/export], reference_no, notes, created_at)
- Supplier (name, email, phone, address, contact_person)

**Backend API endpoints:**
- CRUD for all entities
- GET /api/stock/current — current stock levels (group by product + warehouse)
- GET /api/stock/low — products below minimum stock level
- POST /api/stock/import — stock import (create StockEntry type=import)
- POST /api/stock/export — stock export (create StockEntry type=export, validate quantity)
- GET /api/dashboard/stats — total products, total warehouse value, low stock alerts

**Frontend pages:**
- Dashboard: overview statistics + low stock alerts
- Products: product list + current stock levels
- Stock In/Out: stock import/export form
- Stock History: import/export history + filter by date, product
- Warehouses: warehouse management
- Suppliers: supplier management

**UI:** shadcn/ui, Tailwind CSS, responsive, sidebar navigation`,
  },
  {
    id: "custom",
    name: "Custom App",
    subtitle: "Describe Your Own",
    description: "Describe your own app idea",
    icon: Pencil,
    category: "",
    prompt: "",
  },
];

// --- Advanced Options ---
interface AdvancedOption {
  id: string;
  label: string;
  icon: LucideIcon;
  promptAddition: string;
}

const advancedOptions: AdvancedOption[] = [
  {
    id: "auth",
    label: "Authentication (JWT)",
    icon: Shield,
    promptAddition: "\n\n**Authentication:** Add JWT authentication with login/register, API protection middleware, and role-based access control (admin/user).",
  },
  {
    id: "dashboard",
    label: "Dashboard Stats",
    icon: LayoutDashboard,
    promptAddition: "\n\n**Dashboard:** Add a Dashboard page with charts (bar chart, line chart, pie chart) using Recharts, and KPI stat cards.",
  },
  {
    id: "i18n",
    label: "Multi-language (i18n)",
    icon: Languages,
    promptAddition: "\n\n**i18n:** Support multiple languages (Vietnamese + English) with a language switcher in the header.",
  },
  {
    id: "notifications",
    label: "Real-time Notifications",
    icon: Bell,
    promptAddition: "\n\n**Notifications:** Add a real-time notification system with a notification bell icon and toast notifications for important actions.",
  },
];

// --- Category list (unchanged from original) ---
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
  { id: "other", name: "Other", icon: Layers },
];

const autoDetectCategory = (prompt: string): string => {
  const lower = prompt.toLowerCase();
  // More specific patterns first to avoid false matches
  if (/invoice|bill|receipt|accounting/.test(lower)) return "invoice";
  if (/warehouse|storage|location|bin/.test(lower)) return "warehouse";
  if (/procure|supplier|vendor|purchase order/.test(lower)) return "procurement";
  if (/manufactur|production|assembly|bom/.test(lower)) return "manufacturing";
  if (/maintenance|repair|asset|equipment/.test(lower)) return "maintenance";
  if (/inventory|stock|product|sku/.test(lower)) return "inventory";
  if (/order|payment|checkout|cart|purchase/.test(lower)) return "orders";
  if (/customer|client|crm|contact|lead/.test(lower)) return "crm";
  if (/analytics|report|dashboard|chart|metric/.test(lower)) return "analytics";
  return "other";
};

const suggestProjectName = (prompt: string): string => {
  const words = prompt.trim().split(/\s+/).slice(0, 5).join(" ");
  return words.length > 40 ? words.slice(0, 40) + "..." : words;
};

export const CreateProjectModal = ({
  isOpen,
  onClose,
  defaultCategory,
  onProjectCreated,
}: CreateProjectModalProps) => {
  const navigate = useNavigate();

  // Step management: 1 = template selection, 2 = project details
  const [step, setStep] = useState<1 | 2>(1);
  const [selectedTemplate, setSelectedTemplate] = useState<AppTemplate | null>(null);
  const [selectedOptions, setSelectedOptions] = useState<Set<string>>(new Set());
  const [customPrompt, setCustomPrompt] = useState("");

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

  // Build the final prompt from template + options
  const buildFinalPrompt = (): string => {
    if (!selectedTemplate) return customPrompt;
    if (selectedTemplate.id === "custom") return customPrompt;

    let prompt = selectedTemplate.prompt;
    for (const optId of selectedOptions) {
      const opt = advancedOptions.find((o) => o.id === optId);
      if (opt) {
        prompt += opt.promptAddition;
      }
    }
    return prompt;
  };

  const handleTemplateSelect = (template: AppTemplate) => {
    setSelectedTemplate(template);
    if (template.id !== "custom") {
      setName(template.name);
      setDescription(template.description);
      if (template.category) {
        setSelectedCategory(template.category);
      }
    } else {
      setName("");
      setDescription("");
    }
    setStep(2);
  };

  const toggleOption = (optId: string) => {
    setSelectedOptions((prev) => {
      const next = new Set(prev);
      if (next.has(optId)) {
        next.delete(optId);
      } else {
        next.add(optId);
      }
      return next;
    });
  };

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
          if (line.startsWith(":")) continue; // keepalive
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

                setTimeout(() => {
                  onProjectCreated?.(parsed.containerId, parsed.projectId);
                  handleClose();
                  const finalPrompt = buildFinalPrompt();
                  const promptParam = finalPrompt ? `?prompt=${encodeURIComponent(finalPrompt)}` : "";
                  navigate(`/projects/${parsed.containerId}${promptParam}`);
                }, 1000);
              } else if (parsed.type === "error") {
                throw new Error(parsed.error);
              }
            } catch (e) {
              if (e instanceof Error && e.message.startsWith("Export") === false) {
                console.error("Failed to parse SSE data:", data, e);
              }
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
    setStep(1);
    setSelectedTemplate(null);
    setSelectedOptions(new Set());
    setCustomPrompt("");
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
      <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-hidden flex flex-col">
        {showLoading ? (
          /* ---- Loading View ---- */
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
                        className={`${
                          log.startsWith("ERROR")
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
        ) : step === 1 ? (
          /* ---- Step 1: Choose how to start ---- */
          <>
            <div className="flex items-center justify-between p-6 border-b border-gray-200 dark:border-gray-800">
              <div className="flex items-center gap-3">
                <div className="flex items-center justify-center w-9 h-9 rounded-lg bg-gradient-to-br from-[var(--guru-accent)] to-[var(--guru-glow)] text-white">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
                    Create New App
                  </h2>
                  <p className="text-sm text-gray-500 dark:text-gray-400">
                    Describe your idea or start from a template
                  </p>
                </div>
              </div>
              <button onClick={handleClose} className="p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors">
                <X className="w-5 h-5 text-gray-500 dark:text-gray-400" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto flex-1">
              {/* Freeform input — primary action */}
              <div className="mb-6">
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  What do you want to build?
                </label>
                <textarea
                  value={customPrompt}
                  onChange={(e) => setCustomPrompt(e.target.value)}
                  placeholder="e.g. An inventory management app to track products across multiple warehouses, with import/export logs and low-stock alerts..."
                  rows={4}
                  className="w-full px-4 py-3 border border-gray-300 dark:border-gray-700 rounded-xl bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[var(--guru-accent)] resize-none text-sm"
                  autoFocus
                />
              </div>

              {/* Quick templates — secondary action */}
              <div>
                <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-3">
                  Or start from a template
                </p>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                  {appTemplates.filter(t => t.id !== "custom").map((template) => (
                    <button
                      key={template.id}
                      onClick={() => handleTemplateSelect(template)}
                      className="group flex flex-col items-center gap-2 p-3 rounded-xl border border-gray-200 dark:border-gray-700/50 hover:border-gray-400 dark:hover:border-gray-500 hover:shadow-md transition-all text-center"
                    >
                      <div className="flex items-center justify-center w-10 h-10 rounded-lg bg-gradient-to-br from-[var(--guru-accent)] to-[var(--guru-glow)] text-white">
                        <template.icon className="w-5 h-5" />
                      </div>
                      <span className="text-xs font-medium text-gray-700 dark:text-gray-300">
                        {template.name}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Footer with direct create button */}
            <div className="flex items-center justify-end gap-3 p-6 border-t border-gray-200 dark:border-gray-800">
              <button onClick={handleClose} className="px-4 py-2 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors">
                Cancel
              </button>
              <button
                onClick={() => {
                  if (customPrompt.trim()) {
                    setSelectedTemplate(appTemplates.find(t => t.id === "custom") || null);
                    if (!selectedCategory) {
                      setSelectedCategory(autoDetectCategory(customPrompt));
                    }
                    if (!name.trim()) {
                      setName(suggestProjectName(customPrompt));
                    }
                    setStep(2);
                  }
                }}
                disabled={!customPrompt.trim()}
                className="px-6 py-2 bg-gray-900 dark:bg-white text-white dark:text-gray-900 rounded-lg hover:bg-gray-800 dark:hover:bg-gray-100 transition-colors disabled:opacity-50 disabled:cursor-not-allowed font-medium flex items-center gap-2"
              >
                <Sparkles className="w-4 h-4" />
                Next
              </button>
            </div>
          </>
        ) : (
          /* ---- Step 2: Project Details + Options ---- */
          <>
            <div className="flex items-center justify-between p-6 border-b border-gray-200 dark:border-gray-800">
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setStep(1)}
                  className="p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors"
                >
                  <ArrowLeft className="w-5 h-5 text-gray-500 dark:text-gray-400" />
                </button>
                <div>
                  <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
                    {selectedTemplate?.id === "custom"
                      ? "Custom App"
                      : selectedTemplate?.name || "Project Details"}
                  </h2>
                  <p className="text-sm text-gray-500 dark:text-gray-400">
                    {selectedTemplate?.id === "custom"
                      ? "Describe your app idea"
                      : "Configure your app settings"}
                  </p>
                </div>
              </div>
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
                {/* Project Name */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    Project Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Order Management System"
                    className="w-full px-4 py-2 border border-gray-300 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-500 dark:focus:ring-gray-400"
                    disabled={isCreating}
                  />
                </div>

                {/* Custom prompt for "Custom" template */}
                {selectedTemplate?.id === "custom" && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                      App Description <span className="text-red-500">*</span>
                    </label>
                    <textarea
                      value={customPrompt}
                      onChange={(e) => setCustomPrompt(e.target.value)}
                      placeholder="Describe the app you want to build... e.g. Build an order management app for a retail store with dashboard, product management, customers..."
                      rows={6}
                      className="w-full px-4 py-2 border border-gray-300 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-500 dark:focus:ring-gray-400 resize-none"
                      disabled={isCreating}
                    />
                  </div>
                )}

                {/* Description (for non-custom) */}
                {selectedTemplate?.id !== "custom" && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                      Description
                    </label>
                    <textarea
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Additional notes about your project..."
                      rows={3}
                      className="w-full px-4 py-2 border border-gray-300 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-500 dark:focus:ring-gray-400 resize-none"
                      disabled={isCreating}
                    />
                  </div>
                )}

                {/* Category */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    Category <span className="text-red-500">*</span>
                  </label>
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                    {categories.map((category) => (
                      <button
                        key={category.id}
                        onClick={() => setSelectedCategory(category.id)}
                        disabled={isCreating}
                        className={`p-3 rounded-lg border-2 transition-all text-center ${
                          selectedCategory === category.id
                            ? "border-gray-900 dark:border-white bg-gray-50 dark:bg-gray-800"
                            : "border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600"
                        }`}
                      >
                        <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-gradient-to-br from-[var(--guru-accent)] to-[var(--guru-glow)] text-white mb-1 mx-auto">
                          <category.icon className="w-4 h-4" />
                        </div>
                        <div className="text-xs font-medium text-gray-900 dark:text-white truncate">
                          {category.name}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Advanced Options */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">
                    Advanced Options
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {advancedOptions.map((opt) => (
                      <button
                        key={opt.id}
                        onClick={() => toggleOption(opt.id)}
                        disabled={isCreating}
                        className={`flex items-center gap-3 p-3 rounded-lg border-2 transition-all text-left ${
                          selectedOptions.has(opt.id)
                            ? "border-gray-900 dark:border-white bg-gray-50 dark:bg-gray-800"
                            : "border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600"
                        }`}
                      >
                        <div
                          className={`w-5 h-5 rounded border-2 flex items-center justify-center shrink-0 transition-colors ${
                            selectedOptions.has(opt.id)
                              ? "border-gray-900 dark:border-white bg-gray-900 dark:bg-white"
                              : "border-gray-300 dark:border-gray-600"
                          }`}
                        >
                          {selectedOptions.has(opt.id) && (
                            <CheckCircle className="w-3 h-3 text-white dark:text-gray-900" />
                          )}
                        </div>
                        <opt.icon className="w-4 h-4 text-gray-500 dark:text-gray-400 shrink-0" />
                        <span className="text-sm font-medium text-gray-900 dark:text-white">
                          {opt.label}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 p-6 border-t border-gray-200 dark:border-gray-800">
              <button
                onClick={() => setStep(1)}
                disabled={isCreating}
                className="px-4 py-2 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors disabled:opacity-50"
              >
                Back
              </button>
              <button
                onClick={handleCreate}
                disabled={
                  !name.trim() ||
                  !selectedCategory ||
                  isCreating ||
                  (selectedTemplate?.id === "custom" && !customPrompt.trim())
                }
                className="px-6 py-2 bg-gray-900 dark:bg-white text-white dark:text-gray-900 rounded-lg hover:bg-gray-800 dark:hover:bg-gray-100 transition-colors disabled:opacity-50 disabled:cursor-not-allowed font-medium flex items-center gap-2"
              >
                <Sparkles className="w-4 h-4" />
                {isCreating ? "Creating..." : "Create"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
