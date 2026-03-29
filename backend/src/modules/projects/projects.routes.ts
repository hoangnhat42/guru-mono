import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { v4 as uuidv4 } from "uuid";
import * as projectService from "./projects.service";
import { projectParamsSchema, createProjectSchema } from "./projects.schema";

export const projectRoutes = new Hono()
  .get("/", async (c) => {
    const projectList = await projectService.listProjects();
    return c.json({ data: projectList });
  })

  .post("/", zValidator("json", createProjectSchema), async (c) => {
    const input = c.req.valid("json");
    const project = await projectService.createProject({
      id: uuidv4(),
      name: input.name,
    });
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

  .delete(
    "/:id",
    zValidator("param", projectParamsSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      await projectService.deleteProject(id);
      return c.json({ data: { id, message: "Project deleted" } });
    }
  );
