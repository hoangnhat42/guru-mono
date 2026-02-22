"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/hooks/useAuth";
import { Container, getContainers, startContainer, stopContainer, deleteContainer } from "@/lib/backend/api";
import toast from "react-hot-toast";
import {
  FiMessageSquare,
  FiFolder,
  FiSend,
  FiPlus,
  FiInfo,
  FiChevronUp,
  FiLogOut,
  FiUser,
  FiSidebar,
  FiFile,
  FiPlay,
  FiSquare,
  FiTrash2,
  FiSun,
  FiMoon,
} from "react-icons/fi";
import { useTheme } from "@/components/theme-provider";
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
} from "lucide-react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";

interface NavItemProps {
  href: string;
  icon: React.ReactNode;
  label: string;
  isActive?: boolean;
  isCollapsed?: boolean;
}

const NavItem = ({ href, icon, label, isActive, isCollapsed }: NavItemProps) => (
  <Link
    href={href}
    className={`flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all duration-200 group ${isActive
      ? "bg-[var(--guru-accent)] text-white shadow-lg shadow-[var(--guru-accent)]/25"
      : "text-[var(--muted-foreground)] hover:bg-[var(--glass-bg)] hover:text-[var(--foreground)]"
      } ${isCollapsed ? "justify-center" : ""}`}
    title={isCollapsed ? label : undefined}
  >
    <span className={`text-lg ${isActive ? "text-white" : "text-[var(--muted-foreground)] group-hover:text-[var(--foreground)]"}`}>
      {icon}
    </span>
    {!isCollapsed && <span className="text-sm font-medium">{label}</span>}
  </Link>
);

interface RecentChat {
  id: string;
  title: string;
}

interface LeftSidebarProps {
  onNewProject?: () => void;
  refreshKey?: number;
}

