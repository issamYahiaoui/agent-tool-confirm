"""Token layout: `ctsg1.<base64url canonical JSON payload>.<base64url signature>`."""

import base64
import binascii
import re
from dataclasses import dataclass
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from .canonical_json import canonical_json
from .errors import MalformedTokenError
from .tool_call import ToolCall

TOKEN_PREFIX = "ctsg1"  # noqa: S105 - a format tag, not a secret
MAX_TOKEN_LENGTH = 64 * 1024
_BASE64URL = re.compile(r"^[A-Za-z0-9_-]+$")

type Algorithm = Literal["HS256", "EdDSA"]


class TokenPayload(BaseModel):
    """Everything a token carries. All of it is covered by the signature."""

    model_config = ConfigDict(frozen=True, extra="forbid", strict=True)

    v: Literal[1]
    alg: Algorithm
    kid: str = Field(min_length=1, max_length=64)
    jti: str = Field(pattern=r"^[A-Za-z0-9_-]{22}$")
    iat: int = Field(ge=0)
    exp: int = Field(ge=0)
    call: ToolCall


@dataclass(frozen=True, slots=True)
class DecodedToken:
    """A token split into the bytes that were signed and the signature over them."""

    payload: TokenPayload
    signing_input: bytes
    signature: bytes


def signing_input_for(payload: TokenPayload) -> str:
    body = canonical_json(payload.model_dump(mode="json"))
    return f"{TOKEN_PREFIX}.{b64url_encode(body.encode('utf-8'))}"


def assemble_token(signing_input: str, signature: bytes) -> str:
    return f"{signing_input}.{b64url_encode(signature)}"


def decode_token(token: object) -> DecodedToken:
    """Parse a token without trusting it. The caller must verify the signature before use."""
    if not isinstance(token, str) or len(token) > MAX_TOKEN_LENGTH:
        raise MalformedTokenError("token must be a string under 64 KiB")
    parts = token.split(".")
    if len(parts) != 3 or parts[0] != TOKEN_PREFIX or not parts[1] or not parts[2]:
        raise MalformedTokenError(f"token must look like {TOKEN_PREFIX}.<payload>.<signature>")
    prefix, body, sig = parts
    payload_bytes = b64url_decode(body)
    try:
        payload = TokenPayload.model_validate_json(payload_bytes)
    except ValidationError as error:
        raise MalformedTokenError(f"token payload is invalid: {error.error_count()} error(s)") from None
    return DecodedToken(payload, f"{prefix}.{body}".encode("ascii"), b64url_decode(sig))


def b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def b64url_decode(segment: str) -> bytes:
    if not _BASE64URL.match(segment) or len(segment) % 4 == 1:
        raise MalformedTokenError("token segments must be unpadded base64url")
    try:
        return base64.urlsafe_b64decode(segment + "=" * (-len(segment) % 4))
    except (binascii.Error, ValueError):
        raise MalformedTokenError("token segments must be unpadded base64url") from None
