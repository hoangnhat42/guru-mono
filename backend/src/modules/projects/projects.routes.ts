import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import * as projectService from "./projects.service";
import * as buildWorker from "./build-worker";
import { projectParamsSchema, createProjectSchema } from "./projects.schema";

export const projectRoutes = new Hono()
  .get("/", async (c) => {
    const projectList = await projectService.listProjects();
    return c.json({ data: projectList });
  })

  .post("/", zValidator("json", createProjectSchema), async (c) => {
    const input = c.req.valid("json");
    const project = await projectService.createProject(input);
    return c.json({ data: project }, 201);
  })

  .get(
    "/:id",
    zValidator("param", projectParamsSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const project = await projectService.getProject(id);
      return c.json({ data: project });
    }
  )

  .post(
    "/:id/build",
    zValidator("param", projectParamsSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const result = await projectService.triggerBuild(id);
      return c.json({ data: result });
    }
  )

  .get(
    "/:id/build/status",
    zValidator("param", projectParamsSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const project = await projectService.getProject(id);
      return c.json({
        data: {
          buildStatus: project.buildStatus,
          buildError: project.buildError || null,
          previewUrl: project.previewUrl,
          updatedAt: project.updatedAt?.toISOString(),
        },
      });
    }
  )

  .post(
    "/:id/phase/confirm-plan",
    zValidator("param", projectParamsSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const project = await projectService.getProject(id);
      if (project.phase !== "planning" && project.phase !== "setup") {
        throw new (await import("../../lib/errors")).AppError(
          "INVALID_PHASE",
          `Cannot confirm plan in phase: ${project.phase}`,
          400
        );
      }
      const updated = await projectService.updateProject(id, { phase: "frontend" });
      return c.json({ data: updated });
    }
  )

  .post(
    "/:id/phase/request-backend",
    zValidator("param", projectParamsSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const project = await projectService.getProject(id);
      if (project.phase !== "frontend") {
        throw new (await import("../../lib/errors")).AppError(
          "INVALID_PHASE",
          `Cannot request backend in phase: ${project.phase}`,
          400
        );
      }
      const updated = await projectService.updateProject(id, { phase: "backend_confirm" });
      return c.json({ data: updated });
    }
  )

  .post(
    "/:id/phase/confirm-backend",
    zValidator("param", projectParamsSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const project = await projectService.getProject(id);
      if (project.phase !== "backend_confirm") {
        throw new (await import("../../lib/errors")).AppError(
          "INVALID_PHASE",
          `Cannot confirm backend in phase: ${project.phase}`,
          400
        );
      }
      await projectService.scaffoldBackend(id, project.name);
      const updated = await projectService.updateProject(id, { phase: "backend" });
      return c.json({ data: updated });
    }
  )

  .post(
    "/:id/phase/complete",
    zValidator("param", projectParamsSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const updated = await projectService.updateProject(id, { phase: "complete" });
      return c.json({ data: updated });
    }
  )

  // --- Version Management ---
  .get(
    "/:id/versions",
    zValidator("param", projectParamsSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const versionService = await import("./version.service");
      const versions = await versionService.listVersions(id);
      // Transform: include fileCount as number, not the full jsonb
      return c.json({
        data: versions.map((v) => ({
          id: v.id,
          version: v.version,
          name: v.name,
          createdAt: v.createdAt,
          fileCount: typeof v.fileCount === "object" ? Object.keys(v.fileCount as object).length : 0,
        })),
      });
    }
  )

  .post(
    "/:id/versions",
    zValidator("param", projectParamsSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const body = await c.req.json().catch(() => ({}));
      const name = body?.name as string | undefined;
      const versionService = await import("./version.service");
      const version = await versionService.createVersion(id, name);
      return c.json({ data: version }, 201);
    }
  )

  .post(
    "/:id/versions/:versionId/restore",
    zValidator("param", projectParamsSchema),
    async (c) => {
      const id = c.req.param("id");
      const versionId = c.req.param("versionId");
      const versionService = await import("./version.service");
      const version = await versionService.restoreVersion(id, versionId);

      // Trigger rebuild after restore
      const { queueBuild } = await import("./build-worker");
      await queueBuild(id);

      return c.json({
        data: {
          version: version.version,
          name: version.name,
          message: "Version restored. Rebuilding preview...",
        },
      });
    }
  )

  .delete(
    "/:id",
    zValidator("param", projectParamsSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      await projectService.deleteProject(id);
      return c.json({ data: { id, message: "Project deleted" } });
    }
  )

  .get("/build/queue", async (c) => {
    return c.json({ data: buildWorker.getBuildQueueStatus() });
  });
