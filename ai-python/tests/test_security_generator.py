"""Tests for security middleware generator."""

from src.ir.schema import AppIR
from src.ir.security_generator import (
    generate_jwt_middleware,
    generate_rbac_middleware,
    generate_cors_config,
    generate_rate_limiter,
    generate_all_security,
)


def _make_ir() -> AppIR:
    return AppIR(
        app_name="Test",
        roles=["admin", "staff", "viewer"],
        permissions={
            "admin": ["*"],
            "staff": ["Product:read", "Product:update", "Order:create"],
            "viewer": ["Product:read"],
        },
    )


def test_jwt_middleware_contains_key_elements():
    code = generate_jwt_middleware()
    assert "AuthMiddleware" in code
    assert "Authorization" in code
    assert "Bearer" in code
    assert "JWT_SECRET" in code
    assert "Claims" in code
    assert "user_id" in code
    assert "user_role" in code
    assert "tenant_id" in code


def test_rbac_middleware_contains_roles():
    ir = _make_ir()
    code = generate_rbac_middleware(ir)
    assert '"admin"' in code
    assert '"staff"' in code
    assert '"viewer"' in code
    assert "RequirePermission" in code


def test_rbac_middleware_contains_permissions():
    ir = _make_ir()
    code = generate_rbac_middleware(ir)
    assert '"Product:read"' in code
    assert '"Product:update"' in code
    assert '"*"' in code  # admin wildcard


def test_rbac_no_permissions():
    ir = AppIR(app_name="Test")
    code = generate_rbac_middleware(ir)
    assert "skipped" in code.lower()


def test_cors_config():
    code = generate_cors_config()
    assert "CORSMiddleware" in code
    assert "ALLOWED_ORIGIN" in code
    assert "localhost:3399" in code  # default dev origin
    assert '"*"' not in code  # no wildcard!


def test_rate_limiter():
    code = generate_rate_limiter()
    assert "RateLimitMiddleware" in code
    assert "429" in code
    assert "Too many requests" in code


def test_generate_all_security():
    ir = _make_ir()
    code = generate_all_security(ir)
    assert "package main" in code
    assert "AuthMiddleware" in code
    assert "RequirePermission" in code
    assert "CORSMiddleware" in code
    assert "RateLimitMiddleware" in code
    assert "gin-gonic/gin" in code
    assert "golang-jwt/jwt" in code
