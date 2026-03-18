# Full-Stack SaaS Application Architecture Guide

## Overview
This document provides architectural patterns for generating production-ready SaaS applications using Go (Gin + GORM) backend and React 19 (Vite + shadcn/ui) frontend with PostgreSQL 16.

---

## 1. Backend Architecture (Go / Gin / GORM)

### Single-File Pattern (`main.go`)
All backend code lives in a single `main.go` file for simplicity and hot-reload compatibility with Air.

```
main.go structure:
├── package main
├── import block
├── GORM Models (structs with gorm tags)
├── ensureSchema() — creates project-specific DB schema
├── main() — entry point
│   ├── DB connection (GORM + PostgreSQL)
│   ├── AutoMigrate all models
│   ├── Gin router setup
│   ├── CORS middleware
│   ├── Route registration
│   └── r.Run(":4000")
├── Handler functions (CRUD for each entity)
└── Helper functions (pagination, error response)
```

### GORM Model Patterns

**Basic Entity:**
```go
type Product struct {
    ID          uint           `json:"id" gorm:"primaryKey"`
    Name        string         `json:"name" gorm:"not null" binding:"required"`
    Description string         `json:"description"`
    Price       float64        `json:"price" gorm:"not null" binding:"required,gt=0"`
    Stock       int            `json:"stock" gorm:"default:0"`
    CategoryID  *uint          `json:"category_id"`
    Category    *Category      `json:"category,omitempty" gorm:"foreignKey:CategoryID"`
    CreatedAt   time.Time      `json:"created_at"`
    UpdatedAt   time.Time      `json:"updated_at"`
    DeletedAt   gorm.DeletedAt `json:"-" gorm:"index"`
}
```

**Relationships:**
- One-to-Many: Parent has `[]Child`, Child has `ParentID uint`
- Many-to-Many: Use `gorm:"many2many:join_table_name"`
- Always use pointer for optional foreign keys: `*uint`
- Use `gorm:"foreignKey:FieldName"` to specify FK explicitly

### API Response Format
```go
type APIResponse struct {
    Data    interface{} `json:"data"`
    Error   string      `json:"error,omitempty"`
    Meta    *Meta       `json:"meta,omitempty"`
}

type Meta struct {
    Total int64 `json:"total"`
    Page  int   `json:"page"`
    Limit int   `json:"limit"`
}
```

### Pagination Pattern
```go
func paginate(c *gin.Context) (int, int) {
    page, _ := strconv.Atoi(c.DefaultQuery("page", "1"))
    limit, _ := strconv.Atoi(c.DefaultQuery("limit", "20"))
    if page < 1 { page = 1 }
    if limit < 1 || limit > 100 { limit = 20 }
    return page, limit
}
// Usage: db.Offset((page-1)*limit).Limit(limit).Find(&items)
```

### CRUD Handler Pattern
Each entity needs 5 handlers:
1. `GET /api/{entities}` — List with pagination + optional filters
2. `GET /api/{entities}/:id` — Get by ID with preloaded relations
3. `POST /api/{entities}` — Create with validation
4. `PUT /api/{entities}/:id` — Update (partial)
5. `DELETE /api/{entities}/:id` — Soft delete

### Error Handling
```go
func errorResponse(c *gin.Context, status int, msg string) {
    c.JSON(status, gin.H{"error": msg, "data": nil})
}
// 400 for validation, 404 for not found, 500 for server errors
```

### CORS Configuration
```go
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
```

---

## 2. Frontend Architecture (React 19 / Vite / shadcn/ui)

