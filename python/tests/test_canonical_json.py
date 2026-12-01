import math

import pytest

from agent_tool_confirm import InvalidToolCallError, canonical_json


def test_sorts_keys_by_utf16_code_units() -> None:
    value = {"b": 1, "a": [True, None, "x"], "\U0001f600": 1, "ﬁ": 2}
    assert canonical_json(value) == '{"a":[true,null,"x"],"b":1,"\U0001f600":1,"ﬁ":2}'


def test_writes_numbers_in_ecmascript_form() -> None:
    numbers = [1.0, -0.0, 1.5, 1.5e-10, 1e-7, 123456789.125, 0.1, 9007199254740991, 5e-324, -2.5]
    assert canonical_json(numbers) == (
        "[1,0,1.5,1.5e-10,1e-7,123456789.125,0.1,9007199254740991,5e-324,-2.5]"
    )


def test_escapes_strings_like_json_stringify() -> None:
    assert canonical_json('quote " backslash \\ tab \t nul \x00 é') == (
        '"quote \\" backslash \\\\ tab \\t nul \\u0000 é"'
    )


@pytest.mark.parametrize(
    "value",
    [math.nan, math.inf, 2**53, 1e300, "\ud800", object(), {1: "x"}, b"bytes"],
    ids=["nan", "inf", "unsafe-int", "unsafe-float", "lone-surrogate", "object", "int-key", "bytes"],
)
def test_rejects_non_canonical_values(value: object) -> None:
    with pytest.raises(InvalidToolCallError):
        canonical_json(value)


def test_rejects_deep_nesting() -> None:
    deep: object = 1
    for _ in range(40):
        deep = [deep]
    with pytest.raises(InvalidToolCallError, match="deeper"):
        canonical_json(deep)
