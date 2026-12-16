import asyncio
import logging

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError

from agent_tool_confirm import (
    DEFAULT_PURGE_INTERVAL_SECONDS,
    HmacKey,
    SyncCountersign,
    SyncMemorySpentTokenStore,
    purge_periodically,
    purging,
)
from agent_tool_confirm.fastapi import purge_lifespan

from .conftest import DELETE_CALL, SECRET, FakeClock, Rig, make_rig


class ManualSleep:
    """Stands in for `asyncio.sleep`: a sleep lasts until `tick()`, which moves the fake clock on."""

    def __init__(self, clock: FakeClock) -> None:
        self.clock = clock
        self.delays: list[float] = []
        self._wake: asyncio.Future[None] | None = None
        self._asleep = asyncio.Event()

    async def __call__(self, delay: float) -> None:
        self.delays.append(delay)
        self._wake = asyncio.get_running_loop().create_future()
        self._asleep.set()
        await self._wake

    async def asleep(self) -> None:
        """Wait until the loop is sleeping, so every purge before it has finished."""
        await asyncio.wait_for(self._asleep.wait(), 1)

    async def tick(self) -> None:
        """Let one interval pass, then wait until the purge it triggered has finished."""
        await self.asleep()
        self._asleep.clear()
        self.clock.advance(self.delays[-1])
        assert self._wake is not None
        self._wake.set_result(None)
        await self.asleep()


async def spend_short_and_long() -> Rig:
    """One token that expires after 60 s and one after an hour, both spent."""
    rig = make_rig()
    short = rig.countersign.preview(DELETE_CALL, ttl_seconds=60)
    long = rig.countersign.preview(DELETE_CALL, ttl_seconds=3_600)
    await rig.countersign.confirm(short.token)
    await rig.countersign.confirm(long.token)
    return rig


async def test_purge_expired_uses_the_instance_clock() -> None:
    rig = await spend_short_and_long()
    assert await rig.countersign.purge_expired() == 0
    rig.clock.advance(61)
    assert await rig.countersign.purge_expired() == 1
    assert len(rig.store) == 1


async def test_purge_keeps_rows_until_the_leeway_has_passed() -> None:
    rig = make_rig(leeway_seconds=30)
    await rig.countersign.confirm(rig.countersign.preview(DELETE_CALL, ttl_seconds=60).token)
    rig.clock.advance(61)
    assert await rig.countersign.purge_expired() == 0
    rig.clock.advance(30)
    assert await rig.countersign.purge_expired() == 1


def test_sync_purge_expired_uses_the_instance_clock() -> None:
    clock = FakeClock()
    store = SyncMemorySpentTokenStore()
    countersign = SyncCountersign(signer=HmacKey(kid="k1", secret=SECRET), store=store, now=clock.now)
    countersign.confirm(countersign.preview(DELETE_CALL, ttl_seconds=60).token)
    countersign.confirm(countersign.preview(DELETE_CALL, ttl_seconds=3_600).token)
    clock.advance(61)
    assert countersign.purge_expired() == 1
    assert len(store) == 1


async def test_purging_removes_expired_rows_and_keeps_live_ones() -> None:
    rig = await spend_short_and_long()
    sleep = ManualSleep(rig.clock)
    purged: list[int] = []
    async with purging(rig.countersign, every_seconds=60, on_purged=purged.append, sleep=sleep):
        await sleep.tick()  # clock +60: nothing expired yet
        assert purged == [0]
        await sleep.tick()  # clock +120: the 60 s token is gone, the hour-long one stays
        assert purged == [0, 1]
        assert len(rig.store) == 1
    assert sleep.delays == [60, 60, 60]


async def test_purging_defaults_to_300_seconds() -> None:
    rig = await spend_short_and_long()
    sleep = ManualSleep(rig.clock)
    async with purging(rig.countersign, sleep=sleep):
        await sleep.tick()
    assert DEFAULT_PURGE_INTERVAL_SECONDS == 300
    assert sleep.delays[0] == 300
    assert len(rig.store) == 1


async def test_purging_stops_when_the_block_exits() -> None:
    rig = await spend_short_and_long()
    sleep = ManualSleep(rig.clock)
    async with purging(rig.countersign, every_seconds=60, sleep=sleep):
        await sleep.asleep()
    rig.clock.advance(10_000)
    await asyncio.sleep(0)
    assert len(rig.store) == 2


async def test_a_failed_purge_is_reported_and_the_loop_continues() -> None:
    calls = 0

    class Flaky:
        async def purge_expired(self) -> int:
            nonlocal calls
            calls += 1
            if calls == 1:
                raise RuntimeError("db down")
            return 3

    errors: list[Exception] = []
    purged: list[int] = []
    sleep = ManualSleep(FakeClock())
    task = asyncio.create_task(
        purge_periodically(
            Flaky(), every_seconds=1, on_error=errors.append, on_purged=purged.append, sleep=sleep
        )
    )
    await sleep.tick()
    await sleep.tick()
    task.cancel()
    assert [str(e) for e in errors] == ["db down"]
    assert purged == [3]


async def test_failures_are_logged_by_default(
    caplog: pytest.LogCaptureFixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Running an Alembic migration earlier in the session disables loggers that already exist.
    monkeypatch.setattr(logging.getLogger("agent_tool_confirm"), "disabled", False)

    class Broken:
        async def purge_expired(self) -> int:
            raise RuntimeError("db down")

    sleep = ManualSleep(FakeClock())
    with caplog.at_level(logging.ERROR, logger="agent_tool_confirm"):
        async with purging(Broken(), every_seconds=1, sleep=sleep):
            await sleep.tick()
    assert "purging spent tokens failed: db down" in caplog.text


@pytest.mark.parametrize("every_seconds", [0, -5, 86_401])
async def test_refuses_an_interval_out_of_range(every_seconds: int) -> None:
    rig = make_rig()
    with pytest.raises(ValidationError):
        async with purging(rig.countersign, every_seconds=every_seconds):
            pass


def test_fastapi_lifespan_purges_while_the_app_runs() -> None:
    rig = make_rig()
    sleep = ManualSleep(rig.clock)
    short = rig.countersign.preview(DELETE_CALL, ttl_seconds=60)
    long = rig.countersign.preview(DELETE_CALL, ttl_seconds=3_600)
    purged: list[int] = []
    app = FastAPI(
        lifespan=purge_lifespan(rig.countersign, every_seconds=60, on_purged=purged.append, sleep=sleep)
    )

    @app.post("/spend")
    async def spend() -> dict[str, bool]:  # pyright: ignore[reportUnusedFunction]
        await rig.countersign.confirm(short.token)
        await rig.countersign.confirm(long.token)
        return {"ok": True}

    with TestClient(app) as client:
        assert client.post("/spend").status_code == 200
        portal = client.portal
        assert portal is not None
        portal.call(sleep.tick)  # clock +60: the short token has not passed its expiry yet
        portal.call(sleep.tick)  # clock +120: its row goes, the hour-long one stays
        assert purged == [0, 1]
        assert len(rig.store) == 1
