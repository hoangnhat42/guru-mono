package repositories

import (
	"context"
	"errors"
	"fmt"

	"guru-backend/internal/models"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// FindUserByEmail retrieves a user by their email address. Returns nil and no
// error when no matching row is found.
func FindUserByEmail(ctx context.Context, pool *pgxpool.Pool, email string) (*models.User, error) {
	query := `
		SELECT id, email, display_name, avatar_url, password_hash,
		       phone_number, address, status, user_type, created_at, updated_at
		FROM users
		WHERE email = $1`

	var u models.User
	err := pool.QueryRow(ctx, query, email).Scan(
		&u.ID, &u.Email, &u.DisplayName, &u.AvatarURL, &u.PasswordHash,
		&u.PhoneNumber, &u.Address, &u.Status, &u.UserType, &u.CreatedAt, &u.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		return nil, fmt.Errorf("find user by email: %w", err)
	}
	return &u, nil
}

// FindUserByID retrieves a user by their primary key. Returns nil and no error
// when no matching row is found.
func FindUserByID(ctx context.Context, pool *pgxpool.Pool, id string) (*models.User, error) {
	query := `
		SELECT id, email, display_name, avatar_url, password_hash,
		       phone_number, address, status, user_type, created_at, updated_at
		FROM users
		WHERE id = $1`

	var u models.User
	err := pool.QueryRow(ctx, query, id).Scan(
		&u.ID, &u.Email, &u.DisplayName, &u.AvatarURL, &u.PasswordHash,
		&u.PhoneNumber, &u.Address, &u.Status, &u.UserType, &u.CreatedAt, &u.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		return nil, fmt.Errorf("find user by id: %w", err)
	}
	return &u, nil
}

// CreateUser inserts a new user and returns the fully populated row.
func CreateUser(ctx context.Context, pool *pgxpool.Pool, email, passwordHash, fullName string) (*models.User, error) {
	query := `
		INSERT INTO users (email, password_hash, display_name)
		VALUES ($1, $2, $3)
		RETURNING id, email, display_name, avatar_url, password_hash,
		          phone_number, address, status, user_type, created_at, updated_at`

	var u models.User
	err := pool.QueryRow(ctx, query, email, passwordHash, fullName).Scan(
		&u.ID, &u.Email, &u.DisplayName, &u.AvatarURL, &u.PasswordHash,
		&u.PhoneNumber, &u.Address, &u.Status, &u.UserType, &u.CreatedAt, &u.UpdatedAt,
	)
	if err != nil {
		return nil, fmt.Errorf("create user: %w", err)
	}
	return &u, nil
}

// UpdateUser modifies mutable user fields and bumps updated_at.
func UpdateUser(ctx context.Context, pool *pgxpool.Pool, id, email, fullName string, phoneNumber, avatar, address *string) error {
	query := `
		UPDATE users
		SET email = $2,
		    display_name = $3,
		    phone_number = $4,
		    avatar_url = $5,
		    address = $6,
		    updated_at = NOW()
		WHERE id = $1`

	tag, err := pool.Exec(ctx, query, id, email, fullName, phoneNumber, avatar, address)
	if err != nil {
		return fmt.Errorf("update user: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return fmt.Errorf("update user: no rows affected")
	}
	return nil
}
