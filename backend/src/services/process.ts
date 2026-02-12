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

const MAX_RESTART_ATTEMPTS = 5;
const RESTART_BASE_DELAY_MS = 2_000;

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
    env: { ...process.env, PORT: String(info.port) },
    stdio: "pipe",
  });

  proc.stdout?.on("data", (data: Buffer) => {
    console.log(`[process:${info.id.slice(0, 8)}] ${data.toString().trim()}`);
  });
  proc.stderr?.on("data", (data: Buffer) => {
    console.error(`[process:${info.id.slice(0, 8)}] ${data.toString().trim()}`);
  });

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
  const cwd = path.join(BASE_DIR, id);
  await fs.mkdir(cwd, { recursive: true });

  await runCommand(
    "git",
    ["clone", "https://github.com/ntegrals/december-nextjs-template.git", cwd],
    process.cwd()
  );

  await runCommand("pnpm", ["install"], cwd);

  const port = await getPort();

  const info: ProcessInfo = {
    id,
    cwd,
    port,
    status: "starting",
    ready: false,
    createdAt: new Date().toISOString(),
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

export async function ensureProcessRunning(id: string): Promise<ProcessInfo | undefined> {
  let info = processes.get(id);

  if (info && info.status === "running" && info.proc) {
    return info;
  }

  if (info && (info.status === "stopped" || !info.proc)) {
    try {
      restartAttempts.delete(id);
      await startProcessInternal(info);
      return info;
    } catch (err) {
      console.error(`[process] ensureRunning: failed to restart ${id.slice(0, 8)}:`, err);
      return undefined;
    }
  }

  const candidateCwd = path.join(BASE_DIR, id);
  if (existsSync(candidateCwd)) {
    const port = await getPort();
    const recovered: ProcessInfo = {
      id,
      cwd: candidateCwd,
      port,
      status: "starting",
      ready: false,
      createdAt: new Date().toISOString(),
    };
    processes.set(id, recovered);
    persistState();

    try {
      await startProcessInternal(recovered);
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
  info.proc.kill("SIGTERM");
  info.status = "stopped";
  info.ready = false;
  info.proc = undefined;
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
  console.log("[process] Recovering processes from persisted state...");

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

  console.log(`[process] Found ${idsToRecover.size} project(s) to recover`);

  for (const id of idsToRecover) {
    const cwd = path.join(BASE_DIR, id);
    if (!existsSync(path.join(cwd, "package.json"))) {
      console.warn(`[process] Skipping ${id.slice(0, 8)} — no package.json found`);
      continue;
    }

    const existing = persisted.find((p) => p.id === id);
    const port = await getPort();
    const info: ProcessInfo = {
      id,
      cwd,
      port,
      status: "starting",
      ready: false,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    };

    processes.set(id, info);
    console.log(`[process] Recovering ${id.slice(0, 8)} on port ${port}...`);

    startProcessInternal(info).then(() => {
      console.log(`[process] Recovered ${id.slice(0, 8)} successfully`);
    }).catch((err) => {
      console.error(`[process] Recovery failed for ${id.slice(0, 8)}:`, err);
    });
  }

  persistState();
}
