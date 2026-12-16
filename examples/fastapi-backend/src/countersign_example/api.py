"""HTTP transport: thin routes, one use case each. Same routes and JSON as the NestJS backend."""

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from typing import Annotated, Any, cast

import httpx2 as httpx
from agent_tool_confirm import (
    Countersign,
    HmacKey,
    MemorySpentTokenStore,
    SpentTokenStore,
    VerifiedCall,
    purging,
)
from agent_tool_confirm.fastapi import HTTP_STATUS_BY_CODE, countersigned
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, Response

from .adapters import MemoryCustomerRepository, ScriptedAgent
from .application import (
    AgentFailedError,
    AgentRateLimitedError,
    ApprovalsService,
    NothingToProposeError,
    UnsupportedToolError,
)
from .config import Settings
from .model_agent import OpenAiCompatibleAgent
from .ports import AgentPort, ApprovalTelemetry
from .telemetry import OtelApprovalTelemetry

BACKEND = "fastapi"


def _camel(preview_or_verified: dict[str, Any]) -> dict[str, Any]:
    renames = {"issued_at": "issuedAt", "expires_at": "expiresAt"}
    return {renames.get(k, k): v for k, v in preview_or_verified.items()}


async def _sql_store(database_url: str) -> SpentTokenStore:
    from agent_tool_confirm.sql import SqlSpentTokenStore
    from sqlalchemy.ext.asyncio import create_async_engine

    url = database_url.replace("postgres://", "postgresql+psycopg://", 1).replace(
        "postgresql://", "postgresql+psycopg://", 1
    )
    store = SqlSpentTokenStore(create_async_engine(url, pool_size=5))
    await store.create_table()
    return store


def _refusal_code(detail: Any) -> str | None:
    if not isinstance(detail, dict):
        return None
    code: object = cast(dict[str, object], detail).get("error")
    return code if isinstance(code, str) and code in HTTP_STATUS_BY_CODE else None


def _agent(settings: Settings, transport: httpx.AsyncBaseTransport | None) -> AgentPort:
    """The scripted agent unless a model is configured: no key, no network and no tokens by default."""
    if settings.agent_mode != "openai" or settings.agent_base_url is None or settings.agent_model is None:
        return ScriptedAgent()
    return OpenAiCompatibleAgent(
        base_url=str(settings.agent_base_url),
        model=settings.agent_model,
        api_key=settings.agent_api_key,
        max_requests_per_minute=settings.agent_max_requests_per_minute,
        timeout_ms=settings.agent_timeout_ms,
        transport=transport,
    )


def create_app(
    settings: Settings,
    store: SpentTokenStore | None = None,
    now: Any = None,
    telemetry: ApprovalTelemetry | None = None,
    agent_transport: httpx.AsyncBaseTransport | None = None,
) -> FastAPI:
    holder: dict[str, SpentTokenStore] = {}

    class LazyStore:
        """Resolves the real store at startup, so the app object can be built synchronously."""

        async def mark_spent(self, jti: str, expires_at: int) -> bool:
            return await holder["store"].mark_spent(jti, expires_at)

        async def purge_expired(self, now: int) -> int:
            return await holder["store"].purge_expired(now)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncGenerator[None]:
        if store is not None:
            holder["store"] = store
        elif settings.database_url:
            holder["store"] = await _sql_store(settings.database_url)
        else:
            holder["store"] = MemorySpentTokenStore()
        # Drops spent-token rows once their token has expired, every 300 seconds by default.
        async with purging(countersign):
            yield

    extra: dict[str, Any] = {"now": now} if now is not None else {}
    countersign = Countersign(
        signer=HmacKey(kid=settings.countersign_kid, secret=settings.countersign_secret),
        store=LazyStore(),
        ttl_seconds=settings.countersign_ttl_seconds,
        **extra,
    )
    service = ApprovalsService(
        countersign,
        _agent(settings, agent_transport),
        MemoryCustomerRepository(),
        telemetry or OtelApprovalTelemetry(),
    )
    app = FastAPI(title="Countersign FastAPI example", lifespan=lifespan)

    @app.exception_handler(HTTPException)
    async def http_error(request: Request, exc: HTTPException) -> JSONResponse:  # pyright: ignore[reportUnusedFunction]
        code = _refusal_code(exc.detail)
        if code and request.url.path.startswith("/approvals/"):
            service.record_refusal("reject" if request.url.path.endswith("/reject") else "confirm", code)
        body = exc.detail if isinstance(exc.detail, dict) else {"error": "http", "message": str(exc.detail)}
        return JSONResponse(body, status_code=exc.status_code)

    @app.exception_handler(NothingToProposeError)
    async def nothing(_: Request, exc: NothingToProposeError) -> JSONResponse:  # pyright: ignore[reportUnusedFunction]
        return JSONResponse({"error": "nothing_to_propose", "message": str(exc)}, status_code=409)

    @app.exception_handler(UnsupportedToolError)
    async def unsupported(_: Request, exc: UnsupportedToolError) -> JSONResponse:  # pyright: ignore[reportUnusedFunction]
        return JSONResponse({"error": "unsupported_tool", "message": str(exc)}, status_code=422)

    @app.exception_handler(AgentRateLimitedError)
    async def rate_limited(_: Request, exc: AgentRateLimitedError) -> JSONResponse:  # pyright: ignore[reportUnusedFunction]
        return JSONResponse({"error": "rate_limited", "message": str(exc)}, status_code=429)

    @app.exception_handler(AgentFailedError)
    async def agent_failed(_: Request, exc: AgentFailedError) -> JSONResponse:  # pyright: ignore[reportUnusedFunction]
        return JSONResponse({"error": "agent_failed", "message": str(exc)}, status_code=502)

    @app.get("/health")
    async def health() -> dict[str, Any]:  # pyright: ignore[reportUnusedFunction]
        return {"ok": True, "backend": BACKEND}

    @app.get("/customers")
    async def customers() -> dict[str, Any]:  # pyright: ignore[reportUnusedFunction]
        listed = await service.list_customers()
        return {"backend": BACKEND, "customers": [c.model_dump(by_alias=True) for c in listed]}

    @app.post("/proposals")
    async def propose() -> dict[str, Any]:  # pyright: ignore[reportUnusedFunction]
        preview = await service.propose()
        return {"backend": BACKEND, **_camel(preview.model_dump())}

    @app.post("/approvals/confirm")
    async def confirm(  # pyright: ignore[reportUnusedFunction]
        verified: Annotated[VerifiedCall, Depends(countersigned(countersign))],
    ) -> dict[str, Any]:
        outcome = await service.execute(verified)
        return {"backend": BACKEND, "executed": verified.call.model_dump(), "outcome": outcome}

    @app.post("/approvals/reject")
    async def reject(  # pyright: ignore[reportUnusedFunction]
        verified: Annotated[VerifiedCall, Depends(countersigned(countersign, action="reject"))],
    ) -> dict[str, Any]:
        return {"backend": BACKEND, "rejected": service.reject(verified).model_dump()}

    @app.post("/reset", status_code=204)
    async def reset() -> Response:  # pyright: ignore[reportUnusedFunction]
        await service.reset()
        return Response(status_code=204)

    return app
