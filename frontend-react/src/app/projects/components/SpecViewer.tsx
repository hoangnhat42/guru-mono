import { useState, useEffect } from "react";
import {
  Braces,
  ChevronDown,
  ChevronRight,
  Database,
  Layout,
  Server,
  Copy,
  Check,
  RefreshCw,
} from "lucide-react";
import { getProjectSpec, type ProjectSpecResponse } from "@/lib/backend/api";

interface SpecViewerProps {
  containerId: string;
  /** External trigger to refetch (increment to refresh) */
  refreshKey?: number;
}

interface FieldSpec {
  name: string;
  type: string;
  primary?: boolean;
  required?: boolean;
  reference?: string;
  enum_values?: string[];
}

interface EntitySpec {
  name: string;
  table: string;
  description?: string;
  fields: FieldSpec[];
}

interface ScreenSpec {
  name: string;
  route: string;
  type: string;
  entity?: string;
  features?: string[];
  actions?: string[];
}

interface EndpointSpec {
  method: string;
  path: string;
  handler: string;
  entity?: string;
}

interface AppSpecData {
  project?: { name: string; description: string; category: string };
  entities?: EntitySpec[];
  screens?: ScreenSpec[];
  api?: { prefix: string; endpoints: EndpointSpec[] };
  auth?: { enabled: boolean; roles?: string[] };
  version?: number;
}

