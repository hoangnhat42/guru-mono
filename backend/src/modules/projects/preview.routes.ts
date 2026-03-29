import { Hono } from "hono";
import { readFile, stat } from "fs/promises";
import { join } from "path";
import { getOutDir, hasBuiltOutput } from "../files/disk-files.service";

const CONTENT_TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "application/javascript; charset=utf-8",
  mjs: "application/javascript; charset=utf-8",
  json: "application/json; charset=utf-8",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  svg: "image/svg+xml",
  ico: "image/x-icon",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  txt: "text/plain; charset=utf-8",
  map: "application/json",
};

function getContentType(filePath: string): string {
  const ext = filePath.split(".").pop()?.toLowerCase() || "";
  return CONTENT_TYPES[ext] || "application/octet-stream";
}

const BUILDING_HTML = `<!DOCTYPE html>
<html>
<head><title>Building...</title>
<style>
  body { background: #09090b; color: #fafafa; font-family: system-ui; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
  .container { text-align: center; }
  .spinner { width: 40px; height: 40px; border: 3px solid #27272a; border-top-color: #3b82f6; border-radius: 50%; animation: spin 1s linear infinite; margin: 0 auto 16px; }
  @keyframes spin { to { transform: rotate(360deg); } }
  h2 { font-size: 18px; margin-bottom: 8px; }
  p { color: #71717a; font-size: 14px; }
</style>
<meta http-equiv="refresh" content="3">
</head>
<body>
  <div class="container">
    <div class="spinner"></div>
    <h2>Building your project...</h2>
    <p>This page will auto-refresh when ready.</p>
  </div>
</body>
</html>`;

export const previewRoutes = new Hono()
  // API proxy to shared runtime
  .all("/:projectId/api/*", async (c) => {
    const projectId = c.req.param("projectId");
    const apiPath = c.req.path.replace(`/preview/${projectId}/api`, "");
    const { sharedRuntime } = await import("./shared-runtime");
    const url = new URL(c.req.url);
    url.pathname = `/${projectId}/api${apiPath}`;
    const newRequest = new Request(url.toString(), {
      method: c.req.method,
      headers: c.req.raw.headers,
      body: c.req.method !== "GET" && c.req.method !== "HEAD"
        ? c.req.raw.body
        : undefined,
    });
    return sharedRuntime.fetch(newRequest);
  })

  // Redirect to trailing slash
  .get("/:projectId", async (c) => {
    return c.redirect(`/preview/${c.req.param("projectId")}/`);
  })

  // Serve static files from project out/ directory
  // basePath in next.config.ts ensures all asset URLs include /preview/{id}/
  .get("/:projectId/*", async (c) => {
    const projectId = c.req.param("projectId");
    const outDir = getOutDir(projectId);

    // Show building spinner if not built yet
    if (!(await hasBuiltOutput(projectId))) {
      return c.html(BUILDING_HTML);
    }

    // Strip /preview/{projectId} prefix to get the file path
    let requestedPath = c.req.path.replace(/^\/preview\/[^/]+/, "") || "/";
    if (requestedPath === "/" || requestedPath === "") requestedPath = "/index.html";

    const filePath = join(outDir, requestedPath);

    try {
      const fileStat = await stat(filePath);

      if (fileStat.isDirectory()) {
        const content = await readFile(join(filePath, "index.html"));
        return c.body(content, 200, { "Content-Type": "text/html; charset=utf-8" });
      }

      const content = await readFile(filePath);
      return c.body(content, 200, { "Content-Type": getContentType(requestedPath) });
    } catch {
      // SPA fallback — serve index.html for any unknown route
      try {
        const content = await readFile(join(outDir, "index.html"));
        return c.body(content, 200, { "Content-Type": "text/html; charset=utf-8" });
      } catch {
        return c.text("Not found", 404);
      }
    }
  });
