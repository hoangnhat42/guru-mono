# Go Backend API Examples

## Example 1: Complete CRUD API
When user asks to create an API with Go backend:

```
<guru-write file_path="backend/main.go">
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

    dbURL := os.Getenv("DATABASE_URL")
    if dbURL != "" {
        schema := os.Getenv("DATABASE_SCHEMA")
        if schema == "" { schema = "public" }

        config, _ := pgxpool.ParseConfig(dbURL)
        config.ConnConfig.RuntimeParams["search_path"] = schema
        config.MaxConns = 5

        pool, err := pgxpool.NewWithConfig(context.Background(), config)
        if err == nil {
            db = pool
            defer db.Close()
            ensureSchema()
        }
    }

    r := gin.Default()
    r.Use(cors.Default())

    api := r.Group("/api")
    {
        api.GET("/health", healthCheck)
        api.GET("/products", listProducts)
        api.POST("/products", createProduct)
        api.PUT("/products/:id", updateProduct)
        api.DELETE("/products/:id", deleteProduct)
    }

    port := os.Getenv("PORT")
    if port == "" { port = "8080" }
    r.Run(":" + port)
}

func ensureSchema() {
    _, _ = db.Exec(context.Background(), `
        CREATE TABLE IF NOT EXISTS products (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            name VARCHAR(255) NOT NULL,
            price DECIMAL(10,2) DEFAULT 0,
            description TEXT DEFAULT '',
            created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        )
    `)
}

// ... handlers ...
</guru-write>
```

## Example 2: Adding a new endpoint to Go backend
When user wants to add a feature to existing Go backend:

```
<guru-write file_path="backend/main.go">
// Full updated main.go with new routes added to the api group
</guru-write>
```

## Example 3: Go backend with multiple tables
```
<guru-write file_path="backend/main.go">
func ensureSchema() {
    ctx := context.Background()
    _, _ = db.Exec(ctx, `
        CREATE TABLE IF NOT EXISTS categories (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            name VARCHAR(100) UNIQUE NOT NULL
        );
        CREATE TABLE IF NOT EXISTS products (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            category_id UUID REFERENCES categories(id),
            name VARCHAR(255) NOT NULL,
            price DECIMAL(10,2) NOT NULL,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );
    `)
}
</guru-write>
```

## Key Rules for Go Backend
1. ALL routes must be under `/api/` group
2. Always use `gin.H{}` for JSON responses
3. Use `pgxpool` for database connections (already set up in template)
4. Database schema is auto-isolated per project — no need to worry about conflicts
5. Hot reload via Air is automatic — just save files and the server rebuilds
6. Keep all code in `main.go` for simple projects, use `internal/` packages for complex ones
