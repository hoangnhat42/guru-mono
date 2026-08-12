package db

import (
	"context"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
)

const createMigrationsTableSQL = `
CREATE TABLE IF NOT EXISTS schema_migrations (
    version    VARCHAR(255) PRIMARY KEY,
    applied_at TIMESTAMPTZ  NOT NULL DEFAULT now()
);
`

// RunMigrations reads SQL files from the migrations/ directory and executes any
// that have not yet been applied. Applied migrations are tracked in the
// schema_migrations table.
func RunMigrations(ctx context.Context, pool *pgxpool.Pool) error {
	// Ensure the tracking table exists.
	if _, err := pool.Exec(ctx, createMigrationsTableSQL); err != nil {
		return fmt.Errorf("failed to create schema_migrations table: %w", err)
	}

	// Discover migration files.
	migrationsDir := findMigrationsDir()
	entries, err := os.ReadDir(migrationsDir)
	if err != nil {
		if os.IsNotExist(err) {
			log.Println("[migrate] No migrations directory found, skipping migrations")
			return nil
		}
		return fmt.Errorf("failed to read migrations directory: %w", err)
	}

	// Collect and sort .sql files by name (which embeds ordering).
	var files []string
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		name := entry.Name()
		// Skip macOS resource fork files and hidden files
		if strings.HasPrefix(name, ".") || strings.HasPrefix(name, "._") {
			continue
		}
		if strings.HasSuffix(name, ".sql") {
			files = append(files, name)
		}
	}
	sort.Strings(files)

	if len(files) == 0 {
		log.Println("[migrate] No migration files found")
		return nil
	}

	// Load already-applied versions.
	applied, err := loadAppliedMigrations(ctx, pool)
	if err != nil {
		return err
	}

	// If schema_migrations is empty but the database already has tables
	// (e.g., migrated from Drizzle ORM), mark existing migrations as applied.
	if len(applied) == 0 {
		if hasExistingSchema(ctx, pool) {
			log.Println("[migrate] Detected existing database schema (migrated from Drizzle). Marking all migrations as applied.")
			for _, file := range files {
				version := strings.TrimSuffix(file, ".sql")
				if _, err := pool.Exec(ctx,
					"INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING", version,
				); err != nil {
					return fmt.Errorf("failed to seed migration version %s: %w", version, err)
				}
				applied[version] = true
			}
			log.Println("[migrate] All existing migrations marked as applied")
			return nil
		}
	}

	for _, file := range files {
		version := strings.TrimSuffix(file, ".sql")
		if applied[version] {
			continue
		}

		sqlBytes, err := os.ReadFile(filepath.Join(migrationsDir, file))
		if err != nil {
			return fmt.Errorf("failed to read migration file %s: %w", file, err)
		}

		sqlContent := string(sqlBytes)
		// Strip drizzle's statement breakpoint markers if present.
		sqlContent = strings.ReplaceAll(sqlContent, "--> statement-breakpoint", "")

		log.Printf("[migrate] Applying migration: %s", version)

		tx, err := pool.Begin(ctx)
		if err != nil {
			return fmt.Errorf("failed to begin transaction for %s: %w", version, err)
		}

		if _, err := tx.Exec(ctx, sqlContent); err != nil {
			_ = tx.Rollback(ctx)
			return fmt.Errorf("failed to execute migration %s: %w", version, err)
		}

		if _, err := tx.Exec(ctx,
			"INSERT INTO schema_migrations (version) VALUES ($1)", version,
		); err != nil {
			_ = tx.Rollback(ctx)
			return fmt.Errorf("failed to record migration %s: %w", version, err)
		}

		if err := tx.Commit(ctx); err != nil {
			return fmt.Errorf("failed to commit migration %s: %w", version, err)
		}

		log.Printf("[migrate] Applied migration: %s", version)
	}

	log.Println("[migrate] All migrations up to date")
	return nil
}

// loadAppliedMigrations returns a set of version strings that have already been applied.
func loadAppliedMigrations(ctx context.Context, pool *pgxpool.Pool) (map[string]bool, error) {
	rows, err := pool.Query(ctx, "SELECT version FROM schema_migrations ORDER BY version")
	if err != nil {
		return nil, fmt.Errorf("failed to query schema_migrations: %w", err)
	}
	defer rows.Close()

	applied := make(map[string]bool)
	for rows.Next() {
		var version string
		if err := rows.Scan(&version); err != nil {
			return nil, fmt.Errorf("failed to scan migration version: %w", err)
		}
		applied[version] = true
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("error iterating migration rows: %w", err)
	}
	return applied, nil
}

// hasExistingSchema checks if the database already has tables (from a prior ORM like Drizzle).
func hasExistingSchema(ctx context.Context, pool *pgxpool.Pool) bool {
	var exists bool
	err := pool.QueryRow(ctx,
		"SELECT EXISTS(SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'users')",
	).Scan(&exists)
	return err == nil && exists
}

// findMigrationsDir searches for the migrations directory relative to the
// working directory. It checks common locations.
func findMigrationsDir() string {
	candidates := []string{
		"migrations",
		"../migrations",
		"backend-go/migrations",
	}
	for _, dir := range candidates {
		if info, err := os.Stat(dir); err == nil && info.IsDir() {
			return dir
		}
	}
	// Default; caller handles the not-found case.
	return "migrations"
}
