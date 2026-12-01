"""Deterministic JSON, byte-identical to the TypeScript implementation.

Object keys are sorted by UTF-16 code units, there is no whitespace, and numbers use the
ECMAScript number-to-string rules (as in RFC 8785), so both languages sign the same bytes.
"""

import json
import math
from decimal import Decimal

from .errors import InvalidToolCallError

MAX_SAFE_INTEGER = 2**53 - 1
MAX_DEPTH = 32


def canonical_json(value: object) -> str:
    """Serialise a JSON value deterministically. Raises InvalidToolCallError for non-JSON input."""
    return _serialise(value, 0)


def _serialise(value: object, depth: int) -> str:
    if depth > MAX_DEPTH:
        raise InvalidToolCallError(f"arguments nest deeper than {MAX_DEPTH} levels")
    match value:
        case None:
            return "null"
        case bool():
            return "true" if value else "false"
        case int() | float():
            return _number(value)
        case str():
            return _string(value)
        case list() | tuple():
            items: list[object] | tuple[object, ...] = value  # pyright: ignore[reportUnknownVariableType]
            return "[" + ",".join(_serialise(item, depth + 1) for item in items) + "]"
        case dict():
            return _object(value, depth)  # pyright: ignore[reportUnknownArgumentType]
        case _:
            raise InvalidToolCallError(f"unsupported JSON value of type {type(value).__name__}")


def _object(value: dict[object, object], depth: int) -> str:
    keys: list[str] = []
    for key in value:
        if not isinstance(key, str):
            raise InvalidToolCallError("object keys must be strings")
        keys.append(key)
    keys.sort(key=lambda k: k.encode("utf-16-be", "surrogatepass"))
    body = ",".join(f"{_string(k)}:{_serialise(value[k], depth + 1)}" for k in keys)
    return "{" + body + "}"


def _string(value: str) -> str:
    try:
        value.encode("utf-8")
    except UnicodeEncodeError:
        raise InvalidToolCallError("strings must be valid Unicode") from None
    return json.dumps(value, ensure_ascii=False)


def _number(value: int | float) -> str:
    if isinstance(value, float) and not math.isfinite(value):
        raise InvalidToolCallError("numbers must be finite")
    if isinstance(value, int) or value.is_integer():
        if abs(value) > MAX_SAFE_INTEGER:
            raise InvalidToolCallError("integers must fit in 53 bits; send large ids as strings")
        return str(int(value))
    return _ecmascript_float(value)


def _ecmascript_float(value: float) -> str:
    """Number::toString from ECMA-262, fed with the shortest round-trip digits from repr()."""
    sign = "-" if value < 0 else ""
    decimal = Decimal(repr(abs(value)))
    _, digit_tuple, exponent = decimal.as_tuple()
    digits = "".join(map(str, digit_tuple)).rstrip("0")
    exponent = int(exponent) + len(digit_tuple) - len(digits)
    stripped = digits.lstrip("0")
    k = len(stripped)
    n = exponent + k  # value = 0.<digits> * 10**n
    if 0 < n <= 21:
        return sign + stripped[:n] + "." + stripped[n:]
    if -6 < n <= 0:
        return sign + "0." + "0" * -n + stripped
    e = n - 1
    mantissa = stripped if k == 1 else f"{stripped[0]}.{stripped[1:]}"
    return f"{sign}{mantissa}e{'+' if e > 0 else '-'}{abs(e)}"
