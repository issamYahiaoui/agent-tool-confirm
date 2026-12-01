"""Ed25519 keys. Requires the `ed25519` extra: `pip install agent-tool-confirm[ed25519]`."""

from .adapters.ed25519_key import Ed25519Signer, Ed25519Verifier

__all__ = ["Ed25519Signer", "Ed25519Verifier"]
