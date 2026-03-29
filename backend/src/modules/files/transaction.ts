import { db } from "../../db";
import { fileOperations } from "../../db/schema";
import { docker } from "../containers/containers.service";
import * as fileService from "./files.service";
import * as snapshotService from "./snapshot.service";
import * as packageService from "./package.service";
import { logger } from "../../lib/logger";
import { v4 as uuidv4 } from "uuid";
import type { FileOperation } from "../generation/tag-parser";

export interface OperationResult {
  type: string;
  path: string;
  status: "success" | "failed" | "rolled_back";
  error?: string;
}

export async function executeOperations(
  containerId: string,
  messageId: string,
  operations: FileOperation[]
): Promise<{ results: OperationResult[]; canUndo: boolean }> {
  if (operations.length === 0) {
    return { results: [], canUndo: false };
  }

  const results: OperationResult[] = [];
  const snapshotIds: string[] = [];
  let hasFailed = false;

  // Phase 1: Snapshot all affected files
  for (const op of operations) {
    if (op.type === "dependency") continue; // Dependencies don't need snapshots
    try {
      const snapshotId = await snapshotService.snapshotFile(
        containerId,
        messageId,
        op.path,
        op.type
      );
      snapshotIds.push(snapshotId);
    } catch (err) {
      logger.error({ err, op }, "Failed to create snapshot");
    }
  }

  // Phase 2: Execute operations sequentially
  for (const op of operations) {
    const opId = uuidv4();

    try {
      switch (op.type) {
        case "write":
          await fileService.writeFile(containerId, op.path, op.content!);
          break;
        case "rename":
          await fileService.renameFile(containerId, op.path, op.newPath!);
          break;
        case "delete":
          await fileService.removeFile(containerId, op.path);
          break;
        case "dependency":
          await packageService.addDependency(containerId, op.packageName!);
          break;
      }

      await db.insert(fileOperations).values({
        id: opId,
        projectId: containerId,
        messageId,
        type: op.type,
        filePath: op.path,
        newPath: op.newPath,
        status: "success",
      });

      results.push({ type: op.type, path: op.path, status: "success" });
      logger.info({ type: op.type, path: op.path }, "File operation succeeded");
    } catch (err) {
      hasFailed = true;
      const errorMsg = err instanceof Error ? err.message : "Unknown error";

      await db.insert(fileOperations).values({
        id: opId,
        projectId: containerId,
        messageId,
        type: op.type,
        filePath: op.path,
        newPath: op.newPath,
        status: "failed",
        error: errorMsg,
      });

      results.push({ type: op.type, path: op.path, status: "failed", error: errorMsg });
      logger.error({ type: op.type, path: op.path, error: errorMsg }, "File operation failed");

      // Rollback all previous operations
      logger.info({ messageId }, "Rolling back all operations due to failure");
      await snapshotService.restoreSnapshots(containerId, messageId);

      // Mark remaining operations as rolled back
      for (const r of results) {
        if (r.status === "success") r.status = "rolled_back";
      }
      break;
    }
  }

  return { results, canUndo: !hasFailed && results.length > 0 };
}
