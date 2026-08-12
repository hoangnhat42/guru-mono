import { Box, Database, Layout, Users } from "lucide-react";

interface RequirementItem {
  type: "entity" | "page" | "feature" | "integration";
  name: string;
  detail?: string;
}

interface RequirementSummaryProps {
  summary: string;
}

const typeConfig = {
  entity: { icon: Database, color: "text-blue-500", bg: "bg-blue-50 dark:bg-blue-900/20" },
  page: { icon: Layout, color: "text-purple-500", bg: "bg-purple-50 dark:bg-purple-900/20" },
  feature: { icon: Box, color: "text-emerald-500", bg: "bg-emerald-50 dark:bg-emerald-900/20" },
  integration: { icon: Users, color: "text-orange-500", bg: "bg-orange-50 dark:bg-orange-900/20" },
};

const parseSummary = (summary: string): RequirementItem[] => {
  const items: RequirementItem[] = [];

  const entityMatch = summary.match(/(\d+)\s*entit/i);
  const pageMatch = summary.match(/(\d+)\s*page/i);
  const featureMatch = summary.match(/(\d+)\s*(feature|endpoint|api)/i);

  if (entityMatch) {
    items.push({ type: "entity", name: `${entityMatch[1]} entities identified` });
  }
  if (pageMatch) {
    items.push({ type: "page", name: `${pageMatch[1]} pages planned` });
  }
  if (featureMatch) {
    items.push({ type: "feature", name: `${featureMatch[1]} features/endpoints` });
  }

  if (items.length === 0 && summary.trim()) {
    items.push({ type: "feature", name: summary });
  }

  return items;
};

export const RequirementSummary = ({ summary }: RequirementSummaryProps) => {
  const items = parseSummary(summary);

  if (items.length === 0) return null;

  return (
    <div className="space-y-1.5 mt-2 ml-10">
      {items.map((item, index) => {
        const config = typeConfig[item.type];
        const Icon = config.icon;
        return (
          <div
            key={index}
            className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg ${config.bg}`}
          >
            <Icon className={`w-3 h-3 ${config.color} shrink-0`} />
            <span className="text-[11px] text-gray-700 dark:text-gray-300">
              {item.name}
            </span>
          </div>
        );
      })}
    </div>
  );
};
