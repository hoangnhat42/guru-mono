package models

import (
	"encoding/json"
	"time"
)

// User represents a row in the users table.
// JSON tags match the frontend expectations (via the auth service toAuthUser mapping).
type User struct {
	ID           string    `json:"id"          db:"id"`
	Email        *string   `json:"email"       db:"email"`
	PasswordHash *string   `json:"-"           db:"password_hash"` // never exposed in JSON
	DisplayName  string    `json:"fullName"    db:"display_name"`  // column: display_name, JSON: fullName
	PhoneNumber  *string   `json:"phoneNumber" db:"phone_number"`
	AvatarURL    *string   `json:"avatar"      db:"avatar_url"` // column: avatar_url, JSON: avatar
	Address      *string   `json:"address"     db:"address"`
	Status       int       `json:"status"      db:"status"`
	UserType     int       `json:"userType"    db:"user_type"`
	CreatedAt    time.Time `json:"createdAt"   db:"created_at"`
	UpdatedAt    time.Time `json:"updatedAt"   db:"updated_at"`
}

// Project represents a row in the projects table.
type Project struct {
	ID          string     `json:"id"          db:"id"`
	UserID      string     `json:"userId"      db:"user_id"`
	ContainerID string     `json:"containerId" db:"container_id"`
	Name        string     `json:"name"        db:"name"`
	Description *string    `json:"description" db:"description"`
	Category    string     `json:"category"    db:"category"`
	Status      string     `json:"status"      db:"status"` // "active", "archived", "deleted"
	DiskPath    *string    `json:"diskPath"    db:"disk_path"`
	CreatedAt   time.Time  `json:"createdAt"   db:"created_at"`
	UpdatedAt   time.Time  `json:"updatedAt"   db:"updated_at"`
	DeletedAt   *time.Time `json:"deletedAt"   db:"deleted_at"`
}

// ChatSession represents a row in the chat_sessions table.
type ChatSession struct {
	ID          string    `json:"id"          db:"id"`
	ProjectID   string    `json:"projectId"   db:"project_id"`
	ContainerID string    `json:"containerId" db:"container_id"`
	Title       *string   `json:"title"       db:"title"`
	IsActive    bool      `json:"isActive"    db:"is_active"`
	CreatedAt   time.Time `json:"createdAt"   db:"created_at"`
	UpdatedAt   time.Time `json:"updatedAt"   db:"updated_at"`
}

// Message represents a row in the messages table.
type Message struct {
	ID            string    `json:"id"            db:"id"`
	ChatSessionID string    `json:"chatSessionId" db:"chat_session_id"`
	Role          string    `json:"role"          db:"role"` // "user", "assistant", "system"
	Content       string    `json:"content"       db:"content"`
	TokenCount    *int      `json:"tokenCount"    db:"token_count"`
	ModelUsed     *string   `json:"modelUsed"     db:"model_used"`
	DurationMs    *int      `json:"durationMs"    db:"duration_ms"`
	CreatedAt     time.Time `json:"createdAt"     db:"created_at"`
}

// MessageAttachment represents a row in the message_attachments table.
type MessageAttachment struct {
	ID          string    `json:"id"          db:"id"`
	MessageID   string    `json:"messageId"   db:"message_id"`
	Type        string    `json:"type"        db:"type"` // "image", "document"
	Name        string    `json:"name"        db:"name"`
	MimeType    string    `json:"mimeType"    db:"mime_type"`
	Size        int       `json:"size"        db:"size"`
	StoragePath *string   `json:"storagePath" db:"storage_path"`
	CreatedAt   time.Time `json:"createdAt"   db:"created_at"`
}

// ModelConfiguration represents a row in the model_configurations table.
type ModelConfiguration struct {
	ID            string          `json:"id"            db:"id"`
	ProjectID     *string         `json:"projectId"     db:"project_id"`
	ChatSessionID *string         `json:"chatSessionId" db:"chat_session_id"`
	Provider      string          `json:"provider"      db:"provider"`
	ModelName     string          `json:"modelName"     db:"model_name"`
	BaseURL       *string         `json:"baseUrl"       db:"base_url"`
	Temperature   *float64        `json:"temperature"   db:"temperature"`
	MaxTokens     *int            `json:"maxTokens"     db:"max_tokens"`
	ExtraParams   json.RawMessage `json:"extraParams"   db:"extra_params"`
	CreatedAt     time.Time       `json:"createdAt"     db:"created_at"`
	UpdatedAt     time.Time       `json:"updatedAt"     db:"updated_at"`
}

// Artifact represents a row in the artifacts table.
type Artifact struct {
	ID            string          `json:"id"            db:"id"`
	ProjectID     string          `json:"projectId"     db:"project_id"`
	ChatSessionID *string         `json:"chatSessionId" db:"chat_session_id"`
	MessageID     *string         `json:"messageId"     db:"message_id"`
	Type          string          `json:"type"          db:"type"` // "export", "generated_file", "template"
	Name          string          `json:"name"          db:"name"`
	FilePath      *string         `json:"filePath"      db:"file_path"`
	Metadata      json.RawMessage `json:"metadata"      db:"metadata"`
	SizeBytes     *int64          `json:"sizeBytes"     db:"size_bytes"`
	CreatedAt     time.Time       `json:"createdAt"     db:"created_at"`
}

// ProjectPhase represents a phase in the AI generation pipeline.
type ProjectPhase struct {
	ID          string     `json:"id"`
	ProjectID   string     `json:"projectId"`
	PhaseKey    string     `json:"phaseKey"`
	PhaseLabel  string     `json:"phaseLabel"`
	PhaseOrder  int        `json:"phaseOrder"`
	Status      string     `json:"status"` // locked, in_progress, completed
	AutoAdvance bool       `json:"autoAdvance"`
	Summary     string     `json:"summary"`
	CreatedAt   time.Time  `json:"createdAt"`
	CompletedAt *time.Time `json:"completedAt,omitempty"`
}

// ProjectDocument represents a knowledge base document.
type ProjectDocument struct {
	ID          string    `json:"id"`
	ProjectID   string    `json:"projectId"`
	Name        string    `json:"name"`
	MimeType    string    `json:"mimeType"`
	Size        int       `json:"size"`
	ContentText string    `json:"contentText,omitempty"`
	StoragePath string    `json:"storagePath,omitempty"`
	CreatedAt   time.Time `json:"createdAt"`
}
