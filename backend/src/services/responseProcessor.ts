import * as fileService from './file';
import * as packageService from './package';
import * as processService from './process';

export interface GuruCommand {
  type: 'write' | 'rename' | 'delete' | 'add-dependency' | 'db-push';
  filePath?: string;
  content?: string;
  oldPath?: string;
  newPath?: string;
  package?: string;
  scope?: 'frontend' | 'backend';
}

// Directories that live inside src/ for frontend (auto-prefix if missing src/)
const SRC_DIRS = [
  'components/', 'hooks/', 'utils/', 'types/', 'lib/',
  'styles/', 'context/', 'services/', 'helpers/', 'pages/',
  'features/', 'store/', 'providers/', 'assets/',
];

function normalizeFilePath(filePath: string): string {
  let normalized = filePath.replace(/^\/+/, '').replace(/^\.\//, '');

  // Backend paths — leave completely untouched
  if (normalized.startsWith('backend/')) {
    return normalized;
  }

  // Already has src/ prefix — fine
  if (normalized.startsWith('src/')) {
    return normalized;
  }

  // Root-level Vite project files — never add src/ prefix
  const rootFiles = [
    'index.html', 'vite.config.ts', 'vite.config.js',
    'tailwind.config.ts', 'tailwind.config.js',
    'tsconfig.json', 'tsconfig.app.json', 'tsconfig.node.json',
    'components.json', 'postcss.config.js', '.gitignore', 'README.md',
  ];
  if (rootFiles.includes(normalized)) {
    return normalized;
  }

  // src/ subdirectory patterns — auto-prefix with src/
  for (const dir of SRC_DIRS) {
    if (normalized.startsWith(dir)) {
      const corrected = 'src/' + normalized;
      console.log(`[normalizeFilePath] Corrected path: "${filePath}" -> "${corrected}"`);
      return corrected;
    }
  }

  // App.tsx / main.tsx at root → belongs in src/
  if (normalized === 'App.tsx' || normalized === 'main.tsx') {
    const corrected = 'src/' + normalized;
    console.log(`[normalizeFilePath] Corrected bare file: "${filePath}" -> "${corrected}"`);
    return corrected;
  }

  return normalized;
}

export interface ProcessedResponse {
  cleanedContent: string;
  commands: GuruCommand[];
  hasCommands: boolean;
}

/**
 * Parse Guru-specific tags from LLM response
 */
export function parseGuruTags(response: string): ProcessedResponse {
  const commands: GuruCommand[] = [];
  let cleanedContent = response;

  // Parse <guru-write> tags
  const writeRegex = /<guru-write\s+file_path="([^"]+)">([\s\S]*?)<\/guru-write>/g;
  let writeMatch;
  while ((writeMatch = writeRegex.exec(response)) !== null) {
    const rawPath = writeMatch[1] ?? '';
    const filePath = normalizeFilePath(rawPath);
    const content = writeMatch[2]?.trim() || '';
    commands.push({ type: 'write', filePath, content });
    console.log(`Parsed guru-write: ${rawPath}${rawPath !== filePath ? ` -> ${filePath}` : ''}`);
  }

  // Parse <guru-rename> tags
  const renameRegex = /<guru-rename\s+from="([^"]+)"\s+to="([^"]+)"\s*\/>/g;
  let renameMatch;
  while ((renameMatch = renameRegex.exec(response)) !== null) {
    const rawOld = renameMatch[1] ?? '';
    const rawNew = renameMatch[2] ?? '';
    commands.push({
      type: 'rename',
      oldPath: normalizeFilePath(rawOld),
      newPath: normalizeFilePath(rawNew),
    });
    console.log(`Parsed guru-rename: ${rawOld} -> ${rawNew}`);
  }

  // Parse <guru-delete> tags
  const deleteRegex = /<guru-delete\s+file_path="([^"]+)"\s*\/>/g;
  let deleteMatch;
  while ((deleteMatch = deleteRegex.exec(response)) !== null) {
    const rawPath = deleteMatch[1] ?? '';
    commands.push({ type: 'delete', filePath: normalizeFilePath(rawPath) });
    console.log(`Parsed guru-delete: ${rawPath}`);
  }

  // Parse <guru-add-dependency> tags — support optional scope="backend"
  const depRegex =
    /<guru-add-dependency\s+package="([^"]+)"(?:\s+scope="(frontend|backend)")?\s*\/>|<guru-add-dependency\s*(?:package="([^"]+)")?\s*(?:scope="(frontend|backend)")?\s*>(.*?)<\/guru-add-dependency>/gs;
  let depMatch;
  while ((depMatch = depRegex.exec(response)) !== null) {
    const pkg =
      depMatch[1] || depMatch[3] || depMatch[5]?.trim();
    const scope = (depMatch[2] || depMatch[4] || 'frontend') as 'frontend' | 'backend';
    if (pkg) {
      commands.push({ type: 'add-dependency', package: pkg, scope });
      console.log(`Parsed guru-add-dependency: ${pkg} (scope=${scope})`);
    }
  }

  // Parse <guru-db-push /> — trigger drizzle-kit push for the backend
  if (/<guru-db-push\s*\/>/.test(response)) {
    commands.push({ type: 'db-push' });
    console.log('Parsed guru-db-push');
  }

  // Clean all Guru tags from response
  cleanedContent = cleanedContent
    .replace(/<guru-write\s+file_path="[^"]+">[\s\S]*?<\/guru-write>/g, '')
    .replace(/<guru-rename\s+from="[^"]+"\s+to="[^"]+"\s*\/>/g, '')
    .replace(/<guru-delete\s+file_path="[^"]+"\s*\/>/g, '')
    .replace(/<guru-add-dependency\s+package="[^"]+"(?:\s+scope="[^"]+")?\s*\/>/g, '')
    .replace(/<guru-add-dependency\s*(?:package="[^"]+")?\s*(?:scope="[^"]+")?\s*>.*?<\/guru-add-dependency>/gs, '')
    .replace(/<guru-db-push\s*\/>/g, '')
    .replace(/<guru-code>([\s\S]*?)<\/guru-code>/g, '$1')
    .replace(/<guru-thinking>([\s\S]*?)<\/guru-thinking>/g, '')
    .replace(/<guru-error>([\s\S]*?)<\/guru-error>/g, '$1')
    .replace(/<guru-success>([\s\S]*?)<\/guru-success>/g, '$1')
    .trim();

  return {
    cleanedContent,
    commands,
    hasCommands: commands.length > 0,
  };
}

