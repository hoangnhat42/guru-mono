package services

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"os/exec"
	"strings"
	"time"
)

// DockerRunOptions holds all parameters for creating and starting a Docker container.
type DockerRunOptions struct {
	Name       string
	Image      string
	Detach     bool
	Restart    string            // "unless-stopped", "no", etc.
	Memory     string            // e.g. "512m"
	CPUs       string            // e.g. "0.5"
	Ports      []string          // e.g. ["10001:3000"]
	Envs       map[string]string // environment variables
	Mounts     []VolumeMount
	Labels     map[string]string
	WorkDir    string
	ExtraHosts []string // e.g. ["host.docker.internal:host-gateway"]
	Network    string
	Cmd        []string
}

// VolumeMount describes a bind mount or volume mount for a Docker container.
type VolumeMount struct {
	Source string
	Target string
}

// ContainerRecord represents a Docker container returned by listing operations.
type ContainerRecord struct {
	Name        string
	ContainerID string
	Running     bool
	Labels      map[string]string
}

// dockerPsJSON mirrors the JSON output of `docker ps --format json`.
type dockerPsJSON struct {
	ID     string `json:"ID"`
	Names  string `json:"Names"`
	State  string `json:"State"`
	Labels string `json:"Labels"`
}

// DockerRun builds and executes a `docker run` command with the given options.
// Returns the container ID on success. Timeout: 60s.
func DockerRun(opts DockerRunOptions) (string, error) {
	args := []string{"run"}

	if opts.Detach {
		args = append(args, "-d")
	}

	if opts.Name != "" {
		args = append(args, "--name", opts.Name)
	}

	if opts.Restart != "" {
		args = append(args, "--restart", opts.Restart)
	}

	if opts.Memory != "" {
		args = append(args, "--memory", opts.Memory)
	}

	if opts.CPUs != "" {
		args = append(args, "--cpus", opts.CPUs)
	}

	for _, p := range opts.Ports {
		args = append(args, "-p", p)
	}

	for k, v := range opts.Envs {
		args = append(args, "-e", fmt.Sprintf("%s=%s", k, v))
	}

	for _, m := range opts.Mounts {
		args = append(args, "-v", fmt.Sprintf("%s:%s", m.Source, m.Target))
	}

	for k, v := range opts.Labels {
		args = append(args, "--label", fmt.Sprintf("%s=%s", k, v))
	}

	if opts.WorkDir != "" {
		args = append(args, "-w", opts.WorkDir)
	}

	for _, h := range opts.ExtraHosts {
		args = append(args, "--add-host", h)
	}

	if opts.Network != "" {
		args = append(args, "--network", opts.Network)
	}

	args = append(args, opts.Image)
	args = append(args, opts.Cmd...)

	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()

	log.Printf("[docker] run: docker %s", strings.Join(args, " "))

	cmd := exec.CommandContext(ctx, "docker", args...)
	output, err := cmd.CombinedOutput()
	if err != nil {
		return "", fmt.Errorf("docker run failed: %w, output: %s", err, strings.TrimSpace(string(output)))
	}

	containerID := strings.TrimSpace(string(output))
	log.Printf("[docker] container started: %s", containerID)
	return containerID, nil
}

// DockerStop stops a running container by name. Timeout: 15s.
func DockerStop(name string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	log.Printf("[docker] stopping container: %s", name)

	cmd := exec.CommandContext(ctx, "docker", "stop", name)
	output, err := cmd.CombinedOutput()
	if err != nil {
		return fmt.Errorf("docker stop failed for %s: %w, output: %s", name, err, strings.TrimSpace(string(output)))
	}
	return nil
}

// DockerStart starts a stopped container by name. Timeout: 15s.
func DockerStart(name string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	log.Printf("[docker] starting container: %s", name)

	cmd := exec.CommandContext(ctx, "docker", "start", name)
	output, err := cmd.CombinedOutput()
	if err != nil {
		return fmt.Errorf("docker start failed for %s: %w, output: %s", name, err, strings.TrimSpace(string(output)))
	}
	return nil
}

// DockerRemove removes a container by name. If force is true, uses -f flag. Timeout: 15s.
func DockerRemove(name string, force bool) error {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	args := []string{"rm"}
	if force {
		args = append(args, "-f")
	}
	args = append(args, name)

	log.Printf("[docker] removing container: %s (force=%v)", name, force)

	cmd := exec.CommandContext(ctx, "docker", args...)
	output, err := cmd.CombinedOutput()
	if err != nil {
		return fmt.Errorf("docker rm failed for %s: %w, output: %s", name, err, strings.TrimSpace(string(output)))
	}
	return nil
}

