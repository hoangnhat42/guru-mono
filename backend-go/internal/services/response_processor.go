package services

import (
	"fmt"
	"log"
	"regexp"
	"strings"
	"time"
)

// GuruCommand represents a single parsed command from guru tags in the LLM response.
type GuruCommand struct {
	Type     string // "write", "rename", "delete", "add-dependency", "db-push", "exec"
	FilePath string
	Content  string
	OldPath  string
	NewPath  string
	Package  string
	Scope    string // "frontend" or "backend"
	Command  string // for "exec" type: the shell command to run
}

// ExecResult holds the output of a guru-exec command execution.
type ExecResult struct {
	Command  string
	Scope    string
	Output   string
	ExitCode int
	Success  bool
}

// PhasePlanEntry represents a single phase from a guru-plan tag.
type PhasePlanEntry struct {
	Key         string
	Label       string
	AutoAdvance bool
}

// PhaseTransition represents a phase-complete or phase-start event.
type PhaseTransition struct {
	Type    string // "complete" or "start"
	Key     string
	Summary string
}

// ProcessedResponse holds the result of parsing guru tags from an LLM response.
type ProcessedResponse struct {
	CleanedContent   string
	Commands         []GuruCommand
	HasCommands      bool
	PhasePlan        []PhasePlanEntry
	PhaseTransitions []PhaseTransition
	HasPhasePlan     bool
}

// Precompiled regex patterns for guru tags.
var (
	guruWriteRe     = regexp.MustCompile(`(?s)<guru-write\s+file_path="([^"]+)">(.*?)</guru-write>`)
	guruRenameRe    = regexp.MustCompile(`<guru-rename\s+from="([^"]+)"\s+to="([^"]+)"\s*/?>`)
	guruDeleteRe    = regexp.MustCompile(`<guru-delete\s+file_path="([^"]+)"\s*/?>`)
	guruAddDepRe    = regexp.MustCompile(`<guru-add-dependency\s+package="([^"]+)"(?:\s+scope="([^"]*)")?\s*/?>`)
	guruDbPushRe    = regexp.MustCompile(`<guru-db-push\s*/?>`)
	guruExecRe          = regexp.MustCompile(`<guru-exec\s+command="([^"]+)"(?:\s+scope="([^"]*)")?\s*/?>`)
	guruPlanRe          = regexp.MustCompile(`(?s)<guru-plan>(.*?)</guru-plan>`)
	guruPhaseEntryRe    = regexp.MustCompile(`<phase\s+key="([^"]+)"\s+label="([^"]+)"\s+auto_advance="([^"]+)"\s*/>`)
	guruPhaseCompleteRe = regexp.MustCompile(`<guru-phase-complete\s+key="([^"]+)"(?:\s+summary="([^"]*)")?\s*/>`)
	guruPhaseStartRe    = regexp.MustCompile(`<guru-phase-start\s+key="([^"]+)"\s*/>`)
	guruThinkingRe      = regexp.MustCompile(`(?s)<guru-thinking>.*?</guru-thinking>`)
	guruCodeRe          = regexp.MustCompile(`(?s)<guru-code>(.*?)</guru-code>`)
	guruAllTagsRe       = regexp.MustCompile(`(?s)<guru-(?:write|rename|delete|add-dependency|db-push|exec|thinking|plan|phase-complete|phase-start)[^>]*(?:>.*?</guru-(?:write|rename|delete|add-dependency|thinking|plan)>|/>)`)
)

