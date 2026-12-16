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
from .adapters.memory_store import MemorySpentTokenStore, SyncMemorySpentTokenStore
from .application.countersign import Countersign, CountersignCore, Preview, VerifiedCall
from .application.purge import DEFAULT_PURGE_INTERVAL_SECONDS, Purgeable, purge_periodically, purging
from .application.sync_countersign import SyncCountersign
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
from .ports import Signer, SpentTokenStore, SyncSpentTokenStore, Verifier

__all__ = [
    "DEFAULT_KEY_RING_VARIABLE",
    "DEFAULT_PURGE_INTERVAL_SECONDS",
    "TOKEN_PREFIX",
    "AudienceMismatchError",
    "BadSignatureError",
    "Countersign",
    "CountersignCore",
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
    "Purgeable",
    "Signer",
    "SpentTokenStore",
    "SyncCountersign",
    "SyncMemorySpentTokenStore",
    "SyncSpentTokenStore",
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
    "purge_periodically",
    "purging",
]
