package services

import (
	"log"
	"os"
	"path/filepath"
	"strings"
)

// ContextLoader loads instruction files from disk at startup and serves them
// from an in-memory cache. It also provides keyword-based analysis to select
// relevant examples and context for a user request.
type ContextLoader struct {
	instructionsPath string
	examplesPath     string
	contextPath      string
	coreInstructions string
	examplesCache    map[string]string // filename → content
	contextCache     map[string]string // filename → content
}

// exampleTriggers maps example filenames to the keywords that should trigger them.
var exampleTriggers = map[string][]string{
	"refactoring_examples.md":          {"refactor", "reorganize", "restructure", "clean up", "cleanup", "optimize", "improve code", "split", "extract"},
	"component_creation_examples.md":   {"component", "create component", "new component", "build component", "react component", "ui element"},
	"state_management_examples.md":     {"state", "useState", "useReducer", "zustand", "redux", "store", "context", "state management"},
	"error_handling_examples.md":       {"error", "error handling", "try catch", "exception", "error boundary", "validation"},
	"file_operations_examples.md":      {"file", "read file", "write file", "create file", "delete file", "rename file", "move file"},
	"ui_implementation_examples.md":    {"ui", "design", "layout", "style", "css", "tailwind", "responsive", "animation", "theme"},
	"dependency_management_examples.md": {"dependency", "package", "install", "npm", "bun add", "library", "module"},
	"database_examples.md":             {"database", "db", "schema", "migration", "sql", "query", "table", "model", "ensureSchema"},
	"react_vite_examples.md":           {"react", "vite", "jsx", "tsx", "hook", "useEffect", "useMemo", "react router"},
	"nextjs_examples.md":               {"next", "nextjs", "next.js", "app router", "server component", "page", "api route"},
	"backend_api_examples.md":          {"api", "endpoint", "route", "backend", "server", "rest", "http", "request", "response", "gin", "golang", "go "},
	"golang_api_examples.md":           {"golang", "go ", "gin", "go api", "go backend", "go server", "go route"},
	"fullstack_saas_examples.md":       {"app", "ứng dụng", "quản lý", "management", "saas", "crud", "full-stack", "fullstack", "hệ thống", "system", "sàn", "platform", "dashboard", "quản lí", "order", "ecommerce", "e-commerce", "inventory", "kho"},
}

// contextTriggers maps context filenames to the keywords that should trigger them.
var contextTriggers = map[string][]string{
	"shadcn_documentation.md":       {"shadcn", "ui component", "component library", "button", "dialog", "form", "input", "select", "dropdown"},
	"project_structure.md":          {"structure", "project", "folder", "directory", "architecture", "organize", "layout"},
	"common_errors.md":              {"error", "bug", "fix", "issue", "problem", "debug", "troubleshoot", "not working"},
	"package_information.md":        {"package", "dependency", "library", "module", "install", "version"},
	"vite_react_documentation.md":   {"vite", "react", "hmr", "hot reload", "build", "dev server"},
	"backend_api_documentation.md":  {"api", "backend", "endpoint", "route", "server", "gin", "golang", "go "},
	"golang_api_documentation.md":   {"golang", "go ", "gin", "go api", "go backend"},
	"fullstack_saas_documentation.md": {"app", "ứng dụng", "quản lý", "management", "saas", "crud", "full-stack", "fullstack", "hệ thống", "system", "sàn", "platform", "quản lí", "order", "ecommerce", "e-commerce", "inventory", "kho"},
}

// NewContextLoader creates a ContextLoader, locating the instructions directory
// by trying several candidate paths. All instruction files are read into memory
// at construction time.
func NewContextLoader() *ContextLoader {
	cl := &ContextLoader{
		examplesCache: make(map[string]string),
		contextCache:  make(map[string]string),
	}

	// Try several candidate paths for the instructions directory.
	candidates := []string{"instructions", "../instructions", "backend-go/instructions"}
	for _, c := range candidates {
		abs, err := filepath.Abs(c)
		if err != nil {
			continue
		}
		if info, err := os.Stat(abs); err == nil && info.IsDir() {
			cl.instructionsPath = abs
			cl.examplesPath = filepath.Join(abs, "examples")
			cl.contextPath = filepath.Join(abs, "context")
			break
		}
	}

	if cl.instructionsPath == "" {
		log.Println("[context-loader] WARNING: instructions directory not found")
		return cl
	}

	log.Printf("[context-loader] using instructions path: %s", cl.instructionsPath)

	// Load core instructions.
	coreFile := filepath.Join(cl.instructionsPath, "guru_core.txt")
	if data, err := os.ReadFile(coreFile); err == nil {
		cl.coreInstructions = string(data)
		log.Printf("[context-loader] loaded core instructions (%d bytes)", len(cl.coreInstructions))
	} else {
		log.Printf("[context-loader] WARNING: could not load core instructions: %v", err)
	}

	// Cache all example files.
	cl.cacheDirectory(cl.examplesPath, cl.examplesCache)
	log.Printf("[context-loader] cached %d example files", len(cl.examplesCache))

	// Cache all context files.
	cl.cacheDirectory(cl.contextPath, cl.contextCache)
	log.Printf("[context-loader] cached %d context files", len(cl.contextCache))

	return cl
}

