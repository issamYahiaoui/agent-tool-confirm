"""The use case: sign a tool call at preview time, release it once at confirmation time."""

import base64
import math
import secrets
import time
from collections.abc import Callable, Iterable, Mapping
from datetime import UTC, datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, JsonValue, TypeAdapter, ValidationError

from ..domain.errors import (
    AudienceMismatchError,
    BadSignatureError,
    InvalidToolCallError,
    TokenExpiredError,
    TokenSpentError,
    ToolMismatchError,
    UnknownKeyError,
)
from ..domain.token import Audience, TokenPayload, assemble_token, decode_token, signing_input_for
from ..domain.tool_call import ToolCall
from ..ports import Signer, SpentTokenStore, Verifier

DEFAULT_TTL_SECONDS = 300
MAX_TTL_SECONDS = 86_400

_ttl = TypeAdapter(Annotated[int, Field(strict=True, ge=1, le=MAX_TTL_SECONDS)])
_leeway = TypeAdapter(Annotated[int, Field(strict=True, ge=0, le=300)])
_audience = TypeAdapter(Annotated[Audience, Field(strict=True)])


class Preview(BaseModel):
    """What `preview` hands back: the token to show the human, and what it covers."""

    model_config = ConfigDict(frozen=True)

    token: str
    call: ToolCall
    jti: str
    issued_at: int
    expires_at: int
    audience: str | None = None
    """The approver the token is bound to, if any."""


class VerifiedCall(BaseModel):
    """A verified token. `call` is the call the human saw, never anything the model resent."""

    model_config = ConfigDict(frozen=True)

    call: ToolCall
    jti: str
    kid: str
    issued_at: int
    expires_at: int
    audience: str | None = None
    """The approver the token is bound to, if any."""


def random_token_id() -> str:
    """128 random bits, base64url: the default `jti` of a new token."""
    return base64.urlsafe_b64encode(secrets.token_bytes(16)).rstrip(b"=").decode("ascii")


class CountersignCore:
    """Signing and verification shared by `Countersign` (async) and `SyncCountersign` (sync).

    Everything here is pure CPU work; only spending a token touches the store, and that is
    the one part the two front ends implement differently.
    """

    def __init__(
        self,
        *,
        signer: Signer,
        verifiers: Iterable[Verifier] = (),
        ttl_seconds: int = DEFAULT_TTL_SECONDS,
        leeway_seconds: int = 0,
        now: Callable[[], float] = time.time,
        new_token_id: Callable[[], str] = random_token_id,
    ) -> None:
        self._signer = signer
        self._verifiers = _index_verifiers(signer, verifiers)
        self._ttl = _ttl.validate_python(ttl_seconds)
        self._leeway = _leeway.validate_python(leeway_seconds)
        self._now = now
        self._new_token_id = new_token_id

    def preview(
        self,
        call: ToolCall | Mapping[str, JsonValue],
        *,
        ttl_seconds: int | None = None,
        audience: str | None = None,
    ) -> Preview:
        """Sign the exact call into a short-lived, single-use token.

        Pass `audience` (for example the approving user's id) to bind the token to one approver:
        `confirm` and `reject` then require the same value and refuse anyone else as `wrong_audience`.
        """
        try:
            tool_call = call if isinstance(call, ToolCall) else ToolCall.model_validate(dict(call))
            ttl = _ttl.validate_python(self._ttl if ttl_seconds is None else ttl_seconds)
            aud = None if audience is None else _audience.validate_python(audience)
        except ValidationError as error:
            raise InvalidToolCallError(str(error)) from None
        issued_at = math.floor(self._now())
        payload = TokenPayload(
            v=1,
            alg=self._signer.alg,
            kid=self._signer.kid,
            jti=self._new_token_id(),
            iat=issued_at,
            exp=issued_at + ttl,
            call=tool_call,
        )
        if aud is not None:
            payload = payload.model_copy(update={"aud": aud})
        signing_input = signing_input_for(payload)
        signature = self._signer.sign(signing_input.encode("ascii"))
        return Preview(
            token=assemble_token(signing_input, signature),
            call=tool_call,
            jti=payload.jti,
            issued_at=payload.iat,
            expires_at=payload.exp,
            audience=aud,
        )

    def inspect(self, token: str, *, audience: str | None = None) -> VerifiedCall:
        """Verify signature and expiry without spending the token. Use it to render the approval card.

        Pass `audience` to also refuse a token bound to a different approver.
        """
        decoded = decode_token(token)
        payload = decoded.payload
        verifier = self._verifiers.get(payload.kid)
        if verifier is None or verifier.alg != payload.alg:
            raise UnknownKeyError(f'no {payload.alg} key with id "{payload.kid}"')
        if not verifier.verify(decoded.signing_input, decoded.signature):
            raise BadSignatureError("signature does not match the token payload")
        if self._now() > payload.exp + self._leeway:
            expired_at = datetime.fromtimestamp(payload.exp, UTC).isoformat()
            raise TokenExpiredError(f"token expired at {expired_at}")
        if audience is not None:
            _check_audience(payload.aud, audience)
        return VerifiedCall(
            call=payload.call,
            jti=payload.jti,
            kid=payload.kid,
            issued_at=payload.iat,
            expires_at=payload.exp,
            audience=payload.aud,
        )

    def _check_spendable(self, token: str, tool: str | None, audience: str | None) -> VerifiedCall:
        """Every check before the store is asked to spend the token."""
        verified = self.inspect(token)
        if tool is not None and tool != verified.call.name:
            raise ToolMismatchError(f'token covers "{verified.call.name}", not "{tool}"')
        _check_audience(verified.audience, audience)
        return verified

    def _spend_until(self, verified: VerifiedCall) -> int:
        """When the spent record may be forgotten: after the token can no longer verify."""
        return verified.expires_at + self._leeway


