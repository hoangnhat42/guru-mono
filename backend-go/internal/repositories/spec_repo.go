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
func UpsertSpec(ctx context.Context, pool *pgxpool.Pool, projectID string, spec json.RawMessage) (*models.ProjectSpec, error) {
	row := pool.QueryRow(ctx,
		`INSERT INTO project_specs (project_id, spec, version, created_at, updated_at)
		 VALUES ($1, $2, 1, NOW(), NOW())
		 ON CONFLICT (project_id)
		 DO UPDATE SET spec = $2, version = project_specs.version + 1, updated_at = NOW()
		 RETURNING id, project_id, spec, version, created_at, updated_at`,
		projectID, spec)

	var s models.ProjectSpec
	err := row.Scan(&s.ID, &s.ProjectID, &s.Spec, &s.Version, &s.CreatedAt, &s.UpdatedAt)
	if err != nil {
		return nil, err
	}
	return &s, nil
}
