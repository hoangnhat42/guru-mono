import { spawn, ChildProcess } from "child_process";
import fs from "fs/promises";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "fs";
import path from "path";
import getPort from "get-port";

export interface ProcessInfo {
  id: string;
  cwd: string;
  port: number;
  proc?: ChildProcess;
  status: "running" | "stopped" | "starting";
  ready: boolean;
  createdAt: string;
  lastAccessedAt: string;
}

interface PersistedProcess {
  id: string;
  cwd: string;
  createdAt: string;
}

const processes = new Map<string, ProcessInfo>();
const deletingSet = new Set<string>();
const restartAttempts = new Map<string, number>();

const BASE_DIR = path.join("/tmp", "process-apps");
const STATE_FILE = path.join(BASE_DIR, ".process-state.json");

const MAX_RESTART_ATTEMPTS = 3;
const MAX_CONCURRENT_PROCESSES = 3;
const RESTART_BASE_DELAY_MS = 2_000;
const IDLE_TIMEOUT_MS = 10 * 60 * 1000; // 10 minutes (was 30m)
const IDLE_CHECK_INTERVAL_MS = 2 * 60 * 1000; // check every 2 minutes (was 5m)
const NODE_MEMORY_LIMIT_MB = 256; // Max heap per child Next.js process

function persistState(): void {
  try {
    if (!existsSync(BASE_DIR)) {
      mkdirSync(BASE_DIR, { recursive: true });
    }
    const entries: PersistedProcess[] = [];
    for (const info of processes.values()) {
      entries.push({ id: info.id, cwd: info.cwd, createdAt: info.createdAt });
    }
    writeFileSync(STATE_FILE, JSON.stringify(entries, null, 2), "utf-8");
  } catch (err) {
    console.error("[process] Failed to persist state:", err);
  }
}

function loadPersistedState(): PersistedProcess[] {
  try {
    if (existsSync(STATE_FILE)) {
      const raw = readFileSync(STATE_FILE, "utf-8");
      return JSON.parse(raw) as PersistedProcess[];
    }
  } catch (err) {
    console.error("[process] Failed to load persisted state:", err);
  }
  return [];
}

function removeFromPersistedState(id: string): void {
  try {
    const entries = loadPersistedState().filter((e) => e.id !== id);
    writeFileSync(STATE_FILE, JSON.stringify(entries, null, 2), "utf-8");
  } catch (err) {
    console.error("[process] Failed to remove from persisted state:", err);
  }
}

async function runCommand(cmd: string, args: string[], cwd: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, stdio: "inherit" });
    child.on("exit", (code) => {
      code === 0 ? resolve() : reject(new Error(`${cmd} exited with code ${code}`));
    });
    child.on("error", reject);
  });
}

