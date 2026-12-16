"""The same use case for code that is not async: Django, Flask, Celery tasks, scripts."""

import math
import time
from collections.abc import Callable, Iterable

from ..domain.errors import TokenSpentError
from ..ports import Signer, SyncSpentTokenStore, Verifier
from .countersign import DEFAULT_TTL_SECONDS, CountersignCore, VerifiedCall, random_token_id


class SyncCountersign(CountersignCore):
    """`Countersign` with blocking `confirm` and `reject`, backed by a `SyncSpentTokenStore`.

    Tokens are identical in both front ends, so a token previewed by one verifies in the other
    when they share keys, and both can share one SQL table of spent tokens.
    """

    def __init__(
        self,
        *,
        signer: Signer,
        store: SyncSpentTokenStore,
        verifiers: Iterable[Verifier] = (),
        ttl_seconds: int = DEFAULT_TTL_SECONDS,
        leeway_seconds: int = 0,
        now: Callable[[], float] = time.time,
        new_token_id: Callable[[], str] = random_token_id,
    ) -> None:
        super().__init__(
            signer=signer,
            verifiers=verifiers,
            ttl_seconds=ttl_seconds,
            leeway_seconds=leeway_seconds,
            now=now,
            new_token_id=new_token_id,
        )
        self._store = store

    def confirm(self, token: str, *, tool: str | None = None, audience: str | None = None) -> VerifiedCall:
        """The human approved: verify, spend, and return the call for the server to execute.

        Pass `tool` to refuse a token minted for a different tool, and `audience` (the approver)
        for a token bound at preview; both are checked before the token is spent.
        """
        return self._spend(token, tool, audience)

    def reject(self, token: str, *, tool: str | None = None, audience: str | None = None) -> VerifiedCall:
        """The human rejected: verify and spend, so the token can never be confirmed later."""
        return self._spend(token, tool, audience)

    def purge_expired(self) -> int:
        """Delete spent-token records whose token has expired, leeway included, by this clock.

        Returns how many were removed. Call it from a scheduled job (cron, Celery beat).
        """
        return self._store.purge_expired(math.floor(self._now()))

    def _spend(self, token: str, tool: str | None, audience: str | None) -> VerifiedCall:
        verified = self._check_spendable(token, tool, audience)
        if not self._store.mark_spent(verified.jti, self._spend_until(verified)):
            raise TokenSpentError(f"token {verified.jti} was already used")
        return verified
