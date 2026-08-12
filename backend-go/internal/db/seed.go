package db

import (
	"context"
	"fmt"
	"log"

	"github.com/jackc/pgx/v5/pgxpool"
)

const defaultUserID = "00000000-0000-0000-0000-000000000001"
const defaultUserEmail = "local@guru.dev"
const defaultUserDisplayName = "Local User"

const upsertDefaultUserSQL = `
INSERT INTO users (id, email, display_name, status, user_type)
VALUES ($1, $2, $3, 1, 0)
ON CONFLICT (id) DO NOTHING;
`

// SeedDefaultUser ensures the default local development user exists in the
// database. It uses ON CONFLICT DO NOTHING so it is safe to call repeatedly.
func SeedDefaultUser(ctx context.Context, pool *pgxpool.Pool) error {
	tag, err := pool.Exec(ctx, upsertDefaultUserSQL,
		defaultUserID,
		defaultUserEmail,
		defaultUserDisplayName,
	)
	if err != nil {
		return fmt.Errorf("failed to seed default user: %w", err)
	}

	if tag.RowsAffected() > 0 {
		log.Printf("[seed] Created default user: %s (%s)", defaultUserEmail, defaultUserID)
	} else {
		log.Println("[seed] Default user already exists")
	}

	return nil
}
