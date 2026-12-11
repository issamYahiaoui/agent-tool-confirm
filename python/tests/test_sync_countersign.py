"""SyncCountersign: the shared vectors and the core refusals through the blocking API."""

import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

import pytest

from agent_tool_confirm import (
    AudienceMismatchError,
    BadSignatureError,
    CountersignError,
    HmacKey,
    SyncCountersign,
    SyncMemorySpentTokenStore,
    TokenExpiredError,
    TokenSpentError,
    ToolMismatchError,
    UnknownKeyError,
)
from agent_tool_confirm.ed25519 import Ed25519Signer, Ed25519Verifier

from .conftest import DELETE_CALL, OTHER_SECRET, SECRET, FakeClock
from .test_countersign import tamper

VECTORS: dict[str, Any] = json.loads(
    (Path(__file__).parents[2] / "spec" / "vectors.json").read_text(encoding="utf-8")
)
HMAC = HmacKey(**VECTORS["keys"]["hmac"])
ED = Ed25519Signer(kid=VECTORS["keys"]["ed25519"]["kid"], seed=VECTORS["keys"]["ed25519"]["seed"])


def make_sync(clock: FakeClock, **overrides: Any) -> SyncCountersign:
    options: dict[str, Any] = {
        "signer": HmacKey(kid="k1", secret=SECRET),
        "store": SyncMemorySpentTokenStore(),
        "now": clock.now,
    }
    options.update(overrides)
    return SyncCountersign(**options)


@pytest.mark.parametrize("case", VECTORS["sign"], ids=lambda c: c["name"])
def test_vector_sign_byte_for_byte(case: dict[str, Any]) -> None:
    countersign = SyncCountersign(
        signer=HMAC if case["key"] == "hmac" else ED,
        store=SyncMemorySpentTokenStore(),
        now=lambda: case["iat"],
        new_token_id=lambda: case["jti"],
    )
    preview = countersign.preview(case["call"], ttl_seconds=case["ttl"], audience=case.get("audience"))
    assert preview.token == case["token"]


@pytest.mark.parametrize("case", VECTORS["verify"], ids=lambda c: c["name"])
def test_vector_verify(case: dict[str, Any]) -> None:
    ed = VECTORS["keys"]["ed25519"]
    countersign = SyncCountersign(
        signer=HMAC,
        verifiers=[Ed25519Verifier(kid=ed["kid"], public_key=ed["publicKey"])],
        store=SyncMemorySpentTokenStore(),
        now=lambda: case["now"],
    )
    try:
        verified = countersign.confirm(case["token"], audience=case.get("audience"))
        outcome: dict[str, Any] = {"ok": verified.call.model_dump()}
    except CountersignError as error:
        outcome = {"error": error.code}
    assert outcome == case["expect"]


def test_confirm_returns_the_previewed_call_once() -> None:
    countersign = make_sync(FakeClock())
    token = countersign.preview(DELETE_CALL).token
    assert countersign.confirm(token).call.model_dump() == DELETE_CALL
    with pytest.raises(TokenSpentError):
        countersign.confirm(token)


def test_reject_spends_the_token() -> None:
    countersign = make_sync(FakeClock())
    token = countersign.preview(DELETE_CALL).token
    countersign.reject(token)
    with pytest.raises(TokenSpentError):
        countersign.confirm(token)


def test_refuses_tampered_arguments() -> None:
    countersign = make_sync(FakeClock())
    token = countersign.preview(DELETE_CALL).token
    forged = tamper(token, lambda p: p["call"]["arguments"].update(customerId="cus_1"))
    with pytest.raises(BadSignatureError):
        countersign.confirm(forged)


def test_refuses_expired_token() -> None:
    clock = FakeClock()
    countersign = make_sync(clock)
    token = countersign.preview(DELETE_CALL, ttl_seconds=60).token
    clock.advance(61)
    with pytest.raises(TokenExpiredError):
        countersign.confirm(token)


def test_refuses_wrong_key() -> None:
    clock = FakeClock()
    token = make_sync(clock, signer=HmacKey(kid="k2", secret=OTHER_SECRET)).preview(DELETE_CALL).token
    with pytest.raises(UnknownKeyError):
        make_sync(clock).confirm(token)


def test_checks_tool_and_audience_before_spending() -> None:
    countersign = make_sync(FakeClock())
    token = countersign.preview(DELETE_CALL, audience="user_1").token
    with pytest.raises(ToolMismatchError):
        countersign.confirm(token, tool="refund", audience="user_1")
    with pytest.raises(AudienceMismatchError):
        countersign.confirm(token, audience="user_2")
    assert countersign.confirm(token, tool="delete_customer", audience="user_1").audience == "user_1"


def test_one_of_many_threads_confirms() -> None:
    countersign = make_sync(FakeClock())
    token = countersign.preview(DELETE_CALL).token

    def attempt(_: int) -> bool:
        try:
            countersign.confirm(token)
        except TokenSpentError:
            return False
        return True

    with ThreadPoolExecutor(max_workers=16) as pool:
        results = list(pool.map(attempt, range(64)))
    assert results.count(True) == 1


def test_memory_store_purges_only_expired() -> None:
    store = SyncMemorySpentTokenStore()
    store.mark_spent("old", 1_000)
    store.mark_spent("new", 3_000)
    assert store.purge_expired(2_000) == 1
    assert len(store) == 1
    assert store.mark_spent("new", 3_000) is False


def test_tokens_cross_between_async_and_sync() -> None:
    from agent_tool_confirm import Countersign, MemorySpentTokenStore

    clock = FakeClock()
    key = HmacKey(kid="k1", secret=SECRET)
    async_front = Countersign(signer=key, store=MemorySpentTokenStore(), now=clock.now)
    token = async_front.preview(DELETE_CALL).token
    assert make_sync(clock, signer=key).confirm(token).call.model_dump() == DELETE_CALL
