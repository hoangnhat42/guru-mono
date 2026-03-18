# Database Examples (pgx + PostgreSQL)

## Critical Rules
1. `DATABASE_URL` is **auto-injected** by the platform — never hardcode it
2. `DATABASE_SCHEMA` is **auto-injected** by the platform — use it for schema-qualified table names
3. All tables are created via `ensureSchema()` using `CREATE TABLE IF NOT EXISTS` — no migration tools needed
4. **IMPORTANT — Schema Evolution**: `CREATE TABLE IF NOT EXISTS` does NOT add new columns to existing tables. When adding columns to existing tables, you **MUST** also include `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` statements after the CREATE TABLE. This is critical for avoiding "column does not exist" errors.
5. Every table must have an `id` (UUID, primary key) and timestamps (`created_at`, `updated_at`)
6. Use `pgxpool` for connection pooling, `pgx/v5` for queries
7. Go backend deps are auto-managed by `go mod tidy` — no need for `<guru-add-dependency>`

---

## Example 1: Database Connection + ensureSchema Setup

**User:** "Set up a database for the app"

```
I'll set up the pgx connection pool and ensureSchema function that creates tables on startup.

<guru-code>
<guru-write file_path="backend/main.go">
package main

import (
	"context"
	"fmt"
	"log"
	"net/http"
	"os"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgxpool"
)

var pool *pgxpool.Pool

type User struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	Email     string    `json:"email"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

