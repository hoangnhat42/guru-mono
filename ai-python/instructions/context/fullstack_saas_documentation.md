# Full-Stack SaaS Application Architecture Guide

## Overview
This document provides architectural patterns for generating beautiful **frontend-first** SaaS applications using React 19 (Vite + shadcn/ui) with optional Go (Gin + pgx) backend and PostgreSQL 16. The frontend is always generated first with realistic mock data. Backend persistence is added only when the user requests it.

---

## 1. Frontend Architecture (React 19 / Vite / shadcn/ui)

### Project Structure
```
src/
├── main.tsx              # Entry point with providers
├── App.tsx               # RouterProvider
├── router.tsx            # createBrowserRouter route definitions
├── index.css             # Tailwind directives
├── lib/
│   ├── utils.ts          # cn() helper
│   ├── api.ts            # Axios instance with VITE_API_BASE baseURL (for when backend is added)
│   └── mock-data.ts      # Centralized mock data arrays (optional — can be inline)
├── types/
│   └── index.ts          # TypeScript interfaces for all entities
├── components/
│   ├── ui/               # shadcn/ui components (READ-ONLY)
│   ├── layout/           # Header, Sidebar, Footer
│   └── shared/           # DataTable, FormField, etc.
└── pages/
    ├── Dashboard.tsx     # Overview with stats cards + charts (mock data)
    ├── {Entity}List.tsx  # Table with CRUD actions (local state)
    └── {Entity}Form.tsx  # Create/Edit form (local state)
```

### API Layer Pattern
```typescript
// src/lib/api.ts — pre-configured axios instance (used when backend is added)
import axios from 'axios'

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE ?? '',
  headers: { 'Content-Type': 'application/json' },
})

export default api

// When backend exists:
// import api from '@/lib/api'
// const { data } = await api.get('/api/products?page=1')
```

### Page Patterns

**Dashboard:** Stats cards computed from mock data + recharts charts with mock chart data + recent items table
**List Page:** DataTable with columns, search/filter on local state, pagination, create/edit/delete actions
**Form Page:** shadcn Form with validation, create and edit modes, toast notifications, adds to local state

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
// src/router.tsx
import { createBrowserRouter } from 'react-router-dom'

export const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { index: true, element: <Dashboard /> },
      { path: 'products', element: <ProductList /> },
      { path: 'products/new', element: <ProductForm /> },
      { path: 'products/:id', element: <ProductForm /> },
      { path: 'orders', element: <OrderList /> },
      { path: 'orders/:id', element: <OrderDetail /> },
    ],
  },
], {
  basename: import.meta.env.BASE_URL,
})
```

---

## 2. Frontend Mock Data Patterns

Mock data makes the UI come alive immediately. Users see how the app looks with real content, not empty screens.

### Entity Mock Data
```typescript
// src/types/index.ts
export interface Product {
  id: string
  name: string
  sku: string
  price: number
  stock: number
  category: string
  createdAt: string
  updatedAt: string
}

// src/lib/mock-data.ts (or inline in components)
export const MOCK_PRODUCTS: Product[] = [
  { id: '1', name: 'Wireless Headphones', sku: 'WH-001', price: 79.99, stock: 42, category: 'Electronics', createdAt: '2024-01-15', updatedAt: '2024-01-15' },
  { id: '2', name: 'USB-C Hub', sku: 'UC-002', price: 49.99, stock: 15, category: 'Accessories', createdAt: '2024-01-14', updatedAt: '2024-01-14' },
  { id: '3', name: 'Mechanical Keyboard', sku: 'MK-003', price: 129.99, stock: 28, category: 'Electronics', createdAt: '2024-01-13', updatedAt: '2024-01-13' },
  { id: '4', name: 'Laptop Stand', sku: 'LS-004', price: 39.99, stock: 53, category: 'Accessories', createdAt: '2024-01-12', updatedAt: '2024-01-12' },
  { id: '5', name: 'Webcam 1080p', sku: 'WC-005', price: 69.99, stock: 19, category: 'Electronics', createdAt: '2024-01-11', updatedAt: '2024-01-11' },
]

// Usage in components:
const [products, setProducts] = useState<Product[]>(MOCK_PRODUCTS)
```

### Dashboard Stats Mock Data
```typescript
// Compute stats from mock data — no separate stats API needed
const stats = {
  totalProducts: products.length,
  totalRevenue: orders.reduce((sum, o) => sum + o.total, 0),
  activeOrders: orders.filter(o => o.status !== 'delivered').length,
  totalCustomers: customers.length,
}
```

### Chart Mock Data (recharts)
```typescript
// Monthly revenue chart data
const CHART_DATA = [
  { month: 'Jan', revenue: 12400, orders: 42 },
  { month: 'Feb', revenue: 15800, orders: 53 },
  { month: 'Mar', revenue: 18200, orders: 61 },
  { month: 'Apr', revenue: 14600, orders: 48 },
  { month: 'May', revenue: 21000, orders: 72 },
  { month: 'Jun', revenue: 19500, orders: 65 },
]

// Usage with recharts:
<ResponsiveContainer width="100%" height={300}>
  <BarChart data={CHART_DATA}>
    <XAxis dataKey="month" />
    <YAxis />
    <Tooltip />
    <Bar dataKey="revenue" fill="#3b82f6" radius={[4, 4, 0, 0]} />
  </BarChart>
