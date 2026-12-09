import asyncio
import os
import time
import uuid
from collections.abc import AsyncIterator
from typing import Any, cast

import pytest
from redis.asyncio import Redis

from agent_tool_confirm import Countersign, HmacKey, TokenSpentError
from agent_tool_confirm.redis import RedisSpentTokenStore

from .conftest import DELETE_CALL, SECRET


class RecordingClient:
    """Records the commands and answers like redis-py does for `SET ... NX`."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, str, dict[str, Any]]] = []
        self._keys: set[str] = set()

    async def set(self, name: str, value: str, **options: Any) -> bool | None:
        self.calls.append((name, value, options))
        if name in self._keys:
            return None
        self._keys.add(name)
        return True


def recording_store(**options: Any) -> tuple[RedisSpentTokenStore, RecordingClient]:
    client = RecordingClient()
    return RedisSpentTokenStore(cast(Redis, client), **options), client


async def test_sends_set_nx_exat() -> None:
    store, client = recording_store()
    assert await store.mark_spent("abc", 2_000_000_000) is True
    assert client.calls == [("countersign:spent:abc", "1", {"nx": True, "exat": 2_000_000_000})]


async def test_second_spend_is_refused() -> None:
    store, _ = recording_store()
    assert await store.mark_spent("abc", 2_000_000_000) is True
    assert await store.mark_spent("abc", 2_000_000_000) is False


async def test_custom_prefix() -> None:
    store, client = recording_store(key_prefix="app:")
    await store.mark_spent("abc", 10)
    assert client.calls[0][0] == "app:abc"


async def test_purge_leaves_expiry_to_redis() -> None:
    store, _ = recording_store()
    assert await store.purge_expired(3_000_000_000) == 0


REDIS_URL = os.environ.get("REDIS_URL")
needs_redis = pytest.mark.skipif(REDIS_URL is None, reason="set REDIS_URL to run against Redis")


def later() -> int:
    return int(time.time()) + 300


def real_countersign(store: RedisSpentTokenStore) -> Countersign:
    """Real Redis needs the real clock: a key whose EXAT is already past is dropped at once."""
    return Countersign(signer=HmacKey(kid="k1", secret=SECRET), store=store)


@pytest.fixture
async def redis_clients() -> AsyncIterator[list[Redis]]:
    clients: list[Redis] = []
    yield clients
    for client in clients:
        await client.aclose()


@pytest.fixture
def prefix() -> str:
    return f"countersign-test:{uuid.uuid4().hex}:"


def connect(clients: list[Redis]) -> Redis:
    assert REDIS_URL is not None
    # redis-py leaves the **kwargs of from_url untyped.
    client = Redis.from_url(REDIS_URL)  # pyright: ignore[reportUnknownMemberType]
    clients.append(client)
    return client


@needs_redis
async def test_redis_spends_once(redis_clients: list[Redis], prefix: str) -> None:
    store = RedisSpentTokenStore(connect(redis_clients), key_prefix=prefix)
    assert await store.mark_spent("jti-once", later()) is True
    assert await store.mark_spent("jti-once", later()) is False


@needs_redis
async def test_redis_sets_expiry(redis_clients: list[Redis], prefix: str) -> None:
    client = connect(redis_clients)
    expires_at = later()
    await RedisSpentTokenStore(client, key_prefix=prefix).mark_spent("jti-ttl", expires_at)
    assert await client.expiretime(f"{prefix}jti-ttl") == expires_at


@needs_redis
async def test_redis_concurrent_confirms_one_wins(redis_clients: list[Redis], prefix: str) -> None:
    stores = [RedisSpentTokenStore(connect(redis_clients), key_prefix=prefix) for _ in range(8)]
    token = real_countersign(stores[0]).preview(DELETE_CALL).token
    outcomes = await asyncio.gather(
        *(real_countersign(store).confirm(token) for store in stores for _ in range(2)),
        return_exceptions=True,
    )
    refused = [o for o in outcomes if isinstance(o, BaseException)]
    assert len(outcomes) - len(refused) == 1
    assert len(refused) == 15
    assert all(isinstance(o, TokenSpentError) for o in refused)


@needs_redis
async def test_redis_blocks_replay(redis_clients: list[Redis], prefix: str) -> None:
    countersign = real_countersign(RedisSpentTokenStore(connect(redis_clients), key_prefix=prefix))
    token = countersign.preview(DELETE_CALL).token
    await countersign.confirm(token)
    with pytest.raises(TokenSpentError):
        await countersign.confirm(token)