type Item struct {
	ID          string    `json:"id"`
	UserID      string    `json:"user_id"`
	Name        string    `json:"name"`
	Description *string   `json:"description"`
	Price       *float64  `json:"price"`
	Quantity    int       `json:"quantity"`
	Status      string    `json:"status"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}

func getSchema() string {
	schema := os.Getenv("DATABASE_SCHEMA")
	if schema == "" {
		schema = "public"
	}
	return schema
}

func ensureSchema(ctx context.Context, pool *pgxpool.Pool) error {
	schema := getSchema()

	queries := []string{
		fmt.Sprintf(`CREATE SCHEMA IF NOT EXISTS %s`, schema),
		fmt.Sprintf(`SET search_path TO %s`, schema),

		// Users table
		fmt.Sprintf(`CREATE TABLE IF NOT EXISTS %s.users (
			id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
			name VARCHAR(255) NOT NULL,
			email VARCHAR(255) NOT NULL UNIQUE,
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
		)`, schema),

		// Items table with foreign key
		fmt.Sprintf(`CREATE TABLE IF NOT EXISTS %s.items (
			id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
			user_id UUID NOT NULL REFERENCES %s.users(id) ON DELETE CASCADE,
			name VARCHAR(255) NOT NULL,
			description TEXT,
			price DECIMAL(10, 2),
			quantity INTEGER NOT NULL DEFAULT 0,
			status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
		)`, schema, schema),
	}

	for _, q := range queries {
		if _, err := pool.Exec(ctx, q); err != nil {
			return fmt.Errorf("ensureSchema: %w", err)
		}
	}
	return nil
}

func main() {
	ctx := context.Background()

	dbURL := os.Getenv("DATABASE_URL")
	if dbURL == "" {
		log.Fatal("DATABASE_URL is required")
	}

	var err error
	pool, err = pgxpool.New(ctx, dbURL)
	if err != nil {
		log.Fatalf("Unable to connect to database: %v", err)
	}
	defer pool.Close()

	if err := ensureSchema(ctx, pool); err != nil {
		log.Fatalf("Failed to ensure schema: %v", err)
	}

	r := gin.Default()

	// Health check
	r.GET("/api/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"success": true, "status": "ok"})
	})

	port := os.Getenv("PORT")
	if port == "" {
		port = "3001"
	}
	log.Printf("Server running at http://localhost:%s", port)
	r.Run(":" + port)
}
</guru-write>
</guru-code>
```

---

## Example 2: CRUD Operations with pgx

**User:** "Create a service to manage items in the database"

All database operations use pgx directly with raw SQL. These are handler functions in `backend/main.go`:

```go
// LIST — Query returns multiple rows
func listItems(c *gin.Context) {
	schema := getSchema()
	userID := c.Query("user_id") // optional filter

	var rows pgx.Rows
	var err error

	if userID != "" {
		rows, err = pool.Query(c.Request.Context(),
			fmt.Sprintf(`SELECT id, user_id, name, description, price, quantity, status, created_at, updated_at
			FROM %s.items WHERE user_id = $1 ORDER BY created_at DESC`, schema), userID)
	} else {
		rows, err = pool.Query(c.Request.Context(),
			fmt.Sprintf(`SELECT id, user_id, name, description, price, quantity, status, created_at, updated_at
			FROM %s.items ORDER BY created_at DESC`, schema))
	}
	if err != nil {
		log.Printf("Error listing items: %v", err)
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": "Internal server error"})
		return
	}
	defer rows.Close()

	items := []Item{}
	for rows.Next() {
		var item Item
		if err := rows.Scan(&item.ID, &item.UserID, &item.Name, &item.Description,
			&item.Price, &item.Quantity, &item.Status, &item.CreatedAt, &item.UpdatedAt); err != nil {
			log.Printf("Error scanning item: %v", err)
			c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": "Internal server error"})
			return
		}
		items = append(items, item)
	}

	c.JSON(http.StatusOK, gin.H{"success": true, "data": items})
}

// GET — QueryRow returns a single row
func getItem(c *gin.Context) {
	id := c.Param("id")
	schema := getSchema()

	var item Item
	err := pool.QueryRow(c.Request.Context(),
		fmt.Sprintf(`SELECT id, user_id, name, description, price, quantity, status, created_at, updated_at
		FROM %s.items WHERE id = $1`, schema), id).
		Scan(&item.ID, &item.UserID, &item.Name, &item.Description,
			&item.Price, &item.Quantity, &item.Status, &item.CreatedAt, &item.UpdatedAt)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"success": false, "error": "Item not found"})
		return
	}

	c.JSON(http.StatusOK, gin.H{"success": true, "data": item})
}

// CREATE — INSERT with RETURNING
func createItem(c *gin.Context) {
	var req struct {
		UserID      string   `json:"user_id" binding:"required"`
		Name        string   `json:"name" binding:"required,min=1,max=255"`
		Description *string  `json:"description"`
		Price       *float64 `json:"price"`
		Quantity    int      `json:"quantity"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": err.Error()})
		return
	}

	schema := getSchema()
	var item Item
	err := pool.QueryRow(c.Request.Context(),
		fmt.Sprintf(`INSERT INTO %s.items (user_id, name, description, price, quantity)
		VALUES ($1, $2, $3, $4, $5)
		RETURNING id, user_id, name, description, price, quantity, status, created_at, updated_at`, schema),
		req.UserID, req.Name, req.Description, req.Price, req.Quantity).
		Scan(&item.ID, &item.UserID, &item.Name, &item.Description,
			&item.Price, &item.Quantity, &item.Status, &item.CreatedAt, &item.UpdatedAt)
	if err != nil {
		log.Printf("Error creating item: %v", err)
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": "Internal server error"})
		return
	}

	c.JSON(http.StatusCreated, gin.H{"success": true, "data": item})
}

