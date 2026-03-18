# Full-Stack SaaS Generation Examples

## Example 1: Order Management System

### User Request
"Tao app quan ly don hang cho cua hang ban le"

### AI Analysis
- **Entities:** Product, Customer, Order, OrderItem
- **Relationships:** Order -> Customer (N:1), Order -> OrderItem (1:N), OrderItem -> Product (N:1)
- **Pages:** Dashboard, Products CRUD, Customers CRUD, Orders CRUD with detail view

---

### Backend: `main.go` (Complete)

```go
package main

import (
	"context"
	"fmt"
	"log"
	"net/http"
	"os"
	"strconv"
	"time"

	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/joho/godotenv"
)

var db *pgxpool.Pool

// --- Models ---

type Product struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	SKU       string    `json:"sku"`
	Price     float64   `json:"price"`
	Stock     int       `json:"stock"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

type Customer struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	Email     string    `json:"email"`
	Phone     string    `json:"phone"`
	Address   string    `json:"address"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

type Order struct {
	ID         string    `json:"id"`
	OrderNo    string    `json:"order_no"`
	CustomerID string    `json:"customer_id"`
	Status     string    `json:"status"`
	Total      float64   `json:"total"`
	Note       string    `json:"note"`
	CreatedAt  time.Time `json:"created_at"`
	UpdatedAt  time.Time `json:"updated_at"`
}

type OrderItem struct {
	ID        string  `json:"id"`
	OrderID   string  `json:"order_id"`
	ProductID string  `json:"product_id"`
	Quantity  int     `json:"quantity"`
	Price     float64 `json:"price"`
}

// --- Database ---

func ensureSchema() {
	if db == nil {
		return
	}
	ctx := context.Background()
	schema := os.Getenv("DATABASE_SCHEMA")
	if schema == "" {
		schema = "public"
	}

	queries := []string{
		fmt.Sprintf(`CREATE SCHEMA IF NOT EXISTS %s`, schema),
		fmt.Sprintf(`SET search_path TO %s`, schema),
		fmt.Sprintf(`CREATE TABLE IF NOT EXISTS %s.products (
			id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
			name VARCHAR(255) NOT NULL,
			sku VARCHAR(100) UNIQUE,
			price DECIMAL(10,2) NOT NULL DEFAULT 0,
			stock INTEGER NOT NULL DEFAULT 0,
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
		)`, schema),
		fmt.Sprintf(`CREATE TABLE IF NOT EXISTS %s.customers (
			id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
			name VARCHAR(255) NOT NULL,
			email VARCHAR(255) UNIQUE NOT NULL,
			phone VARCHAR(50) DEFAULT '',
			address TEXT DEFAULT '',
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
		)`, schema),
		fmt.Sprintf(`CREATE TABLE IF NOT EXISTS %s.orders (
			id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
			order_no VARCHAR(50) UNIQUE NOT NULL,
			customer_id UUID NOT NULL REFERENCES %s.customers(id),
			status VARCHAR(20) NOT NULL DEFAULT 'pending',
			total DECIMAL(10,2) NOT NULL DEFAULT 0,
			note TEXT DEFAULT '',
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
		)`, schema, schema),
		fmt.Sprintf(`CREATE TABLE IF NOT EXISTS %s.order_items (
			id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
			order_id UUID NOT NULL REFERENCES %s.orders(id) ON DELETE CASCADE,
			product_id UUID NOT NULL REFERENCES %s.products(id),
			quantity INTEGER NOT NULL DEFAULT 1,
			price DECIMAL(10,2) NOT NULL DEFAULT 0
		)`, schema, schema, schema),
	}

	for _, q := range queries {
		if _, err := db.Exec(ctx, q); err != nil {
			log.Printf("ensureSchema warning: %v", err)
		}
	}
}

// --- Helpers ---

func paginate(c *gin.Context) (int, int, int) {
	page, _ := strconv.Atoi(c.DefaultQuery("page", "1"))
	limit, _ := strconv.Atoi(c.DefaultQuery("limit", "20"))
	if page < 1 {
		page = 1
	}
	if limit < 1 || limit > 100 {
		limit = 20
	}
	offset := (page - 1) * limit
	return page, limit, offset
}

func generateOrderNo() string {
	return fmt.Sprintf("ORD-%d", time.Now().UnixMilli())
}

func getSchema() string {
	schema := os.Getenv("DATABASE_SCHEMA")
	if schema == "" {
		schema = "public"
	}
	return schema
}

// --- Main ---

func main() {
	_ = godotenv.Load()
	ctx := context.Background()

	dbURL := os.Getenv("DATABASE_URL")
	if dbURL != "" {
		schema := getSchema()
		config, err := pgxpool.ParseConfig(dbURL)
		if err == nil {
			config.ConnConfig.RuntimeParams["search_path"] = schema
			config.MaxConns = 5
			pool, err := pgxpool.NewWithConfig(ctx, config)
			if err == nil {
				db = pool
				defer db.Close()
				ensureSchema()
			}
		}
	}

	r := gin.Default()
	r.Use(cors.Default())

	// Health
	r.GET("/api/health", func(c *gin.Context) {
		c.JSON(200, gin.H{"status": "ok"})
	})

	// --- Products CRUD ---
	r.GET("/api/products", func(c *gin.Context) {
		schema := getSchema()
		page, limit, offset := paginate(c)
		var total int64
		db.QueryRow(c.Request.Context(),
			fmt.Sprintf(`SELECT COUNT(*) FROM %s.products`, schema)).Scan(&total)

		rows, err := db.Query(c.Request.Context(),
			fmt.Sprintf(`SELECT id, name, sku, price, stock, created_at, updated_at
			FROM %s.products ORDER BY created_at DESC LIMIT $1 OFFSET $2`, schema), limit, offset)
		if err != nil {
			c.JSON(500, gin.H{"error": "Internal server error"})
			return
		}
		defer rows.Close()

		items := []Product{}
		for rows.Next() {
			var p Product
			rows.Scan(&p.ID, &p.Name, &p.SKU, &p.Price, &p.Stock, &p.CreatedAt, &p.UpdatedAt)
			items = append(items, p)
		}
		c.JSON(200, gin.H{"items": items, "meta": gin.H{"total": total, "page": page, "limit": limit}})
	})

	r.POST("/api/products", func(c *gin.Context) {
		var input struct {
			Name  string  `json:"name" binding:"required"`
			SKU   string  `json:"sku"`
			Price float64 `json:"price" binding:"required,gt=0"`
			Stock int     `json:"stock"`
		}
		if err := c.ShouldBindJSON(&input); err != nil {
			c.JSON(400, gin.H{"error": err.Error()})
			return
		}
		schema := getSchema()
		var p Product
		err := db.QueryRow(c.Request.Context(),
			fmt.Sprintf(`INSERT INTO %s.products (name, sku, price, stock)
			VALUES ($1, $2, $3, $4)
			RETURNING id, name, sku, price, stock, created_at, updated_at`, schema),
			input.Name, input.SKU, input.Price, input.Stock).
			Scan(&p.ID, &p.Name, &p.SKU, &p.Price, &p.Stock, &p.CreatedAt, &p.UpdatedAt)
		if err != nil {
			c.JSON(500, gin.H{"error": err.Error()})
			return
		}
		c.JSON(201, p)
	})

	r.DELETE("/api/products/:id", func(c *gin.Context) {
		schema := getSchema()
		result, err := db.Exec(c.Request.Context(),
			fmt.Sprintf(`DELETE FROM %s.products WHERE id = $1`, schema), c.Param("id"))
		if err != nil || result.RowsAffected() == 0 {
			c.JSON(404, gin.H{"error": "Product not found"})
			return
		}
		c.JSON(200, gin.H{"message": "Deleted"})
	})

	// ... Customers CRUD, Orders CRUD follow the same pgx pattern

	port := os.Getenv("PORT")
	if port == "" {
		port = "4000"
	}
	log.Printf("Server running on :%s", port)
	r.Run(":" + port)
}
```

