package db

import (
	"context"
	"fmt"
	"log"
	"os"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
)

// validSchemaNameRe matches the expected pattern for project schema names:
// "project_" followed by hex characters and underscores (UUID with dashes replaced).
var validSchemaNameRe = regexp.MustCompile(`^project_[a-f0-9_]+$`)

// ToSchemaName converts a container ID (UUID) to a valid Postgres schema name.
// Dashes are replaced with underscores and prefixed with "project_".
func ToSchemaName(containerID string) string {
	return "project_" + strings.ReplaceAll(containerID, "-", "_")
}

// validateSchemaName checks that the derived schema name matches the expected
// pattern to prevent SQL injection.
func validateSchemaName(schema string) error {
	if !validSchemaNameRe.MatchString(schema) {
		return fmt.Errorf("invalid schema name derived from containerID: %s", schema)
	}
	return nil
}

// ProvisionProjectSchema creates a per-project Postgres schema if it does not
// already exist. Called when a new project is created.
func ProvisionProjectSchema(ctx context.Context, pool *pgxpool.Pool, containerID string) error {
	schema := ToSchemaName(containerID)
	if err := validateSchemaName(schema); err != nil {
		return err
	}

	// Schema names are validated by regex above, so string interpolation is safe here.
	sql := fmt.Sprintf(`CREATE SCHEMA IF NOT EXISTS "%s"`, schema)
	if _, err := pool.Exec(ctx, sql); err != nil {
		return fmt.Errorf("failed to provision project schema %s: %w", schema, err)
	}

	log.Printf("[projectDb] Provisioned schema: %s", schema)
	return nil
}

// DropProjectSchema drops a per-project Postgres schema and all its objects.
// Called when a project is deleted.
func DropProjectSchema(ctx context.Context, pool *pgxpool.Pool, containerID string) error {
	schema := ToSchemaName(containerID)
	if err := validateSchemaName(schema); err != nil {
		return nil // silently skip invalid schema names, matching TS behavior
	}

	sql := fmt.Sprintf(`DROP SCHEMA IF EXISTS "%s" CASCADE`, schema)
	if _, err := pool.Exec(ctx, sql); err != nil {
		return fmt.Errorf("failed to drop project schema %s: %w", schema, err)
	}

	log.Printf("[projectDb] Dropped schema: %s", schema)
	return nil
}

// GetProjectDBURL returns the base DATABASE_URL without any query parameters.
// Schema isolation is handled at runtime through connection options, not through
// the URL itself.
func GetProjectDBURL(containerID string) string {
	base := os.Getenv("DATABASE_URL")
	if base == "" {
		base = "postgresql://guru:guru@localhost:5433/guru_db"
	}
	// Strip query parameters.
	if idx := strings.Index(base, "?"); idx != -1 {
		base = base[:idx]
	}
	return base
}
