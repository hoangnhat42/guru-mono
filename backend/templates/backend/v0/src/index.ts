import { Hono } from "hono";
import { cors } from "hono/cors";

const app = new Hono();

app.use("*", cors());

// Health check
app.get("/api/health", (c) => c.json({ status: "ok" }));

// AI: Add routes below. Example:
// import todosRouter from "./routes/todos";
// app.route("/api/todos", todosRouter);

export default app;
