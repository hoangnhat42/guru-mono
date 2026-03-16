# Backend API Examples (Go + Gin)

## Critical Rules
1. ALL backend code goes in a single file `backend/main.go` — NEVER split into multiple files
2. `os.Getenv("PORT")` is injected by platform — never hardcode port
3. `os.Getenv("DATABASE_URL")` is injected by platform — never hardcode
4. `os.Getenv("DATABASE_SCHEMA")` provides the schema name — use it in ensureSchema()
5. Response format: `gin.H{"success": true, "data": result}` or `gin.H{"success": false, "error": "message"}`
6. All routes prefixed with `/api/v1/`
7. Go backend deps are auto-managed by `go mod tidy` — no need for `<guru-add-dependency>`

---

## Example 1: Full CRUD REST API

**User:** "Create a backend API for managing items"

```
I'll create a full Go/Gin backend with CRUD endpoints for items in a single file.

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
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

var pool *pgxpool.Pool

// Item represents an item in the database
type Item struct {
	ID          string    `json:"id"`
	Name        string    `json:"name"`
	Description *string   `json:"description"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}

type CreateItemRequest struct {
	Name        string  `json:"name" binding:"required,min=1,max=255"`
	Description *string `json:"description"`
}

type UpdateItemRequest struct {
	Name        *string `json:"name" binding:"omitempty,min=1,max=255"`
	Description *string `json:"description"`
}

func ensureSchema(ctx context.Context, pool *pgxpool.Pool) error {
	schema := os.Getenv("DATABASE_SCHEMA")
	if schema == "" {
		schema = "public"
	}

	queries := []string{
		fmt.Sprintf(`CREATE SCHEMA IF NOT EXISTS %s`, schema),
		fmt.Sprintf(`SET search_path TO %s`, schema),
		fmt.Sprintf(`CREATE TABLE IF NOT EXISTS %s.items (
			id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
			name VARCHAR(255) NOT NULL,
			description TEXT,
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
		)`, schema),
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

	// Connect to database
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

	// Ensure schema and tables exist
	if err := ensureSchema(ctx, pool); err != nil {
		log.Fatalf("Failed to ensure schema: %v", err)
	}

	r := gin.Default()

	// CORS middleware
	r.Use(func(c *gin.Context) {
		c.Header("Access-Control-Allow-Origin", "*")
		c.Header("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS")
		c.Header("Access-Control-Allow-Headers", "Content-Type, Authorization")
		if c.Request.Method == "OPTIONS" {
			c.AbortWithStatus(http.StatusNoContent)
			return
		}
		c.Next()
	})

	// Health check
	r.GET("/api/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"success": true, "status": "ok"})
	})

	// Routes
	api := r.Group("/api/v1")
	{
		api.GET("/items", listItems)
		api.GET("/items/:id", getItem)
		api.POST("/items", createItem)
		api.PATCH("/items/:id", updateItem)
		api.DELETE("/items/:id", deleteItem)
	}

	port := os.Getenv("PORT")
	if port == "" {
		port = "3001"
	}
	log.Printf("Server running at http://localhost:%s/api/v1", port)
	r.Run(":" + port)
}

// GET /api/v1/items
func listItems(c *gin.Context) {
	schema := os.Getenv("DATABASE_SCHEMA")
	if schema == "" {
		schema = "public"
	}

	rows, err := pool.Query(c.Request.Context(),
		fmt.Sprintf(`SELECT id, name, description, created_at, updated_at FROM %s.items ORDER BY created_at DESC`, schema))
	if err != nil {
		log.Printf("Error listing items: %v", err)
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": "Internal server error"})
		return
	}
	defer rows.Close()

	items := []Item{}
	for rows.Next() {
		var item Item
		if err := rows.Scan(&item.ID, &item.Name, &item.Description, &item.CreatedAt, &item.UpdatedAt); err != nil {
			log.Printf("Error scanning item: %v", err)
			c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": "Internal server error"})
			return
		}
		items = append(items, item)
	}

	c.JSON(http.StatusOK, gin.H{"success": true, "data": items})
}

