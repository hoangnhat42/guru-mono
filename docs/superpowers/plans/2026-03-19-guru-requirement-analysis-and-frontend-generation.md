# GURU Requirement Analysis & Frontend Generation Improvements

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Improve GURU's requirement analysis pipeline (structured BA phase, smart Excel analysis, flexible project creation) and enhance the generated frontend quality to produce beautiful, requirement-matched apps.

**Architecture:** Four interconnected improvements: (1) Structured BA phase with interactive questions instead of auto-advance, (2) Smart Excel analysis that extracts schema and suggests app structure, (3) Flexible project creation removing mandatory template step, (4) Enhanced AI instructions for generating beautiful, high-fidelity frontends. Changes span frontend components, AI instruction files, and the Excel parsing utility.

**Tech Stack:** React 19, TypeScript, Tailwind CSS v4, Framer Motion, XLSX library, Vite

---

## File Structure

### Files to Modify
| File | Responsibility |
|------|----------------|
| `ai-python/instructions/guru_core.txt` | AI system prompt — BA phase behavior, frontend quality rules, Excel analysis instructions |
| `frontend-react/src/app/projects/components/CreateProjectModal.tsx` | Project creation flow — remove mandatory template, add freeform input |
| `frontend-react/src/app/projects/components/PhasePanel.tsx` | Phase pipeline UI — enhanced BA phase display with requirement summary |
| `frontend-react/src/lib/excel.ts` | Excel parsing — add schema extraction and data analysis |
| `frontend-react/src/app/create/components/ChatInput.tsx` | Chat input — Excel analysis preview before sending |

### Files to Create
| File | Responsibility |
|------|----------------|
| `frontend-react/src/lib/excel-analyzer.ts` | Smart Excel analysis: detect column types, suggest entities, summarize data patterns |
| `frontend-react/src/app/projects/components/ExcelPreviewCard.tsx` | Visual preview of analyzed Excel data before sending to AI |
| `frontend-react/src/app/projects/components/RequirementSummary.tsx` | Displays structured requirement summary from BA phase in PhasePanel |

---

## Task 1: Smart Excel Analyzer

Create a utility that analyzes Excel data beyond raw parsing — detects column types, entity patterns, and suggests app structure.

**Files:**
- Create: `frontend-react/src/lib/excel-analyzer.ts`
- Modify: `frontend-react/src/lib/excel.ts`

- [ ] **Step 1: Create the Excel analyzer module**

