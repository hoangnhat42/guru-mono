import express from "express";
import { v4 as uuidv4 } from "uuid";
import { APP_HOST } from "../config";
import * as dockerService from "../services/docker";
import * as exportService from "../services/export";
import * as fileService from "../services/file";
import * as packageService from "../services/package";
import * as projectService from "../services/project";

const router = express.Router();

router.get("/", async (req, res) => {
  try {
    const containers = await dockerService.listProjectContainers();
    const projects = await projectService.getAllProjects();

    const containersWithMetadata = containers.map((container) => {
      const project = projects.find(
        (p) =>
          p.containerId === container.id ||
          p.containerId === container.name ||
          container.id?.startsWith(p.containerId) ||
          container.name?.includes(p.containerId)
      );
      return {
        ...container,
        name: project?.name || container.name,
        description: project?.description,
        category: project?.category,
        projectId: project?.id,
      };
    });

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

router.post("/create", async (req, res) => {
  const { name, description, category, stream } = req.body;
  const containerId = uuidv4();
  const projectId = uuidv4();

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

    try {
      sendLog("Initializing project setup...");
      sendProgress(10, "Initializing");

      sendLog("Building Docker image...");
      sendProgress(20, "Building image");
      const imageName = await dockerService.buildImage(containerId, sendLog);

      sendLog("Creating container...");
      sendProgress(70, "Creating container");
      const { container, port } = await dockerService.createContainer(
        imageName,
        containerId,
        sendLog
      );

      sendLog("Saving project metadata...");
      sendProgress(90, "Finalizing");
      await projectService.createProject(
        projectId,
        name || "Untitled Project",
        category || "general",
        container.id,
        description
      );

      sendProgress(100, "Complete");
      sendLog("Project created successfully!");

      res.write(
        `data: ${JSON.stringify({
          type: "complete",
          success: true,
          containerId: container.id,
          projectId,
          container: {
            id: projectId,
            containerId: container.id,
            status: "running",
            port: port,
            url: `http://${APP_HOST}:${port}`,
            createdAt: new Date().toISOString(),
            type: "Next.js App",
          },
        })}\n\n`
      );
      res.end();
    } catch (error) {
      await dockerService.cleanupImage(containerId);
      res.write(
        `data: ${JSON.stringify({
          type: "error",
          error: error instanceof Error ? error.message : "Unknown error",
        })}\n\n`
      );
      res.end();
    }
  } else {
    try {
      const imageName = await dockerService.buildImage(containerId);
      const { container, port } = await dockerService.createContainer(
        imageName,
        containerId
      );

      await projectService.createProject(
        projectId,
        name || "Untitled Project",
        category || "general",
        container.id,
        description
      );

      res.json({
        success: true,
        containerId: container.id,
        projectId,
        container: {
          id: projectId,
          containerId: container.id,
          status: "running",
          port: port,
          url: `http://${APP_HOST}:${port}`,
          createdAt: new Date().toISOString(),
          type: "Next.js App",
        },
      });
    } catch (error) {
      await dockerService.cleanupImage(containerId);

      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }
});

router.post("/:containerId/start", async (req, res) => {
  const { containerId } = req.params;

  try {
    const { port } = await dockerService.startContainer(containerId);

    res.json({
      success: true,
      containerId,
      port,
      url: `http://${APP_HOST}:${port}`,
      status: "running",
      message: "Container started successfully",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

router.post("/:containerId/stop", async (req, res) => {
  const { containerId } = req.params;

  try {
    await dockerService.stopContainer(containerId);

    res.json({
      success: true,
      containerId,
      status: "stopped",
      message: "Container stopped successfully",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

router.delete("/:containerId", async (req, res) => {
  const { containerId } = req.params;

  try {
    await dockerService.deleteContainer(containerId);

    res.json({
      success: true,
      containerId,
      message: "Container deleted successfully",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

router.get("/:containerId/files", async (req, res) => {
  const { containerId } = req.params;
  const { path: containerPath = "/app/my-nextjs-app" } = req.query;

  try {
    const files = await fileService.listFiles(
      dockerService.docker,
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

router.get("/:containerId/file-tree", async (req, res) => {
  const { containerId } = req.params;

  try {
    const fileTree = await fileService.getFileTree(
      dockerService.docker,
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

router.get("/:containerId/file-content-tree", async (req, res) => {
  const { containerId } = req.params;

  try {
    const fileContentTree = await fileService.getFileContentTree(
      dockerService.docker,
      containerId
    );

    res.json({
      success: true,
      fileContentTree,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

//@ts-ignore
router.get("/:containerId/file", async (req, res) => {
  const { containerId } = req.params;
  const { path: filePath } = req.query;

  if (!filePath) {
    return res.status(400).json({
      success: false,
      error: "File path is required",
    });
  }

  try {
    const content = await fileService.readFile(
      dockerService.docker,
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

router.put("/:containerId/files", async (req, res) => {
  const { containerId } = req.params;
  const { path: filePath, content } = req.body;

  try {
    await fileService.writeFile(containerId, filePath, content);

    res.json({
      success: true,
      message: "File updated successfully",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

router.put("/:containerId/files/rename", async (req, res) => {
  const { containerId } = req.params;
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

router.delete("/:containerId/files", async (req, res) => {
  const { containerId } = req.params;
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

router.post("/:containerId/dependencies", async (req, res) => {
  const { containerId } = req.params;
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
router.get("/:containerId/export", async (req, res) => {
  const { containerId } = req.params;

  try {
    const zipBuffer = await exportService.exportContainerCode(containerId);

    res.setHeader("Content-Type", "application/zip");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="nextjs-project-${containerId.slice(0, 8)}.zip"`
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

export default router;
