import express from "express";
import OpenAI from "openai";
import { config } from "../config";
import authRoutes from "./routes/auth";
import chatRoutes from "./routes/chat";
import containerRoutes from "./routes/containers";
import { db } from "./db";
import { users } from "./db/schema";
import { eq } from "drizzle-orm";

const app = express();

app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
  res.header(
    "Access-Control-Allow-Headers",
    "Origin, X-Requested-With, Content-Type, Accept, Authorization, X-Tenant-Id"
  );
  res.header("Access-Control-Max-Age", "3600");

  if (req.method === "OPTIONS") {
    res.sendStatus(204);
  } else {
    next();
  }
});

app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ limit: "10mb", extended: true }));

app.get("/health/ai", async (_req, res) => {
  const openai = new OpenAI({
    apiKey: config.aiSdk.apiKey,
    baseURL: config.aiSdk.baseUrl || "https://api.openai.com/v1",
  });

  try {
    const startTime = Date.now();

    const stream = await openai.chat.completions.create({
      model: config.aiSdk.model,
      messages: [
        { role: "system", content: "You are a helpful assistant." },
        { role: "user", content: "Say hello in one word." },
      ],
      stream: true,
    });

    let content = "";
    let chunkCount = 0;
    let finishReason: string | null = null;
    const rawChunks: string[] = [];

    for await (const chunk of stream) {
      chunkCount++;
      const choice = chunk.choices[0];
      if (chunkCount <= 5) {
        rawChunks.push(JSON.stringify(chunk));
      }
      if (choice?.delta?.content) {
        content += choice.delta.content;
      }
      if (choice?.finish_reason) {
        finishReason = choice.finish_reason;
      }
    }

    const elapsed = Date.now() - startTime;

    res.json({
      success: content.length > 0,
      elapsed: `${elapsed}ms`,
      model: config.aiSdk.model,
      baseUrl: config.aiSdk.baseUrl,
      content,
      chunkCount,
      finishReason,
      rawChunks: rawChunks.slice(0, 3),
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
      stack: error instanceof Error ? error.stack : undefined,
      model: config.aiSdk.model,
      baseUrl: config.aiSdk.baseUrl,
    });
  }
});

app.get("/health/memory", async (_req, res) => {
  const mem = process.memoryUsage();
  const processList = await processService.listProjectProcesses();

  res.json({
    heap: {
      usedMB: +(mem.heapUsed / 1024 / 1024).toFixed(1),
      totalMB: +(mem.heapTotal / 1024 / 1024).toFixed(1),
      rssMB: +(mem.rss / 1024 / 1024).toFixed(1),
      externalMB: +(mem.external / 1024 / 1024).toFixed(1),
    },
    processes: {
      total: processList.length,
      running: processList.filter(p => p.status === 'running').length,
      pids: processList.filter(p => p.pid).map(p => ({ id: p.id.slice(0, 8), pid: p.pid, status: p.status })),
    },
    uptime: `${(process.uptime() / 3600).toFixed(1)}h`,
  });
});

import http from "http";
import * as processService from "./services/process";

const LOCAL_USER_ID = "00000000-0000-0000-0000-000000000001";

async function initDatabase() {
  try {
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, LOCAL_USER_ID))
      .limit(1);

    if (existing.length === 0) {
      await db.insert(users).values({
        id: LOCAL_USER_ID,
        email: "local@guru.dev",
        displayName: "Local User",
      });
      console.log("[startup] Default local user seeded");
    }

    console.log("[startup] Database connection verified");
  } catch (err) {
    console.error("[startup] Database initialization failed:", err);
    console.warn("[startup] Continuing without database — persistence will be unavailable");
  }
}

initDatabase()
  .then(() => processService.recoverProcesses())
  .catch((err) => {
    console.error("[startup] Failed to recover processes:", err);
  });