```typescript
// frontend-react/src/lib/excel-analyzer.ts
import * as XLSX from "xlsx";

export interface ColumnAnalysis {
  name: string;
  columnKey: string;
  sampleValues: string[];
  detectedType: "text" | "number" | "date" | "email" | "phone" | "currency" | "boolean" | "id";
  uniqueCount: number;
  emptyCount: number;
  totalCount: number;
}

export interface SheetAnalysis {
  sheetName: string;
  rowCount: number;
  columns: ColumnAnalysis[];
  suggestedEntityName: string;
  suggestedCategory: string;
}

export interface ExcelAnalysis {
  fileName: string;
  fileSize: number;
  sheets: SheetAnalysis[];
  suggestedAppName: string;
  suggestedDescription: string;
  analysisPrompt: string; // Pre-built prompt for AI with structured context
}

const detectColumnType = (values: any[]): ColumnAnalysis["detectedType"] => {
  const nonEmpty = values.filter(v => v !== null && v !== undefined && String(v).trim() !== "");
  if (nonEmpty.length === 0) return "text";

  const sample = nonEmpty.slice(0, 50);

  // Check patterns
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const phonePattern = /^[\d\s\-+()]{7,15}$/;
  const datePattern = /^\d{1,4}[-/]\d{1,2}[-/]\d{1,4}$/;
  const currencyPattern = /^[$€£¥₫]\s?[\d,.]+|[\d,.]+\s?[$€£¥₫đ]|[\d,.]+\s?(VND|USD|EUR)/i;

  const typeMatches = {
    email: sample.filter(v => emailPattern.test(String(v))).length,
    phone: sample.filter(v => phonePattern.test(String(v))).length,
    date: sample.filter(v => datePattern.test(String(v)) || v instanceof Date).length,
    currency: sample.filter(v => currencyPattern.test(String(v))).length,
    number: sample.filter(v => !isNaN(Number(v)) && String(v).trim() !== "").length,
    boolean: sample.filter(v => ["true","false","yes","no","0","1","x",""].includes(String(v).toLowerCase())).length,
  };

  const threshold = sample.length * 0.6;

  if (typeMatches.email > threshold) return "email";
  if (typeMatches.phone > threshold) return "phone";
  if (typeMatches.date > threshold) return "date";
  if (typeMatches.currency > threshold) return "currency";
  if (typeMatches.boolean > threshold) return "boolean";
  if (typeMatches.number > threshold) return "number";

  // Check if it looks like an ID column
  const uniqueRatio = new Set(sample.map(String)).size / sample.length;
  if (uniqueRatio > 0.95 && sample.length > 5) return "id";

  return "text";
};

/** Convert column index (0-based) to Excel-style column letter (A, B, ..., Z, AA, AB, ...) */
const indexToColumnLetter = (idx: number): string => {
  let letter = "";
  let n = idx;
  while (n >= 0) {
    letter = String.fromCharCode(65 + (n % 26)) + letter;
    n = Math.floor(n / 26) - 1;
  }
  return letter;
};

const suggestEntityName = (sheetName: string): string => {
  // Clean sheet name to entity name
  return sheetName
    .replace(/Sheet\d+/i, "")
    .replace(/[_\-\s]+/g, " ")
    .trim() || "Item";
};

const suggestCategory = (columns: ColumnAnalysis[]): string => {
  const colNames = columns.map(c => c.name.toLowerCase()).join(" ");

  if (/order|invoice|payment|checkout|cart/.test(colNames)) return "orders";
  if (/product|item|sku|price|stock|inventory/.test(colNames)) return "inventory";
  if (/customer|client|contact|email|phone/.test(colNames)) return "crm";
  if (/warehouse|location|shelf|bin/.test(colNames)) return "warehouse";
  if (/employee|staff|salary|department/.test(colNames)) return "other";
  if (/revenue|profit|expense|budget/.test(colNames)) return "analytics";

  return "other";
};

export const analyzeExcelFile = async (file: File): Promise<ExcelAnalysis> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = (e) => {
      try {
        const data = e.target?.result;
        const workbook = XLSX.read(data, { type: "array" });

        const sheets: SheetAnalysis[] = workbook.SheetNames.map((sheetName) => {
          const sheet = workbook.Sheets[sheetName];
          const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false }) as any[][];

          if (rows.length < 2) {
            return {
              sheetName,
              rowCount: 0,
              columns: [],
              suggestedEntityName: suggestEntityName(sheetName),
              suggestedCategory: "other",
            };
          }

          // First row = headers
          const headers = rows[0].map((h: any) => String(h || "").trim());
          const dataRows = rows.slice(1);

          const columns: ColumnAnalysis[] = headers
            .map((name, idx) => {
              if (!name) return null;
              const values = dataRows.map(row => row[idx]);
              const nonEmpty = values.filter(v => v !== null && v !== undefined && String(v).trim() !== "");

              return {
                name,
                columnKey: indexToColumnLetter(idx),
                sampleValues: nonEmpty.slice(0, 5).map(String),
                detectedType: detectColumnType(values),
                uniqueCount: new Set(nonEmpty.map(String)).size,
                emptyCount: values.length - nonEmpty.length,
                totalCount: values.length,
              };
            })
            .filter(Boolean) as ColumnAnalysis[];

          return {
            sheetName,
            rowCount: dataRows.length,
            columns,
            suggestedEntityName: suggestEntityName(sheetName),
            suggestedCategory: suggestCategory(columns),
          };
        });

        // Build analysis prompt for AI
        const analysisLines: string[] = [
          `## Excel Analysis: ${file.name}`,
          "",
        ];

        sheets.forEach((sheet) => {
          if (sheet.columns.length === 0) return;
          analysisLines.push(`### Sheet: ${sheet.sheetName} (${sheet.rowCount} rows)`);
          analysisLines.push(`Suggested entity: **${sheet.suggestedEntityName}**`);
          analysisLines.push("");
          analysisLines.push("| Column | Type | Unique | Sample |");
          analysisLines.push("|--------|------|--------|--------|");
          sheet.columns.forEach((col) => {
            analysisLines.push(
              `| ${col.name} | ${col.detectedType} | ${col.uniqueCount}/${col.totalCount} | ${col.sampleValues.slice(0, 3).join(", ")} |`
            );
          });
          analysisLines.push("");
        });

        const allCategories = sheets.map(s => s.suggestedCategory);
        const primaryCategory = allCategories[0] || "other";

        const analysis: ExcelAnalysis = {
          fileName: file.name,
          fileSize: file.size,
          sheets,
          suggestedAppName: sheets[0]?.suggestedEntityName
            ? `${sheets[0].suggestedEntityName} Management`
            : "Data Management App",
          suggestedDescription: `App to manage ${sheets.map(s => s.suggestedEntityName).join(", ")} data from ${file.name}`,
          analysisPrompt: analysisLines.join("\n"),
        };

        resolve(analysis);
      } catch (error) {
        reject(error);
      }
    };

    reader.onerror = (error) => reject(error);
    reader.readAsArrayBuffer(file);
  });
};
```

- [ ] **Step 2: Verify the module compiles**

Run: `cd /Users/nhn/Desktop/Work/guru/guru-next-fe/frontend-react && npx tsc --noEmit 2>&1 | tail -20`
Expected: No new errors introduced by this file

- [ ] **Step 3: Commit**

```bash
git add frontend-react/src/lib/excel-analyzer.ts
git commit -m "feat: add smart Excel analyzer with column type detection and entity suggestion"
```

---

## Task 2: Excel Preview Card Component

Visual preview of analyzed Excel data shown in chat input before sending.

**Files:**
- Create: `frontend-react/src/app/projects/components/ExcelPreviewCard.tsx`

- [ ] **Step 1: Create the ExcelPreviewCard component**

```tsx
// frontend-react/src/app/projects/components/ExcelPreviewCard.tsx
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
      {/* Header */}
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

      {/* Sheets */}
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

            {/* Column chips */}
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

      {/* Suggestion footer */}
      <div className="px-4 py-2 bg-emerald-100/30 dark:bg-emerald-900/10 border-t border-emerald-200/30 dark:border-emerald-800/20">
        <p className="text-[10px] text-emerald-700/70 dark:text-emerald-400/60">
          AI will analyze this data and suggest an app structure based on detected entities and relationships
        </p>
      </div>
    </div>
  );
};
```

- [ ] **Step 2: Commit**

```bash
git add frontend-react/src/app/projects/components/ExcelPreviewCard.tsx
git commit -m "feat: add ExcelPreviewCard component for visual Excel data preview"
```

---

## Task 3: Integrate Excel Analyzer into ChatInput

Wire the analyzer into the file attachment flow so Excel files show rich previews.

**Files:**
- Modify: `frontend-react/src/app/create/components/ChatInput.tsx:1-30` (imports and props)
- Modify: `frontend-react/src/app/create/components/ChatInput.tsx` (file handling logic)

- [ ] **Step 1: Add Excel analysis imports and state to ChatInput**

In `ChatInput.tsx`, add these imports at the top:
```typescript
import { analyzeExcelFile, type ExcelAnalysis } from "@/lib/excel-analyzer";
import { ExcelPreviewCard } from "@/app/projects/components/ExcelPreviewCard";
```

Add new props to `ChatInputProps`:
```typescript
interface ChatInputProps {
  // ... existing props ...
  excelAnalyses?: ExcelAnalysis[];
  onExcelAnalysisAdd?: (analysis: ExcelAnalysis) => void;
  onExcelAnalysisRemove?: (index: number) => void;
}
```

- [ ] **Step 2: Replace existing Excel-to-text parsing with smart analysis**

The existing ChatInput already parses Excel files via `parseExcelFile` and converts them to `.txt` attachments (around lines 162-169). **Replace** this with the new analyzer — do NOT keep both, as that would send duplicate data to the AI.

Find the existing Excel handling code:
```typescript
const isExcel = /\.(xlsx|xls)$/i.test(file.name);
if (isExcel) {
  const parsed = await parseExcelFile(file);
  // ... creates text file attachment
}
```

Replace with:
```typescript
const isExcel = /\.(xlsx|xls)$/i.test(file.name);
if (isExcel) {
  if (onExcelAnalysisAdd) {
    try {
      const analysis = await analyzeExcelFile(file);
      onExcelAnalysisAdd(analysis);
    } catch (err) {
      console.error("Excel analysis failed, falling back to raw parse:", err);
      // Fallback: keep original behavior
      const parsed = await parseExcelFile(file);
      const txtName = file.name.replace(/\.(xlsx|xls)$/i, ".parsed.txt");
      const textFile = new File([parsed], txtName, { type: "text/plain" });
      validFiles.push(textFile);
    }
    continue; // Don't add the Excel file as a raw attachment
  }
}
```

This ensures the AI gets the structured analysis via `<useful-context>` (from Task 4) instead of raw JSONL text. The `parseExcelFile` import can remain as a fallback.

- [ ] **Step 3: Render ExcelPreviewCard in the attachments area**

In the attachment preview section of ChatInput, render analyzed Excel files:
```tsx
{excelAnalyses && excelAnalyses.length > 0 && (
  <div className="space-y-2 mb-2">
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
```

- [ ] **Step 4: Verify build**

Run: `cd /Users/nhn/Desktop/Work/guru/guru-next-fe/frontend-react && bun run build 2>&1 | tail -5`
Expected: Build succeeds

- [ ] **Step 5: Commit**

```bash
git add frontend-react/src/app/create/components/ChatInput.tsx
git commit -m "feat: integrate Excel analyzer into ChatInput with visual preview cards"
```

---

## Task 4: Wire Excel Analysis into WorkspaceDashboard

Pass the Excel analysis data through to the chat message so AI gets structured context.

**Files:**
- Modify: `frontend-react/src/app/projects/components/WorkspaceDashboard.tsx:114-145` (state declarations)
- Modify: `frontend-react/src/app/projects/components/WorkspaceDashboard.tsx:576-640` (handleSendMessage)

- [ ] **Step 1: Add Excel analysis state to WorkspaceDashboard**

Add to state declarations around line 127:
```typescript
const [excelAnalyses, setExcelAnalyses] = useState<ExcelAnalysis[]>([]);
```

Import:
```typescript
import { type ExcelAnalysis } from "@/lib/excel-analyzer";
```

- [ ] **Step 2: Modify handleSendMessage to prepend Excel analysis context**

In `handleSendMessage`, before sending the message, prepend analysis context:
```typescript
let enrichedMessage = userInput;
if (excelAnalyses.length > 0) {
  const analysisContext = excelAnalyses.map(a => a.analysisPrompt).join("\n\n");
  enrichedMessage = `${userInput}\n\n<useful-context>\n${analysisContext}\n</useful-context>`;
  setExcelAnalyses([]); // Clear after sending
}
```

Use `enrichedMessage` instead of `userInput` in the `sendChatMessageStream` call.

- [ ] **Step 3: Pass Excel state to ChatInput component**

**IMPORTANT:** There are TWO `<ChatInput>` instances in WorkspaceDashboard — one in generation mode (~line 1361) and one in workspace mode (~line 1523). Add the new props to BOTH:
```tsx
<ChatInput
  // ... existing props ...
  excelAnalyses={excelAnalyses}
  onExcelAnalysisAdd={(analysis) => setExcelAnalyses(prev => [...prev, analysis])}
  onExcelAnalysisRemove={(index) => setExcelAnalyses(prev => prev.filter((_, i) => i !== index))}
/>
```
Apply this to both ChatInput instances. The `excelAnalyses` state is shared at the component level so both modes access the same data.

- [ ] **Step 4: Verify build**

Run: `cd /Users/nhn/Desktop/Work/guru/guru-next-fe/frontend-react && bun run build 2>&1 | tail -5`
Expected: Build succeeds

- [ ] **Step 5: Commit**

```bash
git add frontend-react/src/app/projects/components/WorkspaceDashboard.tsx
git commit -m "feat: wire Excel analysis context into chat messages for AI consumption"
```

---

## Task 5: Flexible Project Creation — Remove Mandatory Template

Redesign CreateProjectModal to allow freeform creation without requiring template selection.

**Files:**
- Modify: `frontend-react/src/app/projects/components/CreateProjectModal.tsx`

- [ ] **Step 1: Add freeform creation mode**

Restructure the modal to have two entry points:
1. **Quick Start** — type your idea directly (no template selection required)
2. **From Template** — existing template cards as optional shortcuts

Replace the step 1 section (lines 441-495) with a new layout:

```tsx
/* ---- Step 1: Choose how to start ---- */
<>
  <div className="flex items-center justify-between p-6 border-b border-gray-200 dark:border-gray-800">
    <div className="flex items-center gap-3">
      <div className="flex items-center justify-center w-9 h-9 rounded-lg bg-gradient-to-br from-[var(--guru-accent)] to-[var(--guru-glow)] text-white">
        <Sparkles className="w-5 h-5" />
      </div>
      <div>
        <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
          Create New App
        </h2>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Describe your idea or start from a template
        </p>
      </div>
    </div>
    <button onClick={handleClose} className="p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors">
      <X className="w-5 h-5 text-gray-500 dark:text-gray-400" />
    </button>
  </div>

  <div className="p-6 overflow-y-auto flex-1">
    {/* Freeform input — primary action */}
    <div className="mb-6">
      <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
        What do you want to build?
      </label>
      <textarea
        value={customPrompt}
        onChange={(e) => setCustomPrompt(e.target.value)}
        placeholder="e.g. An inventory management app to track products across multiple warehouses, with import/export logs and low-stock alerts..."
        rows={4}
        className="w-full px-4 py-3 border border-gray-300 dark:border-gray-700 rounded-xl bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[var(--guru-accent)] resize-none text-sm"
        autoFocus
      />
    </div>

    {/* Quick templates — secondary action */}
    <div>
      <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-3">
        Or start from a template
      </p>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        {appTemplates.filter(t => t.id !== "custom").map((template) => (
          <button
            key={template.id}
            onClick={() => handleTemplateSelect(template)}
            className="group flex flex-col items-center gap-2 p-3 rounded-xl border border-gray-200 dark:border-gray-700/50 hover:border-gray-400 dark:hover:border-gray-500 hover:shadow-md transition-all text-center"
          >
            <div className="flex items-center justify-center w-10 h-10 rounded-lg bg-gradient-to-br from-[var(--guru-accent)] to-[var(--guru-glow)] text-white">
              <template.icon className="w-5 h-5" />
            </div>
            <span className="text-xs font-medium text-gray-700 dark:text-gray-300">
              {template.name}
            </span>
          </button>
        ))}
      </div>
    </div>
  </div>

  {/* Footer with direct create button */}
  <div className="flex items-center justify-end gap-3 p-6 border-t border-gray-200 dark:border-gray-800">
    <button onClick={handleClose} className="px-4 py-2 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors">
      Cancel
    </button>
    <button
      onClick={() => {
        if (customPrompt.trim()) {
          setSelectedTemplate(appTemplates.find(t => t.id === "custom") || null);
          setStep(2);
        }
      }}
      disabled={!customPrompt.trim()}
      className="px-6 py-2 bg-gray-900 dark:bg-white text-white dark:text-gray-900 rounded-lg hover:bg-gray-800 dark:hover:bg-gray-100 transition-colors disabled:opacity-50 disabled:cursor-not-allowed font-medium flex items-center gap-2"
    >
      <Sparkles className="w-4 h-4" />
      Next
    </button>
  </div>
</>
```

- [ ] **Step 2: Simplify step 2 — auto-detect category from prompt**

Add a utility function to auto-detect category from the user's description:
```typescript
const autoDetectCategory = (prompt: string): string => {
  const lower = prompt.toLowerCase();
  if (/order|invoice|payment|checkout|cart|purchase/.test(lower)) return "orders";
  if (/inventory|stock|warehouse|product|sku/.test(lower)) return "inventory";
  if (/customer|client|crm|contact|lead/.test(lower)) return "crm";
  if (/analytics|report|dashboard|chart|metric/.test(lower)) return "analytics";
  if (/manufactur|production|assembly|bom/.test(lower)) return "manufacturing";
  if (/maintenance|repair|asset|equipment/.test(lower)) return "maintenance";
  if (/procure|supplier|vendor|purchase order/.test(lower)) return "procurement";
  if (/warehouse|storage|location|bin/.test(lower)) return "warehouse";
  if (/invoice|bill|receipt|accounting/.test(lower)) return "invoice";
  return "other";
};
```

Call it when entering step 2 with a freeform prompt:
```typescript
// In the "Next" button handler:
if (!selectedCategory) {
  setSelectedCategory(autoDetectCategory(customPrompt));
}
```

- [ ] **Step 3: Auto-generate project name from prompt**

Add name suggestion when user goes to step 2 without selecting a template:
```typescript
const suggestProjectName = (prompt: string): string => {
  // Extract first noun phrase or use first 5 words
  const words = prompt.trim().split(/\s+/).slice(0, 5).join(" ");
  return words.length > 40 ? words.slice(0, 40) + "..." : words;
};
```

Set it when entering step 2:
```typescript
if (!name.trim()) {
  setName(suggestProjectName(customPrompt));
}
```

- [ ] **Step 3b: Send prompt to backend in creation and pass as URL param**

The existing `handleCreate` function (line 282) sends `name`, `description`, `category` but NOT the user's prompt. The prompt is currently passed as a URL parameter (`?prompt=...`) when navigating to the project page, and the WorkspaceDashboard auto-sends it as the first chat message.

Update the navigation after creation to include the freeform prompt:
```typescript
// In the "complete" handler (around line 341-345):
const finalPrompt = buildFinalPrompt();
const promptParam = finalPrompt ? `?prompt=${encodeURIComponent(finalPrompt)}` : "";
navigate(`/projects/${parsed.containerId}${promptParam}`);
```

This ensures the user's freeform description is sent as the first chat message to the AI, which triggers the BA phase.

- [ ] **Step 4: Verify build**

Run: `cd /Users/nhn/Desktop/Work/guru/guru-next-fe/frontend-react && bun run build 2>&1 | tail -5`
Expected: Build succeeds

- [ ] **Step 5: Commit**

```bash
git add frontend-react/src/app/projects/components/CreateProjectModal.tsx
git commit -m "feat: flexible project creation with freeform input as primary action, templates as shortcuts"
```

---

## Task 6: Requirement Summary Component for PhasePanel

Display structured requirements extracted during BA phase.

**Files:**
- Create: `frontend-react/src/app/projects/components/RequirementSummary.tsx`
- Modify: `frontend-react/src/app/projects/components/PhasePanel.tsx`

- [ ] **Step 1: Create RequirementSummary component**

```tsx
// frontend-react/src/app/projects/components/RequirementSummary.tsx
import { Box, Database, FileText, Layout, Users } from "lucide-react";

interface RequirementItem {
  type: "entity" | "page" | "feature" | "integration";
  name: string;
  detail?: string;
}

interface RequirementSummaryProps {
  summary: string; // The BA phase summary text from AI
}

const typeConfig = {
  entity: { icon: Database, color: "text-blue-500", bg: "bg-blue-50 dark:bg-blue-900/20" },
  page: { icon: Layout, color: "text-purple-500", bg: "bg-purple-50 dark:bg-purple-900/20" },
  feature: { icon: Box, color: "text-emerald-500", bg: "bg-emerald-50 dark:bg-emerald-900/20" },
  integration: { icon: Users, color: "text-orange-500", bg: "bg-orange-50 dark:bg-orange-900/20" },
};

/**
 * Parses the BA summary text to extract structured requirements.
 * Expects format like "3 entities, 5 pages, 2 features" or
 * bullet points with entity/page/feature markers.
 */
const parseSummary = (summary: string): RequirementItem[] => {
  const items: RequirementItem[] = [];

  // Try to extract counts from summary like "3 entities, 5 endpoints, 3 pages"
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

  // If no structured data found, show summary as-is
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
```

- [ ] **Step 2: Integrate into PhasePanel**

In `PhasePanel.tsx`, import and render `RequirementSummary` for completed BA phases:

Add import:
```typescript
import { RequirementSummary } from "./RequirementSummary";
```

Replace ONLY the summary rendering inside the existing `{isExpanded && (...)}` block (lines 310-313). Do NOT add another `isExpanded` wrapper — it's already inside one. Replace:
```tsx
{phase.summary && (
  <p className="text-[11px] text-gray-500 dark:text-gray-400 mb-2 ml-10">
    {phase.summary}
  </p>
)}
```
With:
```tsx
{phase.summary && phase.phaseKey === "ba" && phase.status === "completed" ? (
  <RequirementSummary summary={phase.summary} />
) : phase.summary ? (
  <p className="text-[11px] text-gray-500 dark:text-gray-400 mb-2 ml-10">
    {phase.summary}
  </p>
) : null}
```

- [ ] **Step 3: Verify build**

Run: `cd /Users/nhn/Desktop/Work/guru/guru-next-fe/frontend-react && bun run build 2>&1 | tail -5`
Expected: Build succeeds

- [ ] **Step 4: Commit**

```bash
git add frontend-react/src/app/projects/components/RequirementSummary.tsx frontend-react/src/app/projects/components/PhasePanel.tsx
git commit -m "feat: add RequirementSummary component to display structured BA results in PhasePanel"
```

---

## Task 7: Enhanced AI Instructions — Structured BA Phase

Update the AI system prompt so the BA phase asks structured questions and produces better analysis.

**Files:**
- Modify: `ai-python/instructions/guru_core.txt`

- [ ] **Step 1: Replace BA phase behavior in guru_core.txt**

Find the section `## PHASE PIPELINE (CRITICAL — NEW WORKFLOW)` and update the BA phase instructions. After the line `1. **Analyze the request** — identify entities, features, pages needed`, add structured analysis instructions:

```
### BA Phase — Structured Requirement Analysis (CRITICAL)
When starting a BA phase, do NOT just list entities. Follow this structured analysis:

1. **Understand the business context:**
   - What industry/domain is this for?
   - Who are the target users? (admin, staff, customers, etc.)
   - What problem does this solve?

2. **Extract entities & relationships:**
   - List every entity with its key fields and types
   - Map relationships (one-to-many, many-to-many)
   - Identify which entity is the "core" entity

3. **Define pages & user flows:**
   - List every page needed with its purpose
   - Define the primary navigation structure
   - Map the key user journeys (e.g., "create order → add items → submit → view status")

4. **Identify key features:**
   - CRUD operations per entity
   - Dashboard/analytics requirements
   - Search, filter, sort needs
   - Special business logic (auto-calculations, validations, status workflows)

5. **When user uploads Excel data:**
   - Analyze the <useful-context> section containing Excel analysis
   - Map Excel columns to entity fields
   - Suggest data model based on detected column types
   - Propose pages that match the data structure
   - Ask: "I detected [X columns] in your data. Here's what I suggest for your app: [summary]. Should I proceed?"

Present this analysis clearly with headers, then emit <guru-phase-complete key="ba"> with a summary like:
"4 entities (Product, Category, Order, OrderItem), 6 pages (Dashboard, Products, Orders, Customers, Reports, Settings), key features: order workflow, stock tracking, revenue dashboard"
```

- [ ] **Step 2: Update BA phase auto_advance default**

In the same file, find the `<guru-plan>` example and change BA phase:

Old:
```xml
<phase key="ba" label="Business Analysis" auto_advance="true"/>
```

New:
```xml
<phase key="ba" label="Business Analysis" auto_advance="false"/>
```

Also update the explanation text:
Old: `auto_advance="true"`: Phase completes automatically
New: Add note that BA phase should be `auto_advance="false"` so user can review requirements before frontend generation begins.

- [ ] **Step 3: Commit**

```bash
git add ai-python/instructions/guru_core.txt
git commit -m "feat: structured BA phase with interactive requirement analysis and Excel-aware instructions"
```

---

## Task 8: Enhanced AI Instructions — Beautiful Frontend Generation

Upgrade the AI instructions to produce higher-quality, more visually polished frontends.

**Files:**
- Modify: `ai-python/instructions/guru_core.txt`

- [ ] **Step 1: Add frontend design quality section**

After the `### Focus on Layout & Design First` section (around line 166), add a new section:

```markdown
### Frontend Design Quality Standards (CRITICAL)

Generate frontends that look like they were designed by a professional UI designer, not a developer. Follow these rules:

#### Layout Principles
- **Use whitespace generously** — padding of 24-32px on containers, 16-20px gaps between elements
- **Visual hierarchy** — use font sizes (text-2xl for headings, text-sm for secondary), font weights (font-bold, font-medium, font-normal), and color contrast to guide the eye
- **Consistent spacing** — use Tailwind's spacing scale consistently (space-y-4, gap-6, p-6)
- **Max-width containers** — content should never stretch full width on large screens. Use max-w-7xl mx-auto

#### Color & Theming
- **Use semantic colors** — not raw hex values. Use Tailwind's color palette: slate for neutrals, blue/indigo for primary actions, emerald for success, amber for warnings, red for errors
- **Subtle backgrounds** — use bg-gray-50/bg-slate-50 for sections, bg-white for cards, avoid harsh color blocks
- **Border subtlety** — use border-gray-200 dark:border-gray-800, avoid thick or bright borders
- **Hover states on everything interactive** — cards, buttons, table rows

#### Component Quality
- **Cards** — use rounded-xl, shadow-sm hover:shadow-md transition, proper padding (p-6)
- **Tables** — zebra striping (even:bg-gray-50), sticky headers, proper cell padding, truncate long text
- **Forms** — labeled inputs with proper spacing, validation states, focus rings (focus:ring-2 focus:ring-blue-500)
- **Buttons** — primary (bg-blue-600 hover:bg-blue-700 text-white rounded-lg px-4 py-2), secondary (border variant), icon buttons for actions
- **Empty states** — always beautiful with icon + heading + description + CTA button, centered, generous padding

#### Dashboard & Stats
- **Stat cards** — icon + label + value + trend indicator, in a responsive grid (grid-cols-1 sm:grid-cols-2 lg:grid-cols-4)
- **Charts** — use Recharts with clean styling, proper legends, responsive containers
- **Activity feeds** — avatar + action + timestamp, relative time formatting

#### Navigation
- **Sidebar** — fixed left, w-64, with logo area, nav items with icons, active state (bg-blue-50 text-blue-600), collapsible on mobile
- **Breadcrumbs** — for nested pages
- **Tab navigation** — for sub-sections within a page

#### Animations (use sparingly)
- **Page transitions** — fade-in on mount (opacity 0→1, translateY 8px→0, 300ms)
- **List items** — staggered fade-in (50ms delay between items)
- **Hover effects** — scale(1.02) on cards, color transitions on buttons
- **Loading states** — skeleton screens, not spinners (use animate-pulse on gray blocks)

#### Responsive Design
- All layouts must work on mobile (375px) through desktop (1440px)
- Use responsive grid: grid-cols-1 md:grid-cols-2 lg:grid-cols-3
- Sidebar collapses to hamburger menu on mobile
- Tables scroll horizontally on mobile (overflow-x-auto)
```

- [ ] **Step 2: Add requirement-matching verification instruction**

After the design quality section, add:

```markdown
### Requirement Matching Verification
Before emitting <guru-phase-complete key="design_frontend">, verify:
1. **Every entity from BA** has at least one page for viewing/managing it
2. **Every page planned in BA** has been created with proper routing
3. **Every feature identified in BA** is reflected in the UI (forms, filters, actions)
4. **Navigation includes all pages** — no orphan pages without nav links
5. **Data types match** — if BA identified a date field, the form uses a date picker; if currency, the display formats it

If anything is missing, add it before completing the phase. The frontend must cover 100% of the requirements identified in BA.
```

- [ ] **Step 3: Commit**

```bash
git add ai-python/instructions/guru_core.txt
git commit -m "feat: add frontend design quality standards and requirement matching verification to AI instructions"
```

---

## Task 9: Verify Full Build and Integration

End-to-end verification that all changes work together.

**Files:**
- All modified files

- [ ] **Step 1: Run full build**

Run: `cd /Users/nhn/Desktop/Work/guru/guru-next-fe/frontend-react && bun run build`
Expected: Build succeeds with no errors

- [ ] **Step 2: Run linter**

Run: `cd /Users/nhn/Desktop/Work/guru/guru-next-fe/frontend-react && bun run lint`
Expected: No errors (warnings acceptable)

- [ ] **Step 3: Verify all new files exist**

Check these files exist:
- `frontend-react/src/lib/excel-analyzer.ts`
- `frontend-react/src/app/projects/components/ExcelPreviewCard.tsx`
- `frontend-react/src/app/projects/components/RequirementSummary.tsx`

- [ ] **Step 4: Verify modified files**

Review that these files compile without type errors:
- `frontend-react/src/app/create/components/ChatInput.tsx`
- `frontend-react/src/app/projects/components/WorkspaceDashboard.tsx`
- `frontend-react/src/app/projects/components/CreateProjectModal.tsx`
- `frontend-react/src/app/projects/components/PhasePanel.tsx`

- [ ] **Step 5: Final commit (only if there are uncommitted fixes)**

```bash
git status
# Only if there are changes:
git add frontend-react/src/ ai-python/instructions/
git commit -m "chore: fix remaining build/lint issues from requirement analysis improvements"
```
