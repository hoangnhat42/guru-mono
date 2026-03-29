// ============================================================
// ERROR HELPERS — Throw in routes, caught by global error handler
// ============================================================
// Usage:
//   import { notFound, badRequest } from "../lib/errors";
//   if (!item) throw notFound("Todo");
//   if (!valid) throw badRequest("Invalid input");
// ============================================================

export class AppError extends Error {
  constructor(
    message: string,
    public statusCode: number = 500
  ) {
    super(message);
  }
}

export function notFound(resource: string) {
  return new AppError(`${resource} not found`, 404);
}

export function badRequest(message: string) {
  return new AppError(message, 400);
}

export function unauthorized(message = "Unauthorized") {
  return new AppError(message, 401);
}
