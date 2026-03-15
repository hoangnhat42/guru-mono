import { spawn } from "child_process"

const LOG_PREFIX = "[docker]"

export interface DockerRunOptions {
  name: string
  image: string
  detach?: boolean
  restart?: string         // "unless-stopped" | "no" | "always"
  memory?: string          // "512m"
  cpus?: string            // "0.5"
  ports?: string[]         // ["10001:3000"]
  envs?: Record<string, string>
  mounts?: { source: string; target: string }[]
  labels?: Record<string, string>
  workdir?: string
  extraHosts?: string[]    // ["host.docker.internal:host-gateway"]
  network?: string         // Docker network to join
  cmd?: string[]           // command override
}

export interface ContainerRecord {
  name: string
  containerId: string
  running: boolean
  labels: Record<string, string>
}

// Execute docker CLI command, returns stdout
async function exec(args: string[], timeoutMs = 30_000): Promise<string> {
  return new Promise((resolve, reject) => {
    const proc = spawn("docker", args, { stdio: ["ignore", "pipe", "pipe"] })
    let stdout = ""
    let stderr = ""
    proc.stdout?.on("data", (d: Buffer) => (stdout += d.toString()))
    proc.stderr?.on("data", (d: Buffer) => (stderr += d.toString()))

    const timer = setTimeout(() => {
      proc.kill("SIGKILL")
      reject(new Error(`docker ${args[0]} timed out after ${timeoutMs}ms`))
    }, timeoutMs)

    proc.on("exit", (code) => {
      clearTimeout(timer)
      if (code === 0) resolve(stdout.trim())
      else reject(new Error(stderr.trim() || `docker ${args[0]} exited with code ${code}`))
    })
    proc.on("error", (err) => {
      clearTimeout(timer)
      reject(err)
    })
  })
}

export async function run(opts: DockerRunOptions): Promise<string> {
  const args: string[] = ["run"]
  if (opts.detach !== false) args.push("-d")
  args.push("--name", opts.name)
  if (opts.restart) args.push("--restart", opts.restart)
  if (opts.memory) args.push("--memory", opts.memory)
  if (opts.cpus) args.push("--cpus", opts.cpus)
  for (const p of opts.ports ?? []) args.push("-p", p)
  for (const [k, v] of Object.entries(opts.envs ?? {})) args.push("-e", `${k}=${v}`)
  for (const m of opts.mounts ?? []) args.push("--mount", `source=${m.source},target=${m.target}`)
  for (const [k, v] of Object.entries(opts.labels ?? {})) args.push("--label", `${k}=${v}`)
  for (const h of opts.extraHosts ?? []) args.push("--add-host", h)
  if (opts.network) args.push("--network", opts.network)
  if (opts.workdir) args.push("-w", opts.workdir)
  args.push(opts.image)
  if (opts.cmd?.length) args.push(...opts.cmd)
  console.log(`${LOG_PREFIX} run ${opts.name}`)
  return exec(args, 60_000)
}

export async function stop(name: string): Promise<void> {
  try {
    await exec(["stop", name], 15_000)
    console.log(`${LOG_PREFIX} stopped ${name}`)
  } catch {
    // ignore — container might already be stopped
  }
}

export async function start(name: string): Promise<void> {
  await exec(["start", name], 15_000)
  console.log(`${LOG_PREFIX} started ${name}`)
}

export async function remove(name: string, force = false): Promise<void> {
  try {
    const args = ["rm", ...(force ? ["-f"] : []), name]
    await exec(args, 15_000)
    console.log(`${LOG_PREFIX} removed ${name}`)
  } catch {
    // ignore — container might not exist
  }
}

export async function isRunning(name: string): Promise<boolean> {
  try {
    const out = await exec(["inspect", "--format", "{{.State.Running}}", name], 5_000)
    return out.trim() === "true"
  } catch {
    return false
  }
}

export async function exists(name: string): Promise<boolean> {
  try {
    await exec(["inspect", "--format", "{{.Name}}", name], 5_000)
    return true
  } catch {
    return false
  }
}

export async function logs(name: string, tail = 100): Promise<string> {
  try {
    return await exec(["logs", "--tail", String(tail), name], 10_000)
  } catch {
    return ""
  }
}

// List containers with a specific label (e.g., "guru.type=frontend")
export async function listByLabel(label: string): Promise<ContainerRecord[]> {
  try {
    // Get all containers (including stopped) with the label
    const out = await exec([
      "ps", "-a",
      "--filter", `label=${label}`,
      "--format", "{{.Names}}\t{{.ID}}\t{{.Status}}"
    ], 10_000)
    if (!out) return []

    const lines = out.split("\n").filter(Boolean)
    const results: ContainerRecord[] = []

    for (const line of lines) {
      const [name, containerId, status] = line.split("\t")
      if (!name || !containerId) continue
      const running = status?.toLowerCase().startsWith("up") ?? false

      // Fetch labels for this container
      let labels: Record<string, string> = {}
      try {
        const labelOut = await exec(["inspect", "--format", "{{json .Config.Labels}}", name], 5_000)
        labels = JSON.parse(labelOut) ?? {}
      } catch {}

      results.push({ name, containerId, running, labels })
    }
    return results
  } catch {
    return []
  }
}
