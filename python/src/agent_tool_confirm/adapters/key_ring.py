"""Keys from configuration: a JSON key ring with one active signing key and older verify-only keys."""

import json
import os
from collections.abc import Callable, Mapping
from typing import Annotated, Literal, Self

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    TypeAdapter,
    ValidationError,
    model_validator,
)

from ..ports import Signer, Verifier
from .hmac_key import HmacKey

DEFAULT_KEY_RING_VARIABLE = "COUNTERSIGN_KEYS"

_Kid = Annotated[str, StringConstraints(min_length=1, max_length=64)]
_Base64Url = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]+$")]


class KeyRingError(ValueError):
    """The configuration is not a valid key ring. The message never contains key material."""


class HmacKeyEntry(BaseModel):
    """An HMAC-SHA256 key: `secret` is base64url, at least 32 bytes."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)

    kid: _Kid
    alg: Literal["HS256"]
    secret: _Base64Url
    active: bool = False


class Ed25519KeyEntry(BaseModel):
    """An Ed25519 key: a raw 32-byte `seed` to sign, or only a `publicKey` to verify (base64url)."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True, populate_by_name=True)

    kid: _Kid
    alg: Literal["EdDSA"]
    seed: _Base64Url | None = None
    public_key: _Base64Url | None = Field(default=None, alias="publicKey")
    active: bool = False

    @model_validator(mode="after")
    def _one_kind_of_material(self) -> Self:
        if (self.seed is None) == (self.public_key is None):
            raise ValueError('an EdDSA key needs exactly one of "seed" or "publicKey"')
        return self


KeyRingEntry = Annotated[HmacKeyEntry | Ed25519KeyEntry, Field(discriminator="alg")]

_entries = TypeAdapter(Annotated[list[KeyRingEntry], Field(min_length=1)])


def _describe(error: ValidationError) -> str:
    # `include_input=False`: the default rendering quotes the rejected value, which may be a secret.
    lines: list[str] = []
    for issue in error.errors(include_input=False, include_url=False):
        where = ".".join(str(part) for part in issue["loc"])
        lines.append(f"- {issue['msg']}" + (f" (at {where})" if where else ""))
    return "\n".join(lines)


def parse_key_ring(text: str) -> list[HmacKeyEntry | Ed25519KeyEntry]:
    """Parse and validate a key ring written as JSON. Same format as the TypeScript package.

    An array of `{kid, alg: "HS256", secret, active?}` and `{kid, alg: "EdDSA", seed | publicKey,
    active?}`, with unique key ids and exactly one active key that can sign.
    """
    try:
        value = json.loads(text)
    except ValueError:
        raise KeyRingError("key ring is not valid JSON") from None
    try:
        entries = _entries.validate_python(value)
    except ValidationError as error:
        raise KeyRingError(f"invalid key ring:\n{_describe(error)}") from None
    _check_ring(entries)
    return entries


def _check_ring(entries: list[HmacKeyEntry | Ed25519KeyEntry]) -> None:
    seen: set[str] = set()
    for entry in entries:
        if entry.kid in seen:
            raise KeyRingError(f'invalid key ring: duplicate key id "{entry.kid}"')
        seen.add(entry.kid)
    active = [entry for entry in entries if entry.active]
    if len(active) != 1:
        raise KeyRingError(f"invalid key ring: exactly one key must be active, found {len(active)}")
    if isinstance(active[0], Ed25519KeyEntry) and active[0].seed is None:
        raise KeyRingError(
            f'invalid key ring: the active key "{active[0].kid}" cannot sign: '
            'give it a "seed", not a "publicKey"'
        )


class KeyRing:
    """Keys built from configuration: pass `signer` and `verifiers` to `Countersign`.

    `signer` is the active key; it signs new tokens and verifies them. `verifiers` holds every other
    key: accepted when verifying, never used to sign. Remove a key once its tokens have expired.
    """

    def __init__(self, signer: Signer, verifiers: list[Verifier]) -> None:
        self.signer = signer
        self.verifiers = verifiers

    @classmethod
    def from_json(cls, text: str) -> "KeyRing":
        """Build keys from a key ring written as JSON. EdDSA entries need the `ed25519` extra."""
        entries = parse_key_ring(text)
        active = next(entry for entry in entries if entry.active)
        signer = _build(active, _signer_for)
        verifiers = [_build(entry, _verifier_for) for entry in entries if not entry.active]
        return cls(signer, verifiers)

    @classmethod
    def from_env(
        cls,
        variable: str = DEFAULT_KEY_RING_VARIABLE,
        environ: Mapping[str, str] | None = None,
    ) -> "KeyRing":
        """`from_json` on the `COUNTERSIGN_KEYS` environment variable (or the one you name)."""
        text = (os.environ if environ is None else environ).get(variable, "")
        if not text.strip():
            raise KeyRingError(f"environment variable {variable} is not set")
        return cls.from_json(text)


def _build[T](
    entry: HmacKeyEntry | Ed25519KeyEntry, make: Callable[[HmacKeyEntry | Ed25519KeyEntry], T]
) -> T:
    try:
        return make(entry)
    except ValueError as error:
        raise KeyRingError(f'key "{entry.kid}": {error}') from None


def _signer_for(entry: HmacKeyEntry | Ed25519KeyEntry) -> Signer:
    if isinstance(entry, HmacKeyEntry):
        return HmacKey(kid=entry.kid, secret=entry.secret)
    from .ed25519_key import Ed25519Signer  # optional extra, imported only when a ring uses it

    return Ed25519Signer(kid=entry.kid, seed=entry.seed or "")


def _verifier_for(entry: HmacKeyEntry | Ed25519KeyEntry) -> Verifier:
    if isinstance(entry, HmacKeyEntry):
        return HmacKey(kid=entry.kid, secret=entry.secret)
    from .ed25519_key import Ed25519Signer, Ed25519Verifier

    if entry.seed is not None:
        return Ed25519Signer(kid=entry.kid, seed=entry.seed)
    return Ed25519Verifier(kid=entry.kid, public_key=entry.public_key or "")
