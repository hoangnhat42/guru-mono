package services

import (
	"fmt"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// IgnoredDirs contains directory names that should be excluded from file listings and tree walks.
var IgnoredDirs = []string{"node_modules", ".next", ".git", "dist", "build", ".cache", ".turbo", "coverage", "tmp", "vendor", ".air"}

// MaxFileReadSize is the maximum file size (in bytes) that ReadFile will process.
const MaxFileReadSize = 200 * 1024 // 200KB

// FileItem represents a file or directory in a project tree.
type FileItem struct {
	Name     string      `json:"name"`
	Path     string      `json:"path"`
	Type     string      `json:"type"` // "file" or "directory"
	Children []*FileItem `json:"children,omitempty"`
}

// ResolveProjectPath returns the absolute filesystem path for a given container's project.
func ResolveProjectPath(containerID string) string {
	return filepath.Join("/tmp/process-apps", containerID)
}

// resolveFilePath safely resolves a file path within the project base directory.
// It prevents path traversal attacks and handles both relative and absolute paths.
func resolveFilePath(basePath, filePath string) string {
	// If the filePath is absolute and already starts with basePath, strip the prefix
	// to avoid doubled paths like /tmp/process-apps/id/tmp/process-apps/id/...
	if filepath.IsAbs(filePath) && strings.HasPrefix(filePath, basePath) {
		filePath = strings.TrimPrefix(filePath, basePath)
		filePath = strings.TrimPrefix(filePath, "/")
	}

	// Join with base and clean the result
	resolved := filepath.Join(basePath, filePath)
	resolved = filepath.Clean(resolved)

	// Prevent path traversal: ensure the resolved path is still under basePath
	if !strings.HasPrefix(resolved, filepath.Clean(basePath)) {
		log.Printf("[file] path traversal attempt blocked: %s", filePath)
		return basePath
	}

	return resolved
}

// isIgnoredDir checks whether a directory name is in the ignored list.
func isIgnoredDir(name string) bool {
	for _, d := range IgnoredDirs {
		if name == d {
			return true
		}
	}
	return false
}

// ListFiles lists directory entries for the given container and subdirectory.
// It excludes directories in IgnoredDirs and returns metadata about each entry.
func ListFiles(containerID, dir string) ([]map[string]interface{}, error) {
	basePath := ResolveProjectPath(containerID)
	targetDir := basePath
	if dir != "" {
		targetDir = resolveFilePath(basePath, dir)
	}

	entries, err := os.ReadDir(targetDir)
	if err != nil {
		return nil, fmt.Errorf("failed to read directory %s: %w", targetDir, err)
	}

	var result []map[string]interface{}
	for _, entry := range entries {
		if entry.IsDir() && isIgnoredDir(entry.Name()) {
			continue
		}

		info, err := entry.Info()
		if err != nil {
			log.Printf("[file] warning: failed to stat %s: %v", entry.Name(), err)
			continue
		}

		entryType := "file"
		if entry.IsDir() {
			entryType = "directory"
		}

		item := map[string]interface{}{
			"name":     entry.Name(),
			"type":     entryType,
			"size":     info.Size(),
			"modified": info.ModTime().Format(time.RFC3339),
		}
		result = append(result, item)
	}

	return result, nil
}

// GetFileTree recursively builds a tree structure of the project's files and directories.
// Directories listed in IgnoredDirs are skipped entirely.
func GetFileTree(containerID string) ([]*FileItem, error) {
	basePath := ResolveProjectPath(containerID)

	info, err := os.Stat(basePath)
	if err != nil {
		return nil, fmt.Errorf("project path does not exist: %s: %w", basePath, err)
	}
	if !info.IsDir() {
		return nil, fmt.Errorf("project path is not a directory: %s", basePath)
	}

	return buildFileTree(basePath, basePath)
}

// buildFileTree recursively walks a directory and constructs a FileItem tree.
func buildFileTree(basePath, currentPath string) ([]*FileItem, error) {
	entries, err := os.ReadDir(currentPath)
	if err != nil {
		return nil, fmt.Errorf("failed to read directory %s: %w", currentPath, err)
	}

	var items []*FileItem
	for _, entry := range entries {
		if entry.IsDir() && isIgnoredDir(entry.Name()) {
			continue
		}

		fullPath := filepath.Join(currentPath, entry.Name())
		relPath, _ := filepath.Rel(basePath, fullPath)

		item := &FileItem{
			Name: entry.Name(),
			Path: relPath,
		}

		if entry.IsDir() {
			item.Type = "directory"
			children, err := buildFileTree(basePath, fullPath)
			if err != nil {
				log.Printf("[file] warning: failed to read subtree %s: %v", fullPath, err)
				continue
			}
			item.Children = children
		} else {
			item.Type = "file"
		}

		items = append(items, item)
	}

	return items, nil
}

// FileContentItem represents a file or directory with optional content for the AI context.
type FileContentItem struct {
	Name     string             `json:"name"`
	Path     string             `json:"path"`
	Type     string             `json:"type"` // "file" or "directory"
	Content  string             `json:"content,omitempty"`
	Children []*FileContentItem `json:"children,omitempty"`
}

// contentIgnoredDirs lists directory names to skip in the content tree.
// Includes everything in IgnoredDirs plus additional dirs irrelevant to AI context.
var contentIgnoredDirs = []string{
	"node_modules", ".next", ".git", "dist", "build", ".cache", ".turbo",
	"coverage", "tmp", "vendor", ".air",
	"assets", "public",
}

// contentIgnoredPaths lists relative directory paths to skip (for nested dirs like components/ui).
var contentIgnoredPaths = []string{
	"src/components/ui",
	"components/ui",
}

// contentIgnoredFiles lists filenames to skip in the content tree.
var contentIgnoredFiles = map[string]bool{
	"bun.lock": true, "bun.lockb": true, "package-lock.json": true,
	"yarn.lock": true, "pnpm-lock.yaml": true, "go.sum": true,
	"next-env.d.ts": true, "vite-env.d.ts": true,
	"postcss.config.mjs": true, "postcss.config.js": true,
	"components.json": true, ".gitignore": true, ".env": true,
	".air.toml": true,
}

// contentIgnoredExts lists file extensions to skip (binary/media files).
var contentIgnoredExts = map[string]bool{
	".ico": true, ".png": true, ".jpg": true, ".jpeg": true, ".gif": true,
	".svg": true, ".webp": true, ".woff": true, ".woff2": true, ".ttf": true,
	".eot": true, ".mp3": true, ".mp4": true, ".zip": true, ".tar": true,
	".gz": true, ".pdf": true, ".lock": true, ".lockb": true,
}

// maxContentFileSize is the max file size to include content for (15KB).
const maxContentFileSize = 15 * 1024

func isContentIgnoredDir(name string) bool {
	for _, d := range contentIgnoredDirs {
		if name == d {
			return true
		}
	}
	return false
}

// GetFileContentTree recursively builds a tree with file contents included.
// This provides full codebase context for the AI, similar to December's approach.
func GetFileContentTree(containerID string) ([]*FileContentItem, error) {
	basePath := ResolveProjectPath(containerID)

	info, err := os.Stat(basePath)
	if err != nil {
		return nil, fmt.Errorf("project path does not exist: %s: %w", basePath, err)
	}
	if !info.IsDir() {
		return nil, fmt.Errorf("project path is not a directory: %s", basePath)
	}

	return buildFileContentTree(basePath, basePath)
}

func buildFileContentTree(basePath, currentPath string) ([]*FileContentItem, error) {
	entries, err := os.ReadDir(currentPath)
	if err != nil {
		return nil, fmt.Errorf("failed to read directory %s: %w", currentPath, err)
	}

	var items []*FileContentItem
	for _, entry := range entries {
		name := entry.Name()

		if entry.IsDir() && isContentIgnoredDir(name) {
			continue
		}

		fullPath := filepath.Join(currentPath, name)
		relPath, _ := filepath.Rel(basePath, fullPath)

		// Skip ignored nested paths (e.g. src/components/ui)
		if entry.IsDir() {
			skip := false
			for _, p := range contentIgnoredPaths {
				if relPath == p {
					skip = true
					break
				}
			}
			if skip {
				continue
			}
		}

		if !entry.IsDir() {
			// Skip ignored files
			if contentIgnoredFiles[name] {
				continue
			}
			ext := strings.ToLower(filepath.Ext(name))
			if contentIgnoredExts[ext] {
				continue
			}
		}

		item := &FileContentItem{
			Name: name,
			Path: relPath,
		}

		if entry.IsDir() {
			item.Type = "directory"
			children, err := buildFileContentTree(basePath, fullPath)
			if err != nil {
				log.Printf("[file] warning: failed to read subtree %s: %v", fullPath, err)
				continue
			}
			item.Children = children
		} else {
			item.Type = "file"
			// Read content if file is small enough
			info, err := entry.Info()
			if err == nil && info.Size() <= maxContentFileSize {
				data, err := os.ReadFile(fullPath)
				if err == nil {
					content := string(data)
					content = strings.TrimPrefix(content, "\xEF\xBB\xBF")
					item.Content = content
				}
			}
		}

		items = append(items, item)
	}

	return items, nil
}

// ReadFile reads the contents of a file in the project directory.
// It strips a UTF-8 BOM if present and refuses to read files exceeding MaxFileReadSize.
func ReadFile(containerID, filePath string) (string, error) {
	basePath := ResolveProjectPath(containerID)
	resolved := resolveFilePath(basePath, filePath)

	info, err := os.Stat(resolved)
	if err != nil {
		return "", fmt.Errorf("file not found: %s: %w", resolved, err)
	}

	if info.IsDir() {
		return "", fmt.Errorf("path is a directory, not a file: %s", resolved)
	}

	if info.Size() > MaxFileReadSize {
		return "", fmt.Errorf("file too large (%d bytes, max %d): %s", info.Size(), MaxFileReadSize, resolved)
	}

	data, err := os.ReadFile(resolved)
	if err != nil {
		return "", fmt.Errorf("failed to read file %s: %w", resolved, err)
	}

	content := string(data)

	// Strip UTF-8 BOM if present
	content = strings.TrimPrefix(content, "\xEF\xBB\xBF")

	return content, nil
}

// WriteFile writes content to a file in the project directory, creating parent
// directories as needed.
func WriteFile(containerID, filePath, content string) error {
	basePath := ResolveProjectPath(containerID)
	resolved := resolveFilePath(basePath, filePath)

	dir := filepath.Dir(resolved)
	if err := os.MkdirAll(dir, fs.ModePerm); err != nil {
		return fmt.Errorf("failed to create directories for %s: %w", resolved, err)
	}

	if err := os.WriteFile(resolved, []byte(content), 0644); err != nil {
		return fmt.Errorf("failed to write file %s: %w", resolved, err)
	}

	log.Printf("[file] wrote %d bytes to %s", len(content), resolved)
	return nil
}

// RenameFile renames (moves) a file or directory within the project.
func RenameFile(containerID, oldPath, newPath string) error {
	basePath := ResolveProjectPath(containerID)
	resolvedOld := resolveFilePath(basePath, oldPath)
	resolvedNew := resolveFilePath(basePath, newPath)

	// Ensure the new path's parent directory exists
	newDir := filepath.Dir(resolvedNew)
	if err := os.MkdirAll(newDir, fs.ModePerm); err != nil {
		return fmt.Errorf("failed to create directories for rename target %s: %w", resolvedNew, err)
	}

	if err := os.Rename(resolvedOld, resolvedNew); err != nil {
		return fmt.Errorf("failed to rename %s to %s: %w", resolvedOld, resolvedNew, err)
	}

	log.Printf("[file] renamed %s -> %s", resolvedOld, resolvedNew)
	return nil
}

// RemoveFile removes a file or directory (and all children) from the project.
func RemoveFile(containerID, filePath string) error {
	basePath := ResolveProjectPath(containerID)
	resolved := resolveFilePath(basePath, filePath)

	// Safety: don't allow removing the project root itself
	if filepath.Clean(resolved) == filepath.Clean(basePath) {
		return fmt.Errorf("cannot remove project root directory")
	}

	if err := os.RemoveAll(resolved); err != nil {
		return fmt.Errorf("failed to remove %s: %w", resolved, err)
	}

	log.Printf("[file] removed %s", resolved)
	return nil
}
