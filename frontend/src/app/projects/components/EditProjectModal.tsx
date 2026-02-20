"use client";

import { useState, useEffect } from "react";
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
    Pencil,
} from "lucide-react";
import { updateProject } from "@/lib/backend/api";
import toast from "react-hot-toast";

interface EditProjectModalProps {
    isOpen: boolean;
    onClose: () => void;
    containerId: string;
    currentName: string;
    currentDescription?: string;
    currentCategory?: string;
    onProjectUpdated?: (data: {
        name: string;
        description?: string;
        category: string;
    }) => void;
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

export const EditProjectModal = ({
    isOpen,
    onClose,
    containerId,
    currentName,
    currentDescription,
    currentCategory,
    onProjectUpdated,
}: EditProjectModalProps) => {
    const [name, setName] = useState(currentName);
    const [description, setDescription] = useState(currentDescription || "");
    const [selectedCategory, setSelectedCategory] = useState(
        currentCategory || "general"
    );
    const [isSaving, setIsSaving] = useState(false);

    // Sync when props change (modal reopened)
    useEffect(() => {
        if (isOpen) {
            setName(currentName);
            setDescription(currentDescription || "");
            setSelectedCategory(currentCategory || "general");
        }
    }, [isOpen, currentName, currentDescription, currentCategory]);

    const hasChanges =
        name !== currentName ||
        description !== (currentDescription || "") ||
        selectedCategory !== (currentCategory || "general");

    const handleSave = async () => {
        if (!name.trim()) return;
        setIsSaving(true);

        try {
            const updates: { name?: string; description?: string; category?: string } = {};
            if (name !== currentName) updates.name = name.trim();
            if (description !== (currentDescription || ""))
                updates.description = description.trim();
            if (selectedCategory !== (currentCategory || "general"))
                updates.category = selectedCategory;

            const response = await updateProject(containerId, updates);

            if (response.success) {
                toast.success("Project updated successfully");
                onProjectUpdated?.({
                    name: response.project.name,
                    description: response.project.description,
                    category: response.project.category,
                });
                onClose();
            }
        } catch (error) {
            console.error("Failed to update project:", error);
            toast.error("Failed to update project. Please try again.");
        } finally {
            setIsSaving(false);
        }
    };

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <div
                className="bg-white dark:bg-gray-900 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col border border-gray-200 dark:border-gray-800"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="flex items-center justify-between p-6 border-b border-gray-200 dark:border-gray-800">
                    <div className="flex items-center gap-3">
                        <div className="w-9 h-9 bg-gradient-to-br from-[var(--guru-accent)] to-[var(--guru-glow)] rounded-lg flex items-center justify-center shadow-sm">
                            <Pencil className="w-4 h-4 text-white" />
                        </div>
                        <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
                            Edit Project
                        </h2>
                    </div>
                    <button
                        onClick={onClose}
                        className="p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors"
                        disabled={isSaving}
                    >
                        <X className="w-5 h-5 text-gray-500 dark:text-gray-400" />
                    </button>
                </div>

                {/* Body */}
                <div className="p-6 overflow-y-auto flex-1">
                    <div className="space-y-6">
                        {/* Name */}
                        <div>
                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                Project Name <span className="text-red-500">*</span>
                            </label>
                            <input
                                type="text"
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                placeholder="e.g Procurement Software"
                                className="w-full px-4 py-2.5 border border-gray-300 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[var(--guru-accent)]/50 focus:border-[var(--guru-accent)] transition-all"
                                disabled={isSaving}
                            />
                        </div>

                        {/* Description */}
                        <div>
                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                Description
                            </label>
                            <textarea
                                value={description}
                                onChange={(e) => setDescription(e.target.value)}
                                placeholder="Describe what this project does..."
                                rows={3}
                                className="w-full px-4 py-2.5 border border-gray-300 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[var(--guru-accent)]/50 focus:border-[var(--guru-accent)] resize-none transition-all"
                                disabled={isSaving}
                            />
                        </div>

                        {/* Category */}
                        <div>
                            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                Category
                            </label>
                            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                                {categories.map((category) => (
                                    <button
                                        key={category.id}
                                        onClick={() => setSelectedCategory(category.id)}
                                        disabled={isSaving}
                                        className={`p-3 rounded-lg border-2 transition-all text-center ${selectedCategory === category.id
                                            ? "border-[var(--guru-accent)] bg-[var(--guru-accent)]/5 dark:bg-[var(--guru-accent)]/10 shadow-sm"
                                            : "border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600"
                                            }`}
                                    >
                                        <div
                                            className={`flex items-center justify-center w-8 h-8 rounded-lg mx-auto mb-1.5 ${selectedCategory === category.id
                                                ? "bg-gradient-to-br from-[var(--guru-accent)] to-[var(--guru-glow)] text-white"
                                                : "bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400"
                                                }`}
                                        >
                                            <category.icon className="w-4 h-4" />
                                        </div>
                                        <div className="text-xs font-medium text-gray-900 dark:text-white truncate">
                                            {category.name}
                                        </div>
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>

                {/* Footer */}
                <div className="flex items-center justify-end gap-3 p-6 border-t border-gray-200 dark:border-gray-800">
                    <button
                        onClick={onClose}
                        disabled={isSaving}
                        className="px-4 py-2 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors disabled:opacity-50"
                    >
                        Cancel
                    </button>
                    <button
                        onClick={handleSave}
                        disabled={!name.trim() || !hasChanges || isSaving}
                        className="px-6 py-2 bg-gradient-to-r from-[var(--guru-accent)] to-[var(--guru-glow)] text-white rounded-lg hover:opacity-90 transition-all disabled:opacity-50 disabled:cursor-not-allowed font-medium shadow-sm"
                    >
                        {isSaving ? (
                            <span className="flex items-center gap-2">
                                <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                Saving...
                            </span>
                        ) : (
                            "Save Changes"
                        )}
                    </button>
                </div>
            </div>
        </div>
    );
};
