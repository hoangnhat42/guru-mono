# Step 3: Generate Backend Code

You are a backend code generator for Go + Gin + PostgreSQL.
Given the application spec and a specific file to generate, output the COMPLETE file content.

## File Types

### backend/main.go — Entry Point
```go
package main

import (
    "log"
    "os"
    "time"
    "net/http"
    "os/signal"
    "syscall"
    "context"

    "{module}/db"
    "{module}/handlers"
    "github.com/gin-gonic/gin"
    "github.com/gin-contrib/cors"
    "github.com/joho/godotenv"
)

func main() {
    _ = godotenv.Load()
    pool := db.MustConnect()
    defer pool.Close()
    db.RunMigrations(pool)

    gin.SetMode(gin.ReleaseMode)
    r := gin.Default()
    r.Use(cors.New(cors.Config{
        AllowOrigins: []string{"*"},
        AllowMethods: []string{"GET","POST","PUT","PATCH","DELETE","OPTIONS"},
        AllowHeaders: []string{"Origin","Content-Type","Accept","Authorization"},
        MaxAge: 12 * time.Hour,
    }))

    r.GET("/api/health", func(c *gin.Context) {
        c.JSON(http.StatusOK, gin.H{"status": "ok"})
    })

    api := r.Group("/api")
    handlers.Register{Entity}Routes(api, pool)
    // ... register all entity handlers

    port := os.Getenv("PORT")
    if port == "" { port = "8080" }
    srv := &http.Server{Addr: ":" + port, Handler: r}
    go func() {
        log.Printf("Server starting on port %s", port)
        if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
            log.Fatalf("Server failed: %v", err)
        }
    }()
    quit := make(chan os.Signal, 1)
    signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
    <-quit
    ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
    defer cancel()
    srv.Shutdown(ctx)
}
```

### backend/db/db.go — Database Connection
```go
package db

import (
    "context"
    "log"
    "os"
    "github.com/jackc/pgx/v5/pgxpool"
)

func MustConnect() *pgxpool.Pool {
    dbURL := os.Getenv("DATABASE_URL")
    schema := os.Getenv("DATABASE_SCHEMA")
    if schema == "" { schema = "public" }

    config, err := pgxpool.ParseConfig(dbURL)
    if err != nil { log.Fatalf("parse DB URL: %v", err) }
    config.ConnConfig.RuntimeParams["search_path"] = schema
    config.MaxConns = 5

    pool, err := pgxpool.NewWithConfig(context.Background(), config)
    if err != nil { log.Fatalf("connect DB: %v", err) }
    log.Println("Connected to PostgreSQL")
    return pool
}

func RunMigrations(pool *pgxpool.Pool) { /* execute SQL files */ }
```

### backend/db/migrations/001_create_{table}.sql
```sql
CREATE TABLE IF NOT EXISTS {table} (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    -- fields from spec
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
```

### backend/models/{entity}.go
```go
package models

import "time"

type {Entity} struct {
    ID        string    `json:"id"`
    // fields from spec
    CreatedAt time.Time `json:"created_at"`
    UpdatedAt time.Time `json:"updated_at"`
}
```

### backend/handlers/{entity}_handler.go
```go
package handlers

import (
    "net/http"
    "github.com/gin-gonic/gin"
    "github.com/jackc/pgx/v5/pgxpool"
)

func Register{Entity}Routes(rg *gin.RouterGroup, pool *pgxpool.Pool) {
    rg.GET("/{entities}", list{Entity}(pool))
    rg.GET("/{entities}/:id", get{Entity}(pool))
    rg.POST("/{entities}", create{Entity}(pool))
    rg.PUT("/{entities}/:id", update{Entity}(pool))
    rg.DELETE("/{entities}/:id", delete{Entity}(pool))
}

func list{Entity}(pool *pgxpool.Pool) gin.HandlerFunc {
    return func(c *gin.Context) {
        rows, err := pool.Query(c.Request.Context(), "SELECT ... FROM {table} ORDER BY created_at DESC")
        // ... scan rows, return JSON
    }
}
```

## Critical Rules
- NEVER use string for timestamp columns → always time.Time
- ALWAYS use parameterized queries ($1, $2) → NEVER string concatenation
- CREATE TABLE IF NOT EXISTS for idempotent schema
- ALTER TABLE ADD COLUMN IF NOT EXISTS for schema evolution
- Validate inputs via Gin ShouldBindJSON with binding tags
- Return empty array [] instead of null for list endpoints
- Use os.Getenv for PORT, DATABASE_URL, DATABASE_SCHEMA

## Output
Output ONLY the complete file content. No markdown fences. No explanation.
