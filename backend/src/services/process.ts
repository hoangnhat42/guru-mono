import fs from "fs/promises"
import { existsSync } from "fs"
import path from "path"
import getPort, { portNumbers } from "get-port"
import * as docker from "./docker"
import { getProjectDbUrl, provisionProjectSchema } from "../db/projectDb"

// ── Constants ─────────────────────────────────────────────────────────────────

const BASE_DIR = "/tmp/process-apps"

// 5-digit port ranges
const FE_PORT_RANGE = portNumbers(10000, 59999)
const BE_PORT_RANGE = portNumbers(60000, 65535)

const SANDBOX_IMAGE = process.env.SANDBOX_IMAGE ?? "guru-sandbox:latest"

// Named Docker volume shared between platform and project containers
const PROCESS_APPS_VOLUME = process.env.PROCESS_APPS_VOLUME ?? "guru-ai_guru_process_apps"
const BUN_CACHE_VOLUME = process.env.BUN_CACHE_VOLUME ?? "guru-ai_guru_bun_cache"

// Host gateway — how guru-ai-be reaches sibling containers
const HOST_GW = process.env.INTERNAL_APP_HOST ?? "host.docker.internal"

// Docker compose network — sandbox containers join this to reach guru-ai-db, etc.
const COMPOSE_NETWORK = process.env.COMPOSE_NETWORK ?? "guru-ai_default"

const FRONTEND_TEMPLATE_URL = "https://github.com/beguruuu/guru-react-template.git"
const BACKEND_TEMPLATE_URL = "https://github.com/beguruuu/guru-express-template.git"

const MAX_CONCURRENT_PROCESSES = 20
const IDLE_TIMEOUT_MS = 3 * 60 * 60 * 1000      // 3 hours
const IDLE_CHECK_INTERVAL_MS = 5 * 60 * 1000    // check every 5 min

// ── Types ─────────────────────────────────────────────────────────────────────

export interface ProcessInfo {
  id: string
  cwd: string
  feContainerName: string
  port: number
  status: "running" | "stopped" | "starting" | "error"
  ready: boolean
  createdAt: string
  lastAccessedAt: string
  // Optional backend
  beContainerName?: string
  backendPort?: number
  backendStatus?: "running" | "stopped" | "starting"
  backendReady?: boolean
}

// ── In-memory state ───────────────────────────────────────────────────────────

const processes = new Map<string, ProcessInfo>()

// ── Name helpers ──────────────────────────────────────────────────────────────

function feContainerName(id: string): string { return `guru-fe-${id.slice(0, 8)}` }
function beContainerName(id: string): string { return `guru-be-${id.slice(0, 8)}` }

// ── Helpers ───────────────────────────────────────────────────────────────────

async function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

async function runCommand(cmd: string, args: string[], cwd: string): Promise<void> {
  const { spawn } = await import("child_process")
  await new Promise<void>((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, stdio: "inherit" })
    child.on("exit", (code) =>
      code === 0 ? resolve() : reject(new Error(`${cmd} exited with code ${code}`))
    )
    child.on("error", reject)
  })
}

async function waitForReady(port: number, timeoutMs = 60_000): Promise<boolean> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://${HOST_GW}:${port}/`, {
        signal: AbortSignal.timeout(2000),
      })
      if (res.status < 500) return true
    } catch {}
    await sleep(1000)
  }
  return false
}

function touchProcess(id: string): void {
  const info = processes.get(id)
  if (info) info.lastAccessedAt = new Date().toISOString()
}

// ── Template merging (no-clobber copy) ───────────────────────────────────────

/** Recursively copy files from src to dest, skipping files that already exist and .git dirs */
async function mergeTemplateDirNoClobber(src: string, dest: string): Promise<void> {
  const entries = await fs.readdir(src, { withFileTypes: true })
  for (const entry of entries) {
    if (entry.name === ".git") continue
    const srcPath = path.join(src, entry.name)
    const destPath = path.join(dest, entry.name)
    if (entry.isDirectory()) {
      await fs.mkdir(destPath, { recursive: true })
      await mergeTemplateDirNoClobber(srcPath, destPath)
    } else {
      if (!existsSync(destPath)) {
        await fs.copyFile(srcPath, destPath)
      }
    }
  }
}

