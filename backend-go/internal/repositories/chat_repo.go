package repositories

import (
	"context"
	"errors"
	"fmt"

	"guru-backend/internal/models"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// chatSessionColumns lists the columns returned by chat session queries.
const chatSessionColumns = `id, project_id, container_id, title, is_active, created_at, updated_at`

// scanChatSession scans a single chat session row.
func scanChatSession(row pgx.Row) (*models.ChatSession, error) {
	var s models.ChatSession
	err := row.Scan(
		&s.ID, &s.ProjectID, &s.ContainerID, &s.Title,
		&s.IsActive, &s.CreatedAt, &s.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}
	return &s, nil
}

// CreateSession inserts a new chat session.
func CreateSession(ctx context.Context, pool *pgxpool.Pool, projectID, containerID, title string) (*models.ChatSession, error) {
	query := fmt.Sprintf(`
		INSERT INTO chat_sessions (project_id, container_id, title)
		VALUES ($1, $2, $3)
		RETURNING %s`, chatSessionColumns)

	s, err := scanChatSession(pool.QueryRow(ctx, query, projectID, containerID, title))
	if err != nil {
		return nil, fmt.Errorf("create session: %w", err)
	}
	return s, nil
}

// FindActiveByContainerID returns the most recently updated active chat session
// for the given container. Returns nil when none exists.
func FindActiveByContainerID(ctx context.Context, pool *pgxpool.Pool, containerID string) (*models.ChatSession, error) {
	query := fmt.Sprintf(`
		SELECT %s FROM chat_sessions
		WHERE container_id = $1 AND is_active = true
		ORDER BY updated_at DESC
		LIMIT 1`, chatSessionColumns)

	s, err := scanChatSession(pool.QueryRow(ctx, query, containerID))
	if err != nil {
		return nil, fmt.Errorf("find active session by container id: %w", err)
	}
	return s, nil
}

// GetOrCreateByContainerID returns an active chat session for the container,
// creating one if none exists. It looks up the project associated with the
// container to create the session.
func GetOrCreateByContainerID(ctx context.Context, pool *pgxpool.Pool, containerID string) (*models.ChatSession, error) {
	session, err := FindActiveByContainerID(ctx, pool, containerID)
	if err != nil {
		return nil, err
	}
	if session != nil {
		return session, nil
	}

	// Look up the project by container ID (without user filter).
	var projectID, projectName string
	err = pool.QueryRow(ctx,
		`SELECT id, name FROM projects WHERE container_id = $1 AND deleted_at IS NULL`,
		containerID,
	).Scan(&projectID, &projectName)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, fmt.Errorf("get or create session: no project found for container %s", containerID)
		}
		return nil, fmt.Errorf("get or create session: lookup project: %w", err)
	}

	return CreateSession(ctx, pool, projectID, containerID, projectName)
}

// UpdateActivity bumps the updated_at timestamp on a chat session to record
// recent activity.
func UpdateActivity(ctx context.Context, pool *pgxpool.Pool, sessionID string) error {
	query := `UPDATE chat_sessions SET updated_at = NOW() WHERE id = $1`

	tag, err := pool.Exec(ctx, query, sessionID)
	if err != nil {
		return fmt.Errorf("update session activity: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return fmt.Errorf("update session activity: no rows affected")
	}
	return nil
}
