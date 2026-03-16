package db

import (
	"context"
	"fmt"
	"log"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Pool is the global database connection pool. It is initialized by calling Init
// and should be closed with Close when the application shuts down.
var Pool *pgxpool.Pool

// Init creates and validates a pgxpool connection pool for the given database URL.
// Pool settings: max 5 connections, 30s idle timeout, 10s connect timeout, 30min max lifetime.
func Init(databaseURL string) error {
	cfg, err := pgxpool.ParseConfig(databaseURL)
	if err != nil {
		return fmt.Errorf("failed to parse database URL: %w", err)
	}

	cfg.MaxConns = 5
	cfg.MinConns = 1
	cfg.MaxConnLifetime = 30 * time.Minute
	cfg.MaxConnIdleTime = 30 * time.Second
	cfg.HealthCheckPeriod = 30 * time.Second
	cfg.ConnConfig.ConnectTimeout = 10 * time.Second

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return fmt.Errorf("failed to create connection pool: %w", err)
	}

	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return fmt.Errorf("failed to ping database: %w", err)
	}

	Pool = pool
	log.Println("[db] Connection pool initialized successfully")
	return nil
}

// Close shuts down the connection pool, releasing all resources.
func Close() {
	if Pool != nil {
		Pool.Close()
		log.Println("[db] Connection pool closed")
	}
}
