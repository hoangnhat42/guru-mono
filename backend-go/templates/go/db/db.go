package db

import (
	"context"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
)

// MustConnect creates a connection pool from DATABASE_URL env var.
// Panics on failure — call this in main() before anything else.
func MustConnect() *pgxpool.Pool {
	dbURL := os.Getenv("DATABASE_URL")
	if dbURL == "" {
		log.Fatal("DATABASE_URL environment variable is required")
	}

	schema := os.Getenv("DATABASE_SCHEMA")
	if schema == "" {
		schema = "public"
	}

	config, err := pgxpool.ParseConfig(dbURL)
	if err != nil {
		log.Fatalf("Could not parse DATABASE_URL: %v", err)
	}

	config.ConnConfig.RuntimeParams["search_path"] = schema
	config.MaxConns = 5

	pool, err := pgxpool.NewWithConfig(context.Background(), config)
	if err != nil {
		log.Fatalf("Could not connect to database: %v", err)
	}

	log.Println("Connected to PostgreSQL")
	return pool
}

// RunMigrations executes all SQL files in db/migrations/ in order.
// Uses CREATE TABLE IF NOT EXISTS so it's safe to run on every start.
// Returns an error if any migration fails — callers should treat this as fatal.
func RunMigrations(pool *pgxpool.Pool) error {
	// Find the migrations directory relative to this source file
	_, thisFile, _, _ := runtime.Caller(0)
	migrationsDir := filepath.Join(filepath.Dir(thisFile), "migrations")

	entries, err := os.ReadDir(migrationsDir)
	if err != nil {
		log.Printf("No migrations directory found at %s, skipping", migrationsDir)
		return nil // no migrations is fine
	}

	// Sort by filename (001_, 002_, etc.)
	var sqlFiles []string
	for _, entry := range entries {
		if !entry.IsDir() && strings.HasSuffix(entry.Name(), ".sql") {
			sqlFiles = append(sqlFiles, entry.Name())
		}
	}
	sort.Strings(sqlFiles)

	ctx := context.Background()
	for _, name := range sqlFiles {
		path := filepath.Join(migrationsDir, name)
		content, err := os.ReadFile(path)
		if err != nil {
			return fmt.Errorf("read migration %s: %w", name, err)
		}
		if _, err = pool.Exec(ctx, string(content)); err != nil {
			return fmt.Errorf("migration %s failed: %w", name, err)
		}
		log.Printf("Migration %s applied", name)
	}
	log.Println("Database migrations complete")
	return nil
}
