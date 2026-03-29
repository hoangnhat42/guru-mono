import { z } from "zod";

export const containerParamsSchema = z.object({
  containerId: z.string().min(1),
});
