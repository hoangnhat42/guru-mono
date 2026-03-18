package repositories

import (
	"context"
	"fmt"

	"guru-backend/internal/models"

	"github.com/jackc/pgx/v5/pgxpool"
)

// CreateDocument inserts a new knowledge base document.
func CreateDocument(ctx context.Context, pool *pgxpool.Pool, projectID, name, mimeType string, size int, contentText, storagePath string) (*models.ProjectDocument, error) {
	var doc models.ProjectDocument
	err := pool.QueryRow(ctx,
		`INSERT INTO project_documents (project_id, name, mime_type, size, content_text, storage_path)
		 VALUES ($1, $2, $3, $4, $5, $6)
		 RETURNING id, project_id, name, mime_type, size, content_text, storage_path, created_at`,
		projectID, name, mimeType, size, contentText, storagePath).
		Scan(&doc.ID, &doc.ProjectID, &doc.Name, &doc.MimeType, &doc.Size,
			&doc.ContentText, &doc.StoragePath, &doc.CreatedAt)
	if err != nil {
		return nil, fmt.Errorf("create document: %w", err)
	}
	return &doc, nil
}

// GetDocumentsByProject returns all KB documents for a project.
func GetDocumentsByProject(ctx context.Context, pool *pgxpool.Pool, projectID string) ([]models.ProjectDocument, error) {
	rows, err := pool.Query(ctx,
		`SELECT id, project_id, name, mime_type, size, content_text, storage_path, created_at
		 FROM project_documents WHERE project_id = $1 ORDER BY created_at DESC`, projectID)
	if err != nil {
		return nil, fmt.Errorf("query documents: %w", err)
	}
	defer rows.Close()

	var docs []models.ProjectDocument
	for rows.Next() {
		var d models.ProjectDocument
		if err := rows.Scan(&d.ID, &d.ProjectID, &d.Name, &d.MimeType, &d.Size,
			&d.ContentText, &d.StoragePath, &d.CreatedAt); err != nil {
			return nil, fmt.Errorf("scan document: %w", err)
		}
		docs = append(docs, d)
	}
	return docs, nil
}

// GetDocumentByID returns a single document by ID.
func GetDocumentByID(ctx context.Context, pool *pgxpool.Pool, docID string) (*models.ProjectDocument, error) {
	var d models.ProjectDocument
	err := pool.QueryRow(ctx,
		`SELECT id, project_id, name, mime_type, size, content_text, storage_path, created_at
		 FROM project_documents WHERE id = $1`, docID).
		Scan(&d.ID, &d.ProjectID, &d.Name, &d.MimeType, &d.Size,
			&d.ContentText, &d.StoragePath, &d.CreatedAt)
	if err != nil {
		return nil, fmt.Errorf("get document: %w", err)
	}
	return &d, nil
}

// DeleteDocument removes a KB document.
func DeleteDocument(ctx context.Context, pool *pgxpool.Pool, docID string) error {
	_, err := pool.Exec(ctx, "DELETE FROM project_documents WHERE id = $1", docID)
	return err
}

// GetDocumentsText returns concatenated text from all KB documents for AI context.
func GetDocumentsText(ctx context.Context, pool *pgxpool.Pool, projectID string) string {
	rows, err := pool.Query(ctx,
		"SELECT name, content_text FROM project_documents WHERE project_id = $1 AND content_text != ''",
		projectID)
	if err != nil {
		return ""
	}
	defer rows.Close()

	var result string
	for rows.Next() {
		var name, text string
		if err := rows.Scan(&name, &text); err != nil {
			continue
		}
		if len(text) > 5000 {
			text = text[:5000] + "\n... (truncated)"
		}
		result += fmt.Sprintf("\n[%s]\n%s\n", name, text)
	}
	return result
}
