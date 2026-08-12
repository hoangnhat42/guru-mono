package services

import (
	"context"
	"fmt"
	"log"
	"os"
	"os/exec"
	"strings"
	"time"
)

// AddDependency installs a frontend package dependency in the project using bun.
// scope determines the working directory: "frontend" (default) runs in the project root.
// Backend (Go) dependencies are managed via go.mod inside the sandbox container.
// If isDev is true, the --dev flag is added.
// Timeout: 60s.
func AddDependency(containerID, packageName string, isDev bool, scope string) (string, error) {
	basePath := ResolveProjectPath(containerID)

	// Only frontend scope is supported — Go backend deps are managed by go mod tidy in the container.
	workDir := basePath

	// Verify the working directory exists
	if _, err := os.Stat(workDir); err != nil {
		return "", fmt.Errorf("working directory does not exist: %s: %w", workDir, err)
	}

	args := []string{"add"}
	if isDev {
		args = append(args, "--dev")
	}
	args = append(args, packageName)

	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()

	log.Printf("[package] adding dependency: bun %s (dir=%s)", strings.Join(args, " "), workDir)

	cmd := exec.CommandContext(ctx, "bun", args...)
	cmd.Dir = workDir
	output, err := cmd.CombinedOutput()
	if err != nil {
		return string(output), fmt.Errorf("bun add failed: %w, output: %s", err, strings.TrimSpace(string(output)))
	}

	log.Printf("[package] dependency added: %s", packageName)
	return strings.TrimSpace(string(output)), nil
}
