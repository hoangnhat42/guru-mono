import { motion } from "framer-motion";
import { Check, RotateCcw } from "lucide-react";

interface ApprovalCardProps {
  title: string;
  summary: string;
  details?: string[];
  onApprove: () => void;
  onRequestChanges: () => void;
  isLoading?: boolean;
}

export function ApprovalCard({
  title,
  summary,
  details,
  onApprove,
  onRequestChanges,
  isLoading = false,
}: ApprovalCardProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="rounded-xl border border-blue-200 bg-blue-50/50 dark:border-blue-800 dark:bg-blue-950/20 overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 pt-4 pb-2">
        <h3 className="text-sm font-semibold text-gray-900 dark:text-white leading-snug">
          {title}
        </h3>
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
          {summary}
        </p>
      </div>

      {/* Details list */}
      {details && details.length > 0 && (
        <div className="px-4 pb-2">
          <ul className="space-y-1">
            {details.map((detail, i) => (
              <li key={i} className="flex items-start gap-2 text-xs text-gray-500 dark:text-gray-400">
                <span className="text-blue-500 mt-0.5 shrink-0">•</span>
                <span>{detail}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Actions */}
      <div className="px-4 pb-4 pt-2 flex items-center gap-2">
        <button
          onClick={onApprove}
          disabled={isLoading}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white text-xs font-medium rounded-lg transition-colors"
        >
          <Check className="w-3.5 h-3.5" />
          Đồng ý &amp; tiếp tục
        </button>
        <button
          onClick={onRequestChanges}
          disabled={isLoading}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-gray-50 disabled:bg-gray-100 dark:bg-gray-800 dark:hover:bg-gray-700 dark:disabled:bg-gray-900 text-gray-700 dark:text-gray-200 text-xs font-medium rounded-lg border border-gray-200 dark:border-gray-700 transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Yêu cầu thay đổi
        </button>
      </div>
    </motion.div>
  );
}