// ── vite.config.ts + .env.local patching ─────────────────────────────────────


async function patchViteConfig(cwd: string, id: string): Promise<void> {
  const viteConfigPath = path.join(cwd, "vite.config.ts")
  const base = `/containers/${id}/preview/`
  const content = `import path from "path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  base: "${base}",
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    port: parseInt(process.env.PORT ?? "3000"),
    strictPort: true,
    host: "0.0.0.0",
    allowedHosts: true,
    hmr: false,
  },
});
`
  await fs.writeFile(viteConfigPath, content, "utf-8")
  const envLocalPath = path.join(cwd, ".env.local")
  await fs.writeFile(envLocalPath, `VITE_API_BASE=/containers/${id}/preview\n`, "utf-8")

  console.log(`[process] Patched vite.config.ts and .env.local (id=${id.slice(0, 8)})`)
}

// ── Docker container runners ──────────────────────────────────────────────────

async function runFrontendContainer(info: ProcessInfo): Promise<void> {
  const envs: Record<string, string> = {
    PORT: "3000",
    NODE_ENV: "development",
  }

  await docker.run({
    name: info.feContainerName,
    image: SANDBOX_IMAGE,
    detach: true,
    restart: "unless-stopped",
    memory: "768m",
    cpus: "1.0",
    ports: [`${info.port}:3000`],
    envs,
    mounts: [
      { source: PROCESS_APPS_VOLUME, target: "/workspaces" },
      { source: BUN_CACHE_VOLUME, target: "/root/.bun/install/cache" },
    ],
    labels: {
      "guru.projectId": info.id,
      "guru.type": "frontend",
      "guru.port": String(info.port),
      "guru.createdAt": info.createdAt,
    },
    extraHosts: ["host.docker.internal:host-gateway"],
    network: COMPOSE_NETWORK,
    workdir: `/workspaces/${info.id}`,
    cmd: ["bun", "run", "dev"],
  })
}

async function runBackendContainer(info: ProcessInfo, backendPort: number): Promise<void> {
  const envs: Record<string, string> = {
    PORT: String(backendPort),
    NODE_ENV: "development",
    DATABASE_URL: getProjectDbUrl(info.id),
  }

  await docker.run({
    name: info.beContainerName!,
    image: SANDBOX_IMAGE,
    detach: true,
    restart: "unless-stopped",
    memory: "384m",
    cpus: "0.5",
    ports: [`${backendPort}:${backendPort}`],
    envs,
    mounts: [
      { source: PROCESS_APPS_VOLUME, target: "/workspaces" },
      { source: BUN_CACHE_VOLUME, target: "/root/.bun/install/cache" },
    ],
    labels: {
      "guru.projectId": info.id,
      "guru.type": "backend",
      "guru.port": String(backendPort),
      "guru.createdAt": info.createdAt,
    },
    extraHosts: ["host.docker.internal:host-gateway"],
    network: COMPOSE_NETWORK,
    workdir: `/workspaces/${info.id}/backend`,
    cmd: ["bun", "run", "dev"],
  })
}

// ── Core start/stop ───────────────────────────────────────────────────────────

async function startFrontendContainer(info: ProcessInfo): Promise<void> {
  info.status = "starting"
  info.ready = false

  const ceName = info.feContainerName

  // Container exists (stopped) → restart it
  if (await docker.exists(ceName)) {
    await docker.start(ceName)
  } else {
    // Container gone (e.g., manual rm) → re-create
    const port = await getPort({ port: FE_PORT_RANGE })
    info.port = port
    await runFrontendContainer(info)
  }

  info.status = "running"
  const isReady = await waitForReady(info.port, 60_000)
  info.ready = isReady
  if (!isReady) {
    console.warn(`[process] Frontend ${info.id.slice(0, 8)} did not become ready`)
    info.status = "error"
  }
}

