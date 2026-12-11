"""Ports: what the use case needs from keys and storage."""

from typing import Protocol, runtime_checkable

from .domain.token import Algorithm


class Signer(Protocol):
    """Produces signatures for new tokens."""

    @property
    def kid(self) -> str: ...
    @property
    def alg(self) -> Algorithm: ...
    def sign(self, data: bytes) -> bytes: ...


@runtime_checkable
class Verifier(Protocol):
    """Checks signatures on incoming tokens. One verifier per key id."""

    @property
    def kid(self) -> str: ...
    @property
    def alg(self) -> Algorithm: ...
    def verify(self, data: bytes, signature: bytes) -> bool: ...


class SpentTokenStore(Protocol):
    """Remembers which tokens were used; the only state Countersign keeps.

    `mark_spent` must be atomic: two concurrent calls with the same id must not both return True.
    """

    async def mark_spent(self, jti: str, expires_at: int) -> bool:
        """Record the id as spent. True if this call spent it, False if it was already spent."""
        ...

    async def purge_expired(self, now: int) -> int:
        """Delete records that expired before `now` (Unix seconds). Returns how many were removed."""
        ...


class SyncSpentTokenStore(Protocol):
    """The blocking twin of `SpentTokenStore`, for `SyncCountersign`.

    `mark_spent` must be atomic across threads and processes: two concurrent calls with the
    same id must not both return True.
    """

    def mark_spent(self, jti: str, expires_at: int) -> bool:
        """Record the id as spent. True if this call spent it, False if it was already spent."""
        ...

    def purge_expired(self, now: int) -> int:
        """Delete records that expired before `now` (Unix seconds). Returns how many were removed."""
        ...