class Countersign(CountersignCore):
    """Signs a tool call into a short-lived, single-use token and releases it once.

    The model never resubmits arguments: `confirm` returns the call stored in the token.
    For code that is not async (Django, Flask, scripts), use `SyncCountersign`.
    """

    def __init__(
        self,
        *,
        signer: Signer,
        store: SpentTokenStore,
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

    async def confirm(
        self, token: str, *, tool: str | None = None, audience: str | None = None
    ) -> VerifiedCall:
        """The human approved: verify, spend, and return the call for the server to execute.

        Pass `tool` to refuse a token minted for a different tool, and `audience` (the approver)
        for a token bound at preview; both are checked before the token is spent.
        """
        return await self._spend(token, tool, audience)

    async def reject(
        self, token: str, *, tool: str | None = None, audience: str | None = None
    ) -> VerifiedCall:
        """The human rejected: verify and spend, so the token can never be confirmed later."""
        return await self._spend(token, tool, audience)

    async def purge_expired(self) -> int:
        """Delete spent-token records whose token has expired, leeway included, by this clock.

        Returns how many were removed. Safe to call at any time; `purging` (or the FastAPI
        `purge_lifespan`) calls it on an interval.
        """
        return await self._store.purge_expired(math.floor(self._now()))

    async def _spend(self, token: str, tool: str | None, audience: str | None) -> VerifiedCall:
        verified = self._check_spendable(token, tool, audience)
        if not await self._store.mark_spent(verified.jti, self._spend_until(verified)):
            raise TokenSpentError(f"token {verified.jti} was already used")
        return verified


def _check_audience(bound: str | None, presented: str | None) -> None:
    """A bound token needs the same approver; an unbound token accepts anyone."""
    if bound is None or presented == bound:
        return
    if presented is None:
        raise AudienceMismatchError("token is bound to an approver; pass the audience to confirm it")
    raise AudienceMismatchError("token is bound to a different approver")


def _index_verifiers(signer: Signer, extra: Iterable[Verifier]) -> dict[str, Verifier]:
    candidates = [signer, *extra] if isinstance(signer, Verifier) else list(extra)
    by_kid: dict[str, Verifier] = {}
    for verifier in candidates:
        if verifier.kid in by_kid:
            raise ValueError(f'duplicate key id "{verifier.kid}"')
        by_kid[verifier.kid] = verifier
    return by_kid
