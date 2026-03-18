from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Service identity
    service_name: str = "guru-ai"
    version: str = "0.1.0"
    debug: bool = False

    # Server
    host: str = "0.0.0.0"
    port: int = 8000

    # Logging
    log_level: str = "info"
    json_logs: bool = True

    # Backend-go connection
    backend_go_url: str = "http://guru-ai-be:9933"

    # Instructions directory (mounted from backend-go)
    instructions_path: str = "/app/instructions"

    # OpenRouter LLM
    openrouter_api_key: str = ""
    openrouter_base_url: str = "https://openrouter.ai/api/v1"
    openrouter_model: str = "minimax/minimax-m2.5"
    ai_temperature: float = 1.0

    # Database
    database_url: str = "postgresql://guru:guru@guru-ai-db:5432/guru_db"

    # Knowledge base
    embedding_api_key: str = ""  # defaults to openrouter_api_key if empty
    embedding_base_url: str = "https://openrouter.ai/api/v1"

    # Per-agent model overrides (empty = use openrouter_model)
    pm_model: str = ""
    architect_model: str = ""
    engineer_model: str = ""

    # Session memory
    condensation_model: str = "openai/gpt-4o-mini"
    max_sessions: int = 15

    # Timeouts
    llm_timeout: int = 600  # seconds -- matches Go's LLMTimeout
    llm_connect_timeout: int = 30

    # Sandbox
    sandbox_image: str = "python:3.12-slim"
    sandbox_timeout: int = 30        # seconds
    sandbox_memory_limit: str = "256m"
    sandbox_max_output: int = 10240  # bytes (10KB)


@lru_cache
def get_settings() -> Settings:
    return Settings()
