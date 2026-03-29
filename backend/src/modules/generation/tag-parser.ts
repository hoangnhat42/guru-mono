export interface FileOperation {
  type: "write" | "rename" | "delete" | "dependency";
  path: string;
  content?: string;
  newPath?: string;
  packageName?: string;
  version?: string;
}

const patterns = {
  write:
    /<dec-write\s+(?:path|file_path)="([^"]+)">([\s\S]*?)<\/dec-write>/g,
  rename:
    /<dec-rename\s+from="([^"]+)"\s+to="([^"]+)"\s*\/>/g,
  delete:
    /<dec-delete\s+(?:path|file_path)="([^"]+)"\s*\/>/g,
  dependency:
    /<dec-add-dependency(?:\s+name="([^"]+)"(?:\s+version="([^"]+)")?)?>(.*?)<\/dec-add-dependency>/g,
};

export function parseOperations(content: string): FileOperation[] {
  const ops: FileOperation[] = [];

  // Reset all regex lastIndex
  for (const pattern of Object.values(patterns)) {
    pattern.lastIndex = 0;
  }

  let match: RegExpExecArray | null;

  // Protected files that AI must NOT overwrite
  const PROTECTED_FILES = new Set([
    "package.json",
    "next.config.ts",
    "next.config.mjs",
    "next.config.js",
    "tsconfig.json",
    "postcss.config.mjs",
    "components.json",
    "bun.lock",
  ]);

  // Parse writes
  while ((match = patterns.write.exec(content)) !== null) {
    const filePath = match[1];
    const fileName = filePath.split("/").pop() || "";

    // Skip protected config files
    if (PROTECTED_FILES.has(fileName) && !filePath.startsWith("backend/")) {
      continue;
    }

    let fileContent = match[2].trim();
    // Strip markdown code fences that AI sometimes wraps around code
    fileContent = fileContent.replace(/^```(?:typescript|tsx|jsx|javascript|css|json|html|ts|js)?\n?/i, "");
    fileContent = fileContent.replace(/\n?```\s*$/, "");
    ops.push({
      type: "write",
      path: filePath,
      content: fileContent.trim(),
    });
  }

  // Parse renames
  patterns.rename.lastIndex = 0;
  while ((match = patterns.rename.exec(content)) !== null) {
    ops.push({
      type: "rename",
      path: match[1],
      newPath: match[2],
    });
  }

  // Parse deletes
  patterns.delete.lastIndex = 0;
  while ((match = patterns.delete.exec(content)) !== null) {
    ops.push({
      type: "delete",
      path: match[1],
    });
  }

  // Parse dependencies
  patterns.dependency.lastIndex = 0;
  while ((match = patterns.dependency.exec(content)) !== null) {
    const packageName = match[1] || match[3]?.trim();
    if (packageName) {
      ops.push({
        type: "dependency",
        path: packageName,
        packageName,
        version: match[2] || undefined,
      });
    }
  }

  return ops;
}

export function hasOperations(content: string): boolean {
  for (const pattern of Object.values(patterns)) {
    pattern.lastIndex = 0;
    if (pattern.test(content)) return true;
  }
  return false;
}
