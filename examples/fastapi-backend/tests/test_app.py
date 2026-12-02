from collections.abc import Awaitable, Callable, Iterator

import pytest
from agent_tool_confirm import MemorySpentTokenStore
from fastapi.testclient import TestClient

from countersign_example.api import create_app
from countersign_example.config import Settings
from countersign_example.ports import Decision

SECRET = "ZXhhbXBsZS1zZWNyZXQtZm9yLXRoZS1lMmUtdGVzdHMtMDE"


class RecordingTelemetry:
    """Deterministic fake of the telemetry port: remembers decisions and executed tools."""

    def __init__(self) -> None:
        self.decisions: list[Decision] = []
        self.executed: list[str] = []

    async def execute_tool[T](self, tool: str, run: Callable[[], Awaitable[T]]) -> T:
        self.executed.append(tool)
        return await run()

    def record_decision(self, decision: Decision) -> None:
        self.decisions.append(decision)


@pytest.fixture
def telemetry() -> RecordingTelemetry:
    return RecordingTelemetry()


@pytest.fixture
def client(telemetry: RecordingTelemetry) -> Iterator[TestClient]:
    settings = Settings(countersign_secret=SECRET)
    app = create_app(settings, store=MemorySpentTokenStore(), telemetry=telemetry)
    with TestClient(app) as test_client:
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


def test_every_decision_counted_by_outcome(client: TestClient, telemetry: RecordingTelemetry) -> None:
    token = client.post("/proposals").json()["token"]
    headers = {"X-Countersign-Token": token}
    assert client.post("/approvals/confirm", headers=headers).status_code == 200
    assert client.post("/approvals/confirm", headers=headers).json()["error"] == "spent"
    assert client.post("/approvals/reject", headers=headers).status_code == 409
    assert client.post("/approvals/confirm").status_code == 401
    assert client.post("/approvals/confirm", headers={"X-Countersign-Token": f"{token}x"}).status_code == 401
    assert telemetry.decisions == [
        Decision("confirm", "accepted", "refund_payment"),
        Decision("confirm", "spent"),
        Decision("reject", "spent"),
        Decision("confirm", "missing_token"),
        Decision("confirm", "bad_signature"),
    ]
    assert telemetry.executed == ["refund_payment"]
