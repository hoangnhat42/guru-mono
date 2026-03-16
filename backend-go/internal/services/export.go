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

// ExportProjectCode creates a ZIP archive of the project directory, excluding
// node_modules, .next, and .DS_Store files. Returns the ZIP bytes.
func ExportProjectCode(containerID string) ([]byte, error) {
	basePath := ResolveProjectPath(containerID)

	if _, err := os.Stat(basePath); err != nil {
		return nil, fmt.Errorf("project directory does not exist: %s: %w", basePath, err)
	}

	timestamp := time.Now().UnixMilli()
	zipPath := fmt.Sprintf("/tmp/export-%s-%d.zip", containerID, timestamp)

	// Clean up any previous export file
	os.Remove(zipPath)

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	log.Printf("[export] creating zip for project: %s", containerID)

	cmd := exec.CommandContext(ctx, "zip", "-r", zipPath, ".",
		"-x", "node_modules/*",
		"-x", ".next/*",
		"-x", "*.DS_Store",
	)
	cmd.Dir = basePath
	output, err := cmd.CombinedOutput()
	if err != nil {
		return nil, fmt.Errorf("zip command failed: %w, output: %s", err, strings.TrimSpace(string(output)))
	}

	// Read the zip file
	data, err := os.ReadFile(zipPath)
	if err != nil {
		return nil, fmt.Errorf("failed to read zip file %s: %w", zipPath, err)
	}

	// Clean up the temporary zip file
	if err := os.Remove(zipPath); err != nil {
		log.Printf("[export] warning: failed to remove temp zip file %s: %v", zipPath, err)
	}

	log.Printf("[export] exported %d bytes for project %s", len(data), containerID)
	return data, nil
}
