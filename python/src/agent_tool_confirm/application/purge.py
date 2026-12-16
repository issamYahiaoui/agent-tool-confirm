"""Purge expired spent-token records on an interval, in the background of an asyncio app."""

import asyncio
import contextlib
import logging
from collections.abc import AsyncGenerator, Awaitable, Callable
from typing import Annotated, Protocol

from pydantic import Field, TypeAdapter

DEFAULT_PURGE_INTERVAL_SECONDS = 300
"""Default interval between purges: the default token lifetime, so the store holds about two TTLs of rows."""

_every_seconds = TypeAdapter(Annotated[int, Field(strict=True, ge=1, le=86_400)])
_logger = logging.getLogger("agent_tool_confirm")

type Sleep = Callable[[float], Awaitable[object]]
"""Waits the given number of seconds. `asyncio.sleep` by default; injected by tests."""


class Purgeable(Protocol):
    """Anything that can purge, such as a `Countersign` instance."""

    async def purge_expired(self) -> int: ...


def _log_error(error: Exception) -> None:
    _logger.error("purging spent tokens failed: %s", error)


async def purge_periodically(
    target: Purgeable,
    *,
    every_seconds: int = DEFAULT_PURGE_INTERVAL_SECONDS,
    on_purged: Callable[[int], object] | None = None,
    on_error: Callable[[Exception], object] = _log_error,
    sleep: Sleep = asyncio.sleep,
) -> None:
    """Call `target.purge_expired()` every `every_seconds`, until cancelled.

    One purge runs at a time, so a slow database never piles up concurrent deletes. A failed
    purge goes to `on_error` (logged by default) and the loop keeps going.
    """
    interval = _every_seconds.validate_python(every_seconds)
    while True:
        await sleep(interval)
        try:
            removed = await target.purge_expired()
        except Exception as error:
            on_error(error)
            continue
        if on_purged is not None:
            on_purged(removed)


@contextlib.asynccontextmanager
async def purging(
    target: Purgeable,
    *,
    every_seconds: int = DEFAULT_PURGE_INTERVAL_SECONDS,
    on_purged: Callable[[int], object] | None = None,
    on_error: Callable[[Exception], object] = _log_error,
    sleep: Sleep = asyncio.sleep,
) -> AsyncGenerator[None]:
    """Purge on an interval for as long as the block runs; the task is cancelled on exit."""
    _every_seconds.validate_python(every_seconds)
    task = asyncio.create_task(
        purge_periodically(
            target, every_seconds=every_seconds, on_purged=on_purged, on_error=on_error, sleep=sleep
        ),
        name="countersign-purge",
    )
    try:
        yield
    finally:
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await task
