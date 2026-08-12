package config

import (
	"log"
	"os"
	"strings"
	"sync"
)

var (
	instance *Config
	once     sync.Once
)

// Get returns the singleton Config instance, loading it from environment
// variables on the first call. Subsequent calls return the same instance.
func Get() *Config {
	once.Do(func() {
		instance = Load()
	})
	return instance
}

// Config holds all application configuration loaded from environment variables.
type Config struct {
	Port        string
	DatabaseURL string
	JWTSecret   string
	AppHost     string
	LogLevel    string
	IsDebug     bool

	// AI-Python service
	AIPythonURL string

	// Docker/Process
	SandboxImage      string
	ProcessAppsVolume string
	BunCacheVolume    string
	GoModCacheVolume  string
	InternalAppHost   string
	ComposeNetwork    string
}

// Load reads all configuration from environment variables, applying defaults
// where values are not set.
func Load() *Config {
	isDebug := envBool("DEBUG", false)

	logLevel := envString("LOG_LEVEL", "")
	if logLevel == "" {
		if isDebug {
			logLevel = "debug"
		} else {
			logLevel = "info"
		}
	}

	return &Config{
		Port:        envString("PORT", "9933"),
		DatabaseURL: envString("DATABASE_URL", "postgresql://guru:guru@localhost:5433/guru_db"),
		JWTSecret:   envString("JWT_SECRET", "guru-local-dev-secret-change-in-production"),
		AppHost:     envString("APP_HOST", "localhost"),
		LogLevel:    logLevel,
		IsDebug:     isDebug,

		AIPythonURL: envString("AI_PYTHON_URL", "http://guru-ai-py:8000"),

		SandboxImage:      envString("SANDBOX_IMAGE", "guru-sandbox:latest"),
		ProcessAppsVolume: envString("PROCESS_APPS_VOLUME", "guru-ai_guru_process_apps"),
		BunCacheVolume:    envString("BUN_CACHE_VOLUME", "guru-ai_guru_bun_cache"),
		GoModCacheVolume:  envString("GO_MOD_CACHE_VOLUME", "guru-ai_guru_go_cache"),
		InternalAppHost:   envString("INTERNAL_APP_HOST", "host.docker.internal"),
		ComposeNetwork:    envString("COMPOSE_NETWORK", "guru-ai_default"),
	}
}

// envString returns the environment variable value or the provided default.
func envString(key, defaultVal string) string {
	if val := os.Getenv(key); val != "" {
		return val
	}
	return defaultVal
}

// envBool parses an environment variable as a boolean. Truthy values are
// "true", "1", "yes" (case-insensitive).
func envBool(key string, defaultVal bool) bool {
	val := os.Getenv(key)
	if val == "" {
		return defaultVal
	}
	switch strings.ToLower(strings.TrimSpace(val)) {
	case "true", "1", "yes":
		return true
	case "false", "0", "no":
		return false
	default:
		log.Printf("[config] WARNING: invalid bool for %s=%q, using default %v", key, val, defaultVal)
		return defaultVal
	}
}
