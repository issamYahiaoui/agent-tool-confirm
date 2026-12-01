"""HTTP transport: thin routes, one use case each. Same routes and JSON as the NestJS backend."""

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from typing import Annotated, Any

from agent_tool_confirm import Countersign, HmacKey, MemorySpentTokenStore, SpentTokenStore, VerifiedCall
from agent_tool_confirm.fastapi import countersigned
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, Response

from .adapters import MemoryCustomerRepository, ScriptedAgent
from .application import ApprovalsService, NothingToProposeError, UnsupportedToolError
from .config import Settings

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


def create_app(settings: Settings, store: SpentTokenStore | None = None, now: Any = None) -> FastAPI:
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
        yield

    extra: dict[str, Any] = {"now": now} if now is not None else {}
    countersign = Countersign(
        signer=HmacKey(kid=settings.countersign_kid, secret=settings.countersign_secret),
        store=LazyStore(),
        ttl_seconds=settings.countersign_ttl_seconds,
        **extra,
    )
    service = ApprovalsService(countersign, ScriptedAgent(), MemoryCustomerRepository())
    app = FastAPI(title="Countersign FastAPI example", lifespan=lifespan)

    @app.exception_handler(HTTPException)
    async def http_error(_: Request, exc: HTTPException) -> JSONResponse:  # pyright: ignore[reportUnusedFunction]
        body = exc.detail if isinstance(exc.detail, dict) else {"error": "http", "message": str(exc.detail)}
        return JSONResponse(body, status_code=exc.status_code)

    @app.exception_handler(NothingToProposeError)
    async def nothing(_: Request, exc: NothingToProposeError) -> JSONResponse:  # pyright: ignore[reportUnusedFunction]
        return JSONResponse({"error": "nothing_to_propose", "message": str(exc)}, status_code=409)

    @app.exception_handler(UnsupportedToolError)
    async def unsupported(_: Request, exc: UnsupportedToolError) -> JSONResponse:  # pyright: ignore[reportUnusedFunction]
        return JSONResponse({"error": "unsupported_tool", "message": str(exc)}, status_code=422)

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
        return {"backend": BACKEND, "rejected": verified.call.model_dump()}

    @app.post("/reset", status_code=204)
    async def reset() -> Response:  # pyright: ignore[reportUnusedFunction]
        await service.reset()
        return Response(status_code=204)

    return app
