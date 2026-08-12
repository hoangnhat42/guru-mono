// Package handlers contains HTTP route handlers for all entities.
// The AI generates one file per entity (e.g., task_handler.go, category_handler.go).
// Each file exports a Register{Entity}Routes(rg *gin.RouterGroup, pool *pgxpool.Pool) function.
package handlers
