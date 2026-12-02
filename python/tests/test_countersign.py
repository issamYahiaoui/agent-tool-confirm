import asyncio
import base64
import json
from collections.abc import Callable
from typing import Any

import pytest

from agent_tool_confirm import (
    AudienceMismatchError,
    BadSignatureError,
    Countersign,
    HmacKey,
    InvalidToolCallError,
    MalformedTokenError,
    MemorySpentTokenStore,
    TokenExpiredError,
    TokenSpentError,
    ToolMismatchError,
    UnknownKeyError,
    decode_token,
)
from agent_tool_confirm.ed25519 import Ed25519Signer, Ed25519Verifier

from .conftest import DELETE_CALL, OTHER_SECRET, SECRET, Rig, make_rig


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def tamper(token: str, edit: Callable[[dict[str, Any]], None]) -> str:
    prefix, body, sig = token.split(".")
    payload = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
    edit(payload)
    return f"{prefix}.{_b64(json.dumps(payload).encode())}.{sig}"


async def test_confirm_returns_the_previewed_call_once(rig: Rig) -> None:
    preview = rig.countersign.preview(DELETE_CALL)
    assert preview.token.startswith("ctsg1.")
    assert preview.expires_at - preview.issued_at == 300
    confirmed = await rig.countersign.confirm(preview.token)
    assert confirmed.call.model_dump() == DELETE_CALL
    assert confirmed.jti == preview.jti


async def test_rejects_tampered_arguments(rig: Rig) -> None:
    token = rig.countersign.preview(DELETE_CALL).token
    forged = tamper(token, lambda p: p["call"]["arguments"].update(customerId="cus_1"))
    with pytest.raises(BadSignatureError):
        await rig.countersign.confirm(forged)
    assert (await rig.countersign.confirm(token)).call.arguments["customerId"] == "cus_42"


async def test_rejects_extended_expiry(rig: Rig) -> None:
    forged = tamper(rig.countersign.preview(DELETE_CALL).token, lambda p: p.update(exp=9_999_999_999))
    with pytest.raises(BadSignatureError):
        await rig.countersign.confirm(forged)


async def test_rejects_expired_token(rig: Rig) -> None:
    token = rig.countersign.preview(DELETE_CALL, ttl_seconds=60).token
    rig.clock.advance(60)
    assert rig.countersign.inspect(token).call.name == "delete_customer"
    rig.clock.advance(1)
    with pytest.raises(TokenExpiredError):
        await rig.countersign.confirm(token)


async def test_honours_leeway() -> None:
    rig = make_rig(leeway_seconds=5)
    token = rig.countersign.preview(DELETE_CALL, ttl_seconds=10).token
    rig.clock.advance(15)
    await rig.countersign.confirm(token)


async def test_rejects_replayed_token(rig: Rig) -> None:
    token = rig.countersign.preview(DELETE_CALL).token
    await rig.countersign.confirm(token)
    with pytest.raises(TokenSpentError):
        await rig.countersign.confirm(token)


async def test_one_of_many_concurrent_confirmations_wins(rig: Rig) -> None:
    token = rig.countersign.preview(DELETE_CALL).token
    results = await asyncio.gather(
        *(rig.countersign.confirm(token) for _ in range(20)), return_exceptions=True
    )
    assert sum(not isinstance(r, BaseException) for r in results) == 1


async def test_rejected_token_cannot_be_confirmed(rig: Rig) -> None:
    token = rig.countersign.preview(DELETE_CALL).token
    assert (await rig.countersign.reject(token)).call.name == "delete_customer"
    with pytest.raises(TokenSpentError):
        await rig.countersign.confirm(token)


async def test_wrong_tool_is_refused_unspent(rig: Rig) -> None:
    token = rig.countersign.preview(DELETE_CALL).token
    with pytest.raises(ToolMismatchError):
        await rig.countersign.confirm(token, tool="refund")
    await rig.countersign.confirm(token, tool="delete_customer")


async def test_wrong_secret_same_kid() -> None:
    token = make_rig().countersign.preview(DELETE_CALL).token
    verifier = make_rig(signer=HmacKey(kid="k1", secret=OTHER_SECRET)).countersign
    with pytest.raises(BadSignatureError):
        await verifier.confirm(token)


async def test_unknown_kid() -> None:
    token = make_rig(signer=HmacKey(kid="old", secret=OTHER_SECRET)).countersign.preview(DELETE_CALL).token
    with pytest.raises(UnknownKeyError):
        await make_rig().countersign.confirm(token)


async def test_retired_key_listed_as_verifier() -> None:
    old = HmacKey(kid="old", secret=OTHER_SECRET)
    token = make_rig(signer=old).countersign.preview(DELETE_CALL).token
    await make_rig(verifiers=[old]).countersign.confirm(token)


async def test_alg_confusion_is_refused(rig: Rig) -> None:
    forged = tamper(rig.countersign.preview(DELETE_CALL).token, lambda p: p.update(alg="EdDSA"))
    with pytest.raises(UnknownKeyError):
        await rig.countersign.confirm(forged)


