import { z } from "zod";

export const generationParamsSchema = z.object({
  containerId: z.string().min(1),
});

export const sendMessageBodySchema = z.object({
  message: z.string().min(1),
  attachments: z
    .array(
      z.object({
        type: z.enum(["image", "document"]),
        data: z.string(),
        name: z.string(),
        mimeType: z.string(),
        size: z.number(),
      })
    )
    .default([]),
  stream: z.boolean().default(false),
  activeFiles: z.array(z.string()).default([]),
});
