from collections.abc import Awaitable, Callable, Iterator
from pathlib import Path
from typing import Any

import httpx2 as httpx
import pytest
from agent_tool_confirm import MemorySpentTokenStore
from fastapi.testclient import TestClient
from pydantic import ValidationError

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


MODEL_SETTINGS: dict[str, Any] = {
    "countersign_secret": SECRET,
    "agent_mode": "openai",
    "agent_base_url": "http://model.test/v1",
    "agent_model": "gpt-4.1-mini",
    "agent_max_requests_per_minute": 2,
}
COMPLETION = (Path(__file__).parents[2] / "fixtures" / "chat-completion-refund.json").read_text()


def model_client(status: int, body: str) -> TestClient:
    transport = httpx.MockTransport(lambda _: httpx.Response(status, content=body))
    settings = Settings.model_validate(MODEL_SETTINGS)
    app = create_app(settings, store=MemorySpentTokenStore(), agent_transport=transport)
    return TestClient(app)


def test_model_proposal_is_signed_executed_once_then_rate_limited() -> None:
    with model_client(200, COMPLETION) as client:
        proposal = client.post("/proposals").json()
        assert proposal["call"] == {
            "name": "refund_payment",
            "arguments": {"customerId": "cus_1002", "amountCents": 1500},
        }
        headers = {"X-Countersign-Token": proposal["token"]}
        assert client.post("/approvals/confirm", headers=headers).json()["outcome"] == (
            "refunded 15.00 EUR to Alan Turing"
        )
        assert client.post("/proposals").status_code == 200
        limited = client.post("/proposals")
        assert limited.status_code == 429
        assert limited.json()["error"] == "rate_limited"


def test_provider_failure_is_502_and_signs_nothing() -> None:
    with model_client(503, "{}") as client:
        failed = client.post("/proposals")
        assert failed.status_code == 502
        assert failed.json() == {"error": "agent_failed", "message": "the model provider answered HTTP 503"}


def test_scripted_agent_by_default() -> None:
    assert Settings(countersign_secret=SECRET).agent_mode == "scripted"


def test_model_mode_needs_base_url_and_model() -> None:
    with pytest.raises(ValidationError, match="AGENT_MODE=openai needs AGENT_BASE_URL and AGENT_MODEL"):
        Settings(countersign_secret=SECRET, agent_mode="openai")


def test_empty_variables_are_unset() -> None:
    empty = {"agent_base_url": "", "agent_api_key": "", "agent_model": ""}
    settings = Settings.model_validate({"countersign_secret": SECRET, **empty})
    assert (settings.agent_mode, settings.agent_base_url, settings.agent_api_key) == ("scripted", None, None)


def test_model_base_url_must_be_http() -> None:
    with pytest.raises(ValidationError):
        Settings.model_validate({**MODEL_SETTINGS, "agent_base_url": "file:///etc/passwd"})