export const LeftSidebar = ({ onNewProject, refreshKey = 0 }: LeftSidebarProps) => {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const [recentChats] = useState<RecentChat[]>([]); // Empty for now
  const [projects, setProjects] = useState<Container[]>([]);
  const [internalRefreshKey, setInternalRefreshKey] = useState(0);
  const [isLoadingProjects, setIsLoadingProjects] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const { theme, resolvedTheme, setTheme } = useTheme();
  const [deleteDialog, setDeleteDialog] = useState<{ isOpen: boolean; project: Container | null }>({
    isOpen: false,
    project: null,
  });

  const getProjectIcon = (category?: string) => {
    switch (category) {
      case "procurement":
        return <Package className="w-4 h-4 text-[var(--muted-foreground)]" />;
      case "warehouse":
        return <Warehouse className="w-4 h-4 text-[var(--muted-foreground)]" />;
      case "invoice":
        return <Receipt className="w-4 h-4 text-[var(--muted-foreground)]" />;
      case "inventory":
        return <BarChart3 className="w-4 h-4 text-[var(--muted-foreground)]" />;
      case "crm":
        return <Users className="w-4 h-4 text-[var(--muted-foreground)]" />;
      case "orders":
        return <ShoppingCart className="w-4 h-4 text-[var(--muted-foreground)]" />;
      case "manufacturing":
        return <Settings className="w-4 h-4 text-[var(--muted-foreground)]" />;
      case "quality":
        return <CheckCircle className="w-4 h-4 text-[var(--muted-foreground)]" />;
      case "maintenance":
        return <Wrench className="w-4 h-4 text-[var(--muted-foreground)]" />;
      case "analytics":
        return <TrendingUp className="w-4 h-4 text-[var(--muted-foreground)]" />;
      default:
        return <FiFile className="w-4 h-4 text-[var(--muted-foreground)]" />;
    }
  };

  const isProjectsRoute = pathname.startsWith("/projects");
  const isDeploymentsRoute = pathname.startsWith("/deployments");

  const navItems = [
    { href: "/chat", icon: <FiMessageSquare />, label: "Chats", matchPaths: ["/", "/chat"] },
    { href: "/projects", icon: <FiFolder />, label: "Projects", matchPaths: ["/projects"] },
    { href: "/deployments", icon: <FiSend />, label: "Deployments", matchPaths: ["/deployments"] },
  ];

  const isNavItemActive = (matchPaths: string[]) => {
    return matchPaths.some((path) => pathname === path || pathname.startsWith(path + "/"));
  };

  // Fetch projects when on projects route
  useEffect(() => {
    if (!isProjectsRoute) return;

    const controller = new AbortController();
    let cancelled = false;

    const fetchProjects = async () => {
      setIsLoadingProjects(true);
      try {
        const data = await getContainers(controller.signal);
        if (!cancelled) setProjects(data);
      } catch (error) {
        if (!cancelled && !(error instanceof DOMException && error.name === "AbortError")) {
          console.error("Failed to fetch projects:", error);
        }
      } finally {
        if (!cancelled) setIsLoadingProjects(false);
      }
    };

    fetchProjects();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [isProjectsRoute, refreshKey, internalRefreshKey]);

  const handleLogout = async () => {
    setIsUserMenuOpen(false);
    await logout();
  };

  const handleNewProject = () => {
    if (onNewProject) {
      onNewProject();
    }
  };

  const handleProjectClick = (projectId: string) => {
    router.push(`/projects/${projectId}`);
  };

  const handleToggleStatus = async (e: React.MouseEvent, project: Container) => {
    e.stopPropagation();
    setActionLoading(project.id);
    const action = project.status === "running" ? "stop" : "start";
    try {
      if (project.status === "running") {
        await stopContainer(project.id);
        toast.success(`Project "${project.name}" stopped successfully`);
      } else {
        await startContainer(project.id);
        toast.success(`Project "${project.name}" started successfully`);
      }
      setInternalRefreshKey((k) => k + 1);
    } catch (error) {
      console.error("Failed to toggle container status:", error);
      toast.error(`Failed to ${action} project "${project.name}"`);
    } finally {
      setActionLoading(null);
    }
  };

  const handleDeleteProject = async (e: React.MouseEvent, project: Container) => {
    e.stopPropagation();
    setDeleteDialog({ isOpen: true, project });
  };

  const confirmDeleteProject = async () => {
    if (!deleteDialog.project) return;

    const project = deleteDialog.project;
    setActionLoading(project.id);
    setDeleteDialog({ isOpen: false, project: null });
    try {
      await deleteContainer(project.id);
      setProjects((prev) => prev.filter((p) => p.id !== project.id));
      toast.success(`Project "${project.name}" deleted successfully`);

      if (pathname === `/projects/${project.id}`) {
        router.push("/projects");
      }
    } catch (error) {
      console.error("Failed to delete project:", error);
      toast.error(`Failed to delete project "${project.name}"`);
    } finally {
      setActionLoading(null);
    }
  };

  return (
    <aside className={`${isCollapsed ? "w-[72px]" : "w-[260px]"} h-screen bg-[var(--background)] border-r border-gray-200 flex flex-col transition-all duration-300`}>
      {/* Header with Logo */}
      <div className={`p-4 flex items-center ${isCollapsed ? "justify-center" : "justify-between"}`}>
        {!isCollapsed && (
          <Link href="/chat" className="flex items-center gap-2">
            <img
              src="/guru-text.png"
              alt="GURU"
              className="h-12 w-full object-contain"
            />
          </Link>
        )}
        <button
          onClick={() => setIsCollapsed(!isCollapsed)}
          className="p-1.5 rounded-lg text-[var(--muted-foreground)] hover:bg-[var(--glass-bg)] hover:text-[var(--foreground)] transition-colors"
          title={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          <FiSidebar className="w-4 h-4" />
        </button>
      </div>

      {/* Navigation */}
      <nav className="px-3 space-y-1">
        {navItems.map((item) => (
          <NavItem
            key={item.href}
            href={item.href}
            icon={item.icon}
            label={item.label}
            isActive={isNavItemActive(item.matchPaths)}
            isCollapsed={isCollapsed}
          />
        ))}
      </nav>

      {/* Dynamic Content based on route */}
      {isProjectsRoute ? (
        <>
          {/* New Project Button */}
          <div className="px-3 mt-4">
            <button
              onClick={handleNewProject}
              className={`w-full flex items-center justify-center gap-2 px-4 py-2.5 border-2 border-dashed border-[var(--glass-border)] hover:border-[var(--guru-accent)] text-[var(--muted-foreground)] hover:text-[var(--guru-accent)] rounded-lg transition-all duration-200`}
              title={isCollapsed ? "New Project" : undefined}
            >
              <FiPlus className="w-4 h-4" />
              {!isCollapsed && <span className="text-sm font-medium">New Project</span>}
            </button>
          </div>

          {/* Projects List */}
          <div className="flex-1 mt-4 px-3 overflow-y-auto">
            {isLoadingProjects ? (
              <div className="space-y-2">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="animate-pulse">
                    <div className={`${isCollapsed ? "h-10 w-10" : "h-12"} bg-[var(--glass-bg)] rounded-lg`} />
                  </div>
                ))}
              </div>
            ) : projects.length === 0 ? (
              !isCollapsed && (
                <p className="text-sm text-[var(--muted-foreground)]">
                  No projects yet
                </p>
              )
            ) : (
              <div className="space-y-1">
                {projects.map((project) => (
                  <div
                    key={project.id}
                    className={`group w-full flex items-start ${isCollapsed ? "justify-center" : "gap-3"} px-3 py-2.5 rounded-lg transition-all duration-200 text-left hover:bg-[var(--glass-bg)] cursor-pointer ${pathname === `/projects/${project.id}` ? "bg-[var(--glass-bg)]" : ""
                      }`}
                    onClick={() => handleProjectClick(project.id)}
                    title={isCollapsed ? project.name : undefined}
                  >
                    <div className={`w-8 h-8 rounded-lg bg-[var(--glass-bg)] flex items-center justify-center flex-shrink-0 ${isCollapsed ? "" : "mt-0.5"}`}>
                      {getProjectIcon(project.category)}
                    </div>
                    {!isCollapsed && (
                      <>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-[var(--foreground)] truncate">
                            {project.name}
                          </p>
                          <div className="flex items-center gap-2 text-xs text-[var(--muted-foreground)]">
                            <span className={`flex items-center gap-1 ${project.status === "running" ? "text-green-500" : "text-[var(--muted-foreground)]"
                              }`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${project.status === "running" ? "bg-green-500" : "bg-[var(--muted-foreground)]"
                                }`} />
                              {project.status === "running" ? "Active" : "Inactive"}
                            </span>
                          </div>
                        </div>
                        {/* Start/Stop Button */}
                        <button
                          onClick={(e) => handleToggleStatus(e, project)}
                          disabled={actionLoading === project.id}
                          className={`opacity-0 group-hover:opacity-100 p-1.5 rounded-md transition-all duration-200 flex-shrink-0 ${actionLoading === project.id
                            ? "bg-[var(--glass-bg)] cursor-not-allowed"
                            : project.status === "running"
                              ? "hover:bg-red-500/10 text-red-500"
                              : "hover:bg-green-500/10 text-green-500"
                            }`}
                          title={project.status === "running" ? "Stop" : "Start"}
                        >
                          {actionLoading === project.id ? (
                            <div className="w-4 h-4 border-2 border-[var(--muted-foreground)] border-t-transparent rounded-full animate-spin" />
                          ) : project.status === "running" ? (
                            <FiSquare className="w-4 h-4" />
                          ) : (
                            <FiPlay className="w-4 h-4" />
                          )}
                        </button>
                        {/* Delete Button */}
                        <button
                          onClick={(e) => handleDeleteProject(e, project)}
                          disabled={actionLoading === project.id}
                          className={`opacity-0 group-hover:opacity-100 p-1.5 rounded-md transition-all duration-200 flex-shrink-0 hover:bg-red-500/10 text-[var(--muted-foreground)] hover:text-red-500 ${actionLoading === project.id ? "cursor-not-allowed" : ""
                            }`}
                          title="Delete project"
                        >
                          <FiTrash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      ) : isDeploymentsRoute ? (
        <>
          {/* Deployments Info */}
          {!isCollapsed && (
            <div className="flex-1 mt-4 px-3">
              <p className="text-sm text-[var(--muted-foreground)] leading-relaxed">
                Browse templates, research, and case studies
              </p>
            </div>
          )}
        </>
      ) : (
        <>
          {/* New Chat Button */}
          <div className="px-3 mt-4">
            <button
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-[var(--guru-accent)] hover:bg-[var(--guru-accent)]/90 text-white rounded-lg transition-all duration-200 shadow-lg shadow-[var(--guru-accent)]/25 hover:shadow-xl hover:shadow-[var(--guru-accent)]/30"
              title={isCollapsed ? "New chat" : undefined}
            >
              <FiPlus className="w-4 h-4" />
              {!isCollapsed && <span className="text-sm font-medium">New chat</span>}
            </button>
          </div>

          {/* Recents Section */}
          {!isCollapsed && (
            <div className="flex-1 mt-6 px-3 overflow-y-auto">
              <p className="text-xs font-semibold text-[var(--muted-foreground)] uppercase tracking-wider mb-3">
                Recents
              </p>
              {recentChats.length === 0 ? (
                <p className="text-sm text-[var(--muted-foreground)]">
                  No conversations yet
                </p>
              ) : (
                <div className="space-y-1">
                  {recentChats.map((chat) => (
                    <Link
                      key={chat.id}
                      href={`/chat/${chat.id}`}
                      className="block px-3 py-2 text-sm text-[var(--muted-foreground)] hover:bg-[var(--glass-bg)] hover:text-[var(--foreground)] rounded-lg transition-colors truncate"
                    >
                      {chat.title}
                    </Link>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Footer */}
      <div className="mt-auto border-t border-[var(--glass-border)]">
        {/* Theme Toggle */}
        <button
          onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
          className={`w-full flex items-center gap-3 px-4 py-3 text-sm text-[var(--muted-foreground)] hover:bg-[var(--glass-bg)] hover:text-[var(--foreground)] transition-colors ${isCollapsed ? "justify-center" : ""}`}
        >
          {resolvedTheme !== "dark" ? <FiSun className="w-4 h-4" /> : <FiMoon className="w-4 h-4" />}
          {!isCollapsed && <span>{resolvedTheme !== "dark" ? "Light Mode" : "Dark Mode"}</span>}
        </button>

        {/* About GURU */}
        <a
          href="https://beguru.ai/"
          target="_blank"
          rel="noopener noreferrer"
          className={`flex items-center gap-3 px-4 py-3 text-sm text-[var(--muted-foreground)] hover:bg-[var(--glass-bg)] hover:text-[var(--foreground)] transition-colors ${isCollapsed ? "justify-center" : ""}`}
          title={isCollapsed ? "About GURU" : undefined}
        >
          <FiInfo className="w-4 h-4" />
          {!isCollapsed && <span>About GURU</span>}
        </a>

        {/* User Profile */}
        {user && (
          <div className="relative">
            <button
              onClick={() => setIsUserMenuOpen(!isUserMenuOpen)}
              className={`w-full flex items-center gap-3 px-4 py-3 hover:bg-[var(--glass-bg)] transition-colors cursor-pointer ${isCollapsed ? "justify-center" : ""}`}
            >
              <div className="w-8 h-8 rounded-full overflow-hidden ring-2 ring-[var(--glass-border)] flex-shrink-0">
                {user.avatar && !avatarError ? (
                  <img
                    src={user.avatar}
                    alt={user.fullName}
                    className="w-full h-full object-cover"
                    onError={() => setAvatarError(true)}
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[var(--guru-accent)] to-[var(--guru-glow)] flex items-center justify-center text-white text-sm font-bold">
                    {user.fullName?.charAt(0).toUpperCase() || "U"}
                  </div>
                )}
              </div>
              {!isCollapsed && (
                <>
                  <span className="flex-1 text-left text-sm font-medium text-[var(--foreground)] truncate">
                    {user.fullName}
                  </span>
                  <FiChevronUp
                    className={`w-4 h-4 text-[var(--muted-foreground)] transition-transform duration-200 ${isUserMenuOpen ? "" : "rotate-180"
                      }`}
                  />
                </>
              )}
            </button>

            {/* User Dropdown Menu */}
            {isUserMenuOpen && (
              <div className={`absolute bottom-full ${isCollapsed ? "left-full ml-2" : "left-0 right-0 mx-3"} mb-1 glass-strong rounded-lg shadow-xl border border-[var(--glass-border)] overflow-hidden z-50 ${isCollapsed ? "w-48" : ""}`}>
                <Link
                  href="/profile"
                  onClick={() => setIsUserMenuOpen(false)}
                  className="flex items-center gap-3 px-4 py-2.5 text-sm text-[var(--foreground)] hover:bg-[var(--glass-bg)] transition-colors"
                >
                  <FiUser className="w-4 h-4" />
                  <span>My Profile</span>
                </Link>
                <button
                  onClick={handleLogout}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
                >
                  <FiLogOut className="w-4 h-4" />
                  <span>Logout</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <ConfirmDialog
        isOpen={deleteDialog.isOpen}
        onClose={() => setDeleteDialog({ isOpen: false, project: null })}
        onConfirm={confirmDeleteProject}
        title="Delete Project"
        message={`Are you sure you want to delete "${deleteDialog.project?.name}"? This action cannot be undone.`}
        confirmText="Delete"
        cancelText="Cancel"
        variant="danger"
      />
    </aside>
  );
};
