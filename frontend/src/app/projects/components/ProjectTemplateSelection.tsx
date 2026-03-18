import { useState } from "react";
import { CreateProjectModal } from "./CreateProjectModal";
import {
  Package,
  Warehouse,
  ShoppingCart,
  Pencil,
  Sparkles,
  LucideIcon,
} from "lucide-react";

interface QuickTemplate {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  icon: LucideIcon;
  gradient: string;
}

const quickTemplates: QuickTemplate[] = [
  {
    id: "order-management",
    name: "Order Management",
    subtitle: "Order Management System",
    description: "Products, customers, orders with dashboard stats",
    icon: ShoppingCart,
    gradient: "from-blue-500 to-indigo-600",
  },
  {
    id: "ecommerce-mini",
    name: "E-commerce Mini",
    subtitle: "Mini E-commerce Platform",
    description: "Product catalog, shopping cart, checkout flow",
    icon: Package,
    gradient: "from-emerald-500 to-teal-600",
  },
  {
    id: "inventory",
    name: "Inventory System",
    subtitle: "Inventory Management System",
    description: "Warehouse, stock tracking, import/export logs",
    icon: Warehouse,
    gradient: "from-amber-500 to-orange-600",
  },
  {
    id: "custom",
    name: "Custom App",
    subtitle: "Describe Your Own",
    description: "Describe your own app idea from scratch",
    icon: Pencil,
    gradient: "from-purple-500 to-pink-600",
  },
];

interface ProjectTemplateSelectionProps {
  onProjectCreated?: () => void;
}

export const ProjectTemplateSelection = ({
  onProjectCreated,
}: ProjectTemplateSelectionProps) => {
  const [isModalOpen, setIsModalOpen] = useState(false);

  const handleTemplateClick = () => {
    setIsModalOpen(true);
  };

  const handleClose = () => {
    setIsModalOpen(false);
  };

  const handleProjectCreated = () => {
    handleClose();
    onProjectCreated?.();
  };

  return (
    <>
      <div className="text-center mb-10">
        <div className="flex items-center justify-center gap-2 mb-3">
          <Sparkles className="w-6 h-6 text-[var(--guru-accent)]" />
          <h1 className="text-3xl font-semibold bg-gradient-to-r from-gray-900 via-gray-700 to-gray-500 dark:from-white dark:via-gray-100 dark:to-gray-300 bg-clip-text text-transparent">
            What would you like to build?
          </h1>
        </div>
        <p className="text-gray-500 dark:text-gray-400 text-sm">
          Choose a template to get started or describe your own app idea.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-3xl mx-auto mb-8">
        {quickTemplates.map((template) => (
          <button
            key={template.id}
            onClick={handleTemplateClick}
            className="group relative bg-white dark:bg-gray-900/30 border border-gray-200 dark:border-gray-700/30 rounded-xl p-6 hover:border-gray-300 dark:hover:border-gray-600 hover:shadow-lg transition-all duration-300 text-left"
          >
            <div className="flex items-start gap-4">
              <div
                className={`flex items-center justify-center w-12 h-12 rounded-xl bg-gradient-to-br ${template.gradient} text-white shrink-0`}
              >
                <template.icon className="w-6 h-6" />
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="font-semibold text-gray-900 dark:text-white mb-0.5 group-hover:text-gray-700 dark:group-hover:text-gray-200 transition-colors">
                  {template.name}
                </h3>
                <p className="text-xs text-gray-400 dark:text-gray-500 mb-1">
                  {template.subtitle}
                </p>
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  {template.description}
                </p>
              </div>
            </div>
          </button>
        ))}
      </div>

      <CreateProjectModal
        isOpen={isModalOpen}
        onClose={handleClose}
        onProjectCreated={handleProjectCreated}
      />
    </>
  );
};
