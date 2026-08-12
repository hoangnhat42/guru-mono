import inspect

import pytest


@pytest.mark.asyncio
async def test_health_check(client):
    response = await client.get("/health")
    assert response.status_code == 200
    data = response.json()
    assert "status" in data
    assert "service" in data
    assert "version" in data
    assert data["status"] == "ok"


@pytest.mark.asyncio
async def test_health_response_has_version(client):
    response = await client.get("/health")
    data = response.json()
    assert data["version"] == "2.0.0"


@pytest.mark.asyncio
async def test_health_response_has_service_name(client):
    response = await client.get("/health")
    data = response.json()
    assert data["service"] == "guru-ai"


def test_handlers_are_async():
    from src.api.routes import router

    for route in router.routes:
        assert inspect.iscoroutinefunction(route.endpoint), (
            f"Handler {route.endpoint.__name__} is not async"
        )


@pytest.mark.asyncio
async def test_post_to_health_returns_405(client):
    response = await client.post("/health")
    assert response.status_code == 405
