# Full-Stack SaaS Generation Examples

## Example 1: Order Management System

### User Request
"Tạo app quản lý đơn hàng cho cửa hàng bán lẻ"

### AI Analysis
- **Entities:** Product, Customer, Order, OrderItem
- **Relationships:** Order → Customer (N:1), Order → OrderItem (1:N), OrderItem → Product (N:1)
- **Pages:** Dashboard, Products CRUD, Customers CRUD, Orders CRUD with detail view

---

### Backend: `main.go` (Complete)

```go
package main

import (
	"fmt"
	"log"
	"net/http"
	"os"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

// ─── Models ───

type Product struct {
	ID        uint           `json:"id" gorm:"primaryKey"`
	Name      string         `json:"name" gorm:"not null" binding:"required"`
	SKU       string         `json:"sku" gorm:"uniqueIndex"`
	Price     float64        `json:"price" gorm:"not null" binding:"required,gt=0"`
	Stock     int            `json:"stock" gorm:"default:0"`
	CreatedAt time.Time      `json:"created_at"`
	UpdatedAt time.Time      `json:"updated_at"`
	DeletedAt gorm.DeletedAt `json:"-" gorm:"index"`
}

type Customer struct {
	ID        uint           `json:"id" gorm:"primaryKey"`
	Name      string         `json:"name" gorm:"not null" binding:"required"`
	Email     string         `json:"email" gorm:"uniqueIndex" binding:"required,email"`
	Phone     string         `json:"phone"`
	Address   string         `json:"address"`
	Orders    []Order        `json:"orders,omitempty" gorm:"foreignKey:CustomerID"`
	CreatedAt time.Time      `json:"created_at"`
	UpdatedAt time.Time      `json:"updated_at"`
	DeletedAt gorm.DeletedAt `json:"-" gorm:"index"`
}

type Order struct {
	ID         uint           `json:"id" gorm:"primaryKey"`
	OrderNo    string         `json:"order_no" gorm:"uniqueIndex;not null"`
	CustomerID uint           `json:"customer_id" binding:"required"`
	Customer   Customer       `json:"customer,omitempty" gorm:"foreignKey:CustomerID"`
	Status     string         `json:"status" gorm:"default:'pending'"`
	Total      float64        `json:"total" gorm:"default:0"`
	Note       string         `json:"note"`
	Items      []OrderItem    `json:"items,omitempty" gorm:"foreignKey:OrderID"`
	CreatedAt  time.Time      `json:"created_at"`
	UpdatedAt  time.Time      `json:"updated_at"`
	DeletedAt  gorm.DeletedAt `json:"-" gorm:"index"`
}

type OrderItem struct {
	ID        uint    `json:"id" gorm:"primaryKey"`
	OrderID   uint    `json:"order_id"`
	ProductID uint    `json:"product_id" binding:"required"`
	Product   Product `json:"product,omitempty" gorm:"foreignKey:ProductID"`
	Quantity  int     `json:"quantity" binding:"required,gt=0"`
	Price     float64 `json:"price" gorm:"not null"`
}

// ─── Database ───

func ensureSchema(db *gorm.DB) {
	schema := os.Getenv("DB_SCHEMA")
	if schema == "" {
		schema = "public"
	}
	db.Exec(fmt.Sprintf("CREATE SCHEMA IF NOT EXISTS %s", schema))
	db.Exec(fmt.Sprintf("SET search_path TO %s", schema))
}

// ─── Helpers ───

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

// ─── Main ───

func main() {
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		dsn = "host=localhost user=postgres password=postgres dbname=guru port=5432 sslmode=disable"
	}

	db, err := gorm.Open(postgres.Open(dsn), &gorm.Config{})
	if err != nil {
		log.Fatal("Failed to connect database:", err)
	}

	ensureSchema(db)
	db.AutoMigrate(&Product{}, &Customer{}, &Order{}, &OrderItem{})

	r := gin.Default()

	// CORS
	r.Use(func(c *gin.Context) {
		c.Header("Access-Control-Allow-Origin", "*")
		c.Header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		c.Header("Access-Control-Allow-Headers", "Content-Type, Authorization")
		if c.Request.Method == "OPTIONS" {
			c.AbortWithStatus(204)
			return
		}
		c.Next()
	})

	// Health
	r.GET("/api/health", func(c *gin.Context) {
		c.JSON(200, gin.H{"status": "ok"})
	})

	// Dashboard stats
	r.GET("/api/dashboard", func(c *gin.Context) {
		var productCount, customerCount, orderCount int64
		var totalRevenue float64
		db.Model(&Product{}).Count(&productCount)
		db.Model(&Customer{}).Count(&customerCount)
		db.Model(&Order{}).Count(&orderCount)
		db.Model(&Order{}).Where("status != ?", "cancelled").Select("COALESCE(SUM(total), 0)").Scan(&totalRevenue)

		c.JSON(200, gin.H{"data": gin.H{
			"products":  productCount,
			"customers": customerCount,
			"orders":    orderCount,
			"revenue":   totalRevenue,
		}})
	})

	// ─── Products CRUD ───
	r.GET("/api/products", func(c *gin.Context) {
		page, limit, offset := paginate(c)
		var total int64
		var items []Product
		q := db.Model(&Product{})
		if search := c.Query("search"); search != "" {
			q = q.Where("name ILIKE ?", "%"+search+"%")
		}
		q.Count(&total)
		q.Offset(offset).Limit(limit).Order("id DESC").Find(&items)
		c.JSON(200, gin.H{"data": items, "meta": gin.H{"total": total, "page": page, "limit": limit}})
	})

	r.GET("/api/products/:id", func(c *gin.Context) {
		var item Product
		if err := db.First(&item, c.Param("id")).Error; err != nil {
			c.JSON(404, gin.H{"error": "Product not found"})
			return
		}
		c.JSON(200, gin.H{"data": item})
	})

	r.POST("/api/products", func(c *gin.Context) {
		var item Product
		if err := c.ShouldBindJSON(&item); err != nil {
			c.JSON(400, gin.H{"error": err.Error()})
			return
		}
		if err := db.Create(&item).Error; err != nil {
			c.JSON(500, gin.H{"error": err.Error()})
			return
		}
		c.JSON(201, gin.H{"data": item})
	})

	r.PUT("/api/products/:id", func(c *gin.Context) {
		var item Product
		if err := db.First(&item, c.Param("id")).Error; err != nil {
			c.JSON(404, gin.H{"error": "Product not found"})
			return
		}
		if err := c.ShouldBindJSON(&item); err != nil {
			c.JSON(400, gin.H{"error": err.Error()})
			return
		}
		db.Save(&item)
		c.JSON(200, gin.H{"data": item})
	})

	r.DELETE("/api/products/:id", func(c *gin.Context) {
		if err := db.Delete(&Product{}, c.Param("id")).Error; err != nil {
			c.JSON(500, gin.H{"error": err.Error()})
			return
		}
		c.JSON(200, gin.H{"data": "deleted"})
	})

	// ─── Customers CRUD ───
	r.GET("/api/customers", func(c *gin.Context) {
		page, limit, offset := paginate(c)
		var total int64
		var items []Customer
		q := db.Model(&Customer{})
		if search := c.Query("search"); search != "" {
			q = q.Where("name ILIKE ? OR email ILIKE ?", "%"+search+"%", "%"+search+"%")
		}
		q.Count(&total)
		q.Offset(offset).Limit(limit).Order("id DESC").Find(&items)
		c.JSON(200, gin.H{"data": items, "meta": gin.H{"total": total, "page": page, "limit": limit}})
	})

	r.GET("/api/customers/:id", func(c *gin.Context) {
		var item Customer
		if err := db.Preload("Orders").First(&item, c.Param("id")).Error; err != nil {
			c.JSON(404, gin.H{"error": "Customer not found"})
			return
		}
		c.JSON(200, gin.H{"data": item})
	})

	r.POST("/api/customers", func(c *gin.Context) {
		var item Customer
		if err := c.ShouldBindJSON(&item); err != nil {
			c.JSON(400, gin.H{"error": err.Error()})
			return
		}
		if err := db.Create(&item).Error; err != nil {
			c.JSON(500, gin.H{"error": err.Error()})
			return
		}
		c.JSON(201, gin.H{"data": item})
	})

	r.PUT("/api/customers/:id", func(c *gin.Context) {
		var item Customer
		if err := db.First(&item, c.Param("id")).Error; err != nil {
			c.JSON(404, gin.H{"error": "Customer not found"})
			return
		}
		if err := c.ShouldBindJSON(&item); err != nil {
			c.JSON(400, gin.H{"error": err.Error()})
			return
		}
		db.Save(&item)
		c.JSON(200, gin.H{"data": item})
	})

	r.DELETE("/api/customers/:id", func(c *gin.Context) {
		if err := db.Delete(&Customer{}, c.Param("id")).Error; err != nil {
			c.JSON(500, gin.H{"error": err.Error()})
			return
		}
		c.JSON(200, gin.H{"data": "deleted"})
	})

	// ─── Orders CRUD ───
	r.GET("/api/orders", func(c *gin.Context) {
		page, limit, offset := paginate(c)
		var total int64
		var items []Order
		q := db.Model(&Order{})
		if status := c.Query("status"); status != "" {
			q = q.Where("status = ?", status)
		}
		q.Count(&total)
		q.Preload("Customer").Preload("Items").Preload("Items.Product").
			Offset(offset).Limit(limit).Order("id DESC").Find(&items)
		c.JSON(200, gin.H{"data": items, "meta": gin.H{"total": total, "page": page, "limit": limit}})
	})

	r.GET("/api/orders/:id", func(c *gin.Context) {
		var item Order
		if err := db.Preload("Customer").Preload("Items").Preload("Items.Product").
			First(&item, c.Param("id")).Error; err != nil {
			c.JSON(404, gin.H{"error": "Order not found"})
			return
		}
		c.JSON(200, gin.H{"data": item})
	})

	r.POST("/api/orders", func(c *gin.Context) {
		var input struct {
			CustomerID uint `json:"customer_id" binding:"required"`
			Note       string `json:"note"`
			Items      []struct {
				ProductID uint `json:"product_id" binding:"required"`
				Quantity  int  `json:"quantity" binding:"required,gt=0"`
			} `json:"items" binding:"required,min=1"`
		}
		if err := c.ShouldBindJSON(&input); err != nil {
			c.JSON(400, gin.H{"error": err.Error()})
			return
		}

		order := Order{
			OrderNo:    generateOrderNo(),
			CustomerID: input.CustomerID,
			Status:     "pending",
			Note:       input.Note,
		}

		var total float64
		for _, i := range input.Items {
			var product Product
			if err := db.First(&product, i.ProductID).Error; err != nil {
				c.JSON(400, gin.H{"error": fmt.Sprintf("Product %d not found", i.ProductID)})
				return
			}
			order.Items = append(order.Items, OrderItem{
				ProductID: i.ProductID,
				Quantity:  i.Quantity,
				Price:     product.Price,
			})
			total += product.Price * float64(i.Quantity)
		}
		order.Total = total

		if err := db.Create(&order).Error; err != nil {
			c.JSON(500, gin.H{"error": err.Error()})
			return
		}
		db.Preload("Customer").Preload("Items").Preload("Items.Product").First(&order, order.ID)
		c.JSON(201, gin.H{"data": order})
	})

	r.PUT("/api/orders/:id/status", func(c *gin.Context) {
		var input struct {
			Status string `json:"status" binding:"required,oneof=pending confirmed shipped delivered cancelled"`
		}
		if err := c.ShouldBindJSON(&input); err != nil {
			c.JSON(400, gin.H{"error": err.Error()})
			return
		}
		var order Order
		if err := db.First(&order, c.Param("id")).Error; err != nil {
			c.JSON(404, gin.H{"error": "Order not found"})
			return
		}
		db.Model(&order).Update("status", input.Status)
		c.JSON(200, gin.H{"data": order})
	})

	r.DELETE("/api/orders/:id", func(c *gin.Context) {
		if err := db.Delete(&Order{}, c.Param("id")).Error; err != nil {
			c.JSON(500, gin.H{"error": err.Error()})
			return
		}
		c.JSON(200, gin.H{"data": "deleted"})
	})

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
- Fetch from `/api/dashboard`

**ProductList.tsx pattern:**
- DataTable with columns: Name, SKU, Price, Stock, Actions
- Search bar filtering by name
- Create/Edit dialog with form
- Delete confirmation dialog

**OrderList.tsx pattern:**
- DataTable with columns: OrderNo, Customer, Items count, Total, Status, Date
- Status filter tabs: All, Pending, Confirmed, Shipped, Delivered
- Click row → order detail with items list

---

## Example 2: E-commerce Mini

### User Request
"Tạo sàn thương mại điện tử mini"

### AI Analysis
- **Entities:** Category, Product, CartItem, Order, OrderItem
- **Pages:** Home (featured), Catalog (with filters), Product detail, Cart, Checkout, Admin dashboard
- **Special:** Cart stored in localStorage, Checkout creates Order

### Key Differences from Order Management:
1. Public-facing storefront (no auth required for browsing)
2. Cart management in frontend state (localStorage)
3. Category → Product hierarchy with filters
4. Image URL field on Product
5. Admin section separate from customer-facing pages

---

## Generation Checklist

When generating a full-stack SaaS app, follow this order:

### Backend Generation Order:
1. Models (all structs with GORM tags)
2. `ensureSchema()` function
3. `main()` — DB connect, AutoMigrate, router setup
4. CORS middleware
5. Health endpoint
6. CRUD handlers for each entity (in dependency order)
7. Helper functions

### Frontend Generation Order:
1. `lib/api.ts` — API wrapper matching backend endpoints
2. `types/index.ts` — TypeScript interfaces matching Go structs
3. Layout component (Sidebar + Header)
4. Dashboard page
5. List pages for each entity
6. Form components for create/edit
7. App.tsx with routes
8. main.tsx entry point

### Verification Steps:
1. `go build ./...` — backend compiles
2. Check frontend imports resolve
3. Verify API URLs match between FE and BE
4. Confirm TypeScript types match Go models
