import { logger } from "../../lib/logger";
import * as containerService from "./containers.service";
import { v4 as uuidv4 } from "uuid";

interface PooledContainer {
  containerId: string;
  dockerContainerId: string;
  port: number;
  createdAt: number;
}

const pool: PooledContainer[] = [];
const POOL_SIZE = 3;
const POOL_CHECK_INTERVAL = 30_000; // 30 seconds
let replenishTimer: ReturnType<typeof setInterval> | null = null;

export async function initPool(): Promise<void> {
  logger.info({ targetSize: POOL_SIZE }, "Initializing container pool");

  // Fill pool in background
  replenishPool().catch((err) =>
    logger.error({ err }, "Failed to initialize pool")
  );

  // Periodically check and replenish
  replenishTimer = setInterval(() => {
    if (pool.length < POOL_SIZE) {
      replenishPool().catch((err) =>
        logger.error({ err }, "Failed to replenish pool")
      );
    }
  }, POOL_CHECK_INTERVAL);
}

export async function stopPool(): Promise<void> {
  if (replenishTimer) {
    clearInterval(replenishTimer);
    replenishTimer = null;
  }
  logger.info({ remaining: pool.length }, "Pool stopped");
}

async function replenishPool(): Promise<void> {
  const needed = POOL_SIZE - pool.length;
  if (needed <= 0) return;

  logger.info({ needed, current: pool.length }, "Replenishing container pool");

  for (let i = 0; i < needed; i++) {
    try {
      const containerId = uuidv4();
      const imageName = await containerService.buildImage(containerId);
      const { container, port } = await containerService.createContainer(
        imageName,
        containerId
      );

      pool.push({
        containerId,
        dockerContainerId: container.id,
        port,
        createdAt: Date.now(),
      });

      logger.info(
        { containerId, port, poolSize: pool.length },
        "Added container to pool"
      );
    } catch (err) {
      logger.error({ err }, "Failed to create pooled container");
    }
  }
}

export async function acquireContainer(): Promise<{
  containerId: string;
  dockerContainerId: string;
  port: number;
} | null> {
  const container = pool.shift();

  if (container) {
    logger.info(
      { containerId: container.containerId, poolRemaining: pool.length },
      "Acquired container from pool"
    );

    // Trigger background replenish
    if (pool.length < POOL_SIZE) {
      replenishPool().catch((err) =>
        logger.error({ err }, "Failed to replenish after acquire")
      );
    }

    return container;
  }

  // Pool empty — fall back to creating on demand
  logger.warn("Container pool empty, creating on demand");
  return null;
}

export function getPoolStatus() {
  return {
    size: pool.length,
    targetSize: POOL_SIZE,
    containers: pool.map((c) => ({
      containerId: c.containerId,
      port: c.port,
      age: Math.round((Date.now() - c.createdAt) / 1000),
    })),
  };
}
