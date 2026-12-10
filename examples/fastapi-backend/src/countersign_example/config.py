"""Environment configuration, validated with pydantic-settings."""

from typing import Literal, Self

from pydantic import AnyHttpUrl, Field, HttpUrl, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(extra="ignore")

    port: int = Field(default=3002, ge=1, le=65_535)
    # base64url, at least 32 bytes. Both example backends share it so tokens verify in either.
    countersign_secret: str = Field(min_length=43)
    countersign_kid: str = Field(default="demo-1", min_length=1)
    countersign_ttl_seconds: int = Field(default=120, ge=1, le=86_400)
    # Postgres for the spent-token store. Without it, spent tokens live in memory.
    database_url: str | None = None
    # OTLP/HTTP collector. Telemetry stays off unless it is set and its host resolves (compose `obs` profile).
    otel_exporter_otlp_endpoint: AnyHttpUrl | None = None
    otel_service_name: str = Field(default="countersign-fastapi-backend", min_length=1)
    otel_metric_export_interval: int = Field(default=5_000, ge=100)
    # `scripted` (default) needs nothing and spends nothing; `openai` calls a model.
    agent_mode: Literal["scripted", "openai"] = "scripted"
    # Any OpenAI-compatible Chat Completions API, up to the version: https://api.openai.com/v1
    agent_base_url: HttpUrl | None = None
    agent_api_key: str | None = Field(default=None, min_length=1)
    agent_model: str | None = Field(default=None, min_length=1)
    agent_max_requests_per_minute: int = Field(default=10, ge=1, le=600)
    agent_timeout_ms: int = Field(default=15_000, ge=100, le=120_000)

    @field_validator("agent_base_url", "agent_api_key", "agent_model", mode="before")
    @classmethod
    def _empty_is_unset(cls, value: object) -> object:
        """Compose passes unset optional variables as empty strings."""
        return None if value == "" else value

    @model_validator(mode="after")
    def _model_needs_endpoint(self) -> Self:
        if self.agent_mode == "openai" and (self.agent_base_url is None or self.agent_model is None):
            raise ValueError("AGENT_MODE=openai needs AGENT_BASE_URL and AGENT_MODEL")
        return self
