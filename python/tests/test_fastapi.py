from typing import Annotated, Any

import pytest
from fastapi import Depends, FastAPI, Header
from fastapi.testclient import TestClient

from agent_tool_confirm import VerifiedCall
from agent_tool_confirm.fastapi import countersigned

from .conftest import DELETE_CALL, Rig, make_rig


@pytest.fixture
def setup() -> tuple[TestClient, Rig]:
    rig = make_rig()
    app = FastAPI()
    countersign = rig.countersign

    @app.get("/tools/preview")
    def preview() -> dict[str, Any]:  # pyright: ignore[reportUnusedFunction]
        return countersign.preview(DELETE_CALL).model_dump()

    @app.post("/tools/delete_customer")
    def delete_customer(  # pyright: ignore[reportUnusedFunction]
        verified: Annotated[VerifiedCall, Depends(countersigned(countersign, tool="delete_customer"))],
    ) -> dict[str, Any]:
        return {"deleted": verified.call.arguments["customerId"]}

    @app.post("/tools/refund")
    def refund(  # pyright: ignore[reportUnusedFunction]
        _: Annotated[VerifiedCall, Depends(countersigned(countersign, tool="refund"))],
    ) -> dict[str, bool]:
        return {"refunded": True}

    @app.post("/tools/reject")
    def reject(  # pyright: ignore[reportUnusedFunction]
        verified: Annotated[VerifiedCall, Depends(countersigned(countersign, action="reject"))],
    ) -> dict[str, str]:
        return {"rejected": verified.call.name}

    return TestClient(app), rig


def _token(client: TestClient) -> str:
    return client.get("/tools/preview").json()["token"]


def test_executes_signed_call_once_ignoring_body(setup: tuple[TestClient, Rig]) -> None:
    client, _ = setup
    token = _token(client)
    first = client.post(
        "/tools/delete_customer", headers={"X-Countersign-Token": token}, json={"customerId": "cus_attacker"}
    )
    assert first.status_code == 200
    assert first.json() == {"deleted": "cus_42"}
    replay = client.post("/tools/delete_customer", headers={"X-Countersign-Token": token})
    assert replay.status_code == 409
    assert replay.json()["detail"]["error"] == "spent"


def test_missing_and_forged_tokens(setup: tuple[TestClient, Rig]) -> None:
    client, _ = setup
    missing = client.post("/tools/delete_customer")
    assert missing.status_code == 401
    assert missing.json()["detail"]["error"] == "missing_token"
    token = _token(client)
    forged = token[:-2] + ("BB" if token.endswith("AA") else "AA")
    bad = client.post("/tools/delete_customer", headers={"X-Countersign-Token": forged})
    assert bad.status_code == 401
    assert bad.json()["detail"]["error"] == "bad_signature"


def test_wrong_tool_is_403_and_leaves_token_unspent(setup: tuple[TestClient, Rig]) -> None:
    client, _ = setup
    token = _token(client)
    assert client.post("/tools/refund", headers={"X-Countersign-Token": token}).status_code == 403
    assert client.post("/tools/delete_customer", headers={"X-Countersign-Token": token}).status_code == 200


def test_expired_is_410(setup: tuple[TestClient, Rig]) -> None:
    client, rig = setup
    token = _token(client)
    rig.clock.advance(301)
    assert client.post("/tools/delete_customer", headers={"X-Countersign-Token": token}).status_code == 410


def test_reject_spends_token(setup: tuple[TestClient, Rig]) -> None:
    client, _ = setup
    token = _token(client)
    assert client.post("/tools/reject", headers={"X-Countersign-Token": token}).json() == {
        "rejected": "delete_customer"
    }
    assert client.post("/tools/delete_customer", headers={"X-Countersign-Token": token}).status_code == 409


def _current_user(x_user: Annotated[str | None, Header()] = None) -> str | None:
    return x_user


async def _async_current_user(x_user: Annotated[str | None, Header()] = None) -> str | None:
    return x_user


@pytest.mark.parametrize("resolver", [_current_user, _async_current_user], ids=["sync", "async"])
def test_audience_resolver_binds_confirmation_to_the_approver(resolver: Any) -> None:
    rig = make_rig()
    app = FastAPI()

    @app.post("/tools/delete_customer")
    def delete_customer(  # pyright: ignore[reportUnusedFunction]
        verified: Annotated[
            VerifiedCall, Depends(countersigned(rig.countersign, tool="delete_customer", audience=resolver))
        ],
    ) -> dict[str, Any]:
        return {"deleted": verified.call.arguments["customerId"], "by": verified.audience}

    client = TestClient(app)
    token = rig.countersign.preview(DELETE_CALL, audience="alice").token
    anonymous = client.post("/tools/delete_customer", headers={"X-Countersign-Token": token})
    assert anonymous.status_code == 403
    assert anonymous.json()["detail"]["error"] == "wrong_audience"
    mallory = client.post(
        "/tools/delete_customer", headers={"X-Countersign-Token": token, "X-User": "mallory"}
    )
    assert mallory.status_code == 403
    alice = client.post("/tools/delete_customer", headers={"X-Countersign-Token": token, "X-User": "alice"})
    assert alice.status_code == 200
    assert alice.json() == {"deleted": "cus_42", "by": "alice"}

    unbound = rig.countersign.preview(DELETE_CALL).token
    anyone = client.post("/tools/delete_customer", headers={"X-Countersign-Token": unbound, "X-User": "bob"})
    assert anyone.status_code == 200