/**
 * Execute Guru commands against the project filesystem
 */
export async function executeGuruCommands(
  containerId: string,
  commands: GuruCommand[]
): Promise<{ success: boolean; errors: string[]; dbPushTriggered: boolean }> {
  const errors: string[] = [];
  let dbPushTriggered = false;

  // Check if any write targets backend/src/db/schema.ts → auto db:push
  const writesSchema = commands.some(
    (c) => c.type === 'write' && c.filePath?.includes('backend/src/db/schema')
  );

  for (const command of commands) {
    try {
      switch (command.type) {
        case 'write':
          if (command.filePath && command.content !== undefined) {
            await fileService.writeFile(containerId, command.filePath, command.content);
            console.log(`[executeGuruCommands] Wrote: ${command.filePath}`);
          } else {
            errors.push(`Invalid write command: missing filePath or content`);
          }
          break;

        case 'rename':
          if (command.oldPath && command.newPath) {
            await fileService.renameFile(containerId, command.oldPath, command.newPath);
            console.log(`[executeGuruCommands] Renamed: ${command.oldPath} -> ${command.newPath}`);
          } else {
            errors.push(`Invalid rename command: missing oldPath or newPath`);
          }
          break;

        case 'delete':
          if (command.filePath) {
            await fileService.removeFile(containerId, command.filePath);
            console.log(`[executeGuruCommands] Deleted: ${command.filePath}`);
          } else {
            errors.push(`Invalid delete command: missing filePath`);
          }
          break;

        case 'add-dependency':
          if (command.package) {
            try {
              const output = await packageService.addDependency(
                containerId,
                command.package,
                false,
                command.scope ?? 'frontend'
              );
              console.log(`[executeGuruCommands] Added dep: ${command.package} (scope=${command.scope ?? 'frontend'})`, output);
            } catch (depError) {
              const msg = depError instanceof Error ? depError.message : 'Unknown error';
              errors.push(`Failed to add dependency ${command.package}: ${msg}`);
              console.error(`Error adding dependency ${command.package}:`, depError);
            }
          } else {
            errors.push(`Invalid add-dependency: missing package`);
          }
          break;

        case 'db-push':
          // db:push runs in background — it depends on backend being started first,
          // which happens asynchronously after all commands are processed.
          dbPushTriggered = true;
          console.log(`[executeGuruCommands] db:push scheduled (will run after backend start)`);
          break;

        default:
          errors.push(`Unknown command type: ${(command as GuruCommand).type}`);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      errors.push(`Error executing ${command.type}: ${msg}`);
      console.error(`[executeGuruCommands] Error:`, error);
    }
  }

  // Auto-detect backend file writes → start backend process if not running.
  // Run in background (fire-and-forget) to avoid blocking the SSE stream —
  // backend start + frontend restart + db:push can take 30-60s.
  const writesBackendFiles = commands.some(
    (c) => c.type === 'write' && c.filePath?.startsWith('backend/')
  );

  if (writesBackendFiles) {
    const backendInfo = processService.getBackendProcessInfo(containerId);
    if (backendInfo.status !== 'running') {
      console.log('[executeGuruCommands] Backend files written — auto-starting backend (background)...');
      // Fire-and-forget: don't await
      (async () => {
        try {
          await processService.startBackendProcess(containerId);
          console.log('[executeGuruCommands] Backend started successfully (background)');
          const { invalidateContextCache } = await import('./llm');
          invalidateContextCache(containerId);
        } catch (backendErr) {
          const msg = backendErr instanceof Error ? backendErr.message : 'Unknown error';
          console.error('[executeGuruCommands] Auto-start backend failed (background):', msg);
        }

        // Run db:push after backend is started (if schema was written or explicitly requested)
        if (writesSchema || dbPushTriggered) {
          console.log('[executeGuruCommands] Running db:push (background)...');
          try {
            const output = await packageService.runDbPush(containerId);
            console.log('[executeGuruCommands] db:push output:', output);
          } catch (dbErr) {
            const msg = dbErr instanceof Error ? dbErr.message : 'Unknown error';
            console.warn(`[executeGuruCommands] db:push failed (non-fatal): ${msg}`);
          }
        }
      })();
    }
  } else if (writesSchema && !dbPushTriggered) {
    // No backend files but schema was written — db:push in background
    console.log('[executeGuruCommands] schema.ts written — auto-triggering db:push (background)...');
    packageService.runDbPush(containerId)
      .then((output) => console.log('[executeGuruCommands] Auto db:push output:', output))
      .catch((dbErr) => {
        const msg = dbErr instanceof Error ? dbErr.message : 'Unknown error';
        console.warn(`[executeGuruCommands] Auto db:push failed (non-fatal): ${msg}`);
      });
  }

  return { success: errors.length === 0, errors, dbPushTriggered };
}

/**
 * Process LLM response and execute Guru commands
 */
export async function processGuruResponse(
  containerId: string,
  response: string
): Promise<{
  cleanedResponse: string;
  commandsExecuted: number;
  errors: string[];
}> {
  console.log('Processing Guru response for commands...');

  const parsed = parseGuruTags(response);

  if (!parsed.hasCommands) {
    console.log('No Guru commands found in response');
    return { cleanedResponse: response, commandsExecuted: 0, errors: [] };
  }

  console.log(`Found ${parsed.commands.length} Guru commands`);

  const execution = await executeGuruCommands(containerId, parsed.commands);

  return {
    cleanedResponse: parsed.cleanedContent,
    commandsExecuted: parsed.commands.length,
    errors: execution.errors,
  };
}
