import type { MiddlewareHandler } from "hono";
import { logger } from "../lib/logger";

export function loggerMiddleware(): MiddlewareHandler {
  return async (c, next) => {
    const start = performance.now();
    await next();
    const duration = Math.round(performance.now() - start);
    const requestId = c.get("requestId") ?? "unknown";

    logger.info(
      {
        requestId,
        method: c.req.method,
        path: c.req.path,
        status: c.res.status,
        duration,
      },
      `${c.req.method} ${c.req.path} ${c.res.status} ${duration}ms`
    );
  };
}
