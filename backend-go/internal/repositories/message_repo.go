package repositories

import (
	"context"
	"fmt"

	"guru-backend/internal/models"

	"github.com/jackc/pgx/v5/pgxpool"
)

// FindBySessionID returns messages for a chat session ordered by creation time
// (ascending) with pagination.
func FindBySessionID(ctx context.Context, pool *pgxpool.Pool, sessionID string, limit, offset int) ([]models.Message, error) {
	query := `
		SELECT id, chat_session_id, role, content, token_count, model_used, duration_ms, created_at
		FROM messages
		WHERE chat_session_id = $1
		ORDER BY created_at ASC
		LIMIT $2 OFFSET $3`

	rows, err := pool.Query(ctx, query, sessionID, limit, offset)
	if err != nil {
		return nil, fmt.Errorf("find messages by session: %w", err)
	}
	defer rows.Close()

	var messages []models.Message
	for rows.Next() {
		var m models.Message
		if err := rows.Scan(
			&m.ID, &m.ChatSessionID, &m.Role, &m.Content,
			&m.TokenCount, &m.ModelUsed, &m.DurationMs, &m.CreatedAt,
		); err != nil {
			return nil, fmt.Errorf("scan message row: %w", err)
		}
		messages = append(messages, m)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate message rows: %w", err)
	}
	return messages, nil
}

// CreateMessage inserts a new message into a chat session and returns it.
func CreateMessage(ctx context.Context, pool *pgxpool.Pool, sessionID, role, content string) (*models.Message, error) {
	var m models.Message
	err := pool.QueryRow(ctx,
		`INSERT INTO messages (chat_session_id, role, content)
		 VALUES ($1, $2, $3)
		 RETURNING id, chat_session_id, role, content, token_count, model_used, duration_ms, created_at`,
		sessionID, role, content,
	).Scan(&m.ID, &m.ChatSessionID, &m.Role, &m.Content, &m.TokenCount, &m.ModelUsed, &m.DurationMs, &m.CreatedAt)
	if err != nil {
		return nil, fmt.Errorf("create message: %w", err)
	}
	return &m, nil
}

// CountBySessionID returns the total number of messages in a chat session.
func CountBySessionID(ctx context.Context, pool *pgxpool.Pool, sessionID string) (int, error) {
	var count int
	err := pool.QueryRow(ctx,
		`SELECT COUNT(*) FROM messages WHERE chat_session_id = $1`,
		sessionID,
	).Scan(&count)
	if err != nil {
		return 0, fmt.Errorf("count messages by session: %w", err)
	}
	return count, nil
}