// UPDATE — UPDATE with COALESCE and RETURNING
func updateItem(c *gin.Context) {
	id := c.Param("id")
	var req struct {
		Name        *string  `json:"name"`
		Description *string  `json:"description"`
		Price       *float64 `json:"price"`
		Quantity    *int     `json:"quantity"`
		Status      *string  `json:"status"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": err.Error()})
		return
	}

	schema := getSchema()
	var item Item
	err := pool.QueryRow(c.Request.Context(),
		fmt.Sprintf(`UPDATE %s.items SET
			name = COALESCE($1, name),
			description = COALESCE($2, description),
			price = COALESCE($3, price),
			quantity = COALESCE($4, quantity),
			status = COALESCE($5, status),
			updated_at = NOW()
		WHERE id = $6
		RETURNING id, user_id, name, description, price, quantity, status, created_at, updated_at`, schema),
		req.Name, req.Description, req.Price, req.Quantity, req.Status, id).
		Scan(&item.ID, &item.UserID, &item.Name, &item.Description,
			&item.Price, &item.Quantity, &item.Status, &item.CreatedAt, &item.UpdatedAt)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"success": false, "error": "Item not found"})
		return
	}

	c.JSON(http.StatusOK, gin.H{"success": true, "data": item})
}

// DELETE — Exec returns RowsAffected
func deleteItem(c *gin.Context) {
	id := c.Param("id")
	schema := getSchema()

	result, err := pool.Exec(c.Request.Context(),
		fmt.Sprintf(`DELETE FROM %s.items WHERE id = $1`, schema), id)
	if err != nil || result.RowsAffected() == 0 {
		c.JSON(http.StatusNotFound, gin.H{"success": false, "error": "Item not found"})
		return
	}

	c.JSON(http.StatusOK, gin.H{"success": true, "message": "Item deleted"})
}
```

---

## Example 2b: Adding Columns to Existing Tables (Schema Evolution)

**User:** "Add priority and due_date fields to tasks"

**CRITICAL**: `CREATE TABLE IF NOT EXISTS` does NOT add new columns to existing tables. You MUST include `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` for every new column. Always place these AFTER the corresponding CREATE TABLE statement.

```go
func ensureSchema(ctx context.Context, pool *pgxpool.Pool) error {
	schema := getSchema()

	queries := []string{
		fmt.Sprintf(`CREATE SCHEMA IF NOT EXISTS %s`, schema),
		fmt.Sprintf(`SET search_path TO %s`, schema),

		// Tasks table (original columns)
		fmt.Sprintf(`CREATE TABLE IF NOT EXISTS %s.tasks (
			id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
			title VARCHAR(255) NOT NULL,
			description TEXT,
			status VARCHAR(20) NOT NULL DEFAULT 'pending',
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
		)`, schema),

		// ── Schema evolution: add new columns to existing tables ──
		// These run safely even if the column already exists (IF NOT EXISTS)
		fmt.Sprintf(`ALTER TABLE %s.tasks ADD COLUMN IF NOT EXISTS priority INTEGER NOT NULL DEFAULT 0`, schema),
		fmt.Sprintf(`ALTER TABLE %s.tasks ADD COLUMN IF NOT EXISTS due_date TIMESTAMPTZ`, schema),
		fmt.Sprintf(`ALTER TABLE %s.tasks ADD COLUMN IF NOT EXISTS assigned_to UUID`, schema),
	}

	for _, q := range queries {
		if _, err := pool.Exec(ctx, q); err != nil {
			return fmt.Errorf("ensureSchema: %w", err)
		}
	}
	return nil
}
```

**Pattern**: Every time you add a new field to a struct AND use it in SQL queries, add a corresponding `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` line in `ensureSchema()`. This ensures the column exists regardless of whether the table was created before or after the column was added.

---

## Example 3: Many-to-Many Relationship

**User:** "Add tags to items (many-to-many)"

Add the junction table to `ensureSchema()` and use JOIN queries:

```
<guru-code>
<guru-write file_path="backend/main.go">
// Add to ensureSchema() queries:
fmt.Sprintf(`CREATE TABLE IF NOT EXISTS %s.tags (
	id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
	name VARCHAR(100) NOT NULL UNIQUE
)`, schema),

fmt.Sprintf(`CREATE TABLE IF NOT EXISTS %s.item_tags (
	item_id UUID NOT NULL REFERENCES %s.items(id) ON DELETE CASCADE,
	tag_id UUID NOT NULL REFERENCES %s.tags(id) ON DELETE CASCADE,
	PRIMARY KEY (item_id, tag_id)
)`, schema, schema, schema),
</guru-write>
</guru-code>
```

---

## Example 4: Querying with JOINs

```go
// Get item with all its tags
func getItemWithTags(c *gin.Context) {
	id := c.Param("id")
	schema := getSchema()

	var item Item
	err := pool.QueryRow(c.Request.Context(),
		fmt.Sprintf(`SELECT id, name, description, created_at, updated_at
		FROM %s.items WHERE id = $1`, schema), id).
		Scan(&item.ID, &item.Name, &item.Description, &item.CreatedAt, &item.UpdatedAt)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"success": false, "error": "Item not found"})
		return
	}

	rows, err := pool.Query(c.Request.Context(),
		fmt.Sprintf(`SELECT t.id, t.name FROM %s.tags t
		INNER JOIN %s.item_tags it ON it.tag_id = t.id
		WHERE it.item_id = $1`, schema, schema), id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": "Internal server error"})
		return
	}
	defer rows.Close()

	type Tag struct {
		ID   string `json:"id"`
		Name string `json:"name"`
	}
	tags := []Tag{}
	for rows.Next() {
		var tag Tag
		if err := rows.Scan(&tag.ID, &tag.Name); err != nil {
			continue
		}
		tags = append(tags, tag)
	}

	c.JSON(http.StatusOK, gin.H{"success": true, "data": gin.H{"item": item, "tags": tags}})
}
```

---

## pgx Query Patterns Reference

```go
// QueryRow — single row (returns error if not found)
var name string
err := pool.QueryRow(ctx, `SELECT name FROM items WHERE id = $1`, id).Scan(&name)

// Query — multiple rows
rows, err := pool.Query(ctx, `SELECT id, name FROM items ORDER BY created_at DESC`)
defer rows.Close()
for rows.Next() {
	var id, name string
	rows.Scan(&id, &name)
}

// Exec — INSERT/UPDATE/DELETE without returning rows
result, err := pool.Exec(ctx, `DELETE FROM items WHERE id = $1`, id)
rowsAffected := result.RowsAffected()

// INSERT with RETURNING — get the created row back
var item Item
err := pool.QueryRow(ctx,
	`INSERT INTO items (name, description) VALUES ($1, $2)
	RETURNING id, name, description, created_at, updated_at`,
	name, description).Scan(&item.ID, &item.Name, &item.Description, &item.CreatedAt, &item.UpdatedAt)

// UPDATE with RETURNING — get the updated row back
err := pool.QueryRow(ctx,
	`UPDATE items SET name = COALESCE($1, name), updated_at = NOW()
	WHERE id = $2
	RETURNING id, name, description, created_at, updated_at`,
	newName, id).Scan(&item.ID, &item.Name, &item.Description, &item.CreatedAt, &item.UpdatedAt)

// Parameterized queries — always use $1, $2, $3 placeholders
pool.Query(ctx, `SELECT * FROM items WHERE status = $1 AND user_id = $2`, status, userID)

// LIKE queries
pool.Query(ctx, `SELECT * FROM items WHERE name ILIKE $1`, "%"+search+"%")

// Pagination
pool.Query(ctx, `SELECT * FROM items ORDER BY created_at DESC LIMIT $1 OFFSET $2`, limit, offset)
```

## Common PostgreSQL Column Types

```sql
-- In CREATE TABLE IF NOT EXISTS statements:
id UUID PRIMARY KEY DEFAULT gen_random_uuid()
name VARCHAR(255) NOT NULL
description TEXT
count INTEGER NOT NULL DEFAULT 0
amount DECIMAL(10, 2)
is_active BOOLEAN NOT NULL DEFAULT false
created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
metadata JSONB DEFAULT '{}'
status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived'))
```
