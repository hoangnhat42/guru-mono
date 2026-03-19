"""Generate security middleware code from IR roles and permissions.

Produces Go (Gin) code snippets for:
- JWT authentication middleware
- RBAC (Role-Based Access Control) middleware
- Input validation helpers
"""

from __future__ import annotations

from src.ir.schema import AppIR


def generate_jwt_middleware() -> str:
    """Generate Go JWT authentication middleware for Gin."""
    return '''// JWT Authentication Middleware
func AuthMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		authHeader := c.GetHeader("Authorization")
		if authHeader == "" {
			c.AbortWithStatusJSON(401, gin.H{"error": "Authorization header required"})
			return
		}

		tokenString := strings.TrimPrefix(authHeader, "Bearer ")
		if tokenString == authHeader {
			c.AbortWithStatusJSON(401, gin.H{"error": "Bearer token required"})
			return
		}

		claims := &Claims{}
		token, err := jwt.ParseWithClaims(tokenString, claims, func(token *jwt.Token) (interface{}, error) {
			if _, ok := token.Method.(*jwt.SigningMethodHMAC); !ok {
				return nil, fmt.Errorf("unexpected signing method: %v", token.Header["alg"])
			}
			return []byte(os.Getenv("JWT_SECRET")), nil
		})

		if err != nil || !token.Valid {
			c.AbortWithStatusJSON(401, gin.H{"error": "Invalid or expired token"})
			return
		}

		c.Set("user_id", claims.UserID)
		c.Set("user_role", claims.Role)
		c.Set("tenant_id", claims.TenantID)
		c.Next()
	}
}

type Claims struct {
	UserID   string `json:"user_id"`
	Role     string `json:"role"`
	TenantID string `json:"tenant_id"`
	jwt.RegisteredClaims
}'''


def generate_rbac_middleware(ir: AppIR) -> str:
    """Generate Go RBAC middleware from IR roles and permissions."""
    if not ir.permissions:
        return "// No permissions defined in IR — RBAC middleware skipped."

    # Build permission check map
    lines: list[str] = [
        "// RBAC Middleware — auto-generated from IR permissions",
        "// Roles: " + ", ".join(ir.roles),
        "",
        "var rolePermissions = map[string]map[string]bool{",
    ]

    for role, perms in ir.permissions.items():
        lines.append(f'\t"{role}": {{')
        for perm in perms:
            lines.append(f'\t\t"{perm}": true,')
        lines.append("\t},")
    lines.append("}")

    lines.extend([
        "",
        'func RequirePermission(permission string) gin.HandlerFunc {',
        '\treturn func(c *gin.Context) {',
        '\t\trole, exists := c.Get("user_role")',
        '\t\tif !exists {',
        '\t\t\tc.AbortWithStatusJSON(403, gin.H{"error": "No role found"})',
        '\t\t\treturn',
        '\t\t}',
        '',
        '\t\troleStr := role.(string)',
        '\t\tperms, ok := rolePermissions[roleStr]',
        '\t\tif !ok {',
        '\t\t\tc.AbortWithStatusJSON(403, gin.H{"error": "Unknown role"})',
        '\t\t\treturn',
        '\t\t}',
        '',
        '\t\t// Admin wildcard',
        '\t\tif perms["*"] {',
        '\t\t\tc.Next()',
        '\t\t\treturn',
        '\t\t}',
        '',
        '\t\tif !perms[permission] {',
        '\t\t\tc.AbortWithStatusJSON(403, gin.H{"error": "Insufficient permissions"})',
        '\t\t\treturn',
        '\t\t}',
        '',
        '\t\tc.Next()',
        '\t}',
        '}',
    ])

    return "\n".join(lines)


def generate_cors_config() -> str:
    """Generate Go CORS configuration for Gin."""
    return '''// CORS Configuration — restrict origins in production
func CORSMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		origin := os.Getenv("ALLOWED_ORIGIN")
		if origin == "" {
			origin = "http://localhost:3399"
		}

		c.Header("Access-Control-Allow-Origin", origin)
		c.Header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		c.Header("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Tenant-ID")
		c.Header("Access-Control-Allow-Credentials", "true")
		c.Header("Access-Control-Max-Age", "86400")

		if c.Request.Method == "OPTIONS" {
			c.AbortWithStatus(204)
			return
		}

		c.Next()
	}
}'''


def generate_rate_limiter() -> str:
    """Generate Go rate limiter middleware."""
    return '''// Rate Limiter — prevent abuse
// Requires: golang.org/x/time/rate
var limiter = rate.NewLimiter(rate.Every(time.Second), 10) // 10 req/sec

func RateLimitMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		if !limiter.Allow() {
			c.AbortWithStatusJSON(429, gin.H{"error": "Too many requests"})
			return
		}
		c.Next()
	}
}'''


def generate_all_security(ir: AppIR) -> str:
    """Generate complete security middleware package."""
    parts = [
        "package main",
        "",
        'import (',
        '\t"fmt"',
        '\t"os"',
        '\t"strings"',
        '\t"time"',
        '',
        '\t"github.com/gin-gonic/gin"',
        '\t"github.com/golang-jwt/jwt/v5"',
        '\t"golang.org/x/time/rate"',
        ')',
        "",
        generate_jwt_middleware(),
        "",
        generate_rbac_middleware(ir),
        "",
        generate_cors_config(),
        "",
        generate_rate_limiter(),
    ]
    return "\n".join(parts)
