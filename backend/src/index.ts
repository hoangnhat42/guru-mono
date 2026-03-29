import { env } from "./config/env";
import { logger } from "./lib/logger";
import { queryClient } from "./db";

// Import route modules
import { containerRoutes } from "./modules/containers/containers.routes";
import { fileRoutes } from "./modules/files/files.routes";
import { generationRoutes } from "./modules/generation/generation.routes";
import { projectRoutes } from "./modules/projects/projects.routes";
import { previewRoutes } from "./modules/projects/preview.routes";
import { createApp } from "./app";
import { initPool, stopPool } from "./modules/containers/container-pool";

const app = createApp({
  containerRoutes,
  fileRoutes,
  generationRoutes,
  projectRoutes,
  previewRoutes,
});

// Start container pool in background (don't await — it's slow)
initPool().catch((err) => logger.error({ err }, "Pool init failed"));

// Graceful shutdown
async function shutdown(signal: string) {
  logger.info({ signal }, "Shutdown signal received");
  await stopPool();
  await queryClient.end();
  logger.info("Graceful shutdown complete");
  process.exit(0);
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

logger.info(
  { port: env.PORT, env: env.NODE_ENV },
  `December API running on port ${env.PORT}`
);

export default {
  port: env.PORT,
  fetch: app.fetch,
  idleTimeout: 255, // seconds — Docker build can take 60s+
};
