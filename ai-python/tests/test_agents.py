"""Tests for AgentConfig, build_agent_configs, and OpenRouterClient model overrides."""

import dataclasses
import json
from contextlib import asynccontextmanager
from unittest.mock import AsyncMock, MagicMock

import pytest

from src.agents.config import AgentConfig, build_agent_configs
from src.config import Settings
from src.llm.client import OpenRouterClient


# ---------------------------------------------------------------------------
# AgentConfig tests
# ---------------------------------------------------------------------------


class TestAgentConfig:
    def test_frozen_dataclass(self):
        """AgentConfig is frozen -- assigning to a field raises FrozenInstanceError."""
        cfg = AgentConfig(
            name="pm",
            display_name="Product Manager",
            system_prompt="test",
            model="test/model",
        )
        with pytest.raises(dataclasses.FrozenInstanceError):
            cfg.name = "changed"

    def test_tools_is_tuple(self):
        """AgentConfig.tools is a tuple (immutable sequence)."""
        cfg = AgentConfig(
            name="pm",
            display_name="Product Manager",
            system_prompt="test",
            model="test/model",
            tools=("write_file", "exec_command"),
        )
        assert isinstance(cfg.tools, tuple)

    def test_default_values(self):
        """AgentConfig has sensible defaults for optional fields."""
        cfg = AgentConfig(
            name="pm",
            display_name="PM",
            system_prompt="",
            model="test/model",
        )
        assert cfg.temperature == 0.7
        assert cfg.tools == ()
        assert cfg.max_turns == 1
        assert cfg.stream_to_client is True


# ---------------------------------------------------------------------------
# build_agent_configs tests
# ---------------------------------------------------------------------------


class TestBuildAgentConfigs:
    def _make_settings(self, **overrides) -> Settings:
        defaults = dict(
            openrouter_api_key="test-key",
            openrouter_model="default/model",
        )
        defaults.update(overrides)
        return Settings(**defaults)

    def test_returns_pm_architect_engineer(self):
        """build_agent_configs returns dict with keys pm, architect, engineer."""
        settings = self._make_settings()
        configs = build_agent_configs(settings)
        assert set(configs.keys()) == {"pm", "architect", "engineer"}

    def test_pm_uses_pm_model(self):
        """PM config uses settings.pm_model."""
        settings = self._make_settings(pm_model="custom/pm-model")
        configs = build_agent_configs(settings)
        assert configs["pm"].model == "custom/pm-model"

    def test_architect_uses_architect_model(self):
        """Architect config uses settings.architect_model."""
        settings = self._make_settings(architect_model="custom/arch-model")
        configs = build_agent_configs(settings)
        assert configs["architect"].model == "custom/arch-model"

    def test_engineer_uses_engineer_model(self):
        """Engineer config uses settings.engineer_model."""
        settings = self._make_settings(engineer_model="custom/eng-model")
        configs = build_agent_configs(settings)
        assert configs["engineer"].model == "custom/eng-model"

    def test_fallback_to_openrouter_model(self):
        """When per-agent model is empty, falls back to openrouter_model."""
        settings = self._make_settings(
            openrouter_model="fallback/model",
            pm_model="",
            architect_model="",
            engineer_model="",
        )
        configs = build_agent_configs(settings)
        assert configs["pm"].model == "fallback/model"
        assert configs["architect"].model == "fallback/model"
        assert configs["engineer"].model == "fallback/model"

    def test_engineer_has_tools(self):
        """Engineer config has tool names in its tools tuple."""
        settings = self._make_settings()
        configs = build_agent_configs(settings)
        assert "write_file" in configs["engineer"].tools
        assert "exec_command" in configs["engineer"].tools
        assert "add_dependency" in configs["engineer"].tools

    def test_engineer_max_turns(self):
        """Engineer config has max_turns=3."""
        settings = self._make_settings()
        configs = build_agent_configs(settings)
        assert configs["engineer"].max_turns == 3


