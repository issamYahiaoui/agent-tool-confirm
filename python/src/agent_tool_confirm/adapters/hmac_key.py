"""HMAC-SHA256 keys, from the standard library."""

import hashlib
import hmac
from typing import Literal

from ..domain.token import b64url_decode

MIN_SECRET_BYTES = 32


class HmacKey:
    """An HMAC-SHA256 key. The same object signs and verifies."""

    alg: Literal["HS256"] = "HS256"

    def __init__(self, *, kid: str, secret: bytes | str) -> None:
        raw = b64url_decode(secret) if isinstance(secret, str) else bytes(secret)
        if len(raw) < MIN_SECRET_BYTES:
            raise ValueError(f"HMAC secret must be at least {MIN_SECRET_BYTES} bytes")
        self.kid = kid
        self._secret = raw

    def sign(self, data: bytes) -> bytes:
        return hmac.digest(self._secret, data, hashlib.sha256)

    def verify(self, data: bytes, signature: bytes) -> bool:
        return hmac.compare_digest(self.sign(data), signature)
