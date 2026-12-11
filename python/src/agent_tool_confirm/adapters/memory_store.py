"""In-process spent-token store."""

import asyncio
import threading


class MemorySpentTokenStore:
    """Keeps spent token ids in memory. Correct for one process; use the SQL store for more."""

    def __init__(self) -> None:
        self._spent: dict[str, int] = {}
        self._lock = asyncio.Lock()

    async def mark_spent(self, jti: str, expires_at: int) -> bool:
        async with self._lock:
            if jti in self._spent:
                return False
            self._spent[jti] = expires_at
            return True

    async def purge_expired(self, now: int) -> int:
        async with self._lock:
            expired = [jti for jti, expires_at in self._spent.items() if expires_at < now]
            for jti in expired:
                del self._spent[jti]
            return len(expired)

    def __len__(self) -> int:
        return len(self._spent)


class SyncMemorySpentTokenStore:
    """Thread-safe in-memory store for `SyncCountersign`. Correct for one process only."""

    def __init__(self) -> None:
        self._spent: dict[str, int] = {}
        self._lock = threading.Lock()

    def mark_spent(self, jti: str, expires_at: int) -> bool:
        with self._lock:
            if jti in self._spent:
                return False
            self._spent[jti] = expires_at
            return True

    def purge_expired(self, now: int) -> int:
        with self._lock:
            expired = [jti for jti, expires_at in self._spent.items() if expires_at < now]
            for jti in expired:
                del self._spent[jti]
            return len(expired)

    def __len__(self) -> int:
        return len(self._spent)
