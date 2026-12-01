"""Ed25519 keys through `cryptography` (install the `ed25519` extra)."""

from typing import Literal

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

from ..domain.token import b64url_decode


def _raw32(value: bytes | str, what: str) -> bytes:
    raw = b64url_decode(value) if isinstance(value, str) else bytes(value)
    if len(raw) != 32:
        raise ValueError(f"Ed25519 {what} must be 32 bytes")
    return raw


class Ed25519Verifier:
    """Verifies Ed25519 signatures with a public key. Give this to services that only confirm."""

    alg: Literal["EdDSA"] = "EdDSA"

    def __init__(self, *, kid: str, public_key: bytes | str) -> None:
        self.kid = kid
        self._key = Ed25519PublicKey.from_public_bytes(_raw32(public_key, "public key"))

    def verify(self, data: bytes, signature: bytes) -> bool:
        if len(signature) != 64:
            return False
        try:
            self._key.verify(signature, data)
        except InvalidSignature:
            return False
        return True


class Ed25519Signer:
    """Signs with an Ed25519 private key (raw 32-byte seed). Also verifies its own tokens."""

    alg: Literal["EdDSA"] = "EdDSA"

    def __init__(self, *, kid: str, seed: bytes | str) -> None:
        self.kid = kid
        self._key = Ed25519PrivateKey.from_private_bytes(_raw32(seed, "seed"))
        self.public_key = self._key.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)
        self._verifier = Ed25519Verifier(kid=kid, public_key=self.public_key)

    def sign(self, data: bytes) -> bytes:
        return self._key.sign(data)

    def verify(self, data: bytes, signature: bytes) -> bool:
        return self._verifier.verify(data, signature)
