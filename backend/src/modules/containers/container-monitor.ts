import { db } from "../../db";
import { errorLogs } from "../../db/schema";
import { docker } from "./containers.service";
import { logger } from "../../lib/logger";
import { v4 as uuidv4 } from "uuid";

const activeMonitors = new Map<string, AbortController>();

const ERROR_PATTERNS = [
  // Next.js build errors
  { pattern: /Error:\s+(.+)\n\s+at\s+(.+)/m, type: "build" as const },
  { pattern: /Module not found:\s+(.+)/m, type: "build" as const },
  { pattern: /SyntaxError:\s+(.+)/m, type: "build" as const },
  { pattern: /TypeError:\s+(.+)/m, type: "runtime" as const },
  { pattern: /ReferenceError:\s+(.+)/m, type: "runtime" as const },
  // React errors
  { pattern: /Unhandled Runtime Error\n(.+)/m, type: "runtime" as const },
  { pattern: /Error: (.+)\n\s+at (.+)\((.+):(\d+):(\d+)\)/m, type: "runtime" as const },
];

function parseErrorFromLog(
  log: string
): { type: "build" | "runtime"; message: string; filePath?: string; stackTrace?: string } | null {
  for (const { pattern, type } of ERROR_PATTERNS) {
    const match = log.match(pattern);
    if (match) {
      // Try to extract file path from the error
      const filePathMatch = log.match(/(?:at|in)\s+(?:.*?\()?((?:\/app\/|src\/|\.\/)[^\s:)]+)/);
      return {
        type,
        message: match[1] || match[0],
        filePath: filePathMatch?.[1]?.replace("/app/my-nextjs-app/", "") || undefined,
        stackTrace: log.slice(0, 2000),
      };
    }
  }
  return null;
}

export async function startMonitoring(containerId: string): Promise<void> {
  // Stop existing monitor if any
  stopMonitoring(containerId);

  const controller = new AbortController();
  activeMonitors.set(containerId, controller);

  try {
    const container = docker.getContainer(containerId);
    const logStream = await container.logs({
      follow: true,
      stdout: true,
      stderr: true,
      tail: 0,
      since: Math.floor(Date.now() / 1000),
    });

    let buffer = "";

    logStream.on("data", (chunk: Buffer) => {
      if (controller.signal.aborted) {
        logStream.destroy();
        return;
      }

      // Docker log format: 8-byte header + payload
      const text = chunk.toString("utf-8");
      buffer += text;

      // Process complete lines
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        // Strip Docker log header (first 8 bytes)
        const cleanLine = line.length > 8 ? line.slice(8) : line;
        const parsed = parseErrorFromLog(cleanLine);
        if (parsed) {
          saveError(containerId, parsed).catch((err) =>
            logger.error({ err }, "Failed to save error log")
          );
        }
      }
    });

    logStream.on("error", (err: Error) => {
      if (!controller.signal.aborted) {
        logger.error({ err, containerId }, "Container log stream error");
      }
    });

    logger.info({ containerId }, "Started container error monitoring");
  } catch (err) {
    logger.error({ err, containerId }, "Failed to start container monitoring");
    activeMonitors.delete(containerId);
  }
}

export function stopMonitoring(containerId: string): void {
  const controller = activeMonitors.get(containerId);
  if (controller) {
    controller.abort();
    activeMonitors.delete(containerId);
    logger.info({ containerId }, "Stopped container error monitoring");
  }
}

async function saveError(
  containerId: string,
  error: { type: "build" | "runtime"; message: string; filePath?: string; stackTrace?: string }
): Promise<void> {
  await db.insert(errorLogs).values({
    id: uuidv4(),
    projectId: containerId,
    type: error.type,
    message: error.message,
    stackTrace: error.stackTrace,
    filePath: error.filePath,
    resolved: false,
  });

  logger.warn(
    { containerId, type: error.type, message: error.message },
    "Container error detected"
  );
}

export async function getUnresolvedErrors(containerId: string) {
  const { eq, and } = await import("drizzle-orm");
  return db
    .select()
    .from(errorLogs)
    .where(
      and(
        eq(errorLogs.projectId, containerId),
        eq(errorLogs.resolved, false)
      )
    )
    .orderBy(errorLogs.createdAt);
}

export async function markErrorsResolved(
  containerId: string,
  resolvedByMessageId: string
): Promise<void> {
  const { eq, and } = await import("drizzle-orm");
  await db
    .update(errorLogs)
    .set({ resolved: true, resolvedByMessageId: resolvedByMessageId })
    .where(
      and(
        eq(errorLogs.projectId, containerId),
        eq(errorLogs.resolved, false)
      )
    );
}
