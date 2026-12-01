from typing import Annotated, Any

import pytest
from fastapi import Depends, FastAPI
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
