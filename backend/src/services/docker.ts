import { exec } from "child_process";
import Docker from "dockerode";
import fs from "fs/promises";
import path from "path";
import { promisify } from "util";
import http from "http";
import { APP_HOST, INTERNAL_APP_HOST } from "../config";

const execAsync = promisify(exec);
const docker = new Docker();
const BASE_PORT = 30000;

const usedPorts = new Set<number>();

async function getAllAssignedPorts(): Promise<number[]> {
  const containers = await docker.listContainers({ all: true });
  const projectContainers = containers.filter(
    (container) =>
      container.Labels?.project === "guru" ||
      container.Names?.some((name) => name.includes("guru-nextjs-"))
  );

  return projectContainers
    .map((container) => {
      const assignedPort = container.Labels?.assignedPort
        ? parseInt(container.Labels.assignedPort)
        : container.Ports?.find((p) => p.PrivatePort === 3001)?.PublicPort;
      return assignedPort || null;
    })
    .filter((port): port is number => port !== null);
}

async function findAvailablePort(
  startPort: number = BASE_PORT
): Promise<number> {
  const assignedPorts = await getAllAssignedPorts();
  const allUsedPorts = new Set([...usedPorts, ...assignedPorts]);

  for (let port = startPort; port < startPort + 1000; port++) {
    if (!allUsedPorts.has(port) && (await isPortAvailable(port))) {
      usedPorts.add(port);
      return port;
    }
  }
  throw new Error("No available ports found");
}

async function isPortAvailable(port: number): Promise<boolean> {
  try {
    const { stdout } = await execAsync(`lsof -i :${port}`);
    return stdout.trim() === "";
  } catch {
    return true;
  }
}

function releasePort(port: number): void {
  usedPorts.delete(port);
}

export async function getDockerfile(): Promise<string> {
  return await fs.readFile("./src/Dockerfile", "utf-8");
}

export async function buildImage(
  containerId: string,
  onLog?: (log: string) => void
): Promise<string> {
  const tempDir = path.join("/tmp", `docker-app-${containerId}`);
  await fs.mkdir(tempDir, { recursive: true });

  try {
    const dockerfileContent = await getDockerfile();
    await fs.writeFile(path.join(tempDir, "Dockerfile"), dockerfileContent);

    const imageName = `guru-nextjs-${containerId}`;
    const logMessage = `Building image: ${imageName}`;
    console.log(logMessage);
    onLog?.(logMessage);

    const tarStream = await docker.buildImage(
      {
        context: tempDir,
        src: ["Dockerfile"],
      },
      {
        t: imageName,
        rm: true,
        forcerm: true,
      }
    );

    await new Promise<void>((resolve, reject) => {
      let buildOutput = "";

      docker.modem.followProgress(
        tarStream,
        (err: any, res: any) => {
          if (err) {
            const errorMsg = `Docker build failed: ${err.message}`;
            console.error("Build error:", err);
            console.error("Build output:", buildOutput);
            onLog?.(`ERROR: ${errorMsg}`);
            reject(new Error(errorMsg));
          } else {
            const successMsg = "Build completed successfully";
            console.log(successMsg);
            onLog?.(successMsg);
            resolve();
          }
        },
        (event: any) => {
          if (event.stream) {
            const logLine = event.stream.trim();
            buildOutput += event.stream;
            console.log("Build:", logLine);
            if (logLine) {
              onLog?.(logLine);
            }
          }
          if (event.error) {
            const errorMsg = `ERROR: ${event.error}`;
            console.error("Build step error:", event.error);
            buildOutput += `${errorMsg}\n`;
            onLog?.(errorMsg);
          }
          if (event.status) {
            const statusMsg = event.status;
            if (event.progress) {
              onLog?.(`${statusMsg} ${event.progress}`);
            } else {
              onLog?.(statusMsg);
            }
          }
        }
      );
    });

    const image = docker.getImage(imageName);
    await image.inspect();
    const successMsg = `Image ${imageName} created successfully`;
    console.log(successMsg);
    onLog?.(successMsg);

    await fs.rm(tempDir, { recursive: true, force: true });
    return imageName;
  } catch (error) {
    await fs.rm(tempDir, { recursive: true, force: true });
    throw error;
  }
}

