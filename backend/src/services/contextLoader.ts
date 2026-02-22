import fs from 'fs';
import path from 'path';
import { IS_DEBUG } from '../config';

interface LoadedContext {
  examples: string[];
  context: string[];
}

export class ContextLoader {
  private instructionsPath: string;
  private examplesPath: string;
  private contextPath: string;

  // In-memory caches — loaded once at startup
  private coreInstructionsCache: string | null = null;
  private fallbackPromptCache: string | null = null;
  private examplesCache = new Map<string, string>();
  private contextCache = new Map<string, string>();

  constructor() {
    this.instructionsPath = path.join(__dirname, '../instructions');
    this.examplesPath = path.join(this.instructionsPath, 'examples');
    this.contextPath = path.join(this.instructionsPath, 'context');

    // Pre-load all static files into memory
    this.warmCache();
  }

  /** Load all static files into memory at startup */
  private warmCache(): void {
    try {
      // Cache core instructions
      const corePath = path.join(this.instructionsPath, 'guru_core.txt');
      if (fs.existsSync(corePath)) {
        this.coreInstructionsCache = fs.readFileSync(corePath, 'utf-8');
        console.log(`[contextLoader] Cached core instructions (${this.coreInstructionsCache.length} chars)`);
      }

      // Cache fallback prompt
      const fallbackPath = path.join(__dirname, '../utils/prompt.txt');
      if (fs.existsSync(fallbackPath)) {
        this.fallbackPromptCache = fs.readFileSync(fallbackPath, 'utf-8');
      }

      // Cache all example files
      if (fs.existsSync(this.examplesPath)) {
        const files = fs.readdirSync(this.examplesPath).filter(f => f.endsWith('.md'));
        for (const file of files) {
          const content = fs.readFileSync(path.join(this.examplesPath, file), 'utf-8');
          this.examplesCache.set(file, content);
        }
        console.log(`[contextLoader] Cached ${this.examplesCache.size} example files`);
      }

      // Cache all context files
      if (fs.existsSync(this.contextPath)) {
        const files = fs.readdirSync(this.contextPath).filter(f => f.endsWith('.md'));
        for (const file of files) {
          const content = fs.readFileSync(path.join(this.contextPath, file), 'utf-8');
          this.contextCache.set(file, content);
        }
        console.log(`[contextLoader] Cached ${this.contextCache.size} context files`);
      }
    } catch (error) {
      console.error('[contextLoader] Failed to warm cache:', error);
    }
  }

  /**
   * Analyze user message to determine which examples and context to load
   */
  analyzeUserRequest(userMessage: string): LoadedContext {
    const message = userMessage.toLowerCase();
    const loadedContext: LoadedContext = {
      examples: [],
      context: []
    };

    if (IS_DEBUG) console.log('Analyzing user request for context loading:', userMessage.substring(0, 100));

    // Example loading triggers
    const exampleTriggers: Record<string, string[]> = {
      'refactoring_examples.md': [
        'refactor', 'reorganize', 'restructure', 'extract', 'split', 'break down',
        'move function', 'separate', 'modularize', 'clean up code'
      ],
      'dependency_management_examples.md': [
        'install', 'package', 'dependency', 'library', 'npm', 'yarn', 'add package',
        'update package', 'version', 'import', 'module'
      ],
      'file_operations_examples.md': [
        'create file', 'delete file', 'rename file', 'move file', 'file structure',
        'directory', 'folder', 'organize files', 'file extension'
      ],
      'component_creation_examples.md': [
        'component', 'create component', 'new component', 'ui component',
        'react component', 'button', 'form', 'modal', 'card', 'layout'
      ],
      'error_handling_examples.md': [
        'error', 'bug', 'fix', 'debug', 'exception', 'try catch', 'validation',
        'error boundary', 'handle error', 'error message'
      ],
      'state_management_examples.md': [
        'state', 'useState', 'context', 'redux', 'zustand', 'react query',
        'data flow', 'global state', 'local state', 'state update'
      ],
      'ui_implementation_examples.md': [
        'style', 'css', 'tailwind', 'design', 'responsive', 'layout',
        'animation', 'theme', 'color', 'spacing', 'typography'
      ],
      'nextjs_examples.md': [
        'next.js', 'nextjs', 'app router', 'routing', 'api route', 'server component',
        'client component', 'ssr', 'ssg', 'isr', 'metadata', 'dynamic route'
      ]
    };

    // Context loading triggers
    const contextTriggers: Record<string, string[]> = {
      'shadcn_documentation.md': [
        'shadcn', 'ui component', 'button', 'card', 'dialog', 'form',
        'input', 'select', 'accordion', 'alert', 'badge', 'sidebar'
      ],
      'common_errors.md': [
        'error', 'bug', 'issue', 'problem', 'fix', 'debug', 'troubleshoot',
        'not working', 'broken', 'failed', 'exception'
      ],
      'package_information.md': [
        'package', 'dependency', 'library', 'install', 'version',
        'npm', 'yarn', 'import', 'module', 'available packages'
      ],
      'project_structure.md': [
        'structure', 'organization', 'directory', 'folder', 'file structure',
        'organize', 'architecture', 'file permissions', 'allowed files'
      ]
    };

    // Load relevant examples
    for (const [filename, triggers] of Object.entries(exampleTriggers)) {
      if (triggers.some(trigger => message.includes(trigger))) {
        loadedContext.examples.push(filename);
        if (IS_DEBUG) console.log(`Loading example file: ${filename}`);
      }
    }

    // Load relevant context
    for (const [filename, triggers] of Object.entries(contextTriggers)) {
      if (triggers.some(trigger => message.includes(trigger))) {
        loadedContext.context.push(filename);
        if (IS_DEBUG) console.log(`Loading context file: ${filename}`);
      }
    }

    // Always load common errors if any error-related keywords are found
    if (message.includes('error') || message.includes('bug') || message.includes('issue')) {
      if (!loadedContext.context.includes('common_errors.md')) {
        loadedContext.context.push('common_errors.md');
      }
    }

    // Load shadcn documentation if UI components are mentioned
    if (message.includes('component') || message.includes('ui') || message.includes('button')) {
      if (!loadedContext.context.includes('shadcn_documentation.md')) {
        loadedContext.context.push('shadcn_documentation.md');
      }
    }

    return loadedContext;
  }

