import { Hono } from "hono";
import * as containerService from "./containers.service";

export const containerRoutes = new Hono()
  .get("/", async (c) => {
    try {
      const containers = await containerService.listProjectContainers();
      return c.json({ success: true, containers });
    } catch {
      // Docker may not be available — return empty
      return c.json({ success: true, containers: [] });
    }
  });
