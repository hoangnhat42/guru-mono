# Go Backend API Examples

## Multi-File Architecture — ALWAYS use this pattern

Go backends use a layered, multi-file structure. NEVER put everything in main.go.

---

## Example 1: Adding a new entity (Task)

Three new files + update main.go:

### db/migrations/001_create_tasks.sql
```sql
CREATE TABLE IF NOT EXISTS tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title VARCHAR(255) NOT NULL,
    status VARCHAR(50) NOT NULL DEFAULT 'todo',
    priority VARCHAR(50) NOT NULL DEFAULT 'medium',
    due_date TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
```

### models/task.go
```go
package models

import "time"

type Task struct {
    ID        string     `json:"id"`
    Title     string     `json:"title"`
    Status    string     `json:"status"`
    Priority  string     `json:"priority"`
    DueDate   *time.Time `json:"due_date,omitempty"`
    CreatedAt time.Time  `json:"created_at"`
    UpdatedAt time.Time  `json:"updated_at"`
}
```

### handlers/task_handler.go
```go
package handlers

import (
    "net/http"
    "time"

    "github.com/gin-gonic/gin"
    "github.com/jackc/pgx/v5/pgxpool"
    "{module}/models"
)

func RegisterTaskRoutes(rg *gin.RouterGroup, pool *pgxpool.Pool) {
    rg.GET("/tasks", listTasks(pool))
    rg.GET("/tasks/:id", getTask(pool))
    rg.POST("/tasks", createTask(pool))
    rg.PUT("/tasks/:id", updateTask(pool))
    rg.DELETE("/tasks/:id", deleteTask(pool))
}

func listTasks(pool *pgxpool.Pool) gin.HandlerFunc {
    return func(c *gin.Context) {
        status := c.Query("status")
        query := "SELECT id, title, status, priority, due_date, created_at, updated_at FROM tasks"
        args := []any{}
        if status != "" {
            query += " WHERE status = $1"
            args = append(args, status)
        }
        query += " ORDER BY created_at DESC"
        rows, err := pool.Query(c.Request.Context(), query, args...)
        if err != nil {
            c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
            return
        }
        defer rows.Close()
        tasks := []models.Task{}
        for rows.Next() {
            var t models.Task
            if err := rows.Scan(&t.ID, &t.Title, &t.Status, &t.Priority, &t.DueDate, &t.CreatedAt, &t.UpdatedAt); err != nil {
                continue
            }
            tasks = append(tasks, t)
        }
        c.JSON(http.StatusOK, gin.H{"items": tasks, "total": len(tasks)})
    }
}

func getTask(pool *pgxpool.Pool) gin.HandlerFunc {
    return func(c *gin.Context) {
        id := c.Param("id")
        var t models.Task
        err := pool.QueryRow(c.Request.Context(),
            "SELECT id, title, status, priority, due_date, created_at, updated_at FROM tasks WHERE id = $1", id,
        ).Scan(&t.ID, &t.Title, &t.Status, &t.Priority, &t.DueDate, &t.CreatedAt, &t.UpdatedAt)
        if err != nil {
            c.JSON(http.StatusNotFound, gin.H{"error": "not found"})
            return
        }
        c.JSON(http.StatusOK, t)
    }
}

func createTask(pool *pgxpool.Pool) gin.HandlerFunc {
    return func(c *gin.Context) {
        var input struct {
            Title    string     `json:"title"    binding:"required"`
            Status   string     `json:"status"`
            Priority string     `json:"priority"`
            DueDate  *time.Time `json:"due_date"`
        }
        if err := c.ShouldBindJSON(&input); err != nil {
            c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
            return
        }
        if input.Status == ""   { input.Status = "todo" }
        if input.Priority == "" { input.Priority = "medium" }

        var t models.Task
        err := pool.QueryRow(c.Request.Context(),
            `INSERT INTO tasks (title, status, priority, due_date)
             VALUES ($1, $2, $3, $4)
             RETURNING id, title, status, priority, due_date, created_at, updated_at`,
            input.Title, input.Status, input.Priority, input.DueDate,
        ).Scan(&t.ID, &t.Title, &t.Status, &t.Priority, &t.DueDate, &t.CreatedAt, &t.UpdatedAt)
        if err != nil {
            c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
            return
        }
        c.JSON(http.StatusCreated, t)
    }
}

func updateTask(pool *pgxpool.Pool) gin.HandlerFunc {
    return func(c *gin.Context) {
        id := c.Param("id")
        var input struct {
            Title    string     `json:"title"`
            Status   string     `json:"status"`
            Priority string     `json:"priority"`
            DueDate  *time.Time `json:"due_date"`
        }
        if err := c.ShouldBindJSON(&input); err != nil {
            c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
            return
        }
        _, err := pool.Exec(c.Request.Context(),
            `UPDATE tasks SET title=$1, status=$2, priority=$3, due_date=$4, updated_at=NOW()
             WHERE id=$5`,
            input.Title, input.Status, input.Priority, input.DueDate, id,
        )
        if err != nil {
            c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
            return
        }
        c.JSON(http.StatusOK, gin.H{"updated": true})
    }
}

func deleteTask(pool *pgxpool.Pool) gin.HandlerFunc {
    return func(c *gin.Context) {
        id := c.Param("id")
        _, err := pool.Exec(c.Request.Context(), "DELETE FROM tasks WHERE id = $1", id)
        if err != nil {
            c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
            return
        }
        c.JSON(http.StatusOK, gin.H{"deleted": true})
    }
}
```

### main.go (updated to register routes)
```go
package main

import (
    "log"
    "net/http"
    "os"
    "time"
    "context"
    "os/signal"
    "syscall"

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
        AllowMethods: []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
        AllowHeaders: []string{"Origin", "Content-Type", "Accept", "Authorization"},
        MaxAge:       12 * time.Hour,
    }))

    r.GET("/api/health", func(c *gin.Context) {
        c.JSON(http.StatusOK, gin.H{"status": "ok"})
    })

    api := r.Group("/api")
    handlers.RegisterTaskRoutes(api, pool)
    // Add more: handlers.RegisterCategoryRoutes(api, pool)

    port := os.Getenv("PORT")
    if port == "" { port = "8080" }
    srv := &http.Server{Addr: ":" + port, Handler: r}
    go func() {
        log.Printf("Server on :%s", port)
        if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
            log.Fatalf("listen: %v", err)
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

---

## Example 2: Adding a migration for schema evolution
```sql
-- db/migrations/002_add_category_to_tasks.sql
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS category_id UUID REFERENCES categories(id);
```

---

## Key Rules for Go Backend
1. ALL routes must be under `/api/` group
2. Use `pgxpool` — NEVER global `var db`; pass pool to handler constructors
3. ALWAYS parameterized queries (`$1, $2`) — NEVER string concatenation
4. Return `[]Entity{}` (empty slice) instead of `null` for list endpoints
5. `models/` contains structs only — no DB logic
6. `handlers/` contains handler functions only — each entity gets its own file
7. `main.go` wires everything — no business logic
8. Hot reload via Air is automatic — just save files and the server rebuilds
