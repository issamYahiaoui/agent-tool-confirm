"""FastAPI dependency. Requires the `fastapi` extra: `pip install agent-tool-confirm[fastapi]`."""

import asyncio
from collections.abc import Awaitable, Callable
from contextlib import AbstractAsyncContextManager
from typing import Annotated, Any, Literal

from fastapi import Depends, Header, HTTPException

from ..application.countersign import Countersign, VerifiedCall
from ..application.purge import DEFAULT_PURGE_INTERVAL_SECONDS, Purgeable, Sleep, purging
from ..domain.errors import CountersignError

HTTP_STATUS_BY_CODE: dict[str, int] = {
    "missing_token": 401,
    "malformed": 400,
    "invalid_call": 400,
    "unknown_key": 401,
    "bad_signature": 401,
    "wrong_tool": 403,
    "wrong_audience": 403,
    "spent": 409,
    "expired": 410,
}


def _http_error(code: str, message: str) -> HTTPException:
    return HTTPException(HTTP_STATUS_BY_CODE[code], detail={"error": code, "message": message})


type AudienceResolver = Callable[..., str | None] | Callable[..., Awaitable[str | None]]
"""A FastAPI dependency that returns the approver for the request, or None when there is none."""


def _no_audience() -> None:
    return None


def countersigned(
    countersign: Countersign,
    *,
    tool: str | None = None,
    action: Literal["confirm", "reject"] = "confirm",
    header: str = "X-Countersign-Token",
    audience: AudienceResolver | None = None,
) -> Callable[..., Awaitable[VerifiedCall]]:
    """Build a dependency that confirms (or rejects) the token sent in `header`.

    The route receives the verified call; it never reads tool arguments from the request.
    Pass `tool` so a token minted for another tool is refused before it is spent.
    Pass `audience`, a dependency resolving the approver (for example the authenticated user's
    id), so a token bound at preview is refused as `wrong_audience` for anyone else.
    """
    resolve_audience = audience or _no_audience

    async def dependency(
        approver: Annotated[str | None, Depends(resolve_audience)],
        token: Annotated[str | None, Header(alias=header)] = None,
    ) -> VerifiedCall:
        if not token:
            raise _http_error("missing_token", "send the preview token in the request header")
        spend = countersign.reject if action == "reject" else countersign.confirm
        try:
            return await spend(token, tool=tool, audience=approver)
        except CountersignError as error:
            raise _http_error(error.code, str(error)) from None

    return dependency


def purge_lifespan(
    countersign: Purgeable,
    *,
    every_seconds: int = DEFAULT_PURGE_INTERVAL_SECONDS,
    on_purged: Callable[[int], object] | None = None,
    sleep: Sleep = asyncio.sleep,
) -> Callable[[Any], AbstractAsyncContextManager[None]]:
    """A FastAPI `lifespan` that purges expired spent-token records every `every_seconds`.

    Pass it as `FastAPI(lifespan=purge_lifespan(countersign))`. An app that already has a
    lifespan enters `purging(countersign)` inside its own instead. Failures are logged on the
    `agent_tool_confirm` logger and the next interval tries again.
    """

    def lifespan(_app: Any) -> AbstractAsyncContextManager[None]:
        return purging(countersign, every_seconds=every_seconds, on_purged=on_purged, sleep=sleep)

    return lifespan