// ParseGuruTags extracts all guru commands from the LLM response and returns
// both the cleaned content (tags stripped) and the list of commands.
func ParseGuruTags(response string) ProcessedResponse {
	var commands []GuruCommand

	// Parse write commands.
	for _, match := range guruWriteRe.FindAllStringSubmatch(response, -1) {
		filePath := normalizeFilePath(match[1])
		commands = append(commands, GuruCommand{
			Type:     "write",
			FilePath: filePath,
			Content:  match[2],
		})
	}

	// Parse rename commands.
	for _, match := range guruRenameRe.FindAllStringSubmatch(response, -1) {
		commands = append(commands, GuruCommand{
			Type:    "rename",
			OldPath: normalizeFilePath(match[1]),
			NewPath: normalizeFilePath(match[2]),
		})
	}

	// Parse delete commands.
	for _, match := range guruDeleteRe.FindAllStringSubmatch(response, -1) {
		commands = append(commands, GuruCommand{
			Type:     "delete",
			FilePath: normalizeFilePath(match[1]),
		})
	}

	// Parse add-dependency commands.
	for _, match := range guruAddDepRe.FindAllStringSubmatch(response, -1) {
		scope := "frontend"
		if match[2] != "" {
			scope = match[2]
		}
		commands = append(commands, GuruCommand{
			Type:    "add-dependency",
			Package: match[1],
			Scope:   scope,
		})
	}

	// Parse db-push commands.
	for range guruDbPushRe.FindAllString(response, -1) {
		commands = append(commands, GuruCommand{
			Type: "db-push",
		})
	}

	// Parse exec commands.
	for _, match := range guruExecRe.FindAllStringSubmatch(response, -1) {
		scope := "backend"
		if match[2] != "" {
			scope = match[2]
		}
		commands = append(commands, GuruCommand{
			Type:    "exec",
			Command: match[1],
			Scope:   scope,
		})
	}

	// Parse guru-plan
	var phasePlan []PhasePlanEntry
	if planMatch := guruPlanRe.FindStringSubmatch(response); len(planMatch) > 1 {
		for _, entry := range guruPhaseEntryRe.FindAllStringSubmatch(planMatch[1], -1) {
			phasePlan = append(phasePlan, PhasePlanEntry{
				Key:         entry[1],
				Label:       entry[2],
				AutoAdvance: entry[3] == "true",
			})
		}
	}

	// Parse phase transitions
	var phaseTransitions []PhaseTransition
	for _, match := range guruPhaseCompleteRe.FindAllStringSubmatch(response, -1) {
		summary := ""
		if len(match) > 2 {
			summary = match[2]
		}
		phaseTransitions = append(phaseTransitions, PhaseTransition{
			Type:    "complete",
			Key:     match[1],
			Summary: summary,
		})
	}
	for _, match := range guruPhaseStartRe.FindAllStringSubmatch(response, -1) {
		phaseTransitions = append(phaseTransitions, PhaseTransition{
			Type: "start",
			Key:  match[1],
		})
	}

	cleaned := cleanGuruTags(response)

	return ProcessedResponse{
		CleanedContent:   cleaned,
		Commands:         commands,
		HasCommands:      len(commands) > 0,
		PhasePlan:        phasePlan,
		PhaseTransitions: phaseTransitions,
		HasPhasePlan:     len(phasePlan) > 0,
	}
}

// cleanGuruTags strips all guru-* tags from the response, preserving the
// content inside guru-code blocks and removing guru-thinking blocks entirely.
func cleanGuruTags(response string) string {
	// Remove thinking blocks entirely.
	result := guruThinkingRe.ReplaceAllString(response, "")

	// Preserve content inside guru-code tags.
	result = guruCodeRe.ReplaceAllString(result, "$1")

	// Remove all remaining guru tags.
	result = guruAllTagsRe.ReplaceAllString(result, "")

	// Remove standalone db-push and exec tags.
	result = guruDbPushRe.ReplaceAllString(result, "")
	result = guruExecRe.ReplaceAllString(result, "")

	// Remove phase-related tags.
	result = guruPlanRe.ReplaceAllString(result, "")
	result = guruPhaseCompleteRe.ReplaceAllString(result, "")
	result = guruPhaseStartRe.ReplaceAllString(result, "")

	// Clean up excessive whitespace left behind.
	multiNewline := regexp.MustCompile(`\n{3,}`)
	result = multiNewline.ReplaceAllString(result, "\n\n")
	result = strings.TrimSpace(result)

	return result
}

// normalizeFilePath auto-prefixes "src/" for frontend paths that are not
// already prefixed, while leaving backend/ paths untouched.
func normalizeFilePath(path string) string {
	path = strings.TrimSpace(path)
	// Remove leading slash.
	path = strings.TrimPrefix(path, "/")

	// Backend paths stay as-is.
	if strings.HasPrefix(path, "backend/") || strings.HasPrefix(path, "backend\\") {
		return path
	}

	// Already has src/ prefix.
	if strings.HasPrefix(path, "src/") || strings.HasPrefix(path, "src\\") {
		return path
	}

	// Top-level config files should not get src/ prefix.
	topLevelFiles := []string{
		"package.json", "tsconfig.json", "vite.config", "tailwind.config",
		"postcss.config", "eslint", ".env", "index.html",
		".gitignore", "README",
	}
	for _, prefix := range topLevelFiles {
		if strings.HasPrefix(path, prefix) {
			return path
		}
	}

	// Public directory stays as-is.
	if strings.HasPrefix(path, "public/") || strings.HasPrefix(path, "public\\") {
		return path
	}

	// Prefix with src/ for other paths.
	return "src/" + path
}

