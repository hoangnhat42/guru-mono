package repositories

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"guru-backend/internal/models"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// projectColumns lists the columns returned by project queries, in scan order.
const projectColumns = `id, user_id, container_id, name, description, category,
	status, disk_path, created_at, updated_at, deleted_at`

// scanProject scans a single project row into a models.Project.
func scanProject(row pgx.Row) (*models.Project, error) {
	var p models.Project
	err := row.Scan(
		&p.ID, &p.UserID, &p.ContainerID, &p.Name, &p.Description,
		&p.Category, &p.Status, &p.DiskPath, &p.CreatedAt, &p.UpdatedAt, &p.DeletedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}
	return &p, nil
}

// CreateProject inserts a new project row and returns the full record.
func CreateProject(ctx context.Context, pool *pgxpool.Pool, id, userID, containerID, name, category, description, diskPath string) (*models.Project, error) {
	query := fmt.Sprintf(`
		INSERT INTO projects (id, user_id, container_id, name, category, description, disk_path)
		VALUES ($1, $2, $3, $4, $5, $6, $7)
		RETURNING %s`, projectColumns)

	p, err := scanProject(pool.QueryRow(ctx, query, id, userID, containerID, name, category, description, diskPath))
	if err != nil {
		return nil, fmt.Errorf("create project: %w", err)
	}
	return p, nil
}

// CreateProjectWithSession inserts a project and its initial chat session inside
// a single database transaction.
func CreateProjectWithSession(ctx context.Context, pool *pgxpool.Pool, projectID, userID, containerID, name, category, description, diskPath string) (*models.Project, error) {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return nil, fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback(ctx)

	projectQuery := fmt.Sprintf(`
		INSERT INTO projects (id, user_id, container_id, name, category, description, disk_path)
		VALUES ($1, $2, $3, $4, $5, $6, $7)
		RETURNING %s`, projectColumns)

	var p models.Project
	err = tx.QueryRow(ctx, projectQuery, projectID, userID, containerID, name, category, description, diskPath).Scan(
		&p.ID, &p.UserID, &p.ContainerID, &p.Name, &p.Description,
		&p.Category, &p.Status, &p.DiskPath, &p.CreatedAt, &p.UpdatedAt, &p.DeletedAt,
	)
	if err != nil {
		return nil, fmt.Errorf("insert project: %w", err)
	}

	sessionQuery := `
		INSERT INTO chat_sessions (project_id, container_id, title)
		VALUES ($1, $2, $3)`
	_, err = tx.Exec(ctx, sessionQuery, projectID, containerID, name)
	if err != nil {
		return nil, fmt.Errorf("insert chat session: %w", err)
	}

	// Create default build phases (ba → design_frontend → backend → testing).
	// The first phase (ba) starts as in_progress, the rest are locked.
	phaseQuery := `
		INSERT INTO project_phases (project_id, phase_key, phase_label, phase_order, status)
		VALUES
			($1, 'ba',              'Business Analysis',  1, 'in_progress'),
			($1, 'design_frontend', 'Design Frontend',    2, 'locked'),
			($1, 'backend',         'Backend',            3, 'locked'),
			($1, 'testing',         'Testing',            4, 'locked')`
	_, err = tx.Exec(ctx, phaseQuery, projectID)
	if err != nil {
		return nil, fmt.Errorf("insert default phases: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("commit tx: %w", err)
	}
	return &p, nil
}

// GetProject looks up a non-deleted project by its container ID and owning user.
func GetProject(ctx context.Context, pool *pgxpool.Pool, containerID, userID string) (*models.Project, error) {
	query := fmt.Sprintf(`
		SELECT %s FROM projects
		WHERE container_id = $1 AND user_id = $2 AND deleted_at IS NULL`, projectColumns)

	p, err := scanProject(pool.QueryRow(ctx, query, containerID, userID))
	if err != nil {
		return nil, fmt.Errorf("find project by container id: %w", err)
	}
	return p, nil
}

// FindAllProjects returns all active, non-deleted projects for a user, ordered
// by most recently updated first.
func FindAllProjects(ctx context.Context, pool *pgxpool.Pool, userID string) ([]models.Project, error) {
	query := fmt.Sprintf(`
		SELECT %s FROM projects
		WHERE user_id = $1 AND status = 'active' AND deleted_at IS NULL
		ORDER BY updated_at DESC`, projectColumns)

	rows, err := pool.Query(ctx, query, userID)
	if err != nil {
		return nil, fmt.Errorf("find all projects: %w", err)
	}
	defer rows.Close()

	var projects []models.Project
	for rows.Next() {
		var p models.Project
		if err := rows.Scan(
			&p.ID, &p.UserID, &p.ContainerID, &p.Name, &p.Description,
			&p.Category, &p.Status, &p.DiskPath, &p.CreatedAt, &p.UpdatedAt, &p.DeletedAt,
		); err != nil {
			return nil, fmt.Errorf("scan project row: %w", err)
		}
		projects = append(projects, p)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate project rows: %w", err)
	}
	return projects, nil
}

// UpdateProject dynamically updates the given fields on a project identified by
// container ID and user. Allowed keys: name, description, category. Returns the
// updated project.
func UpdateProject(ctx context.Context, pool *pgxpool.Pool, containerID, userID string, updates map[string]interface{}) (*models.Project, error) {
	allowed := map[string]string{
		"name":        "name",
		"description": "description",
		"category":    "category",
	}

	setClauses := []string{"updated_at = NOW()"}
	args := []interface{}{}
	argIdx := 1

	for key, val := range updates {
		col, ok := allowed[key]
		if !ok {
			continue
		}
		setClauses = append(setClauses, fmt.Sprintf("%s = $%d", col, argIdx))
		args = append(args, val)
		argIdx++
	}

	args = append(args, containerID, userID)
	query := fmt.Sprintf(`
		UPDATE projects SET %s
		WHERE container_id = $%d AND user_id = $%d AND deleted_at IS NULL
		RETURNING %s`,
		strings.Join(setClauses, ", "), argIdx, argIdx+1, projectColumns)

	p, err := scanProject(pool.QueryRow(ctx, query, args...))
	if err != nil {
		return nil, fmt.Errorf("update project: %w", err)
	}
	return p, nil
}

// SoftDeleteProject marks a project as deleted without removing the row.
func SoftDeleteProject(ctx context.Context, pool *pgxpool.Pool, containerID, userID string) error {
	query := `
		UPDATE projects
		SET status = 'deleted', deleted_at = NOW(), updated_at = NOW()
		WHERE container_id = $1 AND user_id = $2 AND deleted_at IS NULL`

	tag, err := pool.Exec(ctx, query, containerID, userID)
	if err != nil {
		return fmt.Errorf("soft delete project: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return fmt.Errorf("soft delete project: no rows affected")
	}
	return nil
}
