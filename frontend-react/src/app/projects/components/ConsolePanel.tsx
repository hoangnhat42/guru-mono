import { ChevronDown, ChevronUp, Terminal, Trash2 } from "lucide-react";

interface ConsolePanelProps {
  logs: Array<{ type: string; message: string; timestamp: string }>;
  isOpen: boolean;
  onToggle: () => void;
  onClear: () => void;
}

export const ConsolePanel = ({ logs, isOpen, onToggle, onClear }: ConsolePanelProps) => {
  return (
    <div className="relative z-10 shrink-0">
      {/* Toggle bar */}
      <button
        onClick={onToggle}
        className="w-full h-7 bg-white/80 dark:bg-gray-900/80 backdrop-blur-xl border-t border-neutral-200 dark:border-gray-800/50 flex items-center px-4 gap-2 hover:bg-neutral-50 dark:hover:bg-gray-800/80 transition-colors"
      >
        <Terminal className="w-3 h-3 text-gray-500" />
        <span className="text-xs font-medium text-gray-600 dark:text-gray-400">Console</span>
        {logs.length > 0 && (
          <span className="text-xs bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300 px-1.5 rounded-full">
            {logs.length}
          </span>
        )}
        <div className="flex-1" />
        {isOpen && (
          <button
            onClick={(e) => { e.stopPropagation(); onClear(); }}
            className="p-0.5 hover:bg-gray-200 dark:hover:bg-gray-700 rounded transition-colors"
            title="Clear console"
          >
            <Trash2 className="w-3 h-3 text-gray-400" />
          </button>
        )}
        {isOpen ? <ChevronDown className="w-3 h-3 text-gray-400" /> : <ChevronUp className="w-3 h-3 text-gray-400" />}
      </button>

      {/* Console content */}
      {isOpen && (
        <div className="h-48 bg-gray-950 border-t border-gray-800 overflow-y-auto font-mono text-xs custom-scrollbar">
          {logs.length === 0 ? (
            <div className="flex items-center justify-center h-full text-gray-600">
              No console output yet
            </div>
          ) : (
            <div className="p-2 space-y-1">
              {logs.map((log, i) => (
                <div key={i} className="flex gap-2">
                  <span className="text-gray-600 shrink-0">
                    {new Date(log.timestamp).toLocaleTimeString()}
                  </span>
                  <span className={
                    log.type === "error" ? "text-red-400" :
                    log.type === "success" ? "text-green-400" :
                    "text-gray-300"
                  }>
                    {log.message}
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
