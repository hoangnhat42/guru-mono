import * as XLSX from "xlsx";

/**
 * Parses an Excel file and returns its content as a formatted string.
 * It converts each sheet into a JSON Lines format where each line represents a row
 * with column keys (A, B, C...). This is efficient for sparse data as empty cells
 * are completely omitted, avoiding massive CSV overhead for separated columns.
 */
export const parseExcelFile = async (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();

        reader.onload = (e) => {
            try {
                const data = e.target?.result;
                const workbook = XLSX.read(data, { type: "array" });

                console.group(`Parsing Excel: ${file.name} (${file.size} bytes)`);
                let result = `File: ${file.name}\n\n`;

                workbook.SheetNames.forEach((sheetName) => {
                    const sheet = workbook.Sheets[sheetName];
                    console.log(`Processing Sheet: ${sheetName}`, { range: sheet['!ref'] });

                    // Use sheet_to_json with header: "A" gives us objects like { A: "Val", C: "Val" }
                    // Empty cells are automatically omitted from the object keys.
                    const rows = XLSX.utils.sheet_to_json(sheet, {
                        header: "A",
                        blankrows: false,
                        defval: undefined // Ensure empty cells are undefined/omitted
                    });

                    console.log(`Row count (pre-filter): ${rows.length}`);

                    if (rows.length > 0) {
                        // Further filter to remove rows that might be technically non-empty but have only whitespace values
                        const cleanRows = rows.filter((row: any) => {
                            // Get all values from the row object
                            const values = Object.values(row);
                            // Check if any value is non-empty string
                            return values.some(val =>
                                val !== null &&
                                val !== undefined &&
                                String(val).trim() !== ""
                            );
                        });

                        console.log(`Clean rows count: ${cleanRows.length}`);

                        if (cleanRows.length > 0) {
                            result += `Sheet: ${sheetName}\n`;
                            result += "```jsonl\n"; // Mark as JSON Lines

                            // Convert each row to a JSON string
                            // This format is: {"A":"Value","Z":"Value"}
                            // It effectively skips all empty columns between A and Z
                            cleanRows.forEach(row => {
                                result += JSON.stringify(row) + "\n";
                            });

                            result += "```\n\n";
                        }
                    }
                });

                console.log("Final parsed content length:", result.length);
                console.groupEnd();
                resolve(result);
            } catch (error) {
                console.error("Excel parsing error:", error);
                console.groupEnd();
                reject(error);
            }
        };

        reader.onerror = (error) => reject(error);
        reader.readAsArrayBuffer(file);
    });
};