// DockerIsRunning checks whether a container is currently running. Timeout: 5s.
func DockerIsRunning(name string) (bool, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	cmd := exec.CommandContext(ctx, "docker", "inspect", "--format={{.State.Running}}", name)
	output, err := cmd.CombinedOutput()
	if err != nil {
		return false, fmt.Errorf("docker inspect failed for %s: %w, output: %s", name, err, strings.TrimSpace(string(output)))
	}

	result := strings.TrimSpace(string(output))
	return result == "true", nil
}

// DockerExists checks whether a container exists (running or stopped). Timeout: 5s.
func DockerExists(name string) (bool, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	cmd := exec.CommandContext(ctx, "docker", "inspect", name)
	output, err := cmd.CombinedOutput()
	if err != nil {
		// If the container doesn't exist, docker inspect exits with an error.
		outputStr := strings.TrimSpace(string(output))
		if strings.Contains(outputStr, "No such object") || strings.Contains(outputStr, "Error: No such") {
			return false, nil
		}
		return false, fmt.Errorf("docker inspect failed for %s: %w, output: %s", name, err, outputStr)
	}
	return true, nil
}

// DockerLogs retrieves the last N lines of logs from a container. Timeout: 10s.
func DockerLogs(name string, tail int) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	tailStr := fmt.Sprintf("%d", tail)
	cmd := exec.CommandContext(ctx, "docker", "logs", "--tail", tailStr, name)
	output, err := cmd.CombinedOutput()
	if err != nil {
		return "", fmt.Errorf("docker logs failed for %s: %w, output: %s", name, err, strings.TrimSpace(string(output)))
	}
	return string(output), nil
}

// DockerListByLabel lists all containers (running and stopped) matching the given label.
// The label should be in the format "key=value" or just "key". Timeout: 10s.
func DockerListByLabel(label string) ([]ContainerRecord, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	cmd := exec.CommandContext(ctx, "docker", "ps", "-a",
		"--filter", fmt.Sprintf("label=%s", label),
		"--format", "{{json .}}",
	)
	output, err := cmd.CombinedOutput()
	if err != nil {
		return nil, fmt.Errorf("docker ps failed: %w, output: %s", err, strings.TrimSpace(string(output)))
	}

	outputStr := strings.TrimSpace(string(output))
	if outputStr == "" {
		return nil, nil
	}

	var records []ContainerRecord
	lines := strings.Split(outputStr, "\n")
	for _, line := range lines {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}

		var entry dockerPsJSON
		if err := json.Unmarshal([]byte(line), &entry); err != nil {
			log.Printf("[docker] warning: failed to parse container JSON line: %v", err)
			continue
		}

		labels := parseDockerLabels(entry.Labels)

		records = append(records, ContainerRecord{
			Name:        entry.Names,
			ContainerID: entry.ID,
			Running:     strings.EqualFold(entry.State, "running"),
			Labels:      labels,
		})
	}

	return records, nil
}

// DockerExec runs a command inside a running container and returns the combined
// stdout/stderr output along with the exit code. Timeout: 120s.
func DockerExec(containerName string, command string, workDir string) (output string, exitCode int, err error) {
	ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
	defer cancel()

	args := []string{"exec"}
	if workDir != "" {
		args = append(args, "-w", workDir)
	}
	args = append(args, containerName, "sh", "-c", command)

	log.Printf("[docker] exec in %s: %s", containerName, command)

	cmd := exec.CommandContext(ctx, "docker", args...)
	out, execErr := cmd.CombinedOutput()
	outputStr := string(out)

	if execErr != nil {
		// Try to extract exit code from the error.
		if exitErr, ok := execErr.(*exec.ExitError); ok {
			return outputStr, exitErr.ExitCode(), nil
		}
		return outputStr, -1, fmt.Errorf("docker exec failed for %s: %w, output: %s", containerName, execErr, strings.TrimSpace(outputStr))
	}

	return outputStr, 0, nil
}

// parseDockerLabels parses the comma-separated "key=value" label string from docker ps output.
func parseDockerLabels(raw string) map[string]string {
	labels := make(map[string]string)
	if raw == "" {
		return labels
	}
	pairs := strings.Split(raw, ",")
	for _, pair := range pairs {
		pair = strings.TrimSpace(pair)
		if idx := strings.Index(pair, "="); idx > 0 {
			labels[pair[:idx]] = pair[idx+1:]
		}
	}
	return labels
}
