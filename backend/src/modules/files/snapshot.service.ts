import { eq, desc, and } from "drizzle-orm";
import { db } from "../../db";
import { fileSnapshots, fileOperations } from "../../db/schema";
import { docker } from "../containers/containers.service";
import * as fileService from "./files.service";
import { logger } from "../../lib/logger";
import { v4 as uuidv4 } from "uuid";

export async function snapshotFile(
  projectId: string,
  messageId: string,
  filePath: string,
  operation: string
): Promise<string> {
  let currentContent = "";
  try {
    currentContent = await fileService.readFile(docker, projectId, filePath);
  } catch {
    // File doesn't exist yet (new file) — snapshot empty
    currentContent = "";
  }

  const snapshotId = uuidv4();
  await db.insert(fileSnapshots).values({
    id: snapshotId,
    projectId,
    messageId,
    filePath,
    content: currentContent,
    operation,
  });

  logger.debug({ snapshotId, filePath, operation }, "File snapshot created");
  return snapshotId;
}

export async function restoreSnapshots(
  projectId: string,
  messageId: string
): Promise<{ restored: string[]; failed: string[] }> {
  const snapshots = await db
    .select()
    .from(fileSnapshots)
    .where(
      and(
        eq(fileSnapshots.projectId, projectId),
        eq(fileSnapshots.messageId, messageId)
      )
    )
    .orderBy(desc(fileSnapshots.createdAt));

  const restored: string[] = [];
  const failed: string[] = [];

  for (const snapshot of snapshots) {
    try {
      if (snapshot.operation === "delete") {
        // File was deleted — restore it by writing original content
        await fileService.writeFile(
          projectId,
          snapshot.filePath,
          snapshot.content
        );
      } else if (snapshot.operation === "write" && snapshot.content === "") {
        // File was created (didn't exist before) — delete it
        await fileService.removeFile(projectId, snapshot.filePath);
      } else {
        // File was modified — restore original content
        await fileService.writeFile(
          projectId,
          snapshot.filePath,
          snapshot.content
        );
      }
      restored.push(snapshot.filePath);
    } catch (err) {
      logger.error({ err, filePath: snapshot.filePath }, "Failed to restore snapshot");
      failed.push(snapshot.filePath);
    }
  }

  // Mark operations as rolled back
  await db
    .update(fileOperations)
    .set({ status: "rolled_back" })
    .where(
      and(
        eq(fileOperations.projectId, projectId),
        eq(fileOperations.messageId, messageId)
      )
    );

  logger.info({ projectId, messageId, restored, failed }, "Snapshots restored");
  return { restored, failed };
}

export async function getLatestUndoableMessageId(
  projectId: string
): Promise<string | null> {
  const [latest] = await db
    .select({ messageId: fileSnapshots.messageId })
    .from(fileSnapshots)
    .where(eq(fileSnapshots.projectId, projectId))
    .orderBy(desc(fileSnapshots.createdAt))
    .limit(1);

  return latest?.messageId ?? null;
}
