import { z } from "zod";

export const fileParamsSchema = z.object({
  containerId: z.string().min(1),
});

export const writeFileBodySchema = z.object({
  path: z.string().min(1),
  content: z.string(),
});

export const renameFileBodySchema = z.object({
  oldPath: z.string().min(1),
  newPath: z.string().min(1),
});

export const deleteFileBodySchema = z.object({
  path: z.string().min(1),
});

export const addDependencyBodySchema = z.object({
  packageName: z.string().min(1),
  isDev: z.boolean().default(false),
});

export const undoParamsSchema = z.object({
  containerId: z.string().min(1),
});