### Project Structure
```
src/
├── main.tsx              # Entry point with RouterProvider
├── App.tsx               # Route definitions
├── index.css             # Tailwind directives
├── lib/
│   ├── utils.ts          # cn() helper
│   └── api.ts            # Axios/fetch wrapper
├── components/
│   ├── ui/               # shadcn/ui components
│   ├── layout/           # Header, Sidebar, Footer
│   └── shared/           # DataTable, FormField, etc.
├── pages/
│   ├── Dashboard.tsx     # Overview with stats cards
│   ├── {Entity}List.tsx  # Table with CRUD actions
│   └── {Entity}Form.tsx  # Create/Edit form
└── types/
    └── index.ts          # TypeScript interfaces matching backend models
```

### API Layer Pattern
```typescript
const API_BASE = '/api';

async function apiRequest<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${url}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Request failed');
  }
  return res.json();
}

// Usage:
// const { data, meta } = await apiRequest<{data: Product[], meta: Meta}>('/products?page=1');
```

### Page Patterns

**Dashboard:** Stats cards (total counts) + recent items table + quick actions
**List Page:** DataTable with columns, search/filter, pagination, create/edit/delete actions
**Form Page:** shadcn Form with validation, create and edit modes, toast notifications

### Component Library (shadcn/ui)
Required components for SaaS:
- `Button`, `Input`, `Label`, `Textarea` — form basics
- `Table`, `TableHeader`, `TableRow`, `TableCell` — data display
- `Card`, `CardHeader`, `CardContent` — layout
- `Dialog`, `AlertDialog` — modals
- `Select`, `Badge`, `Tabs` — navigation
- `Toast` / `Sonner` — notifications

### Routing Pattern (React Router v7)
```tsx
<Routes>
  <Route path="/" element={<Layout />}>
    <Route index element={<Dashboard />} />
    <Route path="products" element={<ProductList />} />
    <Route path="products/new" element={<ProductForm />} />
    <Route path="products/:id" element={<ProductForm />} />
    <Route path="orders" element={<OrderList />} />
    <Route path="orders/:id" element={<OrderDetail />} />
  </Route>
</Routes>
```

---

## 3. Database Patterns (PostgreSQL + GORM)

### Schema Isolation
Each project uses a separate PostgreSQL schema:
```go
func ensureSchema(db *gorm.DB, schemaName string) {
    db.Exec("CREATE SCHEMA IF NOT EXISTS " + schemaName)
    db.Exec("SET search_path TO " + schemaName)
}
```

### Migration Strategy
GORM AutoMigrate handles schema changes:
```go
db.AutoMigrate(&Product{}, &Category{}, &Order{}, &OrderItem{})
```

### Seed Data Pattern
```go
func seedData(db *gorm.DB) {
    var count int64
    db.Model(&Category{}).Count(&count)
    if count == 0 {
        categories := []Category{
            {Name: "Electronics"},
            {Name: "Clothing"},
        }
        db.Create(&categories)
    }
}
```

---

## 4. Multi-Entity Relationship Patterns

### One-to-Many: Category → Products
```go
// Backend
type Category struct { ID uint; Name string; Products []Product }
type Product struct { ID uint; Name string; CategoryID uint; Category Category }

// Frontend: dropdown select for CategoryID
```

### One-to-Many: Order → OrderItems
```go
type Order struct { ID uint; CustomerName string; Total float64; Items []OrderItem }
type OrderItem struct { ID uint; OrderID uint; ProductID uint; Quantity int; Price float64 }
```

### Many-to-Many: Product ↔ Tags
```go
type Product struct { Tags []Tag `gorm:"many2many:product_tags"` }
type Tag struct { Products []Product `gorm:"many2many:product_tags"` }
```

---

## 5. Full-Stack Consistency Rules

1. **Type Sync:** TypeScript interfaces MUST match Go structs (field names, types)
2. **API Contract:** Frontend fetch URLs MUST match backend route definitions
3. **Validation:** Use both Gin binding tags (server) AND form validation (client)
4. **Error Format:** Always `{"data": ..., "error": "..."}` — frontend expects this shape
5. **Pagination:** Backend returns `{data: [], meta: {total, page, limit}}` — frontend renders page controls from meta