// ── LRU eviction ─────────────────────────────────────────────────────────────

async function evictLRUIfNeeded(): Promise<void> {
  const running = [...processes.values()].filter((p) => p.status === "running")
  if (running.length < MAX_CONCURRENT_PROCESSES) return

  console.warn(`[process] Max concurrent (${MAX_CONCURRENT_PROCESSES}) reached. Evicting LRU.`)
  const lru = running.sort(
    (a, b) => new Date(a.lastAccessedAt).getTime() - new Date(b.lastAccessedAt).getTime()
  )[0]
  if (lru) await stopProcess(lru.id)
}

// ── Public API ────────────────────────────────────────────────────────────────

export async function createProcess(id: string): Promise<{ port: number }> {
  await evictLRUIfNeeded()

  const cwd = path.join(BASE_DIR, id)
  await fs.mkdir(cwd, { recursive: true })

  // Clone React Vite frontend template
  await runCommand("git", ["clone", FRONTEND_TEMPLATE_URL, cwd], "/tmp")

  // Patch vite.config.ts + write .env.local
  await patchViteConfig(cwd, id)

  // Install frontend deps (in platform container, shared volume)
  await runCommand("bun", ["install"], cwd)

  const port = await getPort({ port: FE_PORT_RANGE })
  const now = new Date().toISOString()
  const info: ProcessInfo = {
    id,
    cwd,
    feContainerName: feContainerName(id),
    port,
    status: "starting",
    ready: false,
    createdAt: now,
    lastAccessedAt: now,
  }
  processes.set(id, info)

  // Remove any stale container from previous run
  await docker.remove(info.feContainerName, true)

  await runFrontendContainer(info)
  info.status = "running"

  const isReady = await waitForReady(port, 60_000)
  info.ready = isReady
  if (!isReady) {
    console.warn(`[process] Dev server for ${id.slice(0, 8)} did not become ready`)
  }

  return { port }
}

export async function startProcess(id: string): Promise<{ port: number }> {
  const info = processes.get(id)
  if (!info) throw new Error(`Process not found: ${id}`)
  if (info.status === "running" && await docker.isRunning(info.feContainerName)) {
    return { port: info.port }
  }
  await startFrontendContainer(info)
  return { port: info.port }
}

export async function stopProcess(id: string): Promise<void> {
  const info = processes.get(id)
  if (!info) return

  await docker.stop(info.feContainerName)
  info.status = "stopped"
  info.ready = false
}

export async function deleteProcess(id: string): Promise<void> {
  const info = processes.get(id)

  // Stop and remove frontend container
  const feName = info?.feContainerName ?? feContainerName(id)
  await docker.stop(feName)
  await docker.remove(feName, true)

  // Stop and remove backend container
  const beName = info?.beContainerName ?? beContainerName(id)
  await docker.stop(beName)
  await docker.remove(beName, true)

  // Remove source files from volume
  const cwd = info?.cwd ?? path.join(BASE_DIR, id)
  if (existsSync(cwd)) {
    await fs.rm(cwd, { recursive: true, force: true })
  }

  processes.delete(id)
  console.log(`[process] Deleted ${id.slice(0, 8)}`)
}

