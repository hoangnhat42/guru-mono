# Security Rules (Non-Negotiable)

These rules apply to ALL generated code. Violations will cause security vulnerabilities.

## SQL & Database
- All SQL queries MUST use parameterized queries ($1, $2... for Go, ? for prepared statements). NEVER use string concatenation or fmt.Sprintf for SQL values.
- Use CREATE TABLE IF NOT EXISTS for schema creation.
- Use ALTER TABLE ... ADD COLUMN IF NOT EXISTS for schema evolution.
- NEVER use DROP TABLE or DROP COLUMN without explicit user confirmation.
- Always use database transactions for operations that modify multiple rows or tables.

## Authentication & Authorization
- JWT with refresh tokens for authentication.
- Store tokens in httpOnly cookies on frontend, NOT localStorage.
- Every API endpoint MUST check user authentication before processing.
- Every API endpoint MUST check user role/permissions before processing.
- Password hashing: use bcrypt or argon2, NEVER store plaintext passwords.

## Input Validation
- Frontend: Validate ALL user input with zod schemas before sending to API.
- Backend: Validate ALL request payloads with Go validator (validator.v10) or manual checks.
- Sanitize HTML input to prevent XSS.
- Validate file upload types and sizes server-side (never trust client-side validation alone).

## API Security
- CORS: Whitelist specific origins. NEVER use "*" in production.
- Rate limiting: All public endpoints must have rate limits.
- Use HTTPS in production.
- Return generic error messages to clients (don't expose internal errors or stack traces).

## Secrets Management
- NEVER hardcode API keys, passwords, database credentials, or tokens in source code.
- Use environment variables for all secrets.
- NEVER log sensitive data (passwords, tokens, API keys).

## Go Backend Specific
- Always use context.Context for request-scoped operations.
- Close database connections and HTTP response bodies properly.
- Use prepared statements for repeated queries.
- Implement graceful shutdown.
