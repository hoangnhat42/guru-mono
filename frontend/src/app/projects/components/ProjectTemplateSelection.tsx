"use client";

import { useState } from "react";
import { CreateProjectModal } from "./CreateProjectModal";
import {
  Package,
  Warehouse,
  Receipt,
  BarChart3,
  Users,
  ShoppingCart,
  Settings,
  CheckCircle,
  Wrench,
  TrendingUp,
  LucideIcon,
} from "lucide-react";

interface ProjectTemplate {
  id: string;
  name: string;
  description: string;
  icon: LucideIcon;
}

const templates: ProjectTemplate[] = [
  {
    id: "procurement",
    name: "Procurement System",
    description: "Supplier management, PO, approvals",
    icon: Package,
  },
  {
    id: "warehouse",
    name: "Warehouse Management",
    description: "Inventory tracking, stock movements",
    icon: Warehouse,
  },
  {
    id: "invoice",
    name: "Invoice Management",
    description: "Invoicing, payments, tracking",
    icon: Receipt,
  },
  {
    id: "inventory",
    name: "Inventory",
    description: "Stock management and tracking",
    icon: BarChart3,
  },
  {
    id: "crm",
    name: "CRM",
    description: "Customer relationship management",
    icon: Users,
  },
  {
    id: "orders",
    name: "Orders",
    description: "Order processing and fulfillment",
    icon: ShoppingCart,
  },
  {
    id: "manufacturing",
    name: "Manufacturing",
    description: "Production planning and control",
    icon: Settings,
  },
  {
    id: "quality",
    name: "Quality",
    description: "Quality assurance and control",
    icon: CheckCircle,
  },
  {
    id: "maintenance",
    name: "Maintenance",
    description: "Equipment maintenance tracking",
    icon: Wrench,
  },
  {
    id: "analytics",
    name: "Analytics",
    description: "Business intelligence and reporting",
    icon: TrendingUp,
  },
];

interface ProjectTemplateSelectionProps {
  onProjectCreated?: () => void;
}

export const ProjectTemplateSelection = ({
  onProjectCreated,
}: ProjectTemplateSelectionProps) => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(
    null
  );

  const handleTemplateClick = (templateId: string) => {
    setSelectedCategory(templateId);
    setIsModalOpen(true);
  };

  const handleCreateClick = () => {
    setSelectedCategory(null);
    setIsModalOpen(true);
  };

  const handleClose = () => {
    setIsModalOpen(false);
    setSelectedCategory(null);
  };

  const handleProjectCreated = () => {
    handleClose();
    onProjectCreated?.();
  };

  return (
    <>
      <div className="text-center mb-10">
        <h1
          style={{ fontFamily: "Suisse" }}
          className="text-3xl font-semibold mb-3 bg-gradient-to-r from-gray-900 via-gray-700 to-gray-500 dark:from-white dark:via-gray-100 dark:to-gray-300 bg-clip-text text-transparent"
        >
          What would you like to build?
        </h1>
        <p className="text-gray-500 dark:text-gray-400 text-sm">
          Choose a system type to get started with pre-configured templates.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-8">
        {templates.map((template) => (
          <button
            key={template.id}
            onClick={() => handleTemplateClick(template.id)}
            className="group relative bg-white dark:bg-gray-900/30 border border-gray-200 dark:border-gray-700/30 rounded-xl p-6 hover:border-gray-300 dark:hover:border-gray-600 hover:shadow-lg transition-all duration-300 text-left"
          >
            <div className="flex items-start gap-4">
              <div className="flex items-center justify-center w-12 h-12 rounded-xl bg-gradient-to-br from-[var(--guru-accent)] to-[var(--guru-glow)] text-white">
                <template.icon className="w-6 h-6" />
              </div>
              <div className="flex-1">
                <h3 className="font-semibold text-gray-900 dark:text-white mb-1 group-hover:text-gray-700 dark:group-hover:text-gray-200 transition-colors">
                  {template.name}
                </h3>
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
        defaultCategory={selectedCategory || undefined}
        onProjectCreated={handleProjectCreated}
      />
    </>
  );
};
