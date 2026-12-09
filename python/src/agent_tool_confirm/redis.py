"""Redis spent-token store. Requires the `redis` extra: `pip install agent-tool-confirm[redis]`."""

from .adapters.redis_store import DEFAULT_REDIS_KEY_PREFIX, RedisSpentTokenStore

__all__ = ["DEFAULT_REDIS_KEY_PREFIX", "RedisSpentTokenStore"]
