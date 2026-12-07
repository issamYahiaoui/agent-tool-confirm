import base64
import json
from typing import Any

import pytest

from agent_tool_confirm import (
    Countersign,
    KeyRing,
    KeyRingError,
    MemorySpentTokenStore,
    UnknownKeyError,
    parse_key_ring,
)
from agent_tool_confirm.ed25519 import Ed25519Signer

from .conftest import DELETE_CALL, OTHER_SECRET, SECRET, FakeClock

KEY_A: dict[str, Any] = {"kid": "key-a", "alg": "HS256", "secret": SECRET}
KEY_B: dict[str, Any] = {"kid": "key-b", "alg": "HS256", "secret": OTHER_SECRET}
SEED_KEY: dict[str, Any] = {"kid": "ed-1", "alg": "EdDSA", "seed": SECRET}
PUBLIC_KEY = (
    base64.urlsafe_b64encode(Ed25519Signer(kid="ed-1", seed=SECRET).public_key).rstrip(b"=").decode("ascii")
)


def ring(*entries: dict[str, Any]) -> str:
    return json.dumps(list(entries))


def active(entry: dict[str, Any]) -> dict[str, Any]:
    return {**entry, "active": True}


def countersign_from(text: str, store: MemorySpentTokenStore, clock: FakeClock) -> Countersign:
    keys = KeyRing.from_json(text)
    return Countersign(signer=keys.signer, verifiers=keys.verifiers, store=store, now=clock.now)


async def test_rotation_signs_with_b_accepts_a_then_drops_a() -> None:
    store, clock = MemorySpentTokenStore(), FakeClock()

    before = countersign_from(ring(active(KEY_A)), store, clock)
    from_a = before.preview(DELETE_CALL)
    also_from_a = before.preview(DELETE_CALL)

    during = countersign_from(ring(active(KEY_B), KEY_A), store, clock)
    from_b = during.preview(DELETE_CALL)
    assert during.inspect(from_b.token).kid == "key-b"
    assert (await during.confirm(from_a.token)).kid == "key-a"

    after = countersign_from(ring(active(KEY_B)), store, clock)
    with pytest.raises(UnknownKeyError):
        await after.confirm(also_from_a.token)
    assert (await after.confirm(from_b.token)).call.name == DELETE_CALL["name"]


async def test_ed25519_seed_signs_and_public_key_verifies_elsewhere() -> None:
    clock = FakeClock()
    signing = countersign_from(ring(active(SEED_KEY)), MemorySpentTokenStore(), clock)
    token = signing.preview(DELETE_CALL).token

    public_only = {"kid": "ed-1", "alg": "EdDSA", "publicKey": PUBLIC_KEY}
    confirming = countersign_from(ring(active(KEY_B), public_only), MemorySpentTokenStore(), clock)
    assert (await confirming.confirm(token)).kid == "ed-1"


def test_inactive_seed_entry_verifies() -> None:
    keys = KeyRing.from_json(ring(active(KEY_A), SEED_KEY))
    assert [key.kid for key in keys.verifiers] == ["ed-1"]


@pytest.mark.parametrize(
    ("text", "message"),
    [
        ("{nope", "not valid JSON"),
        ("[]", "invalid key ring"),
        (ring(KEY_A, KEY_B), "exactly one key must be active, found 0"),
        (ring(active(KEY_A), active(KEY_B)), "found 2"),
        (ring(active(KEY_A), {**KEY_B, "kid": "key-a"}), "duplicate key id"),
        (ring(active({**KEY_A, "alg": "RS256"})), "invalid key ring"),
        (ring(active({**KEY_A, "extra": 1})), "invalid key ring"),
        (ring({**KEY_A, "active": "yes"}), "invalid key ring"),
        (ring(active({**KEY_A, "secret": f"{SECRET}="})), "String should match pattern"),
        (ring(active({"kid": "ed-1", "alg": "EdDSA", "publicKey": PUBLIC_KEY})), "cannot sign"),
        (ring(active({**SEED_KEY, "publicKey": PUBLIC_KEY})), "exactly one of"),
        (ring(active({"kid": "ed-1", "alg": "EdDSA"})), "exactly one of"),
    ],
)
def test_refuses_invalid_rings(text: str, message: str) -> None:
    with pytest.raises(KeyRingError, match=message):
        KeyRing.from_json(text)


def test_names_the_key_whose_material_is_unusable() -> None:
    short = ring(active(KEY_A), {"kid": "short", "alg": "HS256", "secret": "c2hvcnQ"})
    with pytest.raises(KeyRingError, match='key "short": HMAC secret must be at least 32 bytes'):
        KeyRing.from_json(short)


@pytest.mark.parametrize(
    "text",
    [
        f'[{{"kid":"key-a","alg":"HS256","secret":"{SECRET}",}}]',
        ring(active(KEY_A), {**KEY_B, "kid": "key-a"}),
        ring(active({**KEY_A, "alg": "RS256"})),
        ring(active({**KEY_A, "secret": f"{SECRET}!"})),
    ],
)
def test_never_puts_key_material_in_the_message(text: str) -> None:
    with pytest.raises(KeyRingError) as caught:
        parse_key_ring(text)
    assert SECRET not in str(caught.value)


def test_reads_countersign_keys_by_default() -> None:
    keys = KeyRing.from_env(environ={"COUNTERSIGN_KEYS": ring(active(KEY_B), KEY_A)})
    assert keys.signer.kid == "key-b"
    assert [key.kid for key in keys.verifiers] == ["key-a"]


def test_reads_another_variable_from_os_environ(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("TEST_COUNTERSIGN_RING", ring(active(KEY_B)))
    assert KeyRing.from_env("TEST_COUNTERSIGN_RING").signer.kid == "key-b"


def test_says_which_variable_is_missing() -> None:
    with pytest.raises(KeyRingError, match="environment variable COUNTERSIGN_KEYS is not set"):
        KeyRing.from_env(environ={})


def test_same_json_works_in_both_languages() -> None:
    # The TypeScript suite parses this exact shape; field names are shared, `publicKey` included.
    entries = parse_key_ring(ring(active(KEY_A), {"kid": "ed-1", "alg": "EdDSA", "publicKey": PUBLIC_KEY}))
    assert [entry.kid for entry in entries] == ["key-a", "ed-1"]
