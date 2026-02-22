import { exec } from "child_process";
import fs from "fs/promises";
import { promisify } from "util";
import * as processService from "./process";

const execAsync = promisify(exec);

export async function exportProjectCode(id: string): Promise<Buffer> {
  const projectPath = processService.getProjectPath(id);
  if (!projectPath) throw new Error("Project not found");

  const zipPath = `/tmp/export-${id}-${Date.now()}.zip`;

  try {
    // Zip directly without copying or building — user can build locally
    await execAsync(
      `zip -r ${zipPath} . -x "node_modules/*" ".next/*" "*.DS_Store"`,
      { cwd: projectPath }
    );
    const zipBuffer = await fs.readFile(zipPath);
    await fs.rm(zipPath, { force: true });
    return zipBuffer;
  } catch (error) {
    await fs.rm(zipPath, { force: true }).catch(() => {});
    throw new Error(
      `Export failed: ${
        error instanceof Error ? error.message : "Unknown error"
      }`
    );
  }
}
