import express from "express";
import { v4 as uuidv4 } from "uuid";
import { APP_HOST } from "../config";
import * as processService from "../services/process";
import * as exportService from "../services/export";
import * as fileService from "../services/file";
import * as packageService from "../services/package";
import * as projectService from "../services/project";
import * as artifactRepo from "../repositories/artifactRepository";
import { provisionProjectSchema, dropProjectSchema } from "../db/projectDb";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth";

const router = express.Router();

router.get("/", requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const userId = req.userId!;
    const processList = await processService.listProjectProcesses();
    const projects = await projectService.getAllProjects(userId);

    const containersWithMetadata = processList
      .map((proc) => {
        const project = projects.find(
          (p) => p.containerId === proc.id
        );
        if (!project) return null;
        return {
          ...proc,
          name: project.name || proc.id,
          description: project.description,
          category: project.category,
          projectId: project.id,
        };
      })
      .filter(Boolean);

    res.json({
      success: true,
      containers: containersWithMetadata,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

// Per-user creation lock — prevents duplicate projects when client retries
const creatingUsers = new Set<string>();

router.post("/create", requireAuth, async (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;
  const { name, description, category, stream } = req.body;

  if (creatingUsers.has(userId)) {
    res.status(409).json({ success: false, error: "A project is already being created for this user" });
    return;
  }

  const containerId = uuidv4();
  const projectId = uuidv4();
  creatingUsers.add(userId);

  if (stream) {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Credentials", "true");

    const sendLog = (log: string) => {
      res.write(`data: ${JSON.stringify({ type: "log", message: log })}\n\n`);
    };

    const sendProgress = (progress: number, stage: string) => {
      res.write(
        `data: ${JSON.stringify({ type: "progress", progress, stage })}\n\n`
      );
    };

    // Release lock when client disconnects (covers timeout/abort cases)
    res.on("close", () => creatingUsers.delete(userId));

    try {
      sendLog("Initializing project setup...");
      sendProgress(10, "Initializing");

      sendLog("Cloning template and installing dependencies...");
      sendProgress(20, "Setting up project");
      const { port } = await processService.createProcess(containerId);

      sendLog("Saving project metadata...");
      sendProgress(90, "Finalizing");
      const diskPath = processService.getProjectPath(containerId);
      await projectService.createProjectWithSession(
        userId,
        projectId,
        name || "Untitled Project",
        category || "general",
        containerId,
        description,
        diskPath
      );

      // Provision per-project Postgres schema (non-blocking)
      provisionProjectSchema(containerId).catch((err) =>
        console.error(`[schema] Provision failed for ${containerId.slice(0, 8)}:`, err)
      );

      sendProgress(100, "Complete");
      sendLog("Project created successfully!");

      res.write(
        `data: ${JSON.stringify({
          type: "complete",
          success: true,
          containerId,
          projectId,
          container: {
            id: projectId,
            containerId,
            status: "running",
            port,
            url: `http://${APP_HOST}:${port}`,
            createdAt: new Date().toISOString(),
            type: "React Vite App",
          },
        })}\n\n`
      );
      res.end();
    } catch (error) {
      res.write(
        `data: ${JSON.stringify({
          type: "error",
          error: error instanceof Error ? error.message : "Unknown error",
        })}\n\n`
      );
      res.end();
    } finally {
      creatingUsers.delete(userId);
    }
  } else {
    try {
      const { port } = await processService.createProcess(containerId);

      const diskPath = processService.getProjectPath(containerId);
      await projectService.createProjectWithSession(
        userId,
        projectId,
        name || "Untitled Project",
        category || "general",
        containerId,
        description,
        diskPath
      );

      // Provision per-project Postgres schema (non-blocking)
      provisionProjectSchema(containerId).catch((err) =>
        console.error(`[schema] Provision failed for ${containerId.slice(0, 8)}:`, err)
      );

      res.json({
        success: true,
        containerId,
        projectId,
        container: {
          id: projectId,
          containerId,
          status: "running",
          port,
          url: `http://${APP_HOST}:${port}`,
          createdAt: new Date().toISOString(),
          type: "React Vite App",
        },
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      });
    } finally {
      creatingUsers.delete(userId);
    }
  }
});