// cacheDirectory reads every file in dir and stores its content in dest keyed by filename.
func (cl *ContextLoader) cacheDirectory(dir string, dest map[string]string) {
	if dir == "" {
		return
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		log.Printf("[context-loader] warning: could not read directory %s: %v", dir, err)
		return
	}
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		data, err := os.ReadFile(filepath.Join(dir, entry.Name()))
		if err != nil {
			log.Printf("[context-loader] warning: could not read file %s: %v", entry.Name(), err)
			continue
		}
		dest[entry.Name()] = string(data)
	}
}

// AnalyzeUserRequest inspects the message for keywords and returns the filenames
// of relevant examples and context files.
func (cl *ContextLoader) AnalyzeUserRequest(message string) (examples []string, context []string) {
	lower := strings.ToLower(message)

	for filename, keywords := range exampleTriggers {
		if _, ok := cl.examplesCache[filename]; !ok {
			continue
		}
		for _, kw := range keywords {
			if strings.Contains(lower, kw) {
				examples = append(examples, filename)
				break
			}
		}
	}

	for filename, keywords := range contextTriggers {
		if _, ok := cl.contextCache[filename]; !ok {
			continue
		}
		for _, kw := range keywords {
			if strings.Contains(lower, kw) {
				context = append(context, filename)
				break
			}
		}
	}

	return examples, context
}

// LoadCoreInstructions returns the cached core instruction text.
func (cl *ContextLoader) LoadCoreInstructions() string {
	return cl.coreInstructions
}

// LoadExamples concatenates the contents of the named example files, separated
// by headers.
func (cl *ContextLoader) LoadExamples(filenames []string) string {
	if len(filenames) == 0 {
		return ""
	}
	var b strings.Builder
	b.WriteString("\n--- RELEVANT EXAMPLES ---\n")
	for _, name := range filenames {
		content, ok := cl.examplesCache[name]
		if !ok {
			continue
		}
		b.WriteString("\n## ")
		b.WriteString(name)
		b.WriteString("\n")
		b.WriteString(content)
		b.WriteString("\n")
	}
	return b.String()
}

// LoadContext concatenates the contents of the named context files, separated
// by headers.
func (cl *ContextLoader) LoadContext(filenames []string) string {
	if len(filenames) == 0 {
		return ""
	}
	var b strings.Builder
	b.WriteString("\n--- RELEVANT CONTEXT ---\n")
	for _, name := range filenames {
		content, ok := cl.contextCache[name]
		if !ok {
			continue
		}
		b.WriteString("\n## ")
		b.WriteString(name)
		b.WriteString("\n")
		b.WriteString(content)
		b.WriteString("\n")
	}
	return b.String()
}

// AssemblePromptWithExamples builds a combined prompt string from the core
// instructions plus any matched examples and context.
func (cl *ContextLoader) AssemblePromptWithExamples(examples, context []string) string {
	var b strings.Builder
	b.WriteString(cl.coreInstructions)
	if len(examples) > 0 {
		b.WriteString(cl.LoadExamples(examples))
	}
	if len(context) > 0 {
		b.WriteString(cl.LoadContext(context))
	}
	return b.String()
}

// GetAvailableExamples returns the filenames of all cached example files.
func (cl *ContextLoader) GetAvailableExamples() []string {
	names := make([]string, 0, len(cl.examplesCache))
	for name := range cl.examplesCache {
		names = append(names, name)
	}
	return names
}

// GetAvailableContext returns the filenames of all cached context files.
func (cl *ContextLoader) GetAvailableContext() []string {
	names := make([]string, 0, len(cl.contextCache))
	for name := range cl.contextCache {
		names = append(names, name)
	}
	return names
}
