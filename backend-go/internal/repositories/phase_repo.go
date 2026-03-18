package repositories

import (
	"context"
	"fmt"
	"time"

	"guru-backend/internal/models"

	"github.com/jackc/pgx/v5/pgxpool"
)

// PhaseInput is used when creating phases from a guru-plan tag.
type PhaseInput struct {
	PhaseKey    string
	PhaseLabel  string
	PhaseOrder  int
	AutoAdvance bool
}

// CreatePhases bulk-inserts phases for a project.
// The first phase is set to "in_progress", rest are "locked".
func CreatePhases(ctx context.Context, pool *pgxpool.Pool, projectID string, phases []PhaseInput) error {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback(ctx)

	// Delete existing phases for this project first (in case of re-plan)
	_, err = tx.Exec(ctx, "DELETE FROM project_phases WHERE project_id = $1", projectID)
	if err != nil {
		return fmt.Errorf("delete old phases: %w", err)
	}

	for _, p := range phases {
		status := "locked"
		if p.PhaseOrder == 1 {
			status = "in_progress"
		}
		_, err := tx.Exec(ctx,
			`INSERT INTO project_phases (project_id, phase_key, phase_label, phase_order, status, auto_advance)
			 VALUES ($1, $2, $3, $4, $5, $6)`,
			projectID, p.PhaseKey, p.PhaseLabel, p.PhaseOrder, status, p.AutoAdvance)
		if err != nil {
			return fmt.Errorf("insert phase %s: %w", p.PhaseKey, err)
		}
	}

	return tx.Commit(ctx)
}

// GetPhasesByProject returns all phases for a project, ordered by phase_order.
func GetPhasesByProject(ctx context.Context, pool *pgxpool.Pool, projectID string) ([]models.ProjectPhase, error) {
	rows, err := pool.Query(ctx,
		`SELECT id, project_id, phase_key, phase_label, phase_order, status, auto_advance, summary, created_at, completed_at
		 FROM project_phases WHERE project_id = $1 ORDER BY phase_order`, projectID)
	if err != nil {
		return nil, fmt.Errorf("query phases: %w", err)
	}
	defer rows.Close()

	var phases []models.ProjectPhase
	for rows.Next() {
		var p models.ProjectPhase
		if err := rows.Scan(&p.ID, &p.ProjectID, &p.PhaseKey, &p.PhaseLabel, &p.PhaseOrder,
			&p.Status, &p.AutoAdvance, &p.Summary, &p.CreatedAt, &p.CompletedAt); err != nil {
			return nil, fmt.Errorf("scan phase: %w", err)
		}
		phases = append(phases, p)
	}
	return phases, nil
}

// GetCurrentPhase returns the current in_progress phase.
func GetCurrentPhase(ctx context.Context, pool *pgxpool.Pool, projectID string) (*models.ProjectPhase, error) {
	var p models.ProjectPhase
	err := pool.QueryRow(ctx,
		`SELECT id, project_id, phase_key, phase_label, phase_order, status, auto_advance, summary, created_at, completed_at
		 FROM project_phases WHERE project_id = $1 AND status = 'in_progress' ORDER BY phase_order LIMIT 1`,
		projectID).Scan(&p.ID, &p.ProjectID, &p.PhaseKey, &p.PhaseLabel, &p.PhaseOrder,
		&p.Status, &p.AutoAdvance, &p.Summary, &p.CreatedAt, &p.CompletedAt)
	if err != nil {
		return nil, nil // No current phase
	}
	return &p, nil
}

// CompletePhase marks a phase as completed and unlocks the next one.
func CompletePhase(ctx context.Context, pool *pgxpool.Pool, projectID, phaseKey, summary string) error {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback(ctx)

	now := time.Now().UTC()

	// Mark phase as completed
	result, err := tx.Exec(ctx,
		`UPDATE project_phases SET status = 'completed', summary = $1, completed_at = $2
		 WHERE project_id = $3 AND phase_key = $4 AND status = 'in_progress'`,
		summary, now, projectID, phaseKey)
	if err != nil {
		return fmt.Errorf("complete phase: %w", err)
	}
	if result.RowsAffected() == 0 {
		return fmt.Errorf("phase %s not found or not in_progress", phaseKey)
	}

	// Get the completed phase's order
	var completedOrder int
	err = tx.QueryRow(ctx,
		"SELECT phase_order FROM project_phases WHERE project_id = $1 AND phase_key = $2",
		projectID, phaseKey).Scan(&completedOrder)
	if err != nil {
		return fmt.Errorf("get completed order: %w", err)
	}

	// Unlock next phase
	_, _ = tx.Exec(ctx,
		`UPDATE project_phases SET status = 'in_progress'
		 WHERE project_id = $1 AND phase_order = $2 AND status = 'locked'`,
		projectID, completedOrder+1)

	return tx.Commit(ctx)
}

// HasPhases checks if a project has any phases defined.
func HasPhases(ctx context.Context, pool *pgxpool.Pool, projectID string) (bool, error) {
	var count int
	err := pool.QueryRow(ctx,
		"SELECT COUNT(*) FROM project_phases WHERE project_id = $1", projectID).Scan(&count)
	if err != nil {
		return false, err
	}
	return count > 0, nil
}

// GetProjectIDByContainerID gets the project ID from a container ID.
func GetProjectIDByContainerID(ctx context.Context, pool *pgxpool.Pool, containerID string) (string, error) {
	var projectID string
	err := pool.QueryRow(ctx,
		"SELECT id FROM projects WHERE container_id = $1 AND status != 'deleted'",
		containerID).Scan(&projectID)
	if err != nil {
		return "", fmt.Errorf("get project by container: %w", err)
	}
	return projectID, nil
}
