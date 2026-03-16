# Backend API Documentation (Go + Gin + pgx)

## How the Backend Works

When backend files are written, the platform:
1. Merges the Go template (go.mod, .air.toml) into `backend/` (no-clobber — won't overwrite existing files)
2. Writes `backend/.env` with `PORT`, `DATABASE_URL`, and `DATABASE_SCHEMA`
3. Provisions an isolated PostgreSQL schema for the project
4. Starts a sandbox container running `go mod tidy && air` (hot reload)
5. Air watches `backend/` for `.go` file changes and auto-rebuilds

Hot reload: Air automatically rebuilds and restarts the Go server when any `.go` file changes. Rebuild takes ~1 second.

---

## Environment Variables (auto-injected)

```
PORT=<random_port>              ← Gin listens on this
DATABASE_URL=postgresql://...   ← Points to this project's isolated Postgres schema
DATABASE_SCHEMA=project_xxx     ← Schema name for isolation
```

**Never hardcode these.** Always read from `os.Getenv(...)`.

---

## Single File Architecture

ALL backend code goes in `backend/main.go`. This keeps things simple:

```go
package main

import (
    "context"
    "log"
    "net/http"
    "os"
    "time"

    "github.com/gin-contrib/cors"
    "github.com/gin-gonic/gin"
    "github.com/jackc/pgx/v5/pgxpool"
    "github.com/joho/godotenv"
)

var db *pgxpool.Pool

func main() {
    _ = godotenv.Load()
    // ... DB connection, router setup, route registration
    // ... see guru_core.txt for full template
}

func ensureSchema() {
    // CREATE TABLE IF NOT EXISTS for ALL tables
}

// Handlers: getItems, createItem, updateItem, deleteItem, etc.
```

---

## REST API Conventions

### URL Structure
```
GET    /api/v1/items          → list all
GET    /api/v1/items/:id      → get one
POST   /api/v1/items          → create
PUT    /api/v1/items/:id      → update
DELETE /api/v1/items/:id      → delete
```

### Response Format (always use this)
```go
// Success with data
c.JSON(http.StatusOK, gin.H{"success": true, "data": result})
c.JSON(http.StatusCreated, gin.H{"success": true, "data": created})

// Success no data
c.JSON(http.StatusOK, gin.H{"success": true, "message": "Deleted successfully"})

// Client error
c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": "Validation failed"})
c.JSON(http.StatusNotFound, gin.H{"success": false, "error": "Not found"})

// Server error
c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": "Internal server error"})
```

---

## Database (pgx + PostgreSQL)

### Connection Setup (in main())
```go
config, err := pgxpool.ParseConfig(dbURL)
config.ConnConfig.RuntimeParams["search_path"] = schema
config.MaxConns = 5
pool, err := pgxpool.NewWithConfig(context.Background(), config)
```

### Schema Creation (ensureSchema)
```go
func ensureSchema() {
    if db == nil { return }
    ctx := context.Background()
    _, err := db.Exec(ctx, `
        CREATE TABLE IF NOT EXISTS items (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            name VARCHAR(255) NOT NULL,
            description TEXT DEFAULT '',
            created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        )
    `)
    // ... add more CREATE TABLE IF NOT EXISTS for other tables
}
```

### Query Examples
```go
// List
rows, err := db.Query(ctx, "SELECT id, name FROM items ORDER BY created_at DESC")
defer rows.Close()
for rows.Next() { rows.Scan(&item.ID, &item.Name) }

// Get one
err := db.QueryRow(ctx, "SELECT id, name FROM items WHERE id = $1", id).Scan(...)

// Insert
err := db.QueryRow(ctx,
    "INSERT INTO items (name) VALUES ($1) RETURNING id, name, created_at",
    input.Name).Scan(...)

// Update
_, err := db.Exec(ctx, "UPDATE items SET name = $1 WHERE id = $2", name, id)

// Delete
result, err := db.Exec(ctx, "DELETE FROM items WHERE id = $1", id)
```

---

## Hot Reload Behavior

Air watches all `.go` files in `backend/`. When you modify `main.go`:
- Air detects the change
- Rebuilds the binary (~1 second)
- Restarts the server
- `ensureSchema()` runs again (idempotent — `IF NOT EXISTS`)
- New routes are immediately live
