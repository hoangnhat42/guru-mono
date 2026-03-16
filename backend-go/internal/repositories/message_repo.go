package repositories

import (
	"context"
	"fmt"

	"guru-backend/internal/models"

	"github.com/jackc/pgx/v5/pgxpool"
)

// CreateMessage inserts a new chat message and returns the full record.
func CreateMessage(ctx context.Context, pool *pgxpool.Pool, sessionID, role, content string, tokenCount *int, modelUsed *string, durationMs *int) (*models.Message, error) {
	query := `
		INSERT INTO messages (chat_session_id, role, content, token_count, model_used, duration_ms)
		VALUES ($1, $2, $3, $4, $5, $6)
		RETURNING id, chat_session_id, role, content, token_count, model_used, duration_ms, created_at`

	var m models.Message
	err := pool.QueryRow(ctx, query, sessionID, role, content, tokenCount, modelUsed, durationMs).Scan(
		&m.ID, &m.ChatSessionID, &m.Role, &m.Content,
		&m.TokenCount, &m.ModelUsed, &m.DurationMs, &m.CreatedAt,
	)
	if err != nil {
		return nil, fmt.Errorf("create message: %w", err)
	}
	return &m, nil
}

// CreateMessageWithAttachments inserts a message and its attachments within a
// single database transaction. The returned message includes the generated ID
// and timestamps.
func CreateMessageWithAttachments(ctx context.Context, pool *pgxpool.Pool, msg *models.Message, attachments []models.MessageAttachment) (*models.Message, error) {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return nil, fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback(ctx)

	msgQuery := `
		INSERT INTO messages (chat_session_id, role, content, token_count, model_used, duration_ms)
		VALUES ($1, $2, $3, $4, $5, $6)
		RETURNING id, chat_session_id, role, content, token_count, model_used, duration_ms, created_at`

	var m models.Message
	err = tx.QueryRow(ctx, msgQuery,
		msg.ChatSessionID, msg.Role, msg.Content,
		msg.TokenCount, msg.ModelUsed, msg.DurationMs,
	).Scan(
		&m.ID, &m.ChatSessionID, &m.Role, &m.Content,
		&m.TokenCount, &m.ModelUsed, &m.DurationMs, &m.CreatedAt,
	)
	if err != nil {
		return nil, fmt.Errorf("insert message: %w", err)
	}

	attachQuery := `
		INSERT INTO message_attachments (message_id, type, name, mime_type, size, storage_path)
		VALUES ($1, $2, $3, $4, $5, $6)`

	for _, a := range attachments {
		_, err = tx.Exec(ctx, attachQuery, m.ID, a.Type, a.Name, a.MimeType, a.Size, a.StoragePath)
		if err != nil {
			return nil, fmt.Errorf("insert attachment %q: %w", a.Name, err)
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("commit tx: %w", err)
	}
	return &m, nil
}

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
