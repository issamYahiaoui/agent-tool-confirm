"""FastAPI dependency. Requires the `fastapi` extra: `pip install agent-tool-confirm[fastapi]`."""

from collections.abc import Awaitable, Callable
from typing import Annotated, Literal

from fastapi import Header, HTTPException

from ..application.countersign import Countersign, VerifiedCall
from ..domain.errors import CountersignError

HTTP_STATUS_BY_CODE: dict[str, int] = {
    "missing_token": 401,
    "malformed": 400,
    "invalid_call": 400,
    "unknown_key": 401,
    "bad_signature": 401,
    "wrong_tool": 403,
    "spent": 409,
    "expired": 410,
}


def _http_error(code: str, message: str) -> HTTPException:
    return HTTPException(HTTP_STATUS_BY_CODE[code], detail={"error": code, "message": message})


def countersigned(
    countersign: Countersign,
    *,
    tool: str | None = None,
    action: Literal["confirm", "reject"] = "confirm",
    header: str = "X-Countersign-Token",
) -> Callable[..., Awaitable[VerifiedCall]]:
    """Build a dependency that confirms (or rejects) the token sent in `header`.

    The route receives the verified call; it never reads tool arguments from the request.
    Pass `tool` so a token minted for another tool is refused before it is spent.
    """

    async def dependency(token: Annotated[str | None, Header(alias=header)] = None) -> VerifiedCall:
        if not token:
            raise _http_error("missing_token", "send the preview token in the request header")
        spend = countersign.reject if action == "reject" else countersign.confirm
        try:
            return await spend(token, tool=tool)
        except CountersignError as error:
            raise _http_error(error.code, str(error)) from None

    return dependency
