// ============================================================
// VALIDATION HELPER — Use with Zod schemas in routes
// ============================================================
// Usage in route:
//   import { validate } from "../lib/validate";
//   const data = validate(createTodoSchema, body);
//   if (!data.success) return c.json(data.error, 400);
// ============================================================

import { z } from "zod";

export function validate<T extends z.ZodType>(
  schema: T,
  data: unknown
): { success: true; data: z.infer<T> } | { success: false; error: { error: string; details: z.ZodError["errors"] } } {
  const result = schema.safeParse(data);
  if (!result.success) {
    return {
      success: false,
      error: {
        error: "Validation failed",
        details: result.error.errors,
      },
    };
  }
  return { success: true, data: result.data };
}
