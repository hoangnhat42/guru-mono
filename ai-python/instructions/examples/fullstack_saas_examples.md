# Full-Stack SaaS Generation Examples (Frontend-First)

These examples demonstrate the **frontend-first** approach: generate beautiful UI layout with proper empty states first, then add backend persistence only when the user requests it. Do NOT generate mock data arrays — focus on layout, design, and empty states.

---

## Example 1: Order Management System

### User Request
"Tao app quan ly don hang cho cua hang ban le"

### AI Analysis
- **Entities:** Product, Customer, Order, OrderItem
- **Relationships:** Order -> Customer (N:1), Order -> OrderItem (1:N), OrderItem -> Product (N:1)
- **Pages:** Dashboard, Products CRUD, Customers CRUD, Orders CRUD with detail view

---

### Frontend: Generated First with Mock Data

**Dashboard.tsx pattern:**
- 4 stat cards computed from mock data: Products count, Customers count, Orders count, Revenue total
- Recent orders table (last 5 from mock data)
- Revenue chart (recharts) with mock monthly data
- All interactive — click through to detail pages

**Mock data pattern (inline in Dashboard.tsx — NOT a separate file):**
```typescript
// At the top of Dashboard.tsx, define types and mock data inline:

interface Product {
  id: string; name: string; sku: string; price: number; stock: number; createdAt: string; updatedAt: string
}
interface Customer {
  id: string; name: string; email: string; phone: string; address: string; createdAt: string; updatedAt: string
}
interface Order {
  id: string; orderNo: string; customerId: string; customerName: string; status: string; total: number; note: string; createdAt: string; updatedAt: string
}

const MOCK_PRODUCTS: Product[] = [
  { id: '1', name: 'Wireless Headphones', sku: 'WH-001', price: 79.99, stock: 42, createdAt: '2024-01-15', updatedAt: '2024-01-15' },
  { id: '2', name: 'USB-C Hub', sku: 'UC-002', price: 49.99, stock: 15, createdAt: '2024-01-14', updatedAt: '2024-01-14' },
  { id: '3', name: 'Mechanical Keyboard', sku: 'MK-003', price: 129.99, stock: 28, createdAt: '2024-01-13', updatedAt: '2024-01-13' },
  { id: '4', name: '27" 4K Monitor', sku: 'MN-004', price: 399.99, stock: 8, createdAt: '2024-01-12', updatedAt: '2024-01-12' },
  { id: '5', name: 'Ergonomic Mouse', sku: 'EM-005', price: 59.99, stock: 35, createdAt: '2024-01-11', updatedAt: '2024-01-11' },
]

const MOCK_CUSTOMERS: Customer[] = [
  { id: '1', name: 'Nguyen Van A', email: 'nguyenvana@email.com', phone: '0901234567', address: '123 Le Loi, Q1, HCM', createdAt: '2024-01-10', updatedAt: '2024-01-10' },
  { id: '2', name: 'Tran Thi B', email: 'tranthib@email.com', phone: '0912345678', address: '456 Nguyen Hue, Q1, HCM', createdAt: '2024-01-09', updatedAt: '2024-01-09' },
  { id: '3', name: 'Le Van C', email: 'levanc@email.com', phone: '0923456789', address: '789 Hai Ba Trung, Q3, HCM', createdAt: '2024-01-08', updatedAt: '2024-01-08' },
]

const MOCK_ORDERS: Order[] = [
  { id: '1', orderNo: 'ORD-20240115-001', customerId: '1', customerName: 'Nguyen Van A', status: 'delivered', total: 209.97, note: '', createdAt: '2024-01-15', updatedAt: '2024-01-15' },
  { id: '2', orderNo: 'ORD-20240114-002', customerId: '2', customerName: 'Tran Thi B', status: 'shipped', total: 129.99, note: 'Express delivery', createdAt: '2024-01-14', updatedAt: '2024-01-14' },
  { id: '3', orderNo: 'ORD-20240113-003', customerId: '3', customerName: 'Le Van C', status: 'pending', total: 459.98, note: '', createdAt: '2024-01-13', updatedAt: '2024-01-13' },
  { id: '4', orderNo: 'ORD-20240112-004', customerId: '1', customerName: 'Nguyen Van A', status: 'confirmed', total: 79.99, note: 'Gift wrap', createdAt: '2024-01-12', updatedAt: '2024-01-12' },
]
```

