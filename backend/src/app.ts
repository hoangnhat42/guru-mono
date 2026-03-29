import { Hono } from "hono";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import { env } from "./config/env";
import { errorHandler } from "./middleware/error-handler";
import { loggerMiddleware } from "./middleware/logger";
import { requestId } from "./middleware/request-id";
import { db } from "./db";
import { sql } from "drizzle-orm";
import { sharedRuntime } from "./modules/projects/shared-runtime";

export function createApp(deps: {
  containerRoutes: Hono;
  fileRoutes: Hono;
  generationRoutes: Hono;
  projectRoutes: Hono;
  previewRoutes: Hono;
}) {
  const app = new Hono();

  // Global middleware
  app.use("*", requestId());
  app.use("*", loggerMiddleware());
  app.use("*", secureHeaders({
    xFrameOptions: false, // Allow iframe embedding for preview
  }));
  app.use(
    "*",
    cors({
      origin: [env.FRONTEND_URL],
      credentials: true,
    })
  );

  // Error handler
  app.onError(errorHandler);

  // Health check
  app.get("/health", async (c) => {
    let dbHealthy = false;
    try {
      await db.execute(sql`SELECT 1`);
      dbHealthy = true;
    } catch {}

    return c.json(
      {
        status: dbHealthy ? "healthy" : "degraded",
        uptime: process.uptime(),
        checks: { database: dbHealthy },
      },
      dbHealthy ? 200 : 503
    );
  });

  // New API routes
  app.route("/api/v1/projects", deps.projectRoutes);
  app.route("/api/v1/containers", deps.containerRoutes);
  app.route("/api/v1/files", deps.fileRoutes);
  app.route("/api/v1/generate", deps.generationRoutes);

  // Shared backend runtime for user-generated APIs
  app.route("/runtime", sharedRuntime);

  // Preview serving (before backward-compat routes)
  app.route("/preview", deps.previewRoutes);

  // Backward-compatible routes for current frontend
  app.route("/containers", deps.containerRoutes);
  app.route("/containers", deps.fileRoutes);
  app.route("/chat", deps.generationRoutes);

  return app;
}
