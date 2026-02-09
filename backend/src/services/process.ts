import { spawn, ChildProcess } from "child_process";
import fs from "fs/promises";
import { existsSync } from "fs";
import path from "path";
import getPort from "get-port";

interface ProcessInfo {
  id: string;
  cwd: string;
  port: number;
  proc?: ChildProcess;
  status: "running" | "stopped";
  ready: boolean;
  createdAt: string;
}

const processes = new Map<string, ProcessInfo>();
const BASE_DIR = path.join("/tmp", "process-apps");

async function runCommand(cmd: string, args: string[], cwd: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, stdio: "inherit" });
    child.on("exit", (code) => {
      code === 0 ? resolve() : reject(new Error(`${cmd} exited with code ${code}`));
    });
    child.on("error", reject);
  });
}

/**
 * Wait until the dev server on `port` responds with HTTP 200.
 * Polls every 500ms, gives up after `timeoutMs`.
 */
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

export async function createProcess(id: string): Promise<{ port: number }> {
  const cwd = path.join(BASE_DIR, id);
  await fs.mkdir(cwd, { recursive: true });

  // Clone template project
  await runCommand("git", [
    "clone",
    "https://github.com/beguruuu/guru-nextjs-template.git",
    cwd,
  ], process.cwd());

  // Install dependencies
  await runCommand("pnpm", ["install"], cwd);

  const port = await getPort();
  const proc = spawn("pnpm", ["dev"], {
    cwd,
    env: { ...process.env, PORT: String(port) },
    stdio: "inherit",
  });

  const info: ProcessInfo = {
    id,
    cwd,
    port,
    proc,
    status: "running",
    ready: false,
    createdAt: new Date().toISOString(),
  };
  processes.set(id, info);

  proc.on("exit", () => {
    const p = processes.get(id);
    if (p) {
      p.status = "stopped";
      p.ready = false;
      p.proc = undefined;
    }
  });

  // Wait for the dev server to become reachable before returning
  const isReady = await waitForServerReady(port, 60_000);
  info.ready = isReady;
  if (!isReady) {
    console.warn(`[process] Dev server for ${id} did not become ready within timeout`);
  }

  return { port };
}

export async function startProcess(id: string): Promise<{ port: number }> {
  const info = processes.get(id);
  if (!info) throw new Error("Prozess nicht gefunden");
  if (info.status === "running" && info.proc) return { port: info.port };

  const port = await getPort();
  const proc = spawn("pnpm", ["dev"], {
    cwd: info.cwd,
    env: { ...process.env, PORT: String(port) },
    stdio: "inherit",
  });

  info.port = port;
  info.proc = proc;
  info.status = "running";
  info.ready = false;

  proc.on("exit", () => {
    info.status = "stopped";
    info.ready = false;
    info.proc = undefined;
  });

  const isReady = await waitForServerReady(port, 60_000);
  info.ready = isReady;

  return { port };
}

export async function stopProcess(id: string): Promise<void> {
  const info = processes.get(id);
  if (!info || !info.proc) throw new Error("Prozess nicht gefunden");
  info.proc.kill();
  info.status = "stopped";
  info.proc = undefined;
}

export async function deleteProcess(id: string): Promise<void> {
  const info = processes.get(id);

  if (info) {
    // In-memory process — kill and clean up
    if (info.proc) {
      info.proc.kill();
    }
    await fs.rm(info.cwd, { recursive: true, force: true });
    processes.delete(id);
  } else {
    // Not in memory (e.g. after backend restart) — try disk cleanup
    const candidate = path.join(BASE_DIR, id);
    if (existsSync(candidate)) {
      await fs.rm(candidate, { recursive: true, force: true });
    }
  }
}

export function getProcessInfo(id: string): ProcessInfo | undefined {
  return processes.get(id);
}

export function getProjectPath(id: string): string | undefined {
  // Check in-memory map first
  const info = processes.get(id);
  if (info) return info.cwd;

  // Fallback: check if directory exists on disk (survives server restarts)
  const candidate = path.join(BASE_DIR, id);
  if (existsSync(candidate)) return candidate;

  return undefined;
}

export async function listProjectProcesses(): Promise<any[]> {
  const list: any[] = [];
  for (const info of processes.values()) {
    list.push({
      id: info.id,
      status: info.status,
      port: info.port,
      ready: info.ready,
      url: `http://localhost:${info.port}`, // internal only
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

/**
 * Live-probe the dev server for a container.
 * Falls back to an HTTP fetch when the in-memory flag is not set.
 */
export async function probeProcessReady(id: string): Promise<boolean> {
  const info = processes.get(id);
  if (!info) return false;
  if (info.ready) return true;

  // Live probe — maybe the flag was missed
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