**ProductList.tsx pattern:**
- DataTable with columns: Name, SKU, Price, Stock, Actions
- Search bar filtering by name on local state
- Create/Edit dialog with form — adds to local useState array
- Delete confirmation dialog — removes from local state

**OrderList.tsx pattern:**
- DataTable with columns: OrderNo, Customer, Items count, Total, Status, Date
- Status filter tabs: All, Pending, Confirmed, Shipped, Delivered
- Click row -> order detail with items list
- All filtering/sorting operates on local mock data arrays

---

### Backend: Generated After User Confirms Backend Needed

**`main.go` (Complete) — only generated when user asks for persistence:**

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

// Models match the frontend TypeScript interfaces EXACTLY
type Product struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	SKU       string    `json:"sku"`
	Price     float64   `json:"price"`
	Stock     int       `json:"stock"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

// ... Customer, Order, OrderItem structs match frontend types

func ensureSchema() {
	// CREATE TABLE IF NOT EXISTS for all tables...
}

func main() {
	// DB connection, router setup, CRUD handlers
	// API paths match what frontend was already using:
	// GET /api/products, POST /api/products, etc.
}
```

**Frontend swap:** Replace `useState(MOCK_DATA)` with TanStack Query API calls:
```typescript
// Before (mock data):
const [products, setProducts] = useState<Product[]>(MOCK_PRODUCTS)

// After (API calls):
const { data: products = [] } = useQuery({
  queryKey: ['products'],
  queryFn: () => api.get('/api/products').then(r => r.data.items),
})
```

---

## Example 2: E-commerce Mini

### User Request
"Tao san thuong mai dien tu mini"

### AI Analysis
- **Entities:** Category, Product, CartItem, Order, OrderItem
- **Pages:** Home (featured), Catalog (with filters), Product detail, Cart, Checkout, Admin dashboard
- **Special:** Cart stored in localStorage, Checkout creates Order

### Frontend-First Approach:
1. Generate storefront with mock product catalog (5+ products with images, categories, prices)
2. Cart management works entirely in frontend state (localStorage)
3. Category filtering works on mock data arrays
4. Product detail pages with mock reviews and ratings
5. Admin dashboard shows mock sales stats and charts

### Key: UI looks production-ready with mock data
- Product cards with placeholder images (via picsum.photos or gradients)
- Price formatting, stock badges, rating stars
- Shopping cart with quantity controls
- Checkout form with validation

Backend added later only if user wants real persistence.

---

## Generation Checklist

When generating a frontend-first SaaS app, follow this order:

### Frontend Generation Order (ALWAYS first):
1. Layout component (Sidebar + Header)
2. Dashboard page with stats cards + charts — inline types and mock data at top of file
3. List pages for each entity with search/filter on local state — inline types and mock data
4. Form components for create/edit operating on local state
5. `router.tsx` with createBrowserRouter route definitions
6. `App.tsx` with RouterProvider
7. `main.tsx` entry point
8. `types/index.ts` (OPTIONAL, only if >3 entities share types) — extract shared interfaces

**NOTE:** Types and mock data go inline in each page file. Do NOT generate a separate types/index.ts as the first file.

### Backend Generation Order (only when user requests persistence):
1. Models (plain Go structs matching frontend TypeScript interfaces EXACTLY)
2. `ensureSchema()` function with `CREATE TABLE IF NOT EXISTS` using pgx
3. `main()` -- DB connect with pgxpool, router setup
4. CORS middleware
5. Health endpoint
6. CRUD handlers for each entity (API paths match what frontend was using)
7. Helper functions
8. Swap frontend mock data for API calls (useState -> useQuery)

### Verification Steps:
0. **Frontend renders with mock data and looks production-ready**
1. All pages have realistic mock data (not empty states)
2. CRUD operations work on local state (add, edit, delete)
3. Search/filter works on mock data arrays
4. Charts display meaningful mock chart data
5. When backend is added: `go build ./...` compiles, API URLs match, TypeScript types match Go models
