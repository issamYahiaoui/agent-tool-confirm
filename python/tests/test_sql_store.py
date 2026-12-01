import asyncio
import os
from collections.abc import AsyncIterator

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from agent_tool_confirm import TokenSpentError
from agent_tool_confirm.sql import SqlSpentTokenStore

from .conftest import DELETE_CALL, make_rig

URLS = ["sqlite+aiosqlite:///:memory:"]
if database_url := os.environ.get("DATABASE_URL"):
    URLS.append(database_url.replace("postgres://", "postgresql+psycopg://", 1))


@pytest.fixture(params=URLS, ids=lambda url: url.split(":", 1)[0])
async def store(request: pytest.FixtureRequest) -> AsyncIterator[SqlSpentTokenStore]:
    engine = create_async_engine(request.param)
    sql_store = SqlSpentTokenStore(engine)
    await sql_store.create_table()
    async with engine.begin() as connection:
        await connection.execute(text("delete from countersign_spent_tokens"))
    yield sql_store
    await engine.dispose()


async def test_spends_once(store: SqlSpentTokenStore) -> None:
    assert await store.mark_spent("jti-once", 2_000_000_000) is True
    assert await store.mark_spent("jti-once", 2_000_000_000) is False


async def test_one_concurrent_spend_wins(store: SqlSpentTokenStore) -> None:
    results = await asyncio.gather(*(store.mark_spent("jti-race", 2_000_000_000) for _ in range(10)))
    assert results.count(True) == 1


async def test_purges_only_expired(store: SqlSpentTokenStore) -> None:
    await store.mark_spent("jti-old", 1_000)
    await store.mark_spent("jti-new", 3_000_000_000)
    assert await store.purge_expired(2_000) == 1
    assert await store.mark_spent("jti-new", 3_000_000_000) is False


async def test_blocks_replays_through_countersign(store: SqlSpentTokenStore) -> None:
    countersign = make_rig(store=store).countersign
    token = countersign.preview(DELETE_CALL).token
    await countersign.confirm(token)
    with pytest.raises(TokenSpentError):
        await countersign.confirm(token)