### Frontend Key Pages

**Dashboard.tsx pattern:**
- 4 stat cards: Products count, Customers count, Orders count, Revenue
- Recent orders table (last 5)
- Fetch from `/api/dashboard` using `api.get('/api/dashboard')`

**ProductList.tsx pattern:**
- DataTable with columns: Name, SKU, Price, Stock, Actions
- Search bar filtering by name
- Create/Edit dialog with form
- Delete confirmation dialog

**OrderList.tsx pattern:**
- DataTable with columns: OrderNo, Customer, Items count, Total, Status, Date
- Status filter tabs: All, Pending, Confirmed, Shipped, Delivered
- Click row -> order detail with items list

---

## Example 2: E-commerce Mini

### User Request
"Tao san thuong mai dien tu mini"

### AI Analysis
- **Entities:** Category, Product, CartItem, Order, OrderItem
- **Pages:** Home (featured), Catalog (with filters), Product detail, Cart, Checkout, Admin dashboard
- **Special:** Cart stored in localStorage, Checkout creates Order

### Key Differences from Order Management:
1. Public-facing storefront (no auth required for browsing)
2. Cart management in frontend state (localStorage)
3. Category -> Product hierarchy with filters
4. Image URL field on Product
5. Admin section separate from customer-facing pages

---

## Generation Checklist

When generating a full-stack SaaS app, follow this order:

### Backend Generation Order:
1. Models (plain Go structs with `json` tags)
2. `ensureSchema()` function with `CREATE TABLE IF NOT EXISTS` using pgx
3. `main()` -- DB connect with pgxpool, router setup
4. CORS middleware
5. Health endpoint
6. CRUD handlers for each entity (in dependency order) using pgx queries
7. Helper functions

### Frontend Generation Order:
1. `lib/api.ts` -- axios instance with baseURL from VITE_API_BASE
2. `types/index.ts` -- TypeScript interfaces matching Go structs
3. Layout component (Sidebar + Header)
4. Dashboard page
5. List pages for each entity
6. Form components for create/edit
7. `router.tsx` with createBrowserRouter route definitions
8. `App.tsx` with RouterProvider
9. `main.tsx` entry point

### Verification Steps:
1. `go build ./...` -- backend compiles
2. Check frontend imports resolve
3. Verify API URLs match between FE and BE
4. Confirm TypeScript types match Go models
