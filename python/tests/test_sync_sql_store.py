"""SyncSqlSpentTokenStore on SQLite, and on Postgres when DATABASE_URL is set (as in CI)."""

import os
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest
from sqlalchemy import create_engine, text

from agent_tool_confirm import HmacKey, SyncCountersign, TokenSpentError
from agent_tool_confirm.sql import SyncSqlSpentTokenStore

from .conftest import DELETE_CALL, SECRET, FakeClock

BACKENDS = ["sqlite"]
if os.environ.get("DATABASE_URL"):
    BACKENDS.append("postgresql")


def _url(backend: str, tmp_path: Path) -> str:
    if backend == "sqlite":
        # A file, not :memory:, so every thread in the race test opens its own connection.
        return f"sqlite:///{tmp_path / 'spent.db'}"
    return os.environ["DATABASE_URL"].replace("postgres://", "postgresql+psycopg://", 1)


@pytest.fixture(params=BACKENDS)
def store(request: pytest.FixtureRequest, tmp_path: Path) -> Iterator[SyncSqlSpentTokenStore]:
    engine = create_engine(_url(request.param, tmp_path), pool_size=16)
    sql_store = SyncSqlSpentTokenStore(engine)
    sql_store.create_table()
    with engine.begin() as connection:
        connection.execute(text("delete from countersign_spent_tokens"))
    yield sql_store
    engine.dispose()


def test_spends_once(store: SyncSqlSpentTokenStore) -> None:
    assert store.mark_spent("jti-once", 2_000_000_000) is True
    assert store.mark_spent("jti-once", 2_000_000_000) is False


def test_one_concurrent_spend_wins(store: SyncSqlSpentTokenStore) -> None:
    def spend(_: int) -> bool:
        return store.mark_spent("jti-race", 2_000_000_000)

    with ThreadPoolExecutor(max_workers=10) as pool:
        results = list(pool.map(spend, range(10)))
    assert results.count(True) == 1


def test_purges_only_expired(store: SyncSqlSpentTokenStore) -> None:
    store.mark_spent("jti-old", 1_000)
    store.mark_spent("jti-new", 3_000_000_000)
    assert store.purge_expired(2_000) == 1
    assert store.mark_spent("jti-new", 3_000_000_000) is False


def test_blocks_replays_through_sync_countersign(store: SyncSqlSpentTokenStore) -> None:
    countersign = SyncCountersign(signer=HmacKey(kid="k1", secret=SECRET), store=store, now=FakeClock().now)
    token = countersign.preview(DELETE_CALL).token
    countersign.confirm(token)
    with pytest.raises(TokenSpentError):
        countersign.confirm(token)