app.use((req, res, next) => {
  const match = req.path.match(/^\/containers\/([^\/]+)\/preview(\/.*)?$/);
  if (!match) return next();

  const containerId = match[1]!;
  const subPath = match[2] || "/";

  processService
    .ensureProcessRunning(containerId)
    .then((info) => {
      if (!info || info.status !== "running") {
        console.warn(
          `[preview-proxy] Process ${containerId.slice(0, 8)} not found or could not be started`
        );
        res.status(502).json({ error: "Process not running", containerId });
        return;
      }

      const target = new URL(subPath, `http://localhost:${info.port}`);
      const qs = req.originalUrl.indexOf("?");
      if (qs !== -1) target.search = req.originalUrl.slice(qs);

      const fwdHeaders: Record<string, string | string[] | undefined> = {
        ...req.headers,
        host: `localhost:${info.port}`,
      };
      delete fwdHeaders["accept-encoding"];

      const proxyReq = http.request(
        target.toString(),
        { method: req.method, headers: fwdHeaders as Record<string, string | string[]> },
        (proxyRes) => {
          const ct = (proxyRes.headers["content-type"] || "").toLowerCase();
          const prefix = `/containers/${containerId}/preview`;

          const needsRewrite =
            (ct.includes("text/html") || ct.includes("javascript") || ct.includes("text/css")) &&
            !ct.includes("text/event-stream");

          if (needsRewrite) {
            // Cap rewrite buffering at 5MB to prevent memory spikes
            const MAX_REWRITE_SIZE = 5 * 1024 * 1024;
            const chunks: Buffer[] = [];
            let totalSize = 0;
            let oversized = false;

            proxyRes.on("data", (c: Buffer) => {
              totalSize += c.length;
              if (totalSize > MAX_REWRITE_SIZE) {
                oversized = true;
              }
              chunks.push(c);
            });
            proxyRes.on("end", () => {
              if (oversized) {
                // Too large to rewrite safely — pipe as-is
                console.warn(`[preview-proxy] Response too large (${(totalSize / 1024 / 1024).toFixed(1)}MB), skipping rewrite`);
                const raw = Buffer.concat(chunks);
                const outHeaders: Record<string, string | string[]> = {};
                for (const [k, v] of Object.entries(proxyRes.headers)) {
                  if (v != null && !["content-encoding", "transfer-encoding"].includes(k)) {
                    outHeaders[k] = v as string | string[];
                  }
                }
                outHeaders["content-length"] = String(raw.length);
                res.writeHead(proxyRes.statusCode ?? 200, outHeaders);
                res.end(raw);
                return;
              }

              let body = Buffer.concat(chunks).toString("utf8");
              // Release buffer references early
              chunks.length = 0;

              body = body.replaceAll("/_next/", `${prefix}/_next/`);
              body = body.replaceAll("/__nextjs", `${prefix}/__nextjs`);

              const outHeaders: Record<string, string | string[]> = {};
              for (const [k, v] of Object.entries(proxyRes.headers)) {
                if (
                  v != null &&
                  !["content-length", "content-encoding", "transfer-encoding"].includes(k)
                ) {
                  outHeaders[k] = v as string | string[];
                }
              }
              outHeaders["content-length"] = String(Buffer.byteLength(body));

              res.writeHead(proxyRes.statusCode ?? 200, outHeaders);
              res.end(body);
            });
          } else {
            res.writeHead(proxyRes.statusCode ?? 200, proxyRes.headers);
            proxyRes.pipe(res, { end: true });
          }
        }
      );

      proxyReq.on("error", (err) => {
        console.error(
          `[preview-proxy] ${containerId.slice(0, 8)}:${info.port} – ${err.message}`
        );
        if (!res.headersSent) {
          res.status(502).json({
            error: "Dev server unreachable",
            containerId,
            port: info.port,
          });
        }
      });

      req.pipe(proxyReq, { end: true });
    })
    .catch((err) => {
      console.error(`[preview-proxy] Error ensuring process:`, err);
      if (!res.headersSent) {
        res.status(502).json({ error: "Failed to start process", containerId });
      }
    });
});

app.use("/auth", authRoutes);
app.use("/containers", containerRoutes);
app.use("/chat", chatRoutes);

const PORT = process.env.PORT || 9933;
app.listen(PORT, () => {
  console.log(`Guru API running on port ${PORT}`);
});

export default app;

// --- Graceful Shutdown ---
import { pgClient } from "./db";

async function gracefulShutdown(signal: string) {
  console.log(`\n[shutdown] Received ${signal}, shutting down gracefully...`);
  try {
    await processService.shutdown();
    await pgClient.end();
    console.log('[shutdown] Cleanup complete. Exiting.');
  } catch (err) {
    console.error('[shutdown] Error during cleanup:', err);
  }
  process.exit(0);
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
