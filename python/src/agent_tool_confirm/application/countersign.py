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
    BadSignatureError,
    InvalidToolCallError,
    TokenExpiredError,
    TokenSpentError,
    ToolMismatchError,
    UnknownKeyError,
)
from ..domain.token import TokenPayload, assemble_token, decode_token, signing_input_for
from ..domain.tool_call import ToolCall
from ..ports import Signer, SpentTokenStore, Verifier

DEFAULT_TTL_SECONDS = 300
MAX_TTL_SECONDS = 86_400

_ttl = TypeAdapter(Annotated[int, Field(strict=True, ge=1, le=MAX_TTL_SECONDS)])
_leeway = TypeAdapter(Annotated[int, Field(strict=True, ge=0, le=300)])


class Preview(BaseModel):
    """What `preview` hands back: the token to show the human, and what it covers."""

    model_config = ConfigDict(frozen=True)

    token: str
    call: ToolCall
    jti: str
    issued_at: int
    expires_at: int


class VerifiedCall(BaseModel):
    """A verified token. `call` is the call the human saw, never anything the model resent."""

    model_config = ConfigDict(frozen=True)

    call: ToolCall
    jti: str
    kid: str
    issued_at: int
    expires_at: int


def _random_token_id() -> str:
    return base64.urlsafe_b64encode(secrets.token_bytes(16)).rstrip(b"=").decode("ascii")


class Countersign:
    """Signs a tool call into a short-lived, single-use token and releases it once.

    The model never resubmits arguments: `confirm` returns the call stored in the token.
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
        new_token_id: Callable[[], str] = _random_token_id,
    ) -> None:
        self._signer = signer
        self._store = store
        self._verifiers = _index_verifiers(signer, verifiers)
        self._ttl = _ttl.validate_python(ttl_seconds)
        self._leeway = _leeway.validate_python(leeway_seconds)
        self._now = now
        self._new_token_id = new_token_id

    def preview(self, call: ToolCall | Mapping[str, JsonValue], *, ttl_seconds: int | None = None) -> Preview:
        """Sign the exact call into a short-lived, single-use token."""
        try:
            tool_call = call if isinstance(call, ToolCall) else ToolCall.model_validate(dict(call))
            ttl = _ttl.validate_python(self._ttl if ttl_seconds is None else ttl_seconds)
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
        signing_input = signing_input_for(payload)
        signature = self._signer.sign(signing_input.encode("ascii"))
        return Preview(
            token=assemble_token(signing_input, signature),
            call=tool_call,
            jti=payload.jti,
            issued_at=payload.iat,
            expires_at=payload.exp,
        )

    def inspect(self, token: str) -> VerifiedCall:
        """Verify signature and expiry without spending the token. Use it to render the approval card."""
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
        return VerifiedCall(
            call=payload.call,
            jti=payload.jti,
            kid=payload.kid,
            issued_at=payload.iat,
            expires_at=payload.exp,
        )

    async def confirm(self, token: str, *, tool: str | None = None) -> VerifiedCall:
        """The human approved: verify, spend, and return the call for the server to execute.

        Pass `tool` to refuse a token minted for a different tool, before it is spent.
        """
        return await self._spend(token, tool)

    async def reject(self, token: str, *, tool: str | None = None) -> VerifiedCall:
        """The human rejected: verify and spend, so the token can never be confirmed later."""
        return await self._spend(token, tool)

    async def _spend(self, token: str, tool: str | None) -> VerifiedCall:
        verified = self.inspect(token)
        if tool is not None and tool != verified.call.name:
            raise ToolMismatchError(f'token covers "{verified.call.name}", not "{tool}"')
        if not await self._store.mark_spent(verified.jti, verified.expires_at + self._leeway):
            raise TokenSpentError(f"token {verified.jti} was already used")
        return verified


def _index_verifiers(signer: Signer, extra: Iterable[Verifier]) -> dict[str, Verifier]:
    candidates = [signer, *extra] if isinstance(signer, Verifier) else list(extra)
    by_kid: dict[str, Verifier] = {}
    for verifier in candidates:
        if verifier.kid in by_kid:
            raise ValueError(f'duplicate key id "{verifier.kid}"')
        by_kid[verifier.kid] = verifier
    return by_kid
