package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/joho/godotenv"
)

var db *pgxpool.Pool

func main() {
	_ = godotenv.Load()

	// Database connection
	dbURL := os.Getenv("DATABASE_URL")
	if dbURL != "" {
		schema := os.Getenv("DATABASE_SCHEMA")
		if schema == "" {
			schema = "public"
		}

		config, err := pgxpool.ParseConfig(dbURL)
		if err != nil {
			log.Printf("Warning: Could not parse DATABASE_URL: %v", err)
		} else {
			config.ConnConfig.RuntimeParams["search_path"] = schema
			config.MaxConns = 5

			pool, err := pgxpool.NewWithConfig(context.Background(), config)
			if err != nil {
				log.Printf("Warning: Could not connect to database: %v", err)
			} else {
				db = pool
				defer db.Close()
				log.Println("Connected to PostgreSQL")
				ensureSchema()
			}
		}
	}

	// Gin router
	gin.SetMode(gin.ReleaseMode)
	r := gin.Default()

	// CORS
	r.Use(cors.New(cors.Config{
		AllowOrigins:     []string{"*"},
		AllowMethods:     []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowHeaders:     []string{"Origin", "Content-Type", "Accept", "Authorization"},
		ExposeHeaders:    []string{"Content-Length"},
		AllowCredentials: true,
		MaxAge:           12 * time.Hour,
	}))

	// Health check
	r.GET("/api/health", func(c *gin.Context) {
		status := gin.H{"status": "ok", "time": time.Now().Format(time.RFC3339)}
		if db != nil {
			if err := db.Ping(c.Request.Context()); err != nil {
				status["database"] = "disconnected"
			} else {
				status["database"] = "connected"
			}
		}
		c.JSON(http.StatusOK, status)
	})

	// Example CRUD routes
	api := r.Group("/api")
	{
		api.GET("/items", getItems)
		api.GET("/items/:id", getItem)
		api.POST("/items", createItem)
		api.PUT("/items/:id", updateItem)
		api.DELETE("/items/:id", deleteItem)
	}

	// Start server
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}

	srv := &http.Server{
		Addr:    ":" + port,
		Handler: r,
	}

	go func() {
		log.Printf("Server starting on port %s", port)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("Server failed: %v", err)
		}
	}()

	// Graceful shutdown
	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit
	log.Println("Shutting down server...")

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := srv.Shutdown(ctx); err != nil {
		log.Fatal("Server forced to shutdown:", err)
	}
	log.Println("Server exited")
}

// --- Handlers ---

type Item struct {
	ID          string    `json:"id"`
	Name        string    `json:"name"`
	Description string    `json:"description"`
	CreatedAt   time.Time `json:"created_at"`
}

func getItems(c *gin.Context) {
	if db == nil {
		c.JSON(http.StatusOK, gin.H{"items": []Item{}, "message": "Database not connected"})
		return
	}

	rows, err := db.Query(c.Request.Context(),
		"SELECT id, name, description, created_at FROM items ORDER BY created_at DESC")
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	defer rows.Close()

	var items []Item
	for rows.Next() {
		var item Item
		if err := rows.Scan(&item.ID, &item.Name, &item.Description, &item.CreatedAt); err != nil {
			continue
		}
		items = append(items, item)
	}

	if items == nil {
		items = []Item{}
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

func getItem(c *gin.Context) {
	id := c.Param("id")
	if db == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "Database not connected"})
		return
	}

	var item Item
	err := db.QueryRow(c.Request.Context(),
		"SELECT id, name, description, created_at FROM items WHERE id = $1", id).
		Scan(&item.ID, &item.Name, &item.Description, &item.CreatedAt)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Item not found"})
		return
	}

	c.JSON(http.StatusOK, item)
}

func createItem(c *gin.Context) {
	var input struct {
		Name        string `json:"name" binding:"required"`
		Description string `json:"description"`
	}
	if err := c.ShouldBindJSON(&input); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	if db == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "Database not connected"})
		return
	}

	var item Item
	err := db.QueryRow(c.Request.Context(),
		`INSERT INTO items (name, description) VALUES ($1, $2)
		 RETURNING id, name, description, created_at`,
		input.Name, input.Description).
		Scan(&item.ID, &item.Name, &item.Description, &item.CreatedAt)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusCreated, item)
}

func updateItem(c *gin.Context) {
	id := c.Param("id")
	var input struct {
		Name        string `json:"name"`
		Description string `json:"description"`
	}
	if err := c.ShouldBindJSON(&input); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	if db == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "Database not connected"})
		return
	}

	var item Item
	err := db.QueryRow(c.Request.Context(),
		`UPDATE items SET name = COALESCE(NULLIF($1, ''), name),
		 description = COALESCE(NULLIF($2, ''), description)
		 WHERE id = $3 RETURNING id, name, description, created_at`,
		input.Name, input.Description, id).
		Scan(&item.ID, &item.Name, &item.Description, &item.CreatedAt)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Item not found"})
		return
	}

	c.JSON(http.StatusOK, item)
}

func deleteItem(c *gin.Context) {
	id := c.Param("id")
	if db == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "Database not connected"})
		return
	}

	result, err := db.Exec(c.Request.Context(), "DELETE FROM items WHERE id = $1", id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	if result.RowsAffected() == 0 {
		c.JSON(http.StatusNotFound, gin.H{"error": "Item not found"})
		return
	}

	c.JSON(http.StatusOK, gin.H{"message": "Item deleted"})
}

// InitDB creates required tables if they don't exist
func init() {
	// This will be called after main() sets up the db connection
	// The AI can modify this to create the schema it needs
}

func ensureSchema() {
	if db == nil {
		return
	}

	ctx := context.Background()
	_, err := db.Exec(ctx, `
		CREATE TABLE IF NOT EXISTS items (
			id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
			name VARCHAR(255) NOT NULL,
			description TEXT DEFAULT '',
			created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
		)
	`)
	if err != nil {
		log.Printf("Warning: Could not create items table: %v", err)
	} else {
		log.Println("Database schema ensured")
	}
}
