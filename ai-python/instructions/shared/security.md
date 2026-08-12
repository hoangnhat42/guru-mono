# Security Rules

## Backend (Go)
- Parameterized SQL queries ONLY — NEVER string concatenation for SQL values
- Input validation via Gin's ShouldBindJSON with binding tags
- Environment variables for ALL secrets — NEVER hardcode
- CORS whitelist in production (AllowOrigins with specific domains)
- Proper error responses (don't leak stack traces or internal details)

## Frontend (React)
- Use zod for form validation
- Sanitize user-generated content before rendering
- Never store secrets in frontend code
- API calls via axios instance (handles auth headers automatically)

## Database
- UUID primary keys (gen_random_uuid())
- Use DATABASE_SCHEMA env var for schema isolation
- CREATE TABLE IF NOT EXISTS for idempotent schema setup
- ALTER TABLE ADD COLUMN IF NOT EXISTS for schema evolution
