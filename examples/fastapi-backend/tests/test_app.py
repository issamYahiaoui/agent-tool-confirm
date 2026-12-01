from collections.abc import Iterator

import pytest
from agent_tool_confirm import MemorySpentTokenStore
from fastapi.testclient import TestClient

from countersign_example.api import create_app
from countersign_example.config import Settings

SECRET = "ZXhhbXBsZS1zZWNyZXQtZm9yLXRoZS1lMmUtdGVzdHMtMDE"


@pytest.fixture
def client() -> Iterator[TestClient]:
    settings = Settings(countersign_secret=SECRET)
    with TestClient(create_app(settings, store=MemorySpentTokenStore())) as test_client:
        yield test_client


def test_propose_confirm_once_with_signed_arguments(client: TestClient) -> None:
    proposal = client.post("/proposals").json()
    assert proposal["call"] == {
        "name": "refund_payment",
        "arguments": {"customerId": "cus_1001", "amountCents": 4999},
    }
    headers = {"X-Countersign-Token": proposal["token"]}
    tampered_body = {"arguments": {"customerId": "cus_1001", "amountCents": 99_999}}
    confirmed = client.post("/approvals/confirm", headers=headers, json=tampered_body)
    assert confirmed.status_code == 200
    assert confirmed.json()["outcome"] == "refunded 49.99 EUR to Ada Byron"
    replay = client.post("/approvals/confirm", headers=headers)
    assert replay.status_code == 409
    assert replay.json()["error"] == "spent"
    assert client.get("/customers").json()["customers"][0]["refundedCents"] == 4999


def test_reject_prevents_execution(client: TestClient) -> None:
    token = client.post("/proposals").json()["token"]
    assert client.post("/approvals/reject", headers={"X-Countersign-Token": token}).status_code == 200
    assert client.post("/approvals/confirm", headers={"X-Countersign-Token": token}).status_code == 409
    assert len(client.get("/customers").json()["customers"]) == 4
