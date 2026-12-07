"""Countersign: human approval for destructive agent tool calls.

The model cannot change the arguments between preview and execution.
"""

from .adapters.hmac_key import HmacKey
from .adapters.key_ring import (
    DEFAULT_KEY_RING_VARIABLE,
    Ed25519KeyEntry,
    HmacKeyEntry,
    KeyRing,
    KeyRingError,
    parse_key_ring,
)
from .adapters.memory_store import MemorySpentTokenStore
from .application.countersign import Countersign, Preview, VerifiedCall
from .domain.canonical_json import canonical_json
from .domain.errors import (
    AudienceMismatchError,
    BadSignatureError,
    CountersignError,
    ErrorCode,
    InvalidToolCallError,
    MalformedTokenError,
    TokenExpiredError,
    TokenSpentError,
    ToolMismatchError,
    UnknownKeyError,
)
from .domain.token import TOKEN_PREFIX, TokenPayload, decode_token
from .domain.tool_call import ToolCall
from .ports import Signer, SpentTokenStore, Verifier

__all__ = [
    "DEFAULT_KEY_RING_VARIABLE",
    "TOKEN_PREFIX",
    "AudienceMismatchError",
    "BadSignatureError",
    "Countersign",
    "CountersignError",
    "Ed25519KeyEntry",
    "ErrorCode",
    "HmacKey",
    "HmacKeyEntry",
    "InvalidToolCallError",
    "KeyRing",
    "KeyRingError",
    "MalformedTokenError",
    "MemorySpentTokenStore",
    "Preview",
    "Signer",
    "SpentTokenStore",
    "TokenExpiredError",
    "TokenPayload",
    "TokenSpentError",
    "ToolCall",
    "ToolMismatchError",
    "UnknownKeyError",
    "VerifiedCall",
    "Verifier",
    "canonical_json",
    "decode_token",
    "parse_key_ring",
]
