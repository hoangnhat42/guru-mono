"use client";

import { useState, useEffect, useRef } from "react";
import { ChevronDown, Search, Plus, RotateCcw, Check } from "lucide-react";
import { API_BASE_URL } from "@/lib/api/client";
import { toast } from "react-hot-toast";

interface Version {
  id: string;
  version: number;
  name: string;
  createdAt: string;
  fileCount: number;
}

interface VersionSelectorProps {
  projectId: string;
}

export function VersionSelector({ projectId }: VersionSelectorProps) {
  const [versions, setVersions] = useState<Version[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [currentVersion, setCurrentVersion] = useState<string>("Latest");
  const [isCreating, setIsCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [showCreateInput, setShowCreateInput] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Load versions
  useEffect(() => {
    if (!isOpen) return;
    async function load() {
      try {
        const res = await fetch(`${API_BASE_URL}/api/v1/projects/${projectId}/versions`);
        const data = await res.json();
        setVersions(data.data || []);
      } catch {}
    }
    load();
  }, [isOpen, projectId]);

  // Close on outside click
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setShowCreateInput(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  const filteredVersions = versions.filter(
    (v) => v.name.toLowerCase().includes(search.toLowerCase())
  );

  const handleRestore = async (version: Version) => {
    try {
      toast.loading("Restoring version...", { id: "restore" });
      const res = await fetch(
        `${API_BASE_URL}/api/v1/projects/${projectId}/versions/${version.id}/restore`,
        { method: "POST" }
      );
      if (!res.ok) throw new Error("Failed to restore");
      setCurrentVersion(version.name);
      setIsOpen(false);
      toast.success(`Restored to ${version.name}`, { id: "restore" });
    } catch {
      toast.error("Failed to restore version", { id: "restore" });
    }
  };

  const handleCreate = async () => {
    if (isCreating) return;
    setIsCreating(true);
    try {
      const name = newName.trim() || undefined;
      const res = await fetch(
        `${API_BASE_URL}/api/v1/projects/${projectId}/versions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name }),
        }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to create");
      }
      const data = await res.json();
      setCurrentVersion(data.data.name);
      setNewName("");
      setShowCreateInput(false);
      toast.success(`Created ${data.data.name}`);
      // Refresh list
      const listRes = await fetch(`${API_BASE_URL}/api/v1/projects/${projectId}/versions`);
      const listData = await listRes.json();
      setVersions(listData.data || []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create version");
    } finally {
      setIsCreating(false);
    }
  };

  const formatDate = (date: string) => {
    const d = new Date(date);
    const now = new Date();
    const diff = now.getTime() - d.getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    return `${days}d ago`;
  };

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center gap-1.5 px-3 py-1.5 bg-zinc-800/60 hover:bg-zinc-700/60 border border-zinc-700/50 rounded-lg text-xs font-medium text-zinc-300 hover:text-white transition-all"
      >
        {currentVersion}
        <ChevronDown size={12} className={`transition-transform ${isOpen ? "rotate-180" : ""}`} />
      </button>

      {isOpen && (
        <div className="absolute right-0 top-full mt-1 w-72 bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl z-50 overflow-hidden">
          {/* Search */}
          <div className="p-2 border-b border-zinc-800">
            <div className="flex items-center gap-2 px-2 py-1.5 bg-zinc-800 rounded-lg">
              <Search size={14} className="text-zinc-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search versions..."
                className="bg-transparent text-sm text-white placeholder-zinc-500 outline-none flex-1"
                autoFocus
              />
            </div>
          </div>

          {/* Version list */}
          <div className="max-h-64 overflow-y-auto">
            {filteredVersions.length === 0 ? (
              <div className="px-4 py-6 text-center text-zinc-500 text-sm">
                No versions yet
              </div>
            ) : (
              filteredVersions.map((v) => (
                <button
                  key={v.id}
                  onClick={() => handleRestore(v)}
                  className="w-full flex items-center justify-between px-4 py-3 hover:bg-zinc-800 transition-colors text-left"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-white">{v.name}</span>
                      {currentVersion === v.name && (
                        <Check size={12} className="text-green-400" />
                      )}
                    </div>
                    <span className="text-xs text-zinc-500">{formatDate(v.createdAt)}</span>
                  </div>
                  <RotateCcw size={14} className="text-zinc-500 opacity-0 group-hover:opacity-100" />
                </button>
              ))
            )}
          </div>

          {/* Create version */}
          <div className="p-2 border-t border-zinc-800">
            {showCreateInput ? (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Version name (optional)"
                  className="flex-1 px-2 py-1.5 bg-zinc-800 rounded-lg text-sm text-white placeholder-zinc-500 outline-none border border-zinc-700 focus:border-blue-500"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleCreate();
                    if (e.key === "Escape") setShowCreateInput(false);
                  }}
                  autoFocus
                />
                <button
                  onClick={handleCreate}
                  disabled={isCreating}
                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 rounded-lg text-xs font-medium text-white disabled:opacity-50"
                >
                  {isCreating ? "..." : "Save"}
                </button>
              </div>
            ) : (
              <button
                onClick={() => setShowCreateInput(true)}
                className="w-full flex items-center gap-2 px-3 py-2 text-sm text-blue-400 hover:bg-zinc-800 rounded-lg transition-colors"
              >
                <Plus size={14} />
                Save current version
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
