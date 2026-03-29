import { z } from "zod";

export const projectParamsSchema = z.object({
  id: z.string().min(1),
});

export const createProjectSchema = z.object({
  name: z.string().min(1).max(100).default("Untitled"),
  template: z.enum(["nextjs"]).default("nextjs"),
});