# ---------------------------------------------------------------------------
# Settings per-agent model fields
# ---------------------------------------------------------------------------


class TestSettingsAgentModels:
    def test_pm_model_field_exists(self):
        """Settings has pm_model field defaulting to empty string."""
        s = Settings(openrouter_api_key="k")
        assert hasattr(s, "pm_model")
        assert s.pm_model == ""

    def test_architect_model_field_exists(self):
        """Settings has architect_model field defaulting to empty string."""
        s = Settings(openrouter_api_key="k")
        assert hasattr(s, "architect_model")
        assert s.architect_model == ""

    def test_engineer_model_field_exists(self):
        """Settings has engineer_model field defaulting to empty string."""
        s = Settings(openrouter_api_key="k")
        assert hasattr(s, "engineer_model")
        assert s.engineer_model == ""


# ---------------------------------------------------------------------------
# OpenRouterClient model/temperature override tests
# ---------------------------------------------------------------------------


def _make_sse_chunk(content: str) -> str:
    payload = {"choices": [{"delta": {"content": content}, "finish_reason": None}]}
    return f"data: {json.dumps(payload)}"


def _make_client(**overrides) -> OpenRouterClient:
    defaults = dict(
        api_key="test-key",
        base_url="https://openrouter.ai/api/v1",
        model="default/model",
        temperature=0.7,
        timeout=5,
        connect_timeout=2,
    )
    defaults.update(overrides)
    return OpenRouterClient(**defaults)


class TestStreamChatOverrides:
    @pytest.mark.asyncio
    async def test_model_override_in_request(self):
        """stream_chat with model override passes that model in request body."""
        captured_kwargs = {}

        @asynccontextmanager
        async def _stream(*args, **kwargs):
            captured_kwargs.update(kwargs)
            resp = AsyncMock()
            resp.status_code = 200

            async def _aiter():
                yield _make_sse_chunk("ok")
                yield "data: [DONE]"

            resp.aiter_lines = _aiter
            yield resp

        client = _make_client()
        client._client = MagicMock()
        client._client.stream = _stream

        tokens = [t async for t in client.stream_chat(
            [{"role": "user", "content": "hi"}],
            model="override/model",
        )]
        assert tokens == ["ok"]
        body = captured_kwargs.get("json", {})
        assert body["model"] == "override/model"

    @pytest.mark.asyncio
    async def test_no_model_override_uses_default(self):
        """stream_chat without model arg uses default self._model."""
        captured_kwargs = {}

        @asynccontextmanager
        async def _stream(*args, **kwargs):
            captured_kwargs.update(kwargs)
            resp = AsyncMock()
            resp.status_code = 200

            async def _aiter():
                yield _make_sse_chunk("ok")
                yield "data: [DONE]"

            resp.aiter_lines = _aiter
            yield resp

        client = _make_client(model="default/model")
        client._client = MagicMock()
        client._client.stream = _stream

        tokens = [t async for t in client.stream_chat(
            [{"role": "user", "content": "hi"}],
        )]
        assert tokens == ["ok"]
        body = captured_kwargs.get("json", {})
        assert body["model"] == "default/model"

    @pytest.mark.asyncio
    async def test_temperature_override_in_request(self):
        """stream_chat with temperature override passes it in request body."""
        captured_kwargs = {}

        @asynccontextmanager
        async def _stream(*args, **kwargs):
            captured_kwargs.update(kwargs)
            resp = AsyncMock()
            resp.status_code = 200

            async def _aiter():
                yield _make_sse_chunk("ok")
                yield "data: [DONE]"

            resp.aiter_lines = _aiter
            yield resp

        client = _make_client(temperature=0.7)
        client._client = MagicMock()
        client._client.stream = _stream

        tokens = [t async for t in client.stream_chat(
            [{"role": "user", "content": "hi"}],
            temperature=0.3,
        )]
        assert tokens == ["ok"]
        body = captured_kwargs.get("json", {})
        assert body["temperature"] == 0.3
