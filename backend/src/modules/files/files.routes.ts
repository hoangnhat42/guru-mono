import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import * as diskFiles from "./disk-files.service";
import * as exportService from "./export.service";
import * as packageService from "./package.service";
import { AppError } from "../../lib/errors";
import {
  fileParamsSchema,
  writeFileBodySchema,
  renameFileBodySchema,
  deleteFileBodySchema,
  addDependencyBodySchema,
} from "./files.schema";

export const fileRoutes = new Hono()
  // === New API routes ===
  .get(
    "/:containerId/tree",
    zValidator("param", fileParamsSchema),
    async (c) => {
      const { containerId } = c.req.valid("param");
      const fileTree = await diskFiles.getFileTree(containerId);
      return c.json({ success: true, fileTree });
    }
  )

  .get(
    "/:containerId/content-tree",
    zValidator("param", fileParamsSchema),
    async (c) => {
      const { containerId } = c.req.valid("param");
      const fileContentTree = await diskFiles.getFileContentTree(containerId);
      return c.json({ success: true, fileContentTree });
    }
  )

  .get(
    "/:containerId/content",
    zValidator("param", fileParamsSchema),
    async (c) => {
      const { containerId } = c.req.valid("param");
      const filePath = c.req.query("path");
      if (!filePath) throw AppError.badRequest("File path is required");
      const content = await diskFiles.readProjectFile(containerId, filePath);
      return c.json({ success: true, content });
    }
  )

  .post(
    "/:containerId/undo",
    zValidator("param", fileParamsSchema),
    async (c) => {
      const { containerId } = c.req.valid("param");
      const snapshotService = await import("./snapshot.service");
      const messageId = await snapshotService.getLatestUndoableMessageId(containerId);
      if (!messageId) {
        throw AppError.badRequest("Nothing to undo");
      }
      const result = await snapshotService.restoreSnapshots(containerId, messageId);
      return c.json({ success: true, ...result });
    }
  )

  // === Backward-compatible routes (used by current frontend) ===
  .get("/:containerId/files", async (c) => {
    const containerId = c.req.param("containerId");
    const files = await diskFiles.listProjectFiles(containerId);
    return c.json({ success: true, path: ".", files });
  })

  .get("/:containerId/file-tree", async (c) => {
    const containerId = c.req.param("containerId");
    const fileTree = await diskFiles.getFileTree(containerId);
    return c.json({ success: true, fileTree });
  })

  .get("/:containerId/file-content-tree", async (c) => {
    const containerId = c.req.param("containerId");
    const fileContentTree = await diskFiles.getFileContentTree(containerId);
    return c.json({ success: true, fileContentTree });
  })

  .get("/:containerId/file", async (c) => {
    const containerId = c.req.param("containerId");
    const filePath = c.req.query("path");
    if (!filePath) throw AppError.badRequest("File path is required");
    const content = await diskFiles.readProjectFile(containerId, filePath);
    return c.json({ success: true, content });
  })

  .put("/:containerId/files", async (c) => {
    const containerId = c.req.param("containerId");
    const body = await c.req.json();
    await diskFiles.writeProjectFile(containerId, body.path, body.content);
    return c.json({ success: true, message: "File updated successfully" });
  })

  .put("/:containerId/files/rename", async (c) => {
    const containerId = c.req.param("containerId");
    const body = await c.req.json();
    await diskFiles.renameProjectFile(containerId, body.oldPath, body.newPath);
    return c.json({ success: true, message: "File renamed successfully" });
  })

  .delete("/:containerId/files", async (c) => {
    const containerId = c.req.param("containerId");
    const body = await c.req.json();
    await diskFiles.removeProjectFile(containerId, body.path);
    return c.json({ success: true, message: "File removed successfully" });
  })

  .post("/:containerId/dependencies", async (c) => {
    const containerId = c.req.param("containerId");
    const body = await c.req.json();
    const output = await packageService.addDependency(
      containerId,
      body.packageName,
      body.isDev ?? false
    );
    return c.json({ success: true, message: "Dependency added successfully", output });
  })

  .get("/:containerId/export", async (c) => {
    throw AppError.badRequest("Export not yet available for file-based projects");
  });
