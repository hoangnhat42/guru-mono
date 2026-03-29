import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { docker } from "../containers/containers.service";
import * as fileService from "./files.service";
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
      const fileTree = await fileService.getFileTree(docker, containerId);
      return c.json({ success: true, fileTree });
    }
  )

  .get(
    "/:containerId/content-tree",
    zValidator("param", fileParamsSchema),
    async (c) => {
      const { containerId } = c.req.valid("param");
      const fileContentTree = await fileService.getFileContentTree(docker, containerId);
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
      const content = await fileService.readFile(docker, containerId, filePath);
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
    const containerPath = (c.req.query("path") as string) || "/app/my-nextjs-app";
    const files = await fileService.listFiles(docker, containerId, containerPath);
    return c.json({ success: true, path: containerPath, files });
  })

  .get("/:containerId/file-tree", async (c) => {
    const containerId = c.req.param("containerId");
    const fileTree = await fileService.getFileTree(docker, containerId);
    return c.json({ success: true, fileTree });
  })

  .get("/:containerId/file-content-tree", async (c) => {
    const containerId = c.req.param("containerId");
    const fileContentTree = await fileService.getFileContentTree(docker, containerId);
    return c.json({ success: true, fileContentTree });
  })

  .get("/:containerId/file", async (c) => {
    const containerId = c.req.param("containerId");
    const filePath = c.req.query("path");
    if (!filePath) throw AppError.badRequest("File path is required");
    const content = await fileService.readFile(docker, containerId, filePath);
    return c.json({ success: true, content });
  })

  .put("/:containerId/files", async (c) => {
    const containerId = c.req.param("containerId");
    const body = await c.req.json();
    await fileService.writeFile(containerId, body.path, body.content);
    return c.json({ success: true, message: "File updated successfully" });
  })

  .put("/:containerId/files/rename", async (c) => {
    const containerId = c.req.param("containerId");
    const body = await c.req.json();
    await fileService.renameFile(containerId, body.oldPath, body.newPath);
    return c.json({ success: true, message: "File renamed successfully" });
  })

  .delete("/:containerId/files", async (c) => {
    const containerId = c.req.param("containerId");
    const body = await c.req.json();
    await fileService.removeFile(containerId, body.path);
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
    const containerId = c.req.param("containerId");
    const zipBuffer = await exportService.exportContainerCode(containerId);
    c.header("Content-Type", "application/zip");
    c.header(
      "Content-Disposition",
      `attachment; filename="nextjs-project-${containerId.slice(0, 8)}.zip"`
    );
    return c.body(new Uint8Array(zipBuffer));
  });
