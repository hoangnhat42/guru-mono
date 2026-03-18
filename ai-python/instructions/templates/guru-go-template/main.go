package main

import (
	"fmt"
	"log"
	"net/http"
	"os"
	"strconv"
	"strings"

	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

// ============================================================
// MODELS — define your GORM models here
// ============================================================

// Example:
// type Product struct {
// 	ID          uint      `json:"id" gorm:"primaryKey"`
// 	Name        string    `json:"name" gorm:"not null" binding:"required"`
// 	SKU         string    `json:"sku" gorm:"uniqueIndex"`
// 	Price       float64   `json:"price" gorm:"not null"`
// 	Stock       int       `json:"stock" gorm:"default:0"`
// 	Description string    `json:"description"`
// 	CreatedAt   time.Time `json:"created_at"`
// 	UpdatedAt   time.Time `json:"updated_at"`
// }

// ============================================================
// DATABASE
// ============================================================

var db *gorm.DB

func initDB() {
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		dsn = "host=host.docker.internal port=5432 user=guru password=guru123 dbname=guru_db sslmode=disable"
	}

	var err error
	db, err = gorm.Open(postgres.Open(dsn), &gorm.Config{})
	if err != nil {
		log.Fatalf("Failed to connect to database: %v", err)
	}

	// Schema isolation
	containerID := os.Getenv("CONTAINER_ID")
	if containerID != "" {
		schema := "project_" + strings.ReplaceAll(containerID, "-", "_")
		db.Exec(fmt.Sprintf("CREATE SCHEMA IF NOT EXISTS %s", schema))
		db.Exec(fmt.Sprintf("SET search_path TO %s", schema))
	}

	// AutoMigrate all models here:
	// db.AutoMigrate(&Product{}, &Customer{}, &Order{}, &OrderItem{})

	log.Println("Database connected and migrated")
}

// ============================================================
// API RESPONSE HELPERS
// ============================================================

type APIResponse struct {
	Success bool        `json:"success"`
	Data    interface{} `json:"data,omitempty"`
	Error   string      `json:"error,omitempty"`
	Meta    *Meta       `json:"meta,omitempty"`
}

type Meta struct {
	Total int64 `json:"total"`
	Page  int   `json:"page"`
	Limit int   `json:"limit"`
}

func respondSuccess(c *gin.Context, data interface{}) {
	c.JSON(http.StatusOK, APIResponse{Success: true, Data: data})
}

func respondError(c *gin.Context, code int, message string) {
	c.JSON(code, APIResponse{Success: false, Error: message})
}

func respondPaginated(c *gin.Context, data interface{}, total int64, page, limit int) {
	c.JSON(http.StatusOK, APIResponse{
		Success: true,
		Data:    data,
		Meta:    &Meta{Total: total, Page: page, Limit: limit},
	})
}

func parsePagination(c *gin.Context) (int, int) {
	page, _ := strconv.Atoi(c.DefaultQuery("page", "1"))
	limit, _ := strconv.Atoi(c.DefaultQuery("limit", "20"))
	if page < 1 {
		page = 1
	}
	if limit < 1 || limit > 100 {
		limit = 20
	}
	return page, limit
}

// ============================================================
// HANDLERS — implement your CRUD handlers here
// ============================================================

// Example:
// func getProducts(c *gin.Context) {
// 	page, limit := parsePagination(c)
// 	var products []Product
// 	var total int64
// 	db.Model(&Product{}).Count(&total)
// 	db.Offset((page - 1) * limit).Limit(limit).Order("created_at DESC").Find(&products)
// 	respondPaginated(c, products, total, page, limit)
// }

// ============================================================
// MAIN
// ============================================================

func main() {
	initDB()

	r := gin.Default()

	// CORS
	r.Use(cors.New(cors.Config{
		AllowOrigins:     []string{"*"},
		AllowMethods:     []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowHeaders:     []string{"Origin", "Content-Type", "Accept", "Authorization"},
		AllowCredentials: true,
	}))

	// Health check
	r.GET("/api/health", func(c *gin.Context) {
		respondSuccess(c, gin.H{"status": "ok"})
	})

	// Register your routes here:
	// api := r.Group("/api")
	// {
	// 	api.GET("/products", getProducts)
	// 	api.POST("/products", createProduct)
	// 	api.GET("/products/:id", getProduct)
	// 	api.PUT("/products/:id", updateProduct)
	// 	api.DELETE("/products/:id", deleteProduct)
	// }

	port := os.Getenv("PORT")
	if port == "" {
		port = "4000"
	}

	log.Printf("Server starting on port %s", port)
	r.Run(":" + port)
}
