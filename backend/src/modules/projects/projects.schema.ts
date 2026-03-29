import { z } from "zod";

export const projectParamsSchema = z.object({
  id: z.string().min(1),
});

export const createProjectSchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().max(1000).optional(),
  projectType: z.enum(["blank", "wms", "crm"]).default("blank"),
});

export const buildProjectSchema = z.object({
  id: z.string().min(1),
});