  /**
   * Load content from example files
   */
  loadExamples(filenames: string[]): string {
    let content = '';

    for (const filename of filenames) {
      const cached = this.examplesCache.get(filename);
      if (cached) {
        content += `\n\n## ${filename.replace('.md', '').replace(/_/g, ' ').toUpperCase()}\n\n${cached}`;
      } else {
        console.warn(`Example file not found in cache: ${filename}`);
      }
    }

    return content;
  }

  /**
   * Load content from context files
   */
  loadContext(filenames: string[]): string {
    let content = '';

    for (const filename of filenames) {
      const cached = this.contextCache.get(filename);
      if (cached) {
        content += `\n\n## ${filename.replace('.md', '').replace(/_/g, ' ').toUpperCase()}\n\n${cached}`;
      } else {
        console.warn(`Context file not found in cache: ${filename}`);
      }
    }

    return content;
  }

  /**
   * Load core instructions
   */
  loadCoreInstructions(): string {
    return this.coreInstructionsCache ?? '';
  }

  /**
   * Assemble prompt with specific examples (for agent-requested loading)
   */
  assemblePromptWithExamples(exampleFiles: string[] = [], contextFiles: string[] = []): string {
    if (IS_DEBUG) console.log('Assembling prompt with requested examples');

    // Load core instructions
    let prompt = this.loadCoreInstructions();

    // Load and append requested examples
    if (exampleFiles.length > 0) {
      const examplesContent = this.loadExamples(exampleFiles);
      if (examplesContent) {
        prompt += '\n\n---\n\n# REQUESTED EXAMPLES\n' + examplesContent;
      }
    }

    // Load and append requested context
    if (contextFiles.length > 0) {
      const contextContent = this.loadContext(contextFiles);
      if (contextContent) {
        prompt += '\n\n---\n\n# REQUESTED CONTEXT\n' + contextContent;
      }
    }

    if (IS_DEBUG) console.log(`Assembled prompt with ${exampleFiles.length} example files and ${contextFiles.length} context files`);
    if (IS_DEBUG) console.log(`Total prompt length: ${prompt.length} characters`);

    return prompt;
  }

  /**
   * Legacy method - now just returns core instructions
   */
  assemblePrompt(userMessage: string): string {
    if (IS_DEBUG) console.log('Loading core instructions only - agent will decide if examples are needed');
    return this.loadCoreInstructions();
  }

  /**
   * Get fallback prompt (original static prompt) if dynamic loading fails
   */
  getFallbackPrompt(): string {
    return this.fallbackPromptCache ?? this.loadCoreInstructions();
  }

  /**
   * Get available example files
   */
  getAvailableExamples(): string[] {
    return [...this.examplesCache.keys()];
  }

  /**
   * Get available context files
   */
  getAvailableContext(): string[] {
    return [...this.contextCache.keys()];
  }
}

// Export singleton instance
export const contextLoader = new ContextLoader();
