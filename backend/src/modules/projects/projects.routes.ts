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
          previewUrl: project.previewUrl,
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