export async function ensureProcessRunning(id: string): Promise<ProcessInfo | undefined> {
  let info = processes.get(id)

  if (info) {
    // Check real container state
    const running = await docker.isRunning(info.feContainerName)
    if (running) {
      if (info.status !== "running") { info.status = "running"; info.ready = true }
      touchProcess(id)
      return info
    }
    // Container stopped → restart
    try {
      await startFrontendContainer(info)
      touchProcess(id)
      return info
    } catch (err) {
      console.error(`[process] ensureRunning restart failed ${id.slice(0, 8)}:`, err)
      return undefined
    }
  }

  // Not in memory — check if cwd exists on disk (e.g. after platform restart race)
  const candidateCwd = path.join(BASE_DIR, id)
  if (existsSync(path.join(candidateCwd, "package.json"))) {
    const port = await getPort({ port: FE_PORT_RANGE })
    const now = new Date().toISOString()
    const recovered: ProcessInfo = {
      id,
      cwd: candidateCwd,
      feContainerName: feContainerName(id),
      port,
      status: "stopped",
      ready: false,
      createdAt: now,
      lastAccessedAt: now,
    }
    processes.set(id, recovered)
    try {
      await startFrontendContainer(recovered)
      touchProcess(id)
      return recovered
    } catch (err) {
      console.error(`[process] ensureRunning recovery failed ${id.slice(0, 8)}:`, err)
      return undefined
    }
  }

  return undefined
}

// ── Backend process management ────────────────────────────────────────────────

export async function startBackendProcess(id: string): Promise<{ backendPort: number }> {
  let info = processes.get(id)
  if (!info) {
    // Try to recover the frontend process first
    const recovered = await ensureProcessRunning(id)
    if (!recovered) throw new Error(`Frontend process not found for project ${id}`)
    info = recovered
  }

  // Stop existing backend if running
  if (info.backendStatus === "running" || info.beContainerName) {
    await stopBackendProcess(id)
  }

  const backendCwd = path.join(info.cwd, "backend")
  const backendPkgJson = path.join(backendCwd, "package.json")

  // Clone Express template if package.json is missing.
  // The AI may have already created backend/src/ files (triggering this function),
  // but the template's infrastructure files (package.json, tsconfig, drizzle config)
  // are still needed.
  if (!existsSync(backendPkgJson)) {
    console.log(`[process] Cloning Express template for ${id.slice(0, 8)}...`)
    if (!existsSync(backendCwd)) {
      // Fresh clone — directory doesn't exist yet
      await fs.mkdir(backendCwd, { recursive: true })
      await runCommand("git", ["clone", BACKEND_TEMPLATE_URL, backendCwd], "/tmp")
    } else {
      // Directory exists (AI wrote source files) but no package.json.
      // Clone template to a temp dir, then copy infrastructure files without
      // overwriting AI-generated source files.
      const tmpClone = path.join("/tmp", `guru-be-tpl-${id.slice(0, 8)}-${Date.now()}`)
      await runCommand("git", ["clone", BACKEND_TEMPLATE_URL, tmpClone], "/tmp")
      // Recursively copy template files, skip any that already exist (AI-written)
      await mergeTemplateDirNoClobber(tmpClone, backendCwd)
      await fs.rm(tmpClone, { recursive: true, force: true }).catch(() => {})
      console.log(`[process] Merged template infrastructure into existing backend dir`)
    }
  }

  // Install backend deps (in platform container, shared volume)
  console.log(`[process] Installing backend deps for ${id.slice(0, 8)}...`)
  await runCommand("bun", ["install"], backendCwd)

  const backendPort = await getPort({ port: BE_PORT_RANGE })

  // Ensure the project's PostgreSQL schema exists before writing config
  const schemaName = `project_${id.replaceAll("-", "_")}`
  await provisionProjectSchema(id)
  const envContent = [
    `PORT=${backendPort}`,
    `DATABASE_URL=${getProjectDbUrl(id)}`,
    `DATABASE_SCHEMA=${schemaName}`,
    `NODE_ENV=development`,
  ].join("\n")
  await fs.writeFile(path.join(backendCwd, ".env"), envContent, "utf-8")

  // Write db/index.ts that sets search_path on connection.
  // This OVERWRITES the AI-generated version to ensure schema isolation.
  // The `postgres` npm package ignores `options=-csearch_path=...` in the URL,
  // so we must use the `connection` option instead.
  const dbIndexContent = `import 'dotenv/config'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import * as schema from './schema'

const sql = postgres(process.env.DATABASE_URL!, {
  max: 5,
  connection: {
    search_path: process.env.DATABASE_SCHEMA ?? 'public',
  },
})
export const db = drizzle(sql, { schema })
`
  await fs.mkdir(path.join(backendCwd, "src", "db"), { recursive: true })
  await fs.writeFile(path.join(backendCwd, "src", "db", "index.ts"), dbIndexContent, "utf-8")

  // Write project-specific drizzle.config.ts (overwrite template version).
  // Used by `drizzle-kit generate` to produce migration SQL from schema code.
  // The actual DB push is done by runDbPush in package.ts using pgClient
  // with SET LOCAL search_path for schema isolation.
  const drizzleConfig = `import "dotenv/config";
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL!,
  },
});
`
  await fs.writeFile(path.join(backendCwd, "drizzle.config.ts"), drizzleConfig, "utf-8")
  console.log(`[process] Wrote .env, db/index.ts, drizzle.config.ts (schema=${schemaName})`)

  info.beContainerName = beContainerName(id)
  info.backendPort = backendPort
  info.backendStatus = "starting"
  info.backendReady = false

  // Remove stale container
  await docker.remove(info.beContainerName, true)

  await runBackendContainer(info, backendPort)
  info.backendStatus = "running"

  const isReady = await waitForReady(backendPort, 30_000)
  info.backendReady = isReady
  if (!isReady) {
    console.warn(`[process] Backend ${id.slice(0, 8)} did not become ready`)
  }

  // No frontend restart needed — the platform backend proxy routes /api/* directly
  // to the backend container (see index.ts preview-proxy middleware).

  return { backendPort }
}

