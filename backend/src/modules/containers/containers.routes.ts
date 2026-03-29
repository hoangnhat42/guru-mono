import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { v4 as uuidv4 } from "uuid";
import * as containerService from "./containers.service";
import * as monitor from "./container-monitor";
import * as pool from "./container-pool";
import { containerParamsSchema } from "./containers.schema";

export const containerRoutes = new Hono()
  .get("/", async (c) => {
    const containers = await containerService.listProjectContainers();
    return c.json({ success: true, containers });
  })

  .get("/pool/status", async (c) => {
    return c.json({ success: true, pool: pool.getPoolStatus() });
  })

  .post("/create", async (c) => {
    const pooled = await pool.acquireContainer();

    if (pooled) {
      // Got a pre-warmed container from pool
      monitor.startMonitoring(pooled.dockerContainerId);
      return c.json({
        success: true,
        containerId: pooled.dockerContainerId,
        container: {
          id: pooled.containerId,
          containerId: pooled.dockerContainerId,
          status: "running",
          port: pooled.port,
          url: `http://localhost:${pooled.port}`,
          createdAt: new Date().toISOString(),
          type: "Next.js App",
        },
      });
    }

    // Fallback: create on demand
    const containerId = uuidv4();
    try {
      const imageName = await containerService.buildImage(containerId);
      const { container, port } = await containerService.createContainer(
        imageName,
        containerId
      );
      monitor.startMonitoring(container.id);
      return c.json({
        success: true,
        containerId: container.id,
        container: {
          id: containerId,
          containerId: container.id,
          status: "running",
          port,
          url: `http://localhost:${port}`,
          createdAt: new Date().toISOString(),
          type: "Next.js App",
        },
      });
    } catch (error) {
      await containerService.cleanupImage(containerId);
      throw error;
    }
  })

  .post(
    "/:containerId/start",
    zValidator("param", containerParamsSchema),
    async (c) => {
      const { containerId } = c.req.valid("param");
      const { port } = await containerService.startContainer(containerId);
      monitor.startMonitoring(containerId);
      return c.json({
        success: true,
        containerId,
        port,
        url: `http://localhost:${port}`,
        status: "running",
        message: "Container started successfully",
      });
    }
  )

  .post(
    "/:containerId/stop",
    zValidator("param", containerParamsSchema),
    async (c) => {
      const { containerId } = c.req.valid("param");
      monitor.stopMonitoring(containerId);
      await containerService.stopContainer(containerId);
      return c.json({
        success: true,
        containerId,
        status: "stopped",
        message: "Container stopped successfully",
      });
    }
  )

  .get(
    "/:containerId/errors",
    zValidator("param", containerParamsSchema),
    async (c) => {
      const { containerId } = c.req.valid("param");
      const errors = await monitor.getUnresolvedErrors(containerId);
      return c.json({ success: true, errors });
    }
  )

  .delete(
    "/:containerId",
    zValidator("param", containerParamsSchema),
    async (c) => {
      const { containerId } = c.req.valid("param");
      await containerService.deleteContainer(containerId);
      return c.json({
        success: true,
        containerId,
        message: "Container deleted successfully",
      });
    }
  )

;
