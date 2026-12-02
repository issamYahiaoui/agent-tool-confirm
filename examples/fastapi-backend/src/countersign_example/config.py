"""Environment configuration, validated with pydantic-settings."""

from pydantic import AnyHttpUrl, Field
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