async function waitForServerReady(
  port: number,
  timeoutMs: number = 60_000
): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://localhost:${port}`, {
        signal: AbortSignal.timeout(2000),
      });
      if (res.ok || res.status === 404) return true;
    } catch {
      // not ready yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

function spawnDevServer(info: ProcessInfo): ChildProcess {
  const proc = spawn("pnpm", ["dev"], {
    cwd: info.cwd,
    env: {
      ...process.env,
      PORT: String(info.port),
      NODE_ENV: "development",
      NODE_OPTIONS: `--max-old-space-size=${NODE_MEMORY_LIMIT_MB}`,
    },
    stdio: "pipe",
  });

  // Rate-limit child process log output to prevent memory buildup
  let lastLogTime = 0;
  const LOG_THROTTLE_MS = 2_000;

  proc.stdout?.on("data", (data: Buffer) => {
    const now = Date.now();
    if (now - lastLogTime > LOG_THROTTLE_MS) {
      const line = data.toString().trim();
      if (line) console.log(`[process:${info.id.slice(0, 8)}] ${line.slice(0, 200)}`);
      lastLogTime = now;
    }
  });
  proc.stderr?.on("data", (data: Buffer) => {
    // Always log errors but truncate
    const line = data.toString().trim();
    if (line) console.error(`[process:${info.id.slice(0, 8)}] ${line.slice(0, 500)}`);
  });

  // Drain stdout/stderr to prevent backpressure, even if we don't log
  proc.stdout?.resume();
  proc.stderr?.resume();

  proc.on("exit", (code, signal) => {
    console.warn(
      `[process] Dev server ${info.id.slice(0, 8)} exited (code=${code}, signal=${signal})`
    );

    const current = processes.get(info.id);
    if (current) {
      current.proc = undefined;
      current.ready = false;
      current.status = "stopped";
    }

    if (deletingSet.has(info.id)) {
      return;
    }

    scheduleRestart(info.id);
  });

  return proc;
}

function scheduleRestart(id: string): void {
  if (deletingSet.has(id)) return;

  const attempts = restartAttempts.get(id) ?? 0;
  if (attempts >= MAX_RESTART_ATTEMPTS) {
    console.error(
      `[process] Max restart attempts (${MAX_RESTART_ATTEMPTS}) reached for ${id.slice(0, 8)}. Giving up.`
    );
    restartAttempts.delete(id);
    // Also remove from processes map to free memory
    const info = processes.get(id);
    if (info && !info.proc) {
      processes.delete(id);
    }
    return;
  }

  const delay = RESTART_BASE_DELAY_MS * Math.pow(2, attempts);
  restartAttempts.set(id, attempts + 1);

  console.log(
    `[process] Scheduling restart #${attempts + 1} for ${id.slice(0, 8)} in ${delay}ms`
  );

  setTimeout(async () => {
    if (deletingSet.has(id)) return;

    const info = processes.get(id);
    if (!info) return;
    if (info.status === "running" && info.proc) return;

    try {
      await startProcessInternal(info);
      restartAttempts.delete(id);
      console.log(`[process] Successfully restarted ${id.slice(0, 8)}`);
    } catch (err) {
      console.error(`[process] Restart failed for ${id.slice(0, 8)}:`, err);
    }
  }, delay);
}

async function startProcessInternal(info: ProcessInfo): Promise<void> {
  info.status = "starting";
  info.ready = false;

  // Auto-install if node_modules is missing
  const nodeModulesPath = path.join(info.cwd, "node_modules");
  if (!existsSync(nodeModulesPath)) {
    console.log(`[process] node_modules missing for ${info.id.slice(0, 8)}, running pnpm install...`);
    try {
      await runCommand("pnpm", ["install"], info.cwd);
      console.log(`[process] pnpm install completed for ${info.id.slice(0, 8)}`);
    } catch (err) {
      console.error(`[process] pnpm install failed for ${info.id.slice(0, 8)}:`, err);
      info.status = "stopped";
      throw err;
    }
  }

  // Clean stale .next/dev/lock if it exists
  const lockFile = path.join(info.cwd, ".next", "dev", "lock");
  if (existsSync(lockFile)) {
    try {
      const { unlinkSync } = await import("fs");
      unlinkSync(lockFile);
      console.log(`[process] Removed stale .next/dev/lock for ${info.id.slice(0, 8)}`);
    } catch {}
  }

  const port = await getPort();
  info.port = port;

  const proc = spawnDevServer(info);
  info.proc = proc;
  info.status = "running";

  const isReady = await waitForServerReady(port, 60_000);
  info.ready = isReady;
  if (!isReady) {
    console.warn(`[process] Dev server for ${info.id.slice(0, 8)} did not become ready within timeout`);
  }
}

export async function createProcess(id: string): Promise<{ port: number }> {
  // Enforce max concurrent processes — count all active slots (running or restarting)
  const activeProcesses = [...processes.values()].filter(p => p.proc || p.status === 'running' || p.status === 'starting');
  if (activeProcesses.length >= MAX_CONCURRENT_PROCESSES) {
    console.warn(`[process] Max concurrent processes (${MAX_CONCURRENT_PROCESSES}) reached. Stopping least recently accessed.`);
    // Sort by lastAccessedAt, stop the least recently used
    const lru = activeProcesses
      .sort((a, b) => new Date(a.lastAccessedAt).getTime() - new Date(b.lastAccessedAt).getTime())[0];
    if (lru) {
      await stopProcess(lru.id);
    }
  }

  const cwd = path.join(BASE_DIR, id);
  await fs.mkdir(cwd, { recursive: true });

  await runCommand(
    "git",
    ["clone", "https://github.com/beguruuu/guru-nextjs-template.git", cwd],
    process.cwd()
  );

  await runCommand("pnpm", ["install"], cwd);

  const port = await getPort();

  const now = new Date().toISOString();
  const info: ProcessInfo = {
    id,
    cwd,
    port,
    status: "starting",
    ready: false,
    createdAt: now,
    lastAccessedAt: now,
  };
  processes.set(id, info);
  persistState();

  const proc = spawnDevServer(info);
  info.proc = proc;
  info.status = "running";

  const isReady = await waitForServerReady(port, 60_000);
  info.ready = isReady;
  if (!isReady) {
    console.warn(`[process] Dev server for ${id.slice(0, 8)} did not become ready within timeout`);
  }

  return { port };
}

export async function startProcess(id: string): Promise<{ port: number }> {
  const info = processes.get(id);
  if (!info) throw new Error("Process not found");
  if (info.status === "running" && info.proc) return { port: info.port };

  restartAttempts.delete(id);
  await startProcessInternal(info);

  return { port: info.port };
}

/** Touch a process to update its last-accessed timestamp (prevents idle cleanup) */
function touchProcess(id: string): void {
  const info = processes.get(id);
  if (info) info.lastAccessedAt = new Date().toISOString();
}

export async function ensureProcessRunning(id: string): Promise<ProcessInfo | undefined> {
  let info = processes.get(id);

  if (info && info.status === "running" && info.proc) {
    touchProcess(id);
    return info;
  }

  if (info && (info.status === "stopped" || !info.proc)) {
    try {
      restartAttempts.delete(id);
      await startProcessInternal(info);
      touchProcess(id);
      return info;
    } catch (err) {
      console.error(`[process] ensureRunning: failed to restart ${id.slice(0, 8)}:`, err);
      return undefined;
    }
  }

  const candidateCwd = path.join(BASE_DIR, id);
  if (existsSync(candidateCwd)) {
    const port = await getPort();
    const nowStr = new Date().toISOString();
    const recovered: ProcessInfo = {
      id,
      cwd: candidateCwd,
      port,
      status: "starting",
      ready: false,
      createdAt: nowStr,
      lastAccessedAt: nowStr,
    };
    processes.set(id, recovered);
    persistState();

    try {
      await startProcessInternal(recovered);
      touchProcess(id);
      return recovered;
    } catch (err) {
      console.error(`[process] ensureRunning: failed to recover ${id.slice(0, 8)}:`, err);
      return undefined;
    }
  }

  return undefined;
}

export async function stopProcess(id: string): Promise<void> {
  const info = processes.get(id);
  if (!info || !info.proc) return;
  deletingSet.add(id);
  
  const proc = info.proc;
  info.proc = undefined;
  info.status = "stopped";
  info.ready = false;

  // Kill and wait for exit (max 5s)
  proc.kill("SIGTERM");
  await new Promise<void>((resolve) => {
    const timeout = setTimeout(() => {
      proc.kill("SIGKILL");
      resolve();
    }, 5_000);
    proc.on("exit", () => {
      clearTimeout(timeout);
      resolve();
    });
  });

  // Clean stale .next/dev/lock
  const lockFile = path.join(info.cwd, ".next", "dev", "lock");
  if (existsSync(lockFile)) {
    try {
      const { unlinkSync } = await import("fs");
      unlinkSync(lockFile);
    } catch {}
  }

  deletingSet.delete(id);
}

export async function deleteProcess(id: string): Promise<void> {
  deletingSet.add(id);

  const info = processes.get(id);
  if (info) {
    if (info.proc) {
      info.proc.kill("SIGTERM");
      info.proc = undefined;
    }
    await fs.rm(info.cwd, { recursive: true, force: true });
    processes.delete(id);
  } else {
    const candidate = path.join(BASE_DIR, id);
    if (existsSync(candidate)) {
      await fs.rm(candidate, { recursive: true, force: true });
    }
  }

  restartAttempts.delete(id);
  removeFromPersistedState(id);
  deletingSet.delete(id);
}

export function getProcessInfo(id: string): ProcessInfo | undefined {
  return processes.get(id);
}

export function getProjectPath(id: string): string | undefined {
  const info = processes.get(id);
  if (info) return info.cwd;

  const candidate = path.join(BASE_DIR, id);
  if (existsSync(candidate)) return candidate;

  return undefined;
}

export async function listProjectProcesses(): Promise<{
  id: string;
  status: string;
  port: number;
  ready: boolean;
  url: string;
  pid: number | undefined;
  createdAt: string;
}[]> {
  const list: {
    id: string;
    status: string;
    port: number;
    ready: boolean;
    url: string;
    pid: number | undefined;
    createdAt: string;
  }[] = [];

  for (const info of processes.values()) {
    list.push({
      id: info.id,
      status: info.status,
      port: info.port,
      ready: info.ready,
      url: `http://localhost:${info.port}`,
      pid: info.proc?.pid,
      createdAt: info.createdAt,
    });
  }

  return list;
}

export function isProcessReady(id: string): boolean {
  const info = processes.get(id);
  return !!info && info.ready;
}

export async function probeProcessReady(id: string): Promise<boolean> {
  const info = processes.get(id);
  if (!info) return false;
  if (info.ready) return true;

  try {
    const res = await fetch(`http://localhost:${info.port}`, {
      signal: AbortSignal.timeout(2000),
    });
    if (res.ok || res.status === 404) {
      info.ready = true;
      return true;
    }
  } catch {
    // not reachable
  }
  return false;
}

export async function recoverProcesses(): Promise<void> {
  console.log("[process] Recovering processes from persisted state (lazy-only mode)...");

  const persisted = loadPersistedState();

  const diskIds = new Set<string>();
  try {
    if (existsSync(BASE_DIR)) {
      const entries = await fs.readdir(BASE_DIR, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory() && !entry.name.startsWith(".")) {
          diskIds.add(entry.name);
        }
      }
    }
  } catch (err) {
    console.error("[process] Failed to scan BASE_DIR:", err);
  }

  const idsToRecover = new Set<string>();
  for (const p of persisted) {
    if (diskIds.has(p.id)) {
      idsToRecover.add(p.id);
    }
  }
  for (const diskId of diskIds) {
    idsToRecover.add(diskId);
  }

  console.log(`[process] Found ${idsToRecover.size} project(s) on disk`);

  // OPTIMIZATION: Register ALL processes as stopped — NO eager starts.
  // Dev servers will start on-demand when user actually accesses the project.
  // This saves ~400-800MB RAM per process that would otherwise start unused.
  for (const id of idsToRecover) {
    const cwd = path.join(BASE_DIR, id);
    if (!existsSync(path.join(cwd, "package.json"))) {
      console.warn(`[process] Skipping ${id.slice(0, 8)} — no package.json found`);
      continue;
    }

    const existing = persisted.find((p) => p.id === id);
    const now = new Date().toISOString();
    const info: ProcessInfo = {
      id,
      cwd,
      port: 0, // Will be assigned when actually started
      status: "stopped",
      ready: false,
      createdAt: existing?.createdAt ?? now,
      lastAccessedAt: existing?.createdAt ?? now, // Use original time, not now
    };

    processes.set(id, info);
    console.log(`[process] Registered ${id.slice(0, 8)} (lazy — will start on first request)`);
  }

  persistState();
  console.log(`[process] Recovery complete: ${processes.size} project(s) registered, 0 started`);
}