// ExecuteGuruCommands executes a list of parsed guru commands against the
// container's file system. Returns overall success, any errors encountered,
// and whether a db-push was triggered.
func ExecuteGuruCommands(containerID string, commands []GuruCommand) (success bool, errors []string, dbPushTriggered bool, execResults []ExecResult) {
	if len(commands) == 0 {
		return true, nil, false, nil
	}

	var errs []string
	backendFilesWritten := false

	for _, cmd := range commands {
		switch cmd.Type {
		case "write":
			if err := WriteFile(containerID, cmd.FilePath, cmd.Content); err != nil {
				errs = append(errs, fmt.Sprintf("write %s: %v", cmd.FilePath, err))
			} else {
				log.Printf("[response-processor] wrote file: %s", cmd.FilePath)
				if strings.HasPrefix(cmd.FilePath, "backend/") {
					backendFilesWritten = true
				}
			}

		case "rename":
			if err := RenameFile(containerID, cmd.OldPath, cmd.NewPath); err != nil {
				errs = append(errs, fmt.Sprintf("rename %s -> %s: %v", cmd.OldPath, cmd.NewPath, err))
			} else {
				log.Printf("[response-processor] renamed: %s -> %s", cmd.OldPath, cmd.NewPath)
			}

		case "delete":
			if err := RemoveFile(containerID, cmd.FilePath); err != nil {
				errs = append(errs, fmt.Sprintf("delete %s: %v", cmd.FilePath, err))
			} else {
				log.Printf("[response-processor] deleted: %s", cmd.FilePath)
			}

		case "add-dependency":
			output, err := AddDependency(containerID, cmd.Package, false, cmd.Scope)
			if err != nil {
				errs = append(errs, fmt.Sprintf("add-dependency %s: %v", cmd.Package, err))
			} else {
				log.Printf("[response-processor] added dependency %s (scope=%s): %s", cmd.Package, cmd.Scope, output)
			}

		case "exec":
			shortID := containerID
			if len(shortID) > 8 {
				shortID = shortID[:8]
			}
			containerName := fmt.Sprintf("guru-be-%s", shortID)
			workDir := "/workspaces/backend"
			if cmd.Scope == "frontend" {
				containerName = fmt.Sprintf("guru-fe-%s", shortID)
				workDir = "/workspaces"
			}

			// Ensure the target container is running before exec
			pm := PM()
			if cmd.Scope == "backend" {
				if _, err := pm.EnsureBackendRunning(containerID); err != nil {
					log.Printf("[response-processor] exec: backend not available for %s: %v", containerID, err)
				}
			} else {
				if _, err := pm.EnsureProcessRunning(containerID); err != nil {
					log.Printf("[response-processor] exec: frontend not available for %s: %v", containerID, err)
				}
			}

			output, exitCode, execErr := DockerExec(containerName, cmd.Command, workDir)
			result := ExecResult{
				Command:  cmd.Command,
				Scope:    cmd.Scope,
				Output:   output,
				ExitCode: exitCode,
				Success:  execErr == nil && exitCode == 0,
			}
			execResults = append(execResults, result)
			if execErr != nil {
				errs = append(errs, fmt.Sprintf("exec '%s' in %s: %v", cmd.Command, cmd.Scope, execErr))
				log.Printf("[response-processor] exec failed in %s: %v", containerName, execErr)
			} else if exitCode != 0 {
				log.Printf("[response-processor] exec '%s' in %s exited with code %d:\n%s", cmd.Command, containerName, exitCode, output)
			} else {
				log.Printf("[response-processor] exec '%s' in %s succeeded:\n%s", cmd.Command, containerName, output)
			}

		case "db-push":
			dbPushTriggered = true
			// For Go backends, schema is created by ensureSchema() on server start.
			// A backend restart triggers the schema creation automatically.
			log.Printf("[response-processor] db-push requested for %s — Go backend uses ensureSchema() on start, marking backend for restart", containerID)
			backendFilesWritten = true // This will trigger backend restart below

		default:
			errs = append(errs, fmt.Sprintf("unknown command type: %s", cmd.Type))
		}
	}

	// If backend files were written, auto-start/restart the Go backend container.
	if backendFilesWritten {
		go func() {
			log.Printf("[response-processor] backend files written for %s, triggering backend start/restart", containerID)
			pm := PM()

			// If backend is already running, stop it first so Air picks up new files on restart.
			info := pm.GetBackendProcessInfo(containerID)
			if status, _ := info["status"].(string); status == "running" || status == "starting" {
				log.Printf("[response-processor] stopping existing backend for %s before restart", containerID)
				_ = pm.StopBackendProcess(containerID)
				// Brief pause to let Docker clean up.
				time.Sleep(2 * time.Second)
			}

			port, err := pm.StartBackendProcess(containerID)
			if err != nil {
				log.Printf("[response-processor] backend auto-start failed for %s: %v", containerID, err)
			} else {
				log.Printf("[response-processor] backend auto-started for %s on port %d", containerID, port)
			}
		}()
	}

	return len(errs) == 0, errs, dbPushTriggered, execResults
}
