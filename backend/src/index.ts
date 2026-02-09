import express from "express";
import OpenAI from "openai";
import { config } from "../config";
import chatRoutes from "./routes/chat";
import containerRoutes from "./routes/containers";

const app = express();

app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.header(
    "Access-Control-Allow-Headers",
    "Origin, X-Requested-With, Content-Type, Accept, Authorization"
  );
  res.header("Access-Control-Max-Age", "0");

  if (req.method === "OPTIONS") {
    res.sendStatus(204);
  } else {
    next();
  }
});

app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "50mb", extended: true }));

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
      temperature: config.aiSdk.temperature,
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

import http from "http";
import * as processService from "./services/process";

// ─── Preview Proxy ─────────────────────────────────────────────────────────
// Proxies browser requests to the spawned dev-server for a container.
// HTML & JS responses are rewritten so that absolute /_next/ paths point back
// through this proxy — preventing the browser from fetching the *main* app's
// webpack chunks instead of the preview's.
app.use((req, res, next) => {
  const match = req.path.match(/^\/containers\/([^\/]+)\/preview(\/.*)?$/);
  if (!match) return next();

  const containerId = match[1]!;
  const subPath = match[2] || "/";

  const info = processService.getProcessInfo(containerId);
  if (!info || info.status !== "running") {
    console.warn(`[preview-proxy] Container ${containerId} not found or not running`);
    res.status(502).json({ error: "Container not running", containerId });
    return;
  }

  // Build the URL that the internal dev-server understands
  const target = new URL(subPath, `http://localhost:${info.port}`);
  const qs = req.originalUrl.indexOf("?");
  if (qs !== -1) target.search = req.originalUrl.slice(qs);

  // Forward headers but force uncompressed so we can rewrite content
  const fwdHeaders: Record<string, string | string[] | undefined> = {
    ...req.headers,
    host: `localhost:${info.port}`,
  };
  delete fwdHeaders["accept-encoding"];

  const proxyReq = http.request(
    target.toString(),
    { method: req.method, headers: fwdHeaders as any },
    (proxyRes) => {
      const ct = (proxyRes.headers["content-type"] || "").toLowerCase();
      const prefix = `/containers/${containerId}/preview`;

      // HTML & JS may contain absolute /_next/ paths that must be rewritten
      const needsRewrite =
        (ct.includes("text/html") || ct.includes("javascript")) &&
        !ct.includes("text/event-stream");

      if (needsRewrite) {
        const chunks: Buffer[] = [];
        proxyRes.on("data", (c: Buffer) => chunks.push(c));
        proxyRes.on("end", () => {
          let body = Buffer.concat(chunks).toString("utf8");

          // Rewrite absolute Next.js internal paths so they route through
          // this proxy instead of hitting the main frontend.
          body = body.replaceAll("/_next/", `${prefix}/_next/`);
          body = body.replaceAll("/__nextjs", `${prefix}/__nextjs`);

          // Copy response headers – drop length/encoding since we changed body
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
        // Binary / CSS / SSE / fonts / images — stream through untouched
        res.writeHead(proxyRes.statusCode ?? 200, proxyRes.headers);
        proxyRes.pipe(res, { end: true });
      }
    }
  );

  proxyReq.on("error", (err) => {
    console.error(`[preview-proxy] ${containerId}:${info.port} – ${err.message}`);
    if (!res.headersSent) {
      res.status(502).json({
        error: "Dev server unreachable",
        containerId,
        port: info.port,
      });
    }
  });

  req.pipe(proxyReq, { end: true });
});

app.use("/containers", containerRoutes);
app.use("/chat", chatRoutes);

const PORT = process.env.PORT || 9933;
app.listen(PORT, () => {
  console.log(`Guru API running on port ${PORT}`);
});

export default app;
