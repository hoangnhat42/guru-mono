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
  analysisPrompt: string;
}

const detectColumnType = (values: any[]): ColumnAnalysis["detectedType"] => {
  const nonEmpty = values.filter(v => v !== null && v !== undefined && String(v).trim() !== "");
  if (nonEmpty.length === 0) return "text";

  const sample = nonEmpty.slice(0, 50);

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
