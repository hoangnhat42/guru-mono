package services

import (
	"context"
	"fmt"
	"time"

	"guru-backend/internal/config"
	"guru-backend/internal/models"
	"guru-backend/internal/repositories"

	"github.com/golang-jwt/jwt/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"
)

// TokenClaims holds the JWT payload for both access and refresh tokens.
type TokenClaims struct {
	UserID   string `json:"user_id"`
	Email    string `json:"email"`
	FullName string `json:"full_name"`
	Type     string `json:"type"` // "access" or "refresh"
	jwt.RegisteredClaims
}

// TokenPair holds an access/refresh token pair.
type TokenPair struct {
	AccessToken  string `json:"accessToken"`
	RefreshToken string `json:"refreshToken"`
}

// GenerateTokens creates a signed access/refresh JWT pair for the given user.
func GenerateTokens(user *models.User) (accessToken, refreshToken string, err error) {
	secret := []byte(config.Get().JWTSecret)

	email := ""
	if user.Email != nil {
		email = *user.Email
	}

	now := time.Now()

	accessClaims := TokenClaims{
		UserID:   user.ID,
		Email:    email,
		FullName: user.DisplayName,
		Type:     "access",
		RegisteredClaims: jwt.RegisteredClaims{
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(7 * 24 * time.Hour)),
		},
	}
	accessToken, err = jwt.NewWithClaims(jwt.SigningMethodHS256, accessClaims).SignedString(secret)
	if err != nil {
		return "", "", fmt.Errorf("sign access token: %w", err)
	}

	refreshClaims := TokenClaims{
		UserID:   user.ID,
		Email:    email,
		FullName: user.DisplayName,
		Type:     "refresh",
		RegisteredClaims: jwt.RegisteredClaims{
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(15 * 24 * time.Hour)),
		},
	}
	refreshToken, err = jwt.NewWithClaims(jwt.SigningMethodHS256, refreshClaims).SignedString(secret)
	if err != nil {
		return "", "", fmt.Errorf("sign refresh token: %w", err)
	}

	return accessToken, refreshToken, nil
}

// VerifyToken parses and validates a JWT string, returning the embedded claims.
func VerifyToken(tokenString string) (*TokenClaims, error) {
	secret := []byte(config.Get().JWTSecret)

	token, err := jwt.ParseWithClaims(tokenString, &TokenClaims{}, func(t *jwt.Token) (interface{}, error) {
		if _, ok := t.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, fmt.Errorf("unexpected signing method: %v", t.Header["alg"])
		}
		return secret, nil
	})
	if err != nil {
		return nil, fmt.Errorf("parse token: %w", err)
	}

	claims, ok := token.Claims.(*TokenClaims)
	if !ok || !token.Valid {
		return nil, fmt.Errorf("invalid token claims")
	}
	return claims, nil
}

// HashPassword returns a bcrypt hash of the given password at cost 10.
func HashPassword(password string) (string, error) {
	hash, err := bcrypt.GenerateFromPassword([]byte(password), 10)
	if err != nil {
		return "", fmt.Errorf("hash password: %w", err)
	}
	return string(hash), nil
}

// CheckPassword reports whether the plaintext password matches the bcrypt hash.
func CheckPassword(hash, password string) bool {
	return bcrypt.CompareHashAndPassword([]byte(hash), []byte(password)) == nil
}

// Register creates a new user after checking for duplicate email addresses.
func Register(ctx context.Context, pool *pgxpool.Pool, email, password, fullName string) error {
	existing, err := repositories.FindUserByEmail(ctx, pool, email)
	if err != nil {
		return fmt.Errorf("check existing user: %w", err)
	}
	if existing != nil {
		return ErrAlreadyExists
	}

	hash, err := HashPassword(password)
	if err != nil {
		return err
	}

	_, err = repositories.CreateUser(ctx, pool, email, hash, fullName)
	if err != nil {
		return fmt.Errorf("create user: %w", err)
	}
	return nil
}

// Login verifies credentials and returns a token pair plus the authenticated user.
func Login(ctx context.Context, pool *pgxpool.Pool, email, password string) (*TokenPair, *models.User, error) {
	user, err := repositories.FindUserByEmail(ctx, pool, email)
	if err != nil {
		return nil, nil, fmt.Errorf("find user: %w", err)
	}
	if user == nil {
		return nil, nil, ErrInvalidCredentials
	}
	if user.PasswordHash == nil || !CheckPassword(*user.PasswordHash, password) {
		return nil, nil, ErrInvalidCredentials
	}

	accessToken, refreshToken, err := GenerateTokens(user)
	if err != nil {
		return nil, nil, err
	}

	tokens := &TokenPair{
		AccessToken:  accessToken,
		RefreshToken: refreshToken,
	}
	return tokens, user, nil
}

// RefreshTokens verifies a refresh token and issues a new token pair.
func RefreshTokens(ctx context.Context, pool *pgxpool.Pool, refreshToken string) (string, string, error) {
	claims, err := VerifyToken(refreshToken)
	if err != nil {
		return "", "", fmt.Errorf("invalid refresh token: %w", err)
	}
	if claims.Type != "refresh" {
		return "", "", fmt.Errorf("token is not a refresh token")
	}

	user, err := repositories.FindUserByID(ctx, pool, claims.UserID)
	if err != nil {
		return "", "", fmt.Errorf("find user for refresh: %w", err)
	}
	if user == nil {
		return "", "", fmt.Errorf("user not found")
	}

	return GenerateTokens(user)
}

// GetUser returns a user by ID.
func GetUser(ctx context.Context, pool *pgxpool.Pool, userID string) (*models.User, error) {
	return repositories.FindUserByID(ctx, pool, userID)
}

// UpdateUser updates mutable user profile fields.
func UpdateUser(ctx context.Context, pool *pgxpool.Pool, id, email, fullName string, phoneNumber, avatar, address *string) error {
	return repositories.UpdateUser(ctx, pool, id, email, fullName, phoneNumber, avatar, address)
}

// Sentinel errors for the auth service.
var (
	ErrAlreadyExists    = fmt.Errorf("user already exists")
	ErrInvalidCredentials = fmt.Errorf("invalid credentials")
)