/** Graceful shutdown: stop all child processes and clean up */
export async function shutdown(): Promise<void> {
  console.log(`[process] Shutting down ${processes.size} process(es)...`);
  const promises: Promise<void>[] = [];
  for (const info of processes.values()) {
    if (info.proc) {
      deletingSet.add(info.id);
      info.proc.kill('SIGTERM');
      promises.push(
        new Promise<void>((resolve) => {
          const timeout = setTimeout(() => {
            info.proc?.kill('SIGKILL');
            resolve();
          }, 5_000);
          info.proc?.on('exit', () => {
            clearTimeout(timeout);
            resolve();
          });
        })
      );
    }
  }
  await Promise.allSettled(promises);
  processes.clear();
  restartAttempts.clear();
  deletingSet.clear();
  console.log('[process] All processes stopped.');
}

// --- Idle Process Cleanup ---
// Stop dev servers that haven't been accessed in IDLE_TIMEOUT_MS
setInterval(() => {
  const now = Date.now();
  for (const [id, info] of processes) {
    if (info.status !== 'running' || !info.proc) continue;
    const lastAccess = new Date(info.lastAccessedAt).getTime();
    const idleMs = now - lastAccess;
    if (idleMs > IDLE_TIMEOUT_MS) {
      console.log(`[process] Stopping idle process ${id.slice(0, 8)} (idle ${Math.round(idleMs / 60000)}m)`);
      stopProcess(id).catch(err =>
        console.error(`[process] Failed to stop idle process ${id.slice(0, 8)}:`, err)
      );
    }
  }
}, IDLE_CHECK_INTERVAL_MS);
