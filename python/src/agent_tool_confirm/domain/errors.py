"""Typed errors. Each carries the same stable code as the TypeScript package."""

from typing import ClassVar, Literal

type ErrorCode = Literal[
    "invalid_call",
    "malformed",
    "unknown_key",
    "bad_signature",
    "expired",
    "spent",
    "wrong_tool",
    "wrong_audience",
]


class CountersignError(Exception):
    """Base class for every error this library raises. Map `code` to a response at the boundary."""

    code: ClassVar[ErrorCode]


class InvalidToolCallError(CountersignError):
    """The tool call cannot be signed: bad name, or arguments that are not canonical JSON."""

    code = "invalid_call"


class MalformedTokenError(CountersignError):
    """The token is not a Countersign token, or its payload does not parse."""

    code = "malformed"


class UnknownKeyError(CountersignError):
    """The token names a key id or algorithm this verifier does not hold."""

    code = "unknown_key"


class BadSignatureError(CountersignError):
    """The signature does not match: the token was altered or signed with another key."""

    code = "bad_signature"


class TokenExpiredError(CountersignError):
    """The token is past its expiry."""

    code = "expired"


class TokenSpentError(CountersignError):
    """The token was already confirmed or rejected once."""

    code = "spent"


class ToolMismatchError(CountersignError):
    """The token is valid but covers a different tool than the caller executes."""

    code = "wrong_tool"


class AudienceMismatchError(CountersignError):
    """The token is bound to an approver, and the caller confirming it is someone else (or nobody)."""

    code = "wrong_audience"