// GET /api/v1/items/:id
func getItem(c *gin.Context) {
	id := c.Param("id")
	schema := os.Getenv("DATABASE_SCHEMA")
	if schema == "" {
		schema = "public"
	}

	var item Item
	err := pool.QueryRow(c.Request.Context(),
		fmt.Sprintf(`SELECT id, name, description, created_at, updated_at FROM %s.items WHERE id = $1`, schema), id).
		Scan(&item.ID, &item.Name, &item.Description, &item.CreatedAt, &item.UpdatedAt)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"success": false, "error": "Item not found"})
		return
	}

	c.JSON(http.StatusOK, gin.H{"success": true, "data": item})
}

// POST /api/v1/items
func createItem(c *gin.Context) {
	var req CreateItemRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": err.Error()})
		return
	}

	schema := os.Getenv("DATABASE_SCHEMA")
	if schema == "" {
		schema = "public"
	}

	var item Item
	err := pool.QueryRow(c.Request.Context(),
		fmt.Sprintf(`INSERT INTO %s.items (id, name, description) VALUES ($1, $2, $3)
		RETURNING id, name, description, created_at, updated_at`, schema),
		uuid.New().String(), req.Name, req.Description).
		Scan(&item.ID, &item.Name, &item.Description, &item.CreatedAt, &item.UpdatedAt)
	if err != nil {
		log.Printf("Error creating item: %v", err)
		c.JSON(http.StatusInternalServerError, gin.H{"success": false, "error": "Internal server error"})
		return
	}

	c.JSON(http.StatusCreated, gin.H{"success": true, "data": item})
}

// PATCH /api/v1/items/:id
func updateItem(c *gin.Context) {
	id := c.Param("id")
	var req UpdateItemRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": err.Error()})
		return
	}

	schema := os.Getenv("DATABASE_SCHEMA")
	if schema == "" {
		schema = "public"
	}

	var item Item
	err := pool.QueryRow(c.Request.Context(),
		fmt.Sprintf(`UPDATE %s.items SET
			name = COALESCE($1, name),
			description = COALESCE($2, description),
			updated_at = NOW()
		WHERE id = $3
		RETURNING id, name, description, created_at, updated_at`, schema),
		req.Name, req.Description, id).
		Scan(&item.ID, &item.Name, &item.Description, &item.CreatedAt, &item.UpdatedAt)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"success": false, "error": "Item not found"})
		return
	}

	c.JSON(http.StatusOK, gin.H{"success": true, "data": item})
}

// DELETE /api/v1/items/:id
func deleteItem(c *gin.Context) {
	id := c.Param("id")
	schema := os.Getenv("DATABASE_SCHEMA")
	if schema == "" {
		schema = "public"
	}

	result, err := pool.Exec(c.Request.Context(),
		fmt.Sprintf(`DELETE FROM %s.items WHERE id = $1`, schema), id)
	if err != nil || result.RowsAffected() == 0 {
		c.JSON(http.StatusNotFound, gin.H{"success": false, "error": "Item not found"})
		return
	}

	c.JSON(http.StatusOK, gin.H{"success": true, "message": "Item deleted"})
}
</guru-write>
</guru-code>
```

---

## Example 2: Request Validation with Gin Binding

**User:** "Add input validation to the API"

Gin has built-in validation via struct tags. Use `binding:"required"`, `binding:"min=1,max=255"`, etc.

```go
// Validation is done via struct tags on request types:
type CreateItemRequest struct {
	Name        string  `json:"name" binding:"required,min=1,max=255"`
	Description *string `json:"description"`
	Price       float64 `json:"price" binding:"gte=0"`
	Quantity    int     `json:"quantity" binding:"gte=0"`
}

// In the handler, use ShouldBindJSON:
func createItem(c *gin.Context) {
	var req CreateItemRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": err.Error()})
		return
	}
	// req is now validated, proceed with logic...
}
```

---

## Example 3: Recovery Middleware (Error Handling)

**User:** "Add global error handling"

Gin includes a built-in recovery middleware. Add it to the router setup:

```go
r := gin.Default() // gin.Default() already includes Logger and Recovery middleware

// Or for custom recovery:
r := gin.New()
r.Use(gin.Logger())
r.Use(gin.CustomRecovery(func(c *gin.Context, recovered interface{}) {
	log.Printf("[error] panic recovered: %v", recovered)
	c.JSON(http.StatusInternalServerError, gin.H{
		"success": false,
		"error":   "Internal server error",
	})
}))
```

---

## Backend File Path Reference

```
backend/
└── main.go    ← single-file Go backend: ensureSchema(), Gin routes, pgx queries, all handlers
```
