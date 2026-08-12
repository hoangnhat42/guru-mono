import { FileText, Image, Paperclip, Send, Sparkles, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { toast } from "react-hot-toast";
import { parseExcelFile } from "@/lib/excel";
import { analyzeExcelFile, type ExcelAnalysis } from "@/lib/excel-analyzer";
import { ExcelPreviewCard } from "@/app/projects/components/ExcelPreviewCard";

interface ChatInputProps {
  inputValue: string;
  setInputValue: (value: string) => void;
  onSendMessage: (attachments?: File[]) => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  disabled?: boolean;
  pendingFiles?: File[];
  onRemovePendingFile?: (index: number) => void;
  excelAnalyses?: ExcelAnalysis[];
  onExcelAnalysisAdd?: (analysis: ExcelAnalysis) => void;
  onExcelAnalysisRemove?: (index: number) => void;
  uiMode?: boolean;
  onUiModeChange?: (enabled: boolean) => void;
}

export const ChatInput = ({
  inputValue,
  setInputValue,
  onSendMessage,
  textareaRef,
  onKeyDown,
  disabled = false,
  pendingFiles = [],
  onRemovePendingFile,
  excelAnalyses,
  onExcelAnalysisAdd,
  onExcelAnalysisRemove,
  uiMode = false,
  onUiModeChange,
}: ChatInputProps) => {
  const [attachments, setAttachments] = useState<File[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const objectUrlsRef = useRef<string[]>([]);

  const allFiles = [...pendingFiles, ...attachments];

  // Cleanup object URLs on unmount to prevent memory leaks
  useEffect(() => {
    return () => {
      objectUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  const createPreviewUrl = useCallback((file: File): string => {
    const url = URL.createObjectURL(file);
    objectUrlsRef.current.push(url);
    return url;
  }, []);

  const handlePaste = useCallback(
    (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
      const items = e.clipboardData?.items;
      if (!items) return;

      const imageFiles: File[] = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) {
            // Give pasted screenshots a readable name
            const ext = file.type.split("/")[1] || "png";
            const timestamp = new Date()
              .toISOString()
              .replace(/[:.]/g, "-")
              .slice(0, 19);
            const namedFile = new File(
              [file],
              `screenshot-${timestamp}.${ext}`,
              { type: file.type }
            );
            imageFiles.push(namedFile);
          }
        }
      }

      if (imageFiles.length > 0) {
        e.preventDefault(); // Prevent pasting image data as text
        const validFiles = validateFiles(imageFiles);
        if (validFiles.length > 0) {
          setAttachments((prev) => [...prev, ...validFiles]);
          toast.success(
            `${validFiles.length} screenshot${validFiles.length > 1 ? "s" : ""} pasted!`
          );
        }
      }
      // If no image items, let the default paste behavior handle text
    },
    [allFiles]
  );

  const validateFiles = (files: File[]): File[] => {
    const maxFileSize = 5 * 1024 * 1024; // 5MB per file
    const maxTotalSize = 20 * 1024 * 1024; // 20MB total

    const currentTotalSize = allFiles.reduce((sum, file) => sum + file.size, 0);
    let newTotalSize = currentTotalSize;
    const validFiles: File[] = [];

    for (const file of files) {
      const isImage = file.type.startsWith("image/");
      const isDocument = [
        "application/pdf",
        "text/plain",
        "application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        // Excel types
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/vnd.ms-excel",
        "message/rfc822", // .eml
        "text/csv"
      ].includes(file.type) || file.name.endsWith('.xlsx') || file.name.endsWith('.xls'); // Fallback for name check as mime type can depend on system

      if (!isImage && !isDocument) {
        toast.error(`${file.name} is not a supported file type`);
        continue;
      }

      if (file.size > maxFileSize) {
        toast.error(`${file.name} is too large (max 5MB per file)`);
        continue;
      }

      if (newTotalSize + file.size > maxTotalSize) {
        toast.error(
          `Cannot add ${file.name}: would exceed total size limit (max 20MB)`
        );
        continue;
      }

      newTotalSize += file.size;
      validFiles.push(file);
    }

    return validFiles;
  };

  const handleAttachClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    // First validate types and size (raw files)
    const validRawFiles = validateFiles(files);

    if (validRawFiles.length === 0) {
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    setIsProcessing(true);
    const processedFiles: File[] = [];

    try {
      for (const file of validRawFiles) {
        const isExcel =
          file.type === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
          file.type === "application/vnd.ms-excel" ||
          file.name.endsWith(".xlsx") ||
          file.name.endsWith(".xls");

        if (isExcel) {
          if (onExcelAnalysisAdd) {
            try {
              const analysis = await analyzeExcelFile(file);
              onExcelAnalysisAdd(analysis);
            } catch (err) {
              console.error("Excel analysis failed, falling back to raw parse:", err);
              const parsed = await parseExcelFile(file);
              const txtName = file.name.replace(/\.(xlsx|xls)$/i, ".parsed.txt");
              const textFile = new File([parsed], txtName, { type: "text/plain" });
              processedFiles.push(textFile);
            }
            continue;
          } else {
            try {
              const parsedContent = await parseExcelFile(file);
              const newFile = new File([parsedContent], `${file.name}.txt`, {
                type: "text/plain",
                lastModified: new Date().getTime(),
              });
              processedFiles.push(newFile);
            } catch (error) {
              console.error("Failed to parse Excel file:", error);
              toast.error(`Failed to parse ${file.name} content`);
            }
            continue;
          }
        } else {
          processedFiles.push(file);
        }
      }

      if (processedFiles.length > 0) {
        setAttachments((prev) => [...prev, ...processedFiles]);
        if (processedFiles.length !== files.length) {
          toast.success(`${processedFiles.length} of ${files.length} files added`);
        }
      }
    } catch (error) {
      console.error("Error processing files:", error);
      toast.error("Error processing files");
    } finally {
      setIsProcessing(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const removeAttachment = (index: number) => {
    const pendingCount = pendingFiles.length;
    if (index < pendingCount) {
      onRemovePendingFile?.(index);
    } else {
      const attachmentIndex = index - pendingCount;
      setAttachments((prev) => prev.filter((_, i) => i !== attachmentIndex));
    }
  };

  const handleSend = () => {
    if (isProcessing) return;
    onSendMessage(attachments.length > 0 ? attachments : undefined);
    setAttachments([]);
  };

  const formatFileSize = (bytes: number) => {
    if (bytes === 0) return "0 B";
    const k = 1024;
    const sizes = ["B", "KB", "MB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
  };

  const getTotalSize = () => {
    const total = allFiles.reduce((sum, file) => sum + file.size, 0);
    return formatFileSize(total);
  };

  const getFileIcon = (file: File) => {
    if (file.type.startsWith("image/")) {
      return <Image className="w-4 h-4 text-emerald-400" />;
    }
    return <FileText className="w-4 h-4 text-blue-400" />;
  };

  const isImageFile = (file: File) => file.type.startsWith("image/");

  return (
    <div className="p-4 space-y-3">
      {excelAnalyses && excelAnalyses.length > 0 && (
        <div className="space-y-2">
          {excelAnalyses.map((analysis, index) => (
            <ExcelPreviewCard
              key={`${analysis.fileName}-${index}`}
              analysis={analysis}
              onRemove={() => onExcelAnalysisRemove?.(index)}
              compact={excelAnalyses.length > 2}
            />
          ))}
        </div>
      )}
      {allFiles.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-gray-700 dark:text-white/70 px-1">
            <span>Attached files ({allFiles.length})</span>
            <span className="text-gray-500 dark:text-white/50">
              Total: {getTotalSize()}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {allFiles.map((file, index) =>
              isImageFile(file) ? (
                <div
                  key={`${file.name}-${index}`}
                  className="group relative w-20 h-20 rounded-lg overflow-hidden border border-[var(--glass-border)] hover:border-[var(--guru-accent)]/30 transition-all duration-200 hover-glow"
                >
                  <img
                    src={createPreviewUrl(file)}
                    alt={file.name}
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-black/0 group-hover:bg-black/40 transition-all duration-200" />
                  <button
                    onClick={() => removeAttachment(index)}
                    className="absolute top-1 right-1 w-5 h-5 flex items-center justify-center rounded-full bg-black/60 text-white opacity-0 group-hover:opacity-100 hover:bg-red-500 transition-all duration-200"
                    title="Remove file"
                  >
                    <X className="w-3 h-3" />
                  </button>
                  <div className="absolute bottom-0 left-0 right-0 px-1.5 py-1 bg-gradient-to-t from-black/70 to-transparent">
                    <span className="text-[10px] text-white/90 truncate block">
                      {file.name}
                    </span>
                  </div>
                </div>
              ) : (
                <div
                  key={`${file.name}-${index}`}
                  className="group flex items-center gap-2 glass hover:bg-[var(--glass-bg-strong)] rounded-lg px-3 py-2 text-sm border border-[var(--glass-border)] hover:border-[var(--guru-accent)]/30 transition-all duration-200 hover-glow"
                >
                  {getFileIcon(file)}
                  <div className="flex flex-col min-w-0">
                    <span
                      className="text-[var(--foreground)] font-medium truncate max-w-32"
                      title={file.name}
                    >
                      {file.name}
                    </span>
                    <span className="text-xs text-gray-500 dark:text-gray-400">
                      {formatFileSize(file.size)}
                    </span>
                  </div>
                  <button
                    onClick={() => removeAttachment(index)}
                    className="text-gray-400 hover:text-red-400 opacity-70 hover:opacity-100 transition-all duration-200 p-0.5 hover:bg-red-500/10 rounded"
                    title="Remove file"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )
            )}
          </div>
        </div>
      )}

      <div className="flex flex-col gap-3 p-4 glass-strong rounded-xl border border-[var(--glass-border)] relative overflow-hidden input-glow-line">
        <div className="absolute inset-0 bg-gradient-to-br from-[var(--guru-accent)]/5 via-transparent to-[var(--guru-glow)]/5 rounded-xl" />

        <div className="flex items-end gap-3 relative z-10">
          <div className="flex-1">
            <textarea
              ref={textareaRef}
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onPaste={handlePaste}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                } else {
                  onKeyDown(e);
                }
              }}
              placeholder={isProcessing ? "Processing files..." : uiMode ? "Describe the UI you want to build..." : "What do you want to build?"}
              disabled={disabled || isProcessing}
              className="w-full bg-transparent text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] resize-none focus:outline-none py-2 px-0 min-h-[44px] max-h-[120px] text-sm leading-relaxed disabled:opacity-50"
              rows={1}
              style={{
                height: "auto",
                minHeight: "44px",
              }}
              onInput={(e) => {
                const target = e.target as HTMLTextAreaElement;
                target.style.height = "auto";
                target.style.height = Math.min(target.scrollHeight, 120) + "px";
              }}
            />
          </div>

          <button
            type="button"
            onClick={handleSend}
            disabled={(!inputValue.trim() && allFiles.length === 0 && (!excelAnalyses || excelAnalyses.length === 0)) || disabled || isProcessing}
            className="shrink-0 p-2.5 btn-gradient text-white disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-all hover:shadow-[var(--glow-accent-strong)] disabled:shadow-none"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center justify-between relative z-10">
          <div className="flex items-center gap-3">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*,.pdf,.txt,.doc,.docx,.xlsx,.xls"
              onChange={handleFileSelect}
              className="hidden"
            />
            <button
              type="button"
              onClick={handleAttachClick}
              className="flex items-center gap-2 text-sm text-[var(--muted-foreground)] hover:text-[var(--foreground)] btn-glass px-3 py-1.5 rounded-md transition-all disabled:opacity-50"
              disabled={disabled || isProcessing}
            >
              <Paperclip className="w-4 h-4" />
              <span>{isProcessing ? "Processing..." : "Attach"}</span>
            </button>

            {/* UI Mode Toggle */}
            {onUiModeChange && (
              <button
                type="button"
                onClick={() => onUiModeChange(!uiMode)}
                className={`flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-md transition-all ${
                  uiMode
                    ? "bg-[var(--guru-accent)]/15 text-[var(--guru-accent)] border border-[var(--guru-accent)]/30"
                    : "text-[var(--muted-foreground)] hover:text-[var(--foreground)] btn-glass"
                }`}
                disabled={disabled}
              >
                <motion.div
                  animate={{ scale: uiMode ? 1.1 : 1, rotate: uiMode ? 5 : 0 }}
                  transition={{ type: "spring", stiffness: 500, damping: 20 }}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                </motion.div>
                <span className="font-medium">UI</span>
                {uiMode && (
                  <motion.div
                    initial={{ width: 0, opacity: 0 }}
                    animate={{ width: "auto", opacity: 1 }}
                    exit={{ width: 0, opacity: 0 }}
                    className="overflow-hidden"
                  >
                    <span className="text-xs opacity-70">ON</span>
                  </motion.div>
                )}
              </button>
            )}
          </div>

          <div className="text-xs text-[var(--muted-foreground)] text-right">
            <div>Paste or drag & drop files</div>
            <div className="opacity-70">
              Max 5MB per file, 20MB total
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};