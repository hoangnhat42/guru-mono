package middleware

import (
	"net/http"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
)

// bucket tracks requests for a single user within the current window.
type bucket struct {
	count     int
	windowEnd time.Time
	mu        sync.Mutex
}

// rateLimiter holds per-user buckets.
type rateLimiter struct {
	buckets  sync.Map
	limit    int
	window   time.Duration
	cleanupC chan struct{}
}

var defaultLimiter = newRateLimiter(20, time.Hour) // 20 LLM requests per user per hour

func newRateLimiter(limit int, window time.Duration) *rateLimiter {
	rl := &rateLimiter{limit: limit, window: window, cleanupC: make(chan struct{})}
	go rl.cleanup()
	return rl
}

// allow returns true if the user is within their quota.
func (rl *rateLimiter) allow(userID string) (bool, int) {
	now := time.Now()
	v, _ := rl.buckets.LoadOrStore(userID, &bucket{windowEnd: now.Add(rl.window)})
	b := v.(*bucket)

	b.mu.Lock()
	defer b.mu.Unlock()

	if now.After(b.windowEnd) {
		b.count = 0
		b.windowEnd = now.Add(rl.window)
	}

	if b.count >= rl.limit {
		return false, b.count
	}
	b.count++
	return true, b.count
}

// cleanup removes stale buckets every hour to prevent unbounded memory growth.
func (rl *rateLimiter) cleanup() {
	ticker := time.NewTicker(time.Hour)
	defer ticker.Stop()
	for range ticker.C {
		now := time.Now()
		rl.buckets.Range(func(k, v any) bool {
			b := v.(*bucket)
			b.mu.Lock()
			stale := now.After(b.windowEnd.Add(rl.window))
			b.mu.Unlock()
			if stale {
				rl.buckets.Delete(k)
			}
			return true
		})
	}
}

// RateLimit returns a Gin middleware that limits LLM generation requests to
// defaultLimiter.limit per user per window (default: 20/hour).
func RateLimit() gin.HandlerFunc {
	return func(c *gin.Context) {
		userID := c.GetString("userId")
		if userID == "" {
			c.Next()
			return
		}

		ok, count := defaultLimiter.allow(userID)
		c.Header("X-RateLimit-Limit", "20")
		c.Header("X-RateLimit-Used", itoa(count))
		c.Header("X-RateLimit-Window", "1h")

		if !ok {
			c.AbortWithStatusJSON(http.StatusTooManyRequests, gin.H{
				"error": gin.H{
					"code":    "RATE_LIMIT_EXCEEDED",
					"message": "Too many generation requests. Limit: 20 per hour.",
				},
			})
			return
		}
		c.Next()
	}
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	var buf [20]byte
	pos := len(buf)
	for n > 0 {
		pos--
		buf[pos] = byte('0' + n%10)
		n /= 10
	}
	return string(buf[pos:])
}