export async function stopBackendProcess(id: string): Promise<void> {
  const info = processes.get(id)
  if (!info) return

  const beName = info.beContainerName ?? beContainerName(id)
  await docker.stop(beName)
  await docker.remove(beName, true)

  info.beContainerName = undefined
  info.backendPort = undefined
  info.backendStatus = "stopped"
  info.backendReady = false
}

export function getBackendProcessInfo(id: string): {
  status: string
  port?: number
  ready: boolean
} {
  const info = processes.get(id)
  return {
    status: info?.backendStatus ?? "stopped",
    port: info?.backendPort,
    ready: info?.backendReady ?? false,
  }
}

// ── Read-only helpers ─────────────────────────────────────────────────────────

export function getProcessInfo(id: string): ProcessInfo | undefined {
  return processes.get(id)
}

export function getProjectPath(id: string): string | undefined {
  const info = processes.get(id)
  if (info) return info.cwd
  const candidate = path.join(BASE_DIR, id)
  if (existsSync(candidate)) return candidate
  return undefined
}

export async function listProjectProcesses(): Promise<{
  id: string
  status: string
  port: number
  ready: boolean
  url: string
  pid: undefined    // kept for API compat, always undefined
  createdAt: string
  backendStatus: string
  backendPort?: number
  backendReady: boolean
}[]> {
  const list = []
  for (const info of processes.values()) {
    list.push({
      id: info.id,
      status: info.status,
      port: info.port,
      ready: info.ready,
      url: `http://${HOST_GW}:${info.port}`,
      pid: undefined as undefined,
      createdAt: info.createdAt,
      backendStatus: info.backendStatus ?? "stopped",
      backendPort: info.backendPort,
      backendReady: info.backendReady ?? false,
    })
  }
  return list
}

export function isProcessReady(id: string): boolean {
  const info = processes.get(id)
  return !!info && info.ready
}

export async function probeProcessReady(id: string): Promise<boolean> {
  const info = processes.get(id)
  if (!info) return false
  if (info.ready) return true
  try {
    const res = await fetch(`http://${HOST_GW}:${info.port}/`, {
      signal: AbortSignal.timeout(2000),
    })
    if (res.status < 500) {
      info.ready = true
      return true
    }
  } catch {}
  return false
}