async def test_ed25519_verifies_with_public_key_only() -> None:
    signer = Ed25519Signer(kid="ed1", seed=bytes([7]) * 32)
    token = make_rig(signer=signer).countersign.preview(DELETE_CALL).token
    assert decode_token(token).payload.alg == "EdDSA"
    verifier_only = Countersign(
        signer=HmacKey(kid="unused", secret=SECRET),
        verifiers=[Ed25519Verifier(kid="ed1", public_key=signer.public_key)],
        store=MemorySpentTokenStore(),
        now=lambda: 1_767_225_600,
    )
    assert (await verifier_only.confirm(token)).call.name == "delete_customer"


def test_short_secret_and_duplicate_kid() -> None:
    with pytest.raises(ValueError, match="32 bytes"):
        HmacKey(kid="k", secret=bytes(16))
    with pytest.raises(ValueError, match="duplicate"):
        make_rig(verifiers=[HmacKey(kid="k1", secret=OTHER_SECRET)])


@pytest.mark.parametrize(
    "token",
    [
        "hello",
        "jwt1.e30.AA",
        "ctsg1.%%%.AAAA",
        f"ctsg1.{_b64(b'nope')}.AAAA",
        f"ctsg1.{_b64(b'{"v":2}')}.AAAA",
        f"ctsg1.{'A' * 70_000}.AAAA",
    ],
    ids=["not-a-token", "wrong-prefix", "bad-base64", "non-json", "wrong-shape", "too-long"],
)
def test_malformed_tokens(rig: Rig, token: str) -> None:
    with pytest.raises(MalformedTokenError):
        rig.countersign.inspect(token)


@pytest.mark.parametrize(
    "call",
    [
        {"name": "", "arguments": {}},
        {"name": "drop table", "arguments": {}},
        {"name": "x", "arguments": {"when": object()}},
        {"name": "x", "arguments": {"id": 2**60}},
        {"name": "x", "arguments": {}, "extra": 1},
    ],
    ids=["empty-name", "spaces", "non-json", "unsafe-int", "extra-field"],
)
def test_invalid_calls_are_refused(rig: Rig, call: dict[str, Any]) -> None:
    with pytest.raises(InvalidToolCallError):
        rig.countersign.preview(call)


def test_ttl_is_bounded(rig: Rig) -> None:
    for ttl in (0, 86_401):
        with pytest.raises(InvalidToolCallError):
            rig.countersign.preview(DELETE_CALL, ttl_seconds=ttl)


async def test_memory_store_purges_expired() -> None:
    store = MemorySpentTokenStore()
    await store.mark_spent("a", 100)
    await store.mark_spent("b", 200)
    assert await store.purge_expired(150) == 1
    assert len(store) == 1
    assert await store.mark_spent("b", 200) is False


ALICE = "user:alice"


async def test_bound_token_confirms_only_for_its_approver(rig: Rig) -> None:
    preview = rig.countersign.preview(DELETE_CALL, audience=ALICE)
    assert preview.audience == ALICE
    assert decode_token(preview.token).payload.aud == ALICE
    verified = await rig.countersign.confirm(preview.token, audience=ALICE)
    assert verified.audience == ALICE
    assert verified.call.model_dump() == DELETE_CALL


async def test_missing_or_other_approver_is_refused_unspent(rig: Rig) -> None:
    token = rig.countersign.preview(DELETE_CALL, audience=ALICE).token
    with pytest.raises(AudienceMismatchError):
        await rig.countersign.confirm(token)
    with pytest.raises(AudienceMismatchError) as caught:
        await rig.countersign.confirm(token, audience="user:mallory")
    assert caught.value.code == "wrong_audience"
    with pytest.raises(AudienceMismatchError):
        await rig.countersign.reject(token, audience="user:mallory")
    assert len(rig.store) == 0
    assert (await rig.countersign.confirm(token, audience=ALICE)).audience == ALICE


async def test_audience_cannot_be_rewritten(rig: Rig) -> None:
    token = rig.countersign.preview(DELETE_CALL, audience=ALICE).token
    moved = tamper(token, lambda p: p.update(aud="user:mallory"))
    with pytest.raises(BadSignatureError):
        await rig.countersign.confirm(moved, audience="user:mallory")


async def test_unbound_token_accepts_any_approver(rig: Rig) -> None:
    preview = rig.countersign.preview(DELETE_CALL)
    assert preview.audience is None
    assert "aud" not in json.loads(base64.urlsafe_b64decode(preview.token.split(".")[1] + "=="))
    assert (await rig.countersign.confirm(preview.token, audience=ALICE)).audience is None


def test_inspect_checks_audience_only_when_given(rig: Rig) -> None:
    token = rig.countersign.preview(DELETE_CALL, audience=ALICE).token
    assert rig.countersign.inspect(token).audience == ALICE
    assert rig.countersign.inspect(token, audience=ALICE).audience == ALICE
    with pytest.raises(AudienceMismatchError):
        rig.countersign.inspect(token, audience="user:mallory")


def test_audience_is_bounded(rig: Rig) -> None:
    with pytest.raises(InvalidToolCallError):
        rig.countersign.preview(DELETE_CALL, audience="")
    with pytest.raises(InvalidToolCallError):
        rig.countersign.preview(DELETE_CALL, audience="x" * 257)
    rig.countersign.preview(DELETE_CALL, audience="x" * 256)