router.post("/:containerId/start", requireAuth, async (req: AuthenticatedRequest, res) => {
  const containerId = req.params.containerId!;

  try {
    const info = await processService.ensureProcessRunning(containerId);
    if (!info) {
      res.status(404).json({
        success: false,
        error: "Project not found on disk",
      });
      return;
    }

    res.json({
      success: true,
      containerId,
      port: info.port,
      url: `http://${APP_HOST}:${info.port}`,
      status: info.status,
      ready: info.ready,
      message: "Process is running",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

router.post("/:containerId/stop", requireAuth, async (req: AuthenticatedRequest, res) => {
  const containerId = req.params.containerId!;

  try {
    await processService.stopProcess(containerId);

    res.json({
      success: true,
      containerId,
      status: "stopped",
      message: "Process stopped successfully",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

router.patch("/:containerId", requireAuth, async (req: AuthenticatedRequest, res) => {
  const containerId = req.params.containerId!;
  const userId = req.userId!;
  const { name, description, category } = req.body;

  if (!name && description === undefined && !category) {
    res.status(400).json({
      success: false,
      error: "At least one field (name, description, category) is required",
    });
    return;
  }

  try {
    const updated = await projectService.updateProject(containerId, userId, {
      ...(name !== undefined && { name }),
      ...(description !== undefined && { description }),
      ...(category !== undefined && { category }),
    });

    if (!updated) {
      res.status(404).json({
        success: false,
        error: "Project not found",
      });
      return;
    }

    res.json({
      success: true,
      project: updated,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

router.delete("/:containerId", requireAuth, async (req: AuthenticatedRequest, res) => {
  const containerId = req.params.containerId!;
  const userId = req.userId!;

  try {
    await processService.deleteProcess(containerId);
    await projectService.deleteProject(containerId, userId);

    // Drop per-project Postgres schema (non-blocking)
    dropProjectSchema(containerId).catch((err) =>
      console.error(`[schema] Drop failed for ${containerId.slice(0, 8)}:`, err)
    );

    res.json({
      success: true,
      containerId,
      message: "Project deleted successfully",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

router.get("/:containerId/ready", requireAuth, async (req: AuthenticatedRequest, res) => {
  const containerId = req.params.containerId!;

  const info = await processService.ensureProcessRunning(containerId);
  if (!info) {
    res.json({ success: true, ready: false });
    return;
  }

  const ready = await processService.probeProcessReady(containerId);
  res.json({ success: true, ready });
});

router.get("/:containerId/files", requireAuth, async (req: AuthenticatedRequest, res) => {
  const containerId = req.params.containerId!;
  const { path: containerPath = "/app/my-nextjs-app" } = req.query;

  try {
    const files = await fileService.listFiles(
      containerId,
      containerPath as string
    );

    res.json({
      success: true,
      path: containerPath,
      files,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

router.get("/:containerId/file-tree", requireAuth, async (req: AuthenticatedRequest, res) => {
  const containerId = req.params.containerId!;

  try {
    const fileTree = await fileService.getFileTree(
      containerId
    );

    res.json({
      success: true,
      fileTree,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

router.get("/:containerId/file-content-tree", requireAuth, async (req: AuthenticatedRequest, res) => {
  res.status(410).json({
    success: false,
    error: "This endpoint is deprecated. Use /file-tree + /file for selective reads.",
    migration: "GET /:containerId/file-tree for structure, GET /:containerId/file?path=... for content"
  });
});

//@ts-ignore
router.get("/:containerId/file", requireAuth, async (req: AuthenticatedRequest, res) => {
  const containerId = req.params.containerId!;
  const { path: filePath } = req.query;

  if (!filePath) {
    return res.status(400).json({
      success: false,
      error: "File path is required",
    });
  }

  try {
    const content = await fileService.readFile(
      containerId,
      filePath as string
    );

    res.json({
      success: true,
      content,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

router.put("/:containerId/files", requireAuth, async (req: AuthenticatedRequest, res) => {
  const containerId = req.params.containerId!;
  const { path: filePath, content } = req.body;

  try {
    await fileService.writeFile(containerId, filePath, content);

    res.json({
      success: true,
      message: "File updated successfully",
      path: filePath,
      shouldRefreshPreview: true,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

router.put("/:containerId/files/rename", requireAuth, async (req: AuthenticatedRequest, res) => {
  const containerId = req.params.containerId!;
  const { oldPath, newPath } = req.body;

  try {
    await fileService.renameFile(containerId, oldPath, newPath);

    res.json({
      success: true,
      message: "File renamed successfully",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

router.delete("/:containerId/files", requireAuth, async (req: AuthenticatedRequest, res) => {
  const containerId = req.params.containerId!;
  const { path: filePath } = req.body;

  try {
    await fileService.removeFile(containerId, filePath);

    res.json({
      success: true,
      message: "File removed successfully",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

router.post("/:containerId/dependencies", requireAuth, async (req: AuthenticatedRequest, res) => {
  const containerId = req.params.containerId!;
  const { packageName, isDev = false } = req.body;

  try {
    const output = await packageService.addDependency(
      containerId,
      packageName,
      isDev
    );

    res.json({
      success: true,
      message: "Dependency added successfully",
      output,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

//@ts-ignore
router.get("/:containerId/export", requireAuth, async (req: AuthenticatedRequest, res) => {
  const containerId = req.params.containerId!;
  const userId = req.userId!;

  try {
    const zipBuffer = await exportService.exportProjectCode(containerId);

    const project = await projectService.getProject(containerId, userId);
    if (project) {
      artifactRepo
        .create({
          projectId: project.id,
          type: "export",
          name: `nextjs-project-${containerId.slice(0, 8)}.zip`,
          sizeBytes: zipBuffer.length,
          metadata: { exportedAt: new Date().toISOString() },
        })
        .catch((err) =>
          console.error("[export] Failed to track artifact:", err)
        );
    }

    res.setHeader("Content-Type", "application/zip");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="react-vite-project-${containerId.slice(0, 8)}.zip"`
    );
    res.setHeader("Content-Length", zipBuffer.length);

    res.send(zipBuffer);
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

// ── Backend process management ────────────────────────────────────────────────

router.post("/:containerId/backend/start", requireAuth, async (req: AuthenticatedRequest, res) => {
  const containerId = req.params.containerId!;
  try {
    const { backendPort } = await processService.startBackendProcess(containerId);
    res.json({
      success: true,
      backendPort,
      url: `http://${APP_HOST}:${backendPort}`,
      message: "Backend started successfully",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

router.post("/:containerId/backend/stop", requireAuth, async (req: AuthenticatedRequest, res) => {
  const containerId = req.params.containerId!;
  try {
    await processService.stopBackendProcess(containerId);
    res.json({ success: true, message: "Backend stopped" });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

router.get("/:containerId/backend/status", requireAuth, async (req: AuthenticatedRequest, res) => {
  const containerId = req.params.containerId!;
  const info = processService.getBackendProcessInfo(containerId);
  res.json({
    success: true,
    running: info.status === "running",
    status: info.status,
    port: info.port,
    ready: info.ready,
  });
});

export default router;
