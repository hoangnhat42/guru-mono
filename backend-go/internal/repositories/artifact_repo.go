package repositories

import (
	"context"
	"encoding/json"
	"fmt"

	"guru-backend/internal/models"

	"github.com/jackc/pgx/v5/pgxpool"
)

// CreateArtifact inserts a new artifact record and returns the full row.
func CreateArtifact(ctx context.Context, pool *pgxpool.Pool, projectID, artifactType, name string, sizeBytes int64, metadata map[string]interface{}) (*models.Artifact, error) {
	metadataJSON, err := json.Marshal(metadata)
	if err != nil {
		return nil, fmt.Errorf("marshal artifact metadata: %w", err)
	}

	query := `
		INSERT INTO artifacts (project_id, type, name, size_bytes, metadata)
		VALUES ($1, $2, $3, $4, $5)
		RETURNING id, project_id, chat_session_id, message_id, type, name,
		          file_path, metadata, size_bytes, created_at`

	var a models.Artifact
	err = pool.QueryRow(ctx, query, projectID, artifactType, name, sizeBytes, metadataJSON).Scan(
		&a.ID, &a.ProjectID, &a.ChatSessionID, &a.MessageID, &a.Type, &a.Name,
		&a.FilePath, &a.Metadata, &a.SizeBytes, &a.CreatedAt,
	)
	if err != nil {
		return nil, fmt.Errorf("create artifact: %w", err)
	}

	return &a, nil
}
