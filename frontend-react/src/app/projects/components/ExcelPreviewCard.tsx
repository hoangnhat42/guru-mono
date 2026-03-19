import { FileSpreadsheet, Table2, Hash, Calendar, Mail, Phone, DollarSign, Type, X } from "lucide-react";
import type { ExcelAnalysis, ColumnAnalysis } from "@/lib/excel-analyzer";

interface ExcelPreviewCardProps {
  analysis: ExcelAnalysis;
  onRemove: () => void;
  compact?: boolean;
}

const typeIcons: Record<ColumnAnalysis["detectedType"], typeof Type> = {
  text: Type,
  number: Hash,
  date: Calendar,
  email: Mail,
  phone: Phone,
  currency: DollarSign,
  boolean: Table2,
  id: Hash,
};

const typeColors: Record<ColumnAnalysis["detectedType"], string> = {
  text: "text-gray-500",
  number: "text-blue-500",
  date: "text-purple-500",
  email: "text-green-500",
  phone: "text-orange-500",
  currency: "text-emerald-500",
  boolean: "text-yellow-500",
  id: "text-gray-400",
};

export const ExcelPreviewCard = ({ analysis, onRemove, compact = false }: ExcelPreviewCardProps) => {
  if (compact) {
    return (
      <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800 group">
        <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
        <div className="flex-1 min-w-0">
          <span className="text-xs font-medium text-emerald-700 dark:text-emerald-300 truncate block">
            {analysis.fileName}
          </span>
          <span className="text-[10px] text-emerald-600/70 dark:text-emerald-400/70">
            {analysis.sheets.reduce((sum, s) => sum + s.rowCount, 0)} rows &middot;{" "}
            {analysis.sheets.reduce((sum, s) => sum + s.columns.length, 0)} columns
          </span>
        </div>
        <button
          onClick={onRemove}
          className="opacity-0 group-hover:opacity-100 p-0.5 hover:bg-emerald-200 dark:hover:bg-emerald-800 rounded transition-all"
        >
          <X className="w-3 h-3 text-emerald-600" />
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/50 bg-emerald-50/50 dark:bg-emerald-900/10 overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 bg-emerald-100/50 dark:bg-emerald-900/20 border-b border-emerald-200/50 dark:border-emerald-800/30">
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
          <div>
            <span className="text-sm font-semibold text-emerald-800 dark:text-emerald-200">
              {analysis.fileName}
            </span>
            <span className="text-xs text-emerald-600/70 dark:text-emerald-400/60 ml-2">
              {(analysis.fileSize / 1024).toFixed(1)}KB
            </span>
          </div>
        </div>
        <button
          onClick={onRemove}
          className="p-1 hover:bg-emerald-200 dark:hover:bg-emerald-800 rounded-lg transition-colors"
        >
          <X className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
        </button>
      </div>

      <div className="p-3 space-y-3">
        {analysis.sheets.map((sheet) => (
          <div key={sheet.sheetName}>
            <div className="flex items-center gap-2 mb-2">
              <Table2 className="w-3.5 h-3.5 text-emerald-500" />
              <span className="text-xs font-medium text-gray-700 dark:text-gray-300">
                {sheet.sheetName}
              </span>
              <span className="text-[10px] text-gray-500 dark:text-gray-400 ml-auto">
                {sheet.rowCount} rows
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {sheet.columns.slice(0, 8).map((col) => {
                const Icon = typeIcons[col.detectedType];
                return (
                  <span
                    key={col.columnKey}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white dark:bg-gray-800/50 border border-gray-200 dark:border-gray-700 text-[10px]"
                    title={`${col.name} (${col.detectedType}) - ${col.sampleValues.slice(0, 2).join(", ")}`}
                  >
                    <Icon className={`w-2.5 h-2.5 ${typeColors[col.detectedType]}`} />
                    <span className="text-gray-700 dark:text-gray-300 truncate max-w-[80px]">
                      {col.name}
                    </span>
                  </span>
                );
              })}
              {sheet.columns.length > 8 && (
                <span className="text-[10px] text-gray-400 px-1 py-0.5">
                  +{sheet.columns.length - 8} more
                </span>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="px-4 py-2 bg-emerald-100/30 dark:bg-emerald-900/10 border-t border-emerald-200/30 dark:border-emerald-800/20">
        <p className="text-[10px] text-emerald-700/70 dark:text-emerald-400/60">
          AI will analyze this data and suggest an app structure based on detected entities and relationships
        </p>
      </div>
    </div>
  );
};
