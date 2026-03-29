import { Hono } from "hono";
import { readFile, stat } from "fs/promises";
import { join } from "path";
import { getOutDir, hasBuiltOutput } from "../files/disk-files.service";

export const previewRoutes = new Hono()
  .all("/:projectId/api/*", async (c) => {
    // Proxy API requests to shared runtime
    const projectId = c.req.param("projectId");
    const apiPath = c.req.path.replace(`/preview/${projectId}/api`, "");

    // Forward to shared runtime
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
  .get("/:projectId", async (c) => {
    // Redirect to trailing slash
    const projectId = c.req.param("projectId");
    return c.redirect(`/preview/${projectId}/`);
  })
  .get("/:projectId/*", async (c) => {
    const projectId = c.req.param("projectId");
    const outDir = getOutDir(projectId);

    // Check if build output exists
    const hasOutput = await hasBuiltOutput(projectId);
    if (!hasOutput) {
      return c.html(`
        <!DOCTYPE html>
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
        </html>
      `, 200);
    }

    // Serve the static file
    let requestedPath = c.req.path.replace(/^\/preview\/[^/]+/, "") || "/";
    if (requestedPath === "/" || requestedPath === "") requestedPath = "/index.html";

    const filePath = join(outDir, requestedPath);
    const basePath = `/preview/${projectId}`;

    try {
      const fileStat = await stat(filePath);
      if (fileStat.isDirectory()) {
        const indexPath = join(filePath, "index.html");
        let content = await readFile(indexPath, "utf-8");
        content = rewriteAssetPaths(content, basePath);
        return c.html(content);
      }

      // HTML files get asset path rewriting
      if (requestedPath.endsWith(".html")) {
        let content = await readFile(filePath, "utf-8");
        content = rewriteAssetPaths(content, basePath);
        return c.html(content);
      }

      const content = await readFile(filePath);
      const contentType = getContentType(requestedPath);
      return c.body(content, 200, { "Content-Type": contentType });
    } catch {
      // Fallback to index.html for SPA routing
      try {
        let content = await readFile(join(outDir, "index.html"), "utf-8");
        content = rewriteAssetPaths(content, basePath);
        return c.html(content);
      } catch {
        return c.text("Not found", 404);
      }
    }
  });

function rewriteAssetPaths(html: string, basePath: string): string {
  // Rewrite absolute paths to include the preview base path
  // Use regex to replace all /_next/ and other root-relative paths
  return html.replace(/(href|src)="\/(?!\/)/g, `$1="${basePath}/`);
}

function getContentType(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase();
  const types: Record<string, string> = {
    html: "text/html; charset=utf-8",
    css: "text/css; charset=utf-8",
    js: "application/javascript; charset=utf-8",
    json: "application/json",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    svg: "image/svg+xml",
    ico: "image/x-icon",
    woff: "font/woff",
    woff2: "font/woff2",
    ttf: "font/ttf",
    txt: "text/plain",
    map: "application/json",
  };
  return types[ext || ""] || "application/octet-stream";
}
