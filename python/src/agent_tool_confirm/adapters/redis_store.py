"""Spent-token store on Redis or Valkey through redis-py (async). Install the `redis` extra."""

import math

from redis.asyncio import Redis

DEFAULT_REDIS_KEY_PREFIX = "countersign:spent:"


class RedisSpentTokenStore:
    """One round trip per confirm: `SET <prefix><jti> 1 NX EXAT <expires_at>`.

    `NX` makes the first caller win, and Redis deletes the key itself once the token has
    expired, so `purge_expired` has nothing to do. The default prefix matches the TypeScript
    store, so services in both languages can share one Redis.
    """

    def __init__(self, client: Redis, *, key_prefix: str = DEFAULT_REDIS_KEY_PREFIX) -> None:
        self._client = client
        self._prefix = key_prefix

    async def mark_spent(self, jti: str, expires_at: int) -> bool:
        written = await self._client.set(f"{self._prefix}{jti}", "1", nx=True, exat=math.ceil(expires_at))
        return bool(written)

    async def purge_expired(self, now: int) -> int:
        """Redis expires the keys on its own; always 0."""
        return 0
