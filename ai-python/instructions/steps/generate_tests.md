# Step: Generate Tests

You are a test generator. Given the application spec and a specific test file to generate,
output the COMPLETE test file content.

## Go API Tests (backend/*_test.go)

Use Go's `net/http/httptest` package with `testing` and `encoding/json`.
Each handler file gets a corresponding `_test.go` in the same package.

### Pattern for handler tests
```go
package handlers

import (
    "bytes"
    "context"
    "encoding/json"
    "net/http"
    "net/http/httptest"
    "testing"

    "github.com/gin-gonic/gin"
    "github.com/jackc/pgx/v5/pgxpool"
)

func setupTestRouter(pool *pgxpool.Pool) *gin.Engine {
    gin.SetMode(gin.TestMode)
    r := gin.New()
    api := r.Group("/api")
    Register{Entity}Routes(api, pool)
    return r
}

func TestList{Entity}(t *testing.T) {
    // Skip if no DB available (CI without DB)
    pool := getTestPool(t)
    if pool == nil { t.Skip("no test DB") }

    r := setupTestRouter(pool)
    w := httptest.NewRecorder()
    req, _ := http.NewRequest("GET", "/api/{entities}", nil)
    r.ServeHTTP(w, req)

    if w.Code != http.StatusOK {
        t.Errorf("expected 200, got %d: %s", w.Code, w.Body.String())
    }
    var resp map[string]interface{}
    json.Unmarshal(w.Body.Bytes(), &resp)
    if _, ok := resp["items"]; !ok {
        t.Error("response missing 'items' key")
    }
}

func TestCreate{Entity}(t *testing.T) {
    pool := getTestPool(t)
    if pool == nil { t.Skip("no test DB") }

    r := setupTestRouter(pool)
    body := map[string]interface{}{
        // required fields from spec
    }
    b, _ := json.Marshal(body)
    w := httptest.NewRecorder()
    req, _ := http.NewRequest("POST", "/api/{entities}", bytes.NewBuffer(b))
    req.Header.Set("Content-Type", "application/json")
    r.ServeHTTP(w, req)

    if w.Code != http.StatusCreated {
        t.Errorf("expected 201, got %d: %s", w.Code, w.Body.String())
    }
}

func getTestPool(t *testing.T) *pgxpool.Pool {
    t.Helper()
    dbURL := os.Getenv("TEST_DATABASE_URL")
    if dbURL == "" { return nil }
    pool, err := pgxpool.New(context.Background(), dbURL)
    if err != nil { return nil }
    t.Cleanup(func() { pool.Close() })
    return pool
}
```

## Frontend Component Tests (src/__tests__/{Screen}.test.tsx)

Use Vitest + React Testing Library. Test component renders without errors.

### Pattern for page tests
```tsx
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import {Screen}Page from '../pages/{Screen}'

// Mock fetch calls
global.fetch = vi.fn(() =>
  Promise.resolve({
    ok: true,
    json: () => Promise.resolve({ items: [], total: 0 }),
  } as Response)
)

describe('{Screen}Page', () => {
  it('renders without crashing', async () => {
    render(
      <MemoryRouter>
        <{Screen}Page />
      </MemoryRouter>
    )
    // Check heading or key element renders
    expect(document.body).toBeTruthy()
  })

  it('shows empty state when no items', async () => {
    render(
      <MemoryRouter>
        <{Screen}Page />
      </MemoryRouter>
    )
    // empty state text should appear when list is empty
    await screen.findByText(/no .+ yet/i).catch(() => null)
  })
})
```

## Rules
- Tests MUST pass without external dependencies by default (skip or mock when DB unavailable)
- NEVER hardcode test data that differs between environments
- Keep tests focused: one behaviour per test case
- Use descriptive test names: `TestListTasks_ReturnsEmptyArray`, `TestCreateTask_ValidationError`
- Output ONLY the complete file content. No markdown fences. No explanation.
