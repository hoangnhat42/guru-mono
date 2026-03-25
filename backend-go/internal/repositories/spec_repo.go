package repositories

import (
	"context"
	"encoding/json"
	"errors"

	"guru-backend/internal/models"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// GetSpecByContainerID returns the spec for a project identified by container_id and user_id.
func GetSpecByContainerID(ctx context.Context, pool *pgxpool.Pool, containerID, userID string) (*models.ProjectSpec, error) {
	row := pool.QueryRow(ctx,
		`SELECT ps.id, ps.project_id, ps.spec, ps.version, ps.created_at, ps.updated_at
		 FROM project_specs ps
		 JOIN projects p ON p.id = ps.project_id
		 WHERE p.container_id = $1 AND p.user_id = $2 AND p.status != 'deleted'`,
		containerID, userID)

	var s models.ProjectSpec
	err := row.Scan(&s.ID, &s.ProjectID, &s.Spec, &s.Version, &s.CreatedAt, &s.UpdatedAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}
	return &s, nil
}

// UpsertSpec creates or updates the spec for a project, incrementing the version.
// Before updating, it saves the current spec to spec_history for rollback support.
func UpsertSpec(ctx context.Context, pool *pgxpool.Pool, projectID string, spec json.RawMessage) (*models.ProjectSpec, error) {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	// Save current spec to history (if one exists)
	_, err = tx.Exec(ctx,
		`INSERT INTO spec_history (project_id, spec, version, created_at)
		 SELECT project_id, spec, version, NOW()
		 FROM project_specs
		 WHERE project_id = $1`,
		projectID)
	if err != nil {
		return nil, err
	}

	// Upsert the new spec
	var s models.ProjectSpec
	row := tx.QueryRow(ctx,
		`INSERT INTO project_specs (project_id, spec, version, created_at, updated_at)
		 VALUES ($1, $2, 1, NOW(), NOW())
		 ON CONFLICT (project_id)
		 DO UPDATE SET spec = $2, version = project_specs.version + 1, updated_at = NOW()
		 RETURNING id, project_id, spec, version, created_at, updated_at`,
		projectID, spec)

	if err = row.Scan(&s.ID, &s.ProjectID, &s.Spec, &s.Version, &s.CreatedAt, &s.UpdatedAt); err != nil {
		return nil, err
	}

	if err = tx.Commit(ctx); err != nil {
		return nil, err
	}
	return &s, nil
}

// GetSpecHistory returns the last N spec snapshots for a project (newest first).
func GetSpecHistory(ctx context.Context, pool *pgxpool.Pool, projectID string, limit int) ([]models.SpecHistoryEntry, error) {
	rows, err := pool.Query(ctx,
		`SELECT id, project_id, spec, version, created_at
		 FROM spec_history
		 WHERE project_id = $1
		 ORDER BY version DESC
		 LIMIT $2`,
		projectID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var entries []models.SpecHistoryEntry
	for rows.Next() {
		var e models.SpecHistoryEntry
		if err := rows.Scan(&e.ID, &e.ProjectID, &e.Spec, &e.Version, &e.CreatedAt); err != nil {
			return nil, err
		}
		entries = append(entries, e)
	}
	if entries == nil {
		entries = []models.SpecHistoryEntry{}
	}
	return entries, rows.Err()
}

// RollbackSpec copies the spec at the given version from spec_history back into
// project_specs, treating it as a new update (version increments again).
func RollbackSpec(ctx context.Context, pool *pgxpool.Pool, projectID string, version int) (*models.ProjectSpec, error) {
	// Fetch the historical spec
	var historicSpec json.RawMessage
	err := pool.QueryRow(ctx,
		`SELECT spec FROM spec_history WHERE project_id = $1 AND version = $2`,
		projectID, version).Scan(&historicSpec)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}

	// Re-use UpsertSpec so history is preserved and version increments
	return UpsertSpec(ctx, pool, projectID, historicSpec)
}