async function waitForAppReady(
  port: number,
  onLog?: (log: string) => void,
  maxRetries: number = 60
): Promise<boolean> {
  const url = `http://${INTERNAL_APP_HOST}:${port}`;

  onLog?.("Waiting for Next.js application to compile and start...");

  for (let i = 0; i < maxRetries; i++) {
    try {
      const isReady = await new Promise<boolean>((resolve) => {
        const req = http.get(url, { timeout: 3000 }, (res) => {
          const statusCode = res.statusCode || 0;
          resolve(statusCode === 200 || statusCode === 404 || statusCode === 500);
        });

        req.on("error", (err: any) => {
          if (err.code !== "ECONNREFUSED") {
            resolve(true);
          } else {
            resolve(false);
          }
        });

        req.on("timeout", () => {
          req.destroy();
          resolve(false);
        });
      });

      if (isReady) {
        onLog?.(`✓ Application is ready and responding on port ${port}`);
        return true;
      }
    } catch (error) {
    }

    if (i < maxRetries - 1) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      if (i % 10 === 9) {
        const elapsed = (i + 1) * 2;
        onLog?.(`Still waiting for application... (${elapsed}s elapsed)`);
      }
    }
  }

  onLog?.(`⚠ Application did not become ready within ${maxRetries * 2} seconds. It may still be compiling. The preview will be available once compilation completes.`);
  return false;
}

export async function createContainer(
  imageName: string,
  containerId: string,
  onLog?: (log: string) => void
): Promise<{ container: Docker.Container; port: number }> {
  const containerName = `guru-nextjs-${containerId}`;
  const assignedPort = await findAvailablePort();

  const logMessage = `Creating container: ${containerName} on port ${assignedPort}`;
  console.log(logMessage);
  onLog?.(logMessage);

  const container = await docker.createContainer({
    Image: imageName,
    name: containerName,
    ExposedPorts: { "3001/tcp": {} },
    HostConfig: {
      PortBindings: { "3001/tcp": [{ HostPort: assignedPort.toString() }] },
    },
    Labels: {
      project: "guru",
      type: "nextjs-app",
      assignedPort: assignedPort.toString(),
    },
  });

  const startMsg = `Starting container: ${container.id}`;
  console.log(startMsg);
  onLog?.(startMsg);

  try {
    await Promise.race([
      container.start(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("Container start timeout after 30s")), 30000)
      ),
    ]);

    onLog?.("Container start command executed, waiting for container to be ready...");

    let retries = 10;
    let isRunning = false;

    while (retries > 0 && !isRunning) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      const containerInfo = await container.inspect();
      isRunning = containerInfo.State.Running;

      if (!isRunning && containerInfo.State.Error) {
        const errorMsg = `Container failed to start: ${containerInfo.State.Error}`;
        console.error(errorMsg);
        onLog?.(errorMsg);
        throw new Error(errorMsg);
      }

      retries--;
    }

    if (isRunning) {
      onLog?.("Container is running, waiting for application to be ready...");

      const appReady = await waitForAppReady(assignedPort, onLog);
      if (appReady) {
        const readyMsg = `Container and application started successfully on port ${assignedPort}`;
        console.log(readyMsg);
        onLog?.(readyMsg);
      } else {
        const warningMsg = `Container started but application may not be ready yet. It should be available shortly.`;
        console.warn(warningMsg);
        onLog?.(warningMsg);
      }
    } else {
      const errorMsg = `Container did not start within timeout. State: ${await container.inspect().then(info => info.State.Status)}`;
      console.error(errorMsg);
      onLog?.(errorMsg);
      throw new Error(errorMsg);
    }
  } catch (error) {
    const errorMsg = `Failed to start container: ${error instanceof Error ? error.message : "Unknown error"}`;
    console.error(errorMsg);
    onLog?.(errorMsg);
    throw error;
  }

  return { container, port: assignedPort };
}