</ResponsiveContainer>
```

**Mock data should be realistic and varied** — use real product names, plausible numbers, diverse categories, different statuses. The mock data should tell a story: some orders pending, some shipped, some delivered; varied price points; different stock levels.

---

## 3. Backend Architecture (Go / Gin / pgx) — When User Requests Persistence

### Single-File Pattern (`main.go`)
All backend code lives in a single `main.go` file for simplicity and hot-reload compatibility with Air.

```
main.go structure:
├── package main
├── import block
├── Model structs (plain Go structs matching frontend TypeScript types)
├── ensureSchema() — CREATE TABLE IF NOT EXISTS using pgx
├── main() — entry point
│   ├── DB connection (pgxpool + PostgreSQL)
│   ├── ensureSchema() call
│   ├── Gin router setup
│   ├── CORS middleware
│   ├── Route registration (paths match what frontend was using)
│   └── r.Run(":PORT")
├── Handler functions (CRUD for each entity)
└── Helper functions (pagination, error response)
```

### Model Patterns (plain Go structs)

**Basic Entity (must match frontend TypeScript interface):**
```go
type Product struct {
    ID          string    `json:"id"`
    Name        string    `json:"name"`
    Description string    `json:"description"`
    Price       float64   `json:"price"`
    Stock       int       `json:"stock"`
    CategoryID  *string   `json:"category_id"`
    CreatedAt   time.Time `json:"created_at"`
    UpdatedAt   time.Time `json:"updated_at"`
}
```

**Relationships:**
- One-to-Many: Parent table referenced by child's foreign key column
- Many-to-Many: Use a junction table (e.g., `product_tags`)
- Always use pointer for optional foreign keys: `*string`
- Relationships are loaded via JOIN queries, not ORM magic

### API Response Format
```go
// List — return items in a named array
c.JSON(http.StatusOK, gin.H{"items": items})

// Single item — return struct directly
c.JSON(http.StatusOK, item)

// With pagination metadata
c.JSON(http.StatusOK, gin.H{"items": items, "meta": gin.H{"total": total, "page": page, "limit": limit}})

// Error
c.JSON(http.StatusBadRequest, gin.H{"error": "Validation failed"})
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
```

### CRUD Handler Pattern
Each entity needs 5 handlers:
1. `GET /api/{entities}` — List with pagination + optional filters
2. `GET /api/{entities}/:id` — Get by ID (with JOINs for relations)
3. `POST /api/{entities}` — Create with validation
4. `PUT /api/{entities}/:id` — Update (partial, using COALESCE)
5. `DELETE /api/{entities}/:id` — Delete

### Error Handling
```go
// 400 for validation, 404 for not found, 500 for server errors
c.JSON(status, gin.H{"error": msg})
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

## 4. Database Patterns (PostgreSQL + pgx) — When Backend Is Added

### Schema Isolation
Each project uses a separate PostgreSQL schema:
```go
func ensureSchema() {
    if db == nil { return }
    ctx := context.Background()
    schema := os.Getenv("DATABASE_SCHEMA")
    if schema == "" { schema = "public" }
    db.Exec(ctx, fmt.Sprintf("CREATE SCHEMA IF NOT EXISTS %s", schema))
    db.Exec(ctx, fmt.Sprintf("SET search_path TO %s", schema))
    // CREATE TABLE IF NOT EXISTS for all tables...
}
```

### Migration Strategy
Use `CREATE TABLE IF NOT EXISTS` in `ensureSchema()`. For adding columns to existing tables, use `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`.

### Seed Data Pattern
```go
func seedData() {
    if db == nil { return }
    ctx := context.Background()
    var count int
    db.QueryRow(ctx, "SELECT COUNT(*) FROM categories").Scan(&count)
    if count == 0 {
        db.Exec(ctx, "INSERT INTO categories (name) VALUES ('Electronics'), ('Clothing')")
    }
}
```

---

## 5. Multi-Entity Relationship Patterns

### One-to-Many: Category -> Products
```go
// Backend: foreign key in products table
// CREATE TABLE products (... category_id UUID REFERENCES categories(id) ...)
// Load via JOIN: SELECT p.*, c.name as category_name FROM products p LEFT JOIN categories c ON p.category_id = c.id

// Frontend: dropdown select for CategoryID
```

### One-to-Many: Order -> OrderItems
```go
// order_items table has order_id FK
// Load items: SELECT * FROM order_items WHERE order_id = $1
```

### Many-to-Many: Product <-> Tags
```go
// Junction table: product_tags (product_id, tag_id)
// Load via JOIN: SELECT t.* FROM tags t INNER JOIN product_tags pt ON pt.tag_id = t.id WHERE pt.product_id = $1
```

---

## 6. Full-Stack Consistency Rules

0. **Frontend-First:** Generate frontend with mock data first. Backend comes later to match the frontend's contract. The frontend defines the API shape — backend implements it.
1. **Type Sync:** When backend is added, Go structs MUST match the existing TypeScript interfaces (field names, types)
2. **API Contract:** When backend is added, backend route paths MUST match the API paths the frontend was designed around
3. **Validation:** Use both Gin binding tags (server) AND form validation (client)
4. **Error Format:** Always `{"error": "..."}` for errors — frontend expects this shape
5. **Pagination:** Backend returns `{items: [], meta: {total, page, limit}}` — frontend renders page controls from meta
