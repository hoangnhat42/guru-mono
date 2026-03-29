import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";

const app = new Hono();

// Middleware
app.use("*", cors());
app.use("*", logger());

// Error handler — catches AppError with proper status codes
app.onError((err, c) => {
  const status = "statusCode" in err ? (err as any).statusCode : 500;
  if (status >= 500) console.error(`[ERROR] ${c.req.method} ${c.req.path}:`, err.message);
  return c.json({ error: err.message || "Internal server error" }, status);
});

// Health check
app.get("/api/health", (c) => c.json({ status: "ok", timestamp: new Date().toISOString() }));

// ============================================================
// ROUTES — AI: import and mount your route files below
// Pattern: app.route("/api/[resource]", [resource]Router);
// ============================================================

// Example:
// import todosRouter from "./routes/todos";
// app.route("/api/todos", todosRouter);

export default app;