export const SpecViewer = ({ containerId, refreshKey }: SpecViewerProps) => {
  const [spec, setSpec] = useState<AppSpecData | null>(null);
  const [version, setVersion] = useState(0);
  const [loading, setLoading] = useState(false);
  const [expandedSection, setExpandedSection] = useState<string | null>("entities");
  const [copied, setCopied] = useState(false);

  const fetchSpec = async () => {
    setLoading(true);
    try {
      const data = await getProjectSpec(containerId);
      if (data.spec && typeof data.spec === "object") {
        setSpec(data.spec as unknown as AppSpecData);
        setVersion(data.version);
      } else {
        setSpec(null);
        setVersion(0);
      }
    } catch {
      // Spec not available yet
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSpec();
  }, [containerId, refreshKey]);

  const handleCopyJson = async () => {
    if (!spec) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(spec, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard not available
    }
  };

  const toggleSection = (section: string) => {
    setExpandedSection(expandedSection === section ? null : section);
  };

  if (!spec) {
    return (
      <div className="p-4 border-t border-neutral-200 dark:border-gray-800/30">
        <div className="flex items-center gap-2 mb-2">
          <Braces className="w-4 h-4 text-gray-400" />
          <span className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
            App Spec
          </span>
        </div>
        <p className="text-xs text-gray-400">
          {loading ? "Loading..." : "No spec yet — send a message to generate one"}
        </p>
      </div>
    );
  }

  const entities = spec.entities || [];
  const screens = spec.screens || [];
  const endpoints = spec.api?.endpoints || [];

  return (
    <div className="border-t border-neutral-200 dark:border-gray-800/30">
      {/* Header */}
      <div className="p-4 pb-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Braces className="w-4 h-4 text-indigo-500" />
            <span className="text-xs font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wider">
              App Spec
            </span>
            <span className="text-[10px] font-mono text-gray-400 bg-gray-100 dark:bg-gray-800 px-1.5 py-0.5 rounded">
              v{version}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={handleCopyJson}
              className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
              title="Copy spec JSON"
            >
              {copied ? (
                <Check className="w-3 h-3 text-emerald-500" />
              ) : (
                <Copy className="w-3 h-3 text-gray-400" />
              )}
            </button>
            <button
              onClick={fetchSpec}
              disabled={loading}
              className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
              title="Refresh spec"
            >
              <RefreshCw className={`w-3 h-3 text-gray-400 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>
      </div>

      {/* Entities Section */}
      <div className="px-4 pb-1">
        <button
          onClick={() => toggleSection("entities")}
          className="flex items-center gap-1.5 w-full text-left py-1.5"
        >
          {expandedSection === "entities" ? (
            <ChevronDown className="w-3 h-3 text-gray-400" />
          ) : (
            <ChevronRight className="w-3 h-3 text-gray-400" />
          )}
          <Database className="w-3.5 h-3.5 text-blue-500" />
          <span className="text-[11px] font-medium text-gray-700 dark:text-gray-300">
            Entities
          </span>
          <span className="text-[10px] text-gray-400 ml-auto">{entities.length}</span>
        </button>

        {expandedSection === "entities" && entities.length > 0 && (
          <div className="ml-5 space-y-2 pb-2">
            {entities.map((entity) => (
              <EntityCard key={entity.name} entity={entity} />
            ))}
          </div>
        )}
      </div>

      {/* Screens Section */}
      <div className="px-4 pb-1">
        <button
          onClick={() => toggleSection("screens")}
          className="flex items-center gap-1.5 w-full text-left py-1.5"
        >
          {expandedSection === "screens" ? (
            <ChevronDown className="w-3 h-3 text-gray-400" />
          ) : (
            <ChevronRight className="w-3 h-3 text-gray-400" />
          )}
          <Layout className="w-3.5 h-3.5 text-emerald-500" />
          <span className="text-[11px] font-medium text-gray-700 dark:text-gray-300">
            Screens
          </span>
          <span className="text-[10px] text-gray-400 ml-auto">{screens.length}</span>
        </button>

        {expandedSection === "screens" && screens.length > 0 && (
          <div className="ml-5 space-y-1 pb-2">
            {screens.map((screen) => (
              <div
                key={screen.name}
                className="flex items-center gap-2 py-1 px-2 rounded-md bg-gray-50 dark:bg-gray-800/30"
              >
                <span className="text-[11px] font-medium text-gray-700 dark:text-gray-300 truncate">
                  {screen.name}
                </span>
                <span className="text-[10px] font-mono text-gray-400 ml-auto truncate">
                  {screen.route}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* API Endpoints Section */}
      {endpoints.length > 0 && (
        <div className="px-4 pb-3">
          <button
            onClick={() => toggleSection("api")}
            className="flex items-center gap-1.5 w-full text-left py-1.5"
          >
            {expandedSection === "api" ? (
              <ChevronDown className="w-3 h-3 text-gray-400" />
            ) : (
              <ChevronRight className="w-3 h-3 text-gray-400" />
            )}
            <Server className="w-3.5 h-3.5 text-amber-500" />
            <span className="text-[11px] font-medium text-gray-700 dark:text-gray-300">
              API Endpoints
            </span>
            <span className="text-[10px] text-gray-400 ml-auto">{endpoints.length}</span>
          </button>

          {expandedSection === "api" && (
            <div className="ml-5 space-y-1 pb-2">
              {endpoints.map((ep, i) => (
                <div
                  key={i}
                  className="flex items-center gap-2 py-1 px-2 rounded-md bg-gray-50 dark:bg-gray-800/30"
                >
                  <MethodBadge method={ep.method} />
                  <span className="text-[10px] font-mono text-gray-600 dark:text-gray-400 truncate">
                    {ep.path}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

// --- Sub-components ---

const EntityCard = ({ entity }: { entity: EntitySpec }) => {
  const [expanded, setExpanded] = useState(false);
  const userFields = entity.fields.filter(
    (f) => !f.primary && !["created_at", "updated_at"].includes(f.name)
  );

  return (
    <div className="rounded-lg border border-gray-200/60 dark:border-gray-700/40 bg-white/50 dark:bg-gray-800/20">
      <button
        onClick={() => setExpanded(!expanded)}
        className="flex items-center gap-2 w-full text-left px-2.5 py-1.5"
      >
        {expanded ? (
          <ChevronDown className="w-3 h-3 text-gray-400" />
        ) : (
          <ChevronRight className="w-3 h-3 text-gray-400" />
        )}
        <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">
          {entity.name}
        </span>
        <span className="text-[10px] font-mono text-gray-400">{entity.table}</span>
        <span className="text-[10px] text-gray-400 ml-auto">{userFields.length} fields</span>
      </button>

      {expanded && (
        <div className="px-2.5 pb-2 space-y-0.5">
          {userFields.map((field) => (
            <div
              key={field.name}
              className="flex items-center gap-2 py-0.5 text-[10px]"
            >
              <span className="font-mono text-gray-600 dark:text-gray-400 w-24 truncate">
                {field.name}
              </span>
              <TypeBadge type={field.type} />
              {field.required && (
                <span className="text-red-400 text-[9px]">req</span>
              )}
              {field.reference && (
                <span className="text-indigo-400 text-[9px] truncate">
                  → {field.reference}
                </span>
              )}
              {field.enum_values && (
                <span className="text-amber-500 text-[9px] truncate">
                  [{field.enum_values.join(", ")}]
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

const TypeBadge = ({ type }: { type: string }) => {
  const colors: Record<string, string> = {
    uuid: "text-purple-500 bg-purple-50 dark:bg-purple-900/20",
    string: "text-blue-500 bg-blue-50 dark:bg-blue-900/20",
    text: "text-blue-400 bg-blue-50 dark:bg-blue-900/20",
    integer: "text-orange-500 bg-orange-50 dark:bg-orange-900/20",
    decimal: "text-orange-400 bg-orange-50 dark:bg-orange-900/20",
    boolean: "text-emerald-500 bg-emerald-50 dark:bg-emerald-900/20",
    datetime: "text-pink-500 bg-pink-50 dark:bg-pink-900/20",
    date: "text-pink-400 bg-pink-50 dark:bg-pink-900/20",
    enum: "text-amber-500 bg-amber-50 dark:bg-amber-900/20",
    json: "text-gray-500 bg-gray-100 dark:bg-gray-800",
  };
  const cls = colors[type] || "text-gray-500 bg-gray-100 dark:bg-gray-800";
  return (
    <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded ${cls}`}>
      {type}
    </span>
  );
};

const MethodBadge = ({ method }: { method: string }) => {
  const colors: Record<string, string> = {
    GET: "text-emerald-600 bg-emerald-50 dark:bg-emerald-900/20",
    POST: "text-blue-600 bg-blue-50 dark:bg-blue-900/20",
    PUT: "text-amber-600 bg-amber-50 dark:bg-amber-900/20",
    PATCH: "text-orange-600 bg-orange-50 dark:bg-orange-900/20",
    DELETE: "text-red-600 bg-red-50 dark:bg-red-900/20",
  };
  const cls = colors[method] || "text-gray-600 bg-gray-100";
  return (
    <span className={`text-[9px] font-bold font-mono px-1.5 py-0.5 rounded shrink-0 ${cls}`}>
      {method}
    </span>
  );
};