// ── State recovery (from Docker labels, not JSON) ─────────────────────────────

export async function recoverProcesses(): Promise<void> {
  console.log("[process] Reconciling with Docker (looking for guru-fe-* containers)...")

  let containers: Awaited<ReturnType<typeof docker.listByLabel>>
  try {
    containers = await docker.listByLabel("guru.type=frontend")
  } catch (err) {
    console.error("[process] Failed to list Docker containers:", err)
    // Fallback: scan disk for project dirs
    await recoverFromDisk()
    return
  }

  for (const c of containers) {
    const id = c.labels["guru.projectId"]
    const portStr = c.labels["guru.port"]
    const createdAt = c.labels["guru.createdAt"] ?? new Date().toISOString()

    if (!id || !portStr) continue
    const cwd = path.join(BASE_DIR, id)
    if (!existsSync(path.join(cwd, "package.json"))) {
      console.warn(`[process] Container ${c.name} has no project dir, skipping`)
      continue
    }

    const info: ProcessInfo = {
      id,
      cwd,
      feContainerName: c.name,
      port: parseInt(portStr),
      status: c.running ? "running" : "stopped",
      ready: c.running,
      createdAt,
      lastAccessedAt: new Date().toISOString(),
    }

    // Check for companion backend container
    const beName = beContainerName(id)
    if (await docker.exists(beName)) {
      const beRunning = await docker.isRunning(beName)
      info.beContainerName = beName
      info.backendStatus = beRunning ? "running" : "stopped"
      info.backendReady = beRunning
      // Recover backend port from labels
      try {
        const beContainers = await docker.listByLabel("guru.type=backend")
        const beRecord = beContainers.find((b) => b.labels["guru.projectId"] === id)
        if (beRecord?.labels["guru.port"]) {
          info.backendPort = parseInt(beRecord.labels["guru.port"])
        }
      } catch {}
    }

    processes.set(id, info)
    console.log(`[process] Recovered ${id.slice(0, 8)} (status=${info.status}, port=${info.port})`)
  }

  console.log(`[process] Recovery complete: ${processes.size} project(s) registered`)
}

async function recoverFromDisk(): Promise<void> {
  console.log("[process] Falling back to disk scan for process recovery...")
  try {
    if (!existsSync(BASE_DIR)) return
    const entries = await fs.readdir(BASE_DIR, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith(".")) continue
      const id = entry.name
      const cwd = path.join(BASE_DIR, id)
      if (!existsSync(path.join(cwd, "package.json"))) continue
      const now = new Date().toISOString()
      processes.set(id, {
        id, cwd,
        feContainerName: feContainerName(id),
        port: 0,
        status: "stopped",
        ready: false,
        createdAt: now,
        lastAccessedAt: now,
      })
    }
    console.log(`[process] Disk scan found ${processes.size} project(s)`)
  } catch (err) {
    console.error("[process] Disk scan failed:", err)
  }
}

// ── Shutdown ──────────────────────────────────────────────────────────────────

export async function shutdown(): Promise<void> {
  console.log(`[process] Platform shutting down — containers keep running (restart=unless-stopped)`)
  // Containers have --restart unless-stopped, so they survive platform restarts.
  // We just clear in-memory state.
  processes.clear()
}

// ── Idle cleanup ──────────────────────────────────────────────────────────────

setInterval(() => {
  const now = Date.now()
  for (const [id, info] of processes) {
    if (info.status !== "running") continue
    const idleMs = now - new Date(info.lastAccessedAt).getTime()
    if (idleMs > IDLE_TIMEOUT_MS) {
      console.log(`[process] Stopping idle container ${id.slice(0, 8)} (idle ${Math.round(idleMs / 60000)}m)`)
      stopProcess(id).catch((err) =>
        console.error(`[process] Failed to idle-stop ${id.slice(0, 8)}:`, err)
      )
    }
  }
}, IDLE_CHECK_INTERVAL_MS)
