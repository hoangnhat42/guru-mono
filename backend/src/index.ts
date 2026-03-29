import { env } from "./config/env";
import { logger } from "./lib/logger";

// Import route modules
import { containerRoutes } from "./modules/containers/containers.routes";
import { fileRoutes } from "./modules/files/files.routes";
import { generationRoutes } from "./modules/generation/generation.routes";
import { projectRoutes } from "./modules/projects/projects.routes";
import { createApp } from "./app";
import { initPool } from "./modules/containers/container-pool";

const app = createApp({
  containerRoutes,
  fileRoutes,
  generationRoutes,
  projectRoutes,
});

// Start container pool in background (don't await — it's slow)
initPool().catch((err) => logger.error({ err }, "Pool init failed"));

logger.info(
  { port: env.PORT, env: env.NODE_ENV },
  `December API running on port ${env.PORT}`
);

export default {
  port: env.PORT,
  fetch: app.fetch,
};