export async function startContainer(
  containerId: string
): Promise<{ port: number }> {
  try {
    const container = docker.getContainer(containerId);
    const containerInfo = await container.inspect();

    if (containerInfo.State.Running) {
      const port = getPortFromContainer(containerInfo);
      return { port };
    }

    let assignedPort: number;
    const portLabel = containerInfo.Config.Labels?.assignedPort;

    if (portLabel && (await isPortAvailable(parseInt(portLabel)))) {
      assignedPort = parseInt(portLabel);
      usedPorts.add(assignedPort);
    } else {
      assignedPort = await findAvailablePort();

      if (portLabel && parseInt(portLabel) !== assignedPort) {
        throw new Error(
          `Container port ${portLabel} is no longer available. Please recreate the container.`
        );
      }
    }

    await container.start();
    console.log(`Started container: ${containerId} on port ${assignedPort}`);

    return { port: assignedPort };
  } catch (error) {
    throw new Error(
      `Failed to start container: ${error instanceof Error ? error.message : "Unknown error"
      }`
    );
  }
}

function getPortFromContainer(containerInfo: any): number {
  const portBindings = containerInfo.HostConfig?.PortBindings?.["3001/tcp"];
  if (portBindings && portBindings[0]?.HostPort) {
    const port = parseInt(portBindings[0].HostPort);
    usedPorts.add(port);
    return port;
  }

  const portLabel = containerInfo.Config.Labels?.assignedPort;
  if (portLabel) {
    const port = parseInt(portLabel);
    usedPorts.add(port);
    return port;
  }

  throw new Error("Could not determine container port");
}

export async function cleanupImage(containerId: string): Promise<void> {
  try {
    const imageName = `guru-nextjs-${containerId}`;
    const image = docker.getImage(imageName);
    await image.remove({ force: true });
    console.log(`Cleaned up failed image: ${imageName}`);
  } catch (cleanupError) { }
}

export function getContainer(containerId: string): Docker.Container {
  return docker.getContainer(containerId);
}

export { docker };

export async function listProjectContainers(): Promise<any[]> {
  const containers = await docker.listContainers({ all: true });

  const projectContainers = containers.filter(
    (container) =>
      container.Labels?.project === "guru" ||
      container.Names?.some((name) => name.includes("guru-nextjs-"))
  );

  return projectContainers.map((container) => {
    const assignedPort = container.Labels?.assignedPort
      ? parseInt(container.Labels.assignedPort)
      : container.Ports?.find((p) => p.PrivatePort === 3001)?.PublicPort ||
      null;

    return {
      id: container.Id,
      name: container.Names?.[0]?.replace("/", ""),
      status: container.State,
      image: container.Image,
      created: new Date(container.Created * 1000).toISOString(),
      assignedPort,
      url: assignedPort ? `http://${APP_HOST}:${assignedPort}` : null,
      ports:
        container.Ports?.map((port) => ({
          private: port.PrivatePort,
          public: port.PublicPort,
          type: port.Type,
        })) || [],
      labels: container.Labels,
    };
  });
}

export async function stopContainer(containerId: string): Promise<void> {
  try {
    const container = docker.getContainer(containerId);
    const containerInfo = await container.inspect();

    const port = getPortFromContainer(containerInfo);
    releasePort(port);

    await container.stop();
    console.log(`Stopped container: ${containerId}, released port: ${port}`);
  } catch (error) {
    throw new Error(
      `Failed to stop container: ${error instanceof Error ? error.message : "Unknown error"
      }`
    );
  }
}

export async function deleteContainer(containerId: string): Promise<void> {
  try {
    const container = docker.getContainer(containerId);
    const containerInfo = await container.inspect();

    const port = getPortFromContainer(containerInfo);
    releasePort(port);

    if (containerInfo.State.Running) {
      console.log(`Stopping container before deletion: ${containerId}`);
      await container.stop();
    }

    await container.remove({ force: true });
    console.log(`Deleted container: ${containerId}, freed port: ${port}`);

    const imageName = containerInfo.Config.Image;
    if (imageName && imageName.includes("guru-nextjs-")) {
      try {
        const image = docker.getImage(imageName);
        await image.remove({ force: true });
        console.log(`Deleted associated image: ${imageName}`);
      } catch (imageError) {
        console.warn(`Could not delete image ${imageName}:`, imageError);
      }
    }
  } catch (error) {
    throw new Error(
      `Failed to delete container: ${error instanceof Error ? error.message : "Unknown error"
      }`
    );
  }
}
