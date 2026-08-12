package routes

import (
	"errors"
	"net/http"

	"guru-backend/internal/db"
	"guru-backend/internal/middleware"
	"guru-backend/internal/services"

	"github.com/gin-gonic/gin"
)

// RegisterAuthRoutes mounts authentication endpoints on the given router group.
func RegisterAuthRoutes(rg *gin.RouterGroup) {
	rg.POST("/register", handleRegister)
	rg.POST("/login", handleLogin)
	rg.POST("/logout", handleLogout)
	rg.POST("/refresh", handleRefresh)
	rg.GET("/user/:userId", middleware.RequireAuth(), handleGetUser)
	rg.POST("/update", middleware.RequireAuth(), handleUpdateUser)
}

// --- request / response types ---

type registerRequest struct {
	Email    string `json:"email" binding:"required,email"`
	Password string `json:"password" binding:"required,min=6"`
	FullName string `json:"fullName" binding:"required"`
}

// loginRequest uses "passWord" (capital W) intentionally to match the frontend.
type loginRequest struct {
	Email    string `json:"email" binding:"required,email"`
	Password string `json:"passWord" binding:"required"`
}

type refreshRequest struct {
	RefreshToken string `json:"refreshToken" binding:"required"`
}

type updateUserRequest struct {
	ID          string  `json:"id" binding:"required"`
	Email       string  `json:"email"`
	FullName    string  `json:"fullName"`
	PhoneNumber *string `json:"phoneNumber"`
	Avatar      *string `json:"avatar"`
	Address     *string `json:"address"`
}

// --- handlers ---

func handleRegister(c *gin.Context) {
	var req registerRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		errorResponse(c, http.StatusBadRequest, "VALIDATION", err.Error())
		return
	}

	err := services.Register(c.Request.Context(), db.Pool, req.Email, req.Password, req.FullName)
	if err != nil {
		if errors.Is(err, services.ErrAlreadyExists) {
			errorResponse(c, http.StatusConflict, "ALREADY_EXISTS", "A user with this email already exists")
			return
		}
		errorResponse(c, http.StatusInternalServerError, "INTERNAL", "Failed to register user")
		return
	}

	c.JSON(http.StatusOK, gin.H{"data": gin.H{}})
}

func handleLogin(c *gin.Context) {
	var req loginRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		errorResponse(c, http.StatusBadRequest, "VALIDATION", err.Error())
		return
	}

	tokens, user, err := services.Login(c.Request.Context(), db.Pool, req.Email, req.Password)
	if err != nil {
		if errors.Is(err, services.ErrInvalidCredentials) {
			errorResponse(c, http.StatusUnauthorized, "INVALID_CREDENTIALS", "Invalid email or password")
			return
		}
		errorResponse(c, http.StatusInternalServerError, "INTERNAL", "Failed to login")
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"data": gin.H{
			"tokens": tokens,
			"user":   user,
		},
	})
}

func handleLogout(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{
		"data": gin.H{
			"success": true,
			"message": "Logged out successfully",
		},
	})
}

func handleRefresh(c *gin.Context) {
	var req refreshRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		errorResponse(c, http.StatusBadRequest, "VALIDATION", err.Error())
		return
	}

	accessToken, refreshToken, err := services.RefreshTokens(c.Request.Context(), db.Pool, req.RefreshToken)
	if err != nil {
		errorResponse(c, http.StatusUnauthorized, "UNAUTHENTICATED", "Invalid or expired refresh token")
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"data": gin.H{
			"tokens": gin.H{
				"accessToken":  accessToken,
				"refreshToken": refreshToken,
			},
		},
	})
}

func handleGetUser(c *gin.Context) {
	userID := c.Param("userId")

	user, err := services.GetUser(c.Request.Context(), db.Pool, userID)
	if err != nil {
		errorResponse(c, http.StatusInternalServerError, "INTERNAL", "Failed to get user")
		return
	}
	if user == nil {
		errorResponse(c, http.StatusNotFound, "NOT_FOUND", "User not found")
		return
	}

	c.JSON(http.StatusOK, gin.H{"data": user})
}

func handleUpdateUser(c *gin.Context) {
	var req updateUserRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		errorResponse(c, http.StatusBadRequest, "VALIDATION", err.Error())
		return
	}

	// Ensure the authenticated user can only update their own profile.
	authUserID, _ := c.Get("userId")
	if authUserID != req.ID {
		errorResponse(c, http.StatusUnauthorized, "UNAUTHENTICATED", "Cannot update another user's profile")
		return
	}

	err := services.UpdateUser(c.Request.Context(), db.Pool, req.ID, req.Email, req.FullName, req.PhoneNumber, req.Avatar, req.Address)
	if err != nil {
		errorResponse(c, http.StatusInternalServerError, "INTERNAL", "Failed to update user")
		return
	}

	c.JSON(http.StatusOK, gin.H{"data": gin.H{}})
}

// errorResponse writes a standardized JSON error response.
func errorResponse(c *gin.Context, status int, code, message string) {
	c.JSON(status, gin.H{
		"error": gin.H{
			"code":    code,
			"message": message,
		},
	})
}
