import json
from pathlib import Path
from typing import Any

import httpx2 as httpx
import pytest
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter

from countersign_example.application import AgentFailedError, AgentRateLimitedError
from countersign_example.domain import SEED_CUSTOMERS
from countersign_example.model_agent import SYSTEM_PROMPT, TOOLS, OpenAiCompatibleAgent
from countersign_example.rate_limit import SlidingWindowRateLimiter

FIXTURES = Path(__file__).parents[2] / "fixtures"
COMPLETION = (FIXTURES / "chat-completion-refund.json").read_text()


class StubProvider:
    """A stand-in for the provider: records each request and answers with the next queued reply."""

    def __init__(self) -> None:
        self.requests: list[httpx.Request] = []
        self.replies: list[tuple[int, str]] = []

    def handle(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        status, body = self.replies.pop(0) if self.replies else (200, COMPLETION)
        return httpx.Response(status, content=body, headers={"content-type": "application/json"})

    def body(self, index: int = 0) -> dict[str, Any]:
        return json.loads(self.requests[index].content)


def completion_with(name: str, arguments: str) -> str:
    fixture = json.loads(COMPLETION)
    fixture["choices"][0]["message"]["tool_calls"][0]["function"] = {"name": name, "arguments": arguments}
    return json.dumps(fixture)


@pytest.fixture
def provider() -> StubProvider:
    return StubProvider()


@pytest.fixture
def spans() -> InMemorySpanExporter:
    return InMemorySpanExporter()


def make_agent(
    provider: StubProvider,
    spans: InMemorySpanExporter | None = None,
    api_key: str | None = None,
    limiter: SlidingWindowRateLimiter | None = None,
) -> OpenAiCompatibleAgent:
    tracer_provider = TracerProvider()
    if spans is not None:
        tracer_provider.add_span_processor(SimpleSpanProcessor(spans))
    return OpenAiCompatibleAgent(
        base_url="https://model.test/v1/",
        model="gpt-4.1-mini",
        api_key=api_key,
        max_requests_per_minute=10,
        timeout_ms=2_000,
        transport=httpx.MockTransport(provider.handle),
        tracer=tracer_provider.get_tracer("test"),
        limiter=limiter,
    )


def test_tool_definitions_match_the_shared_fixture() -> None:
    assert json.loads((FIXTURES / "tools.json").read_text()) == TOOLS


async def test_recorded_response_becomes_the_proposed_call(provider: StubProvider) -> None:
    call = await make_agent(provider, api_key="sk-test").propose_next(list(SEED_CUSTOMERS))
    assert call is not None
    assert call.model_dump() == {
        "name": "refund_payment",
        "arguments": {"customerId": "cus_1002", "amountCents": 1500},
    }
    request = provider.requests[0]
    assert str(request.url) == "https://model.test/v1/chat/completions"
    assert request.headers["authorization"] == "Bearer sk-test"
    body = provider.body()
    assert body["model"] == "gpt-4.1-mini"
    assert body["tool_choice"] == "required"
    assert body["parallel_tool_calls"] is False
    assert body["messages"][0] == {"role": "system", "content": SYSTEM_PROMPT}
    assert "cus_1004" in body["messages"][1]["content"]
    assert body["tools"] == TOOLS


async def test_no_authorization_header_without_a_key(provider: StubProvider) -> None:
    await make_agent(provider).propose_next(list(SEED_CUSTOMERS))
    assert "authorization" not in provider.requests[0].headers


async def test_chat_span_has_usage_and_no_content(
    provider: StubProvider, spans: InMemorySpanExporter
) -> None:
    await make_agent(provider, spans).propose_next(list(SEED_CUSTOMERS))
    [span] = spans.get_finished_spans()
    assert span.name == "chat gpt-4.1-mini"
    assert dict(span.attributes or {}) == {
        "gen_ai.operation.name": "chat",
        "gen_ai.provider.name": "openai",
        "gen_ai.request.model": "gpt-4.1-mini",
        "server.address": "model.test",
        "gen_ai.response.model": "gpt-4.1-mini-2025-04-14",
        "gen_ai.response.finish_reasons": ("tool_calls",),
        "gen_ai.usage.input_tokens": 312,
        "gen_ai.usage.output_tokens": 24,
    }


@pytest.mark.parametrize(
    ("body", "message"),
    [
        (completion_with("drop_database", "{}"), 'unknown tool "drop_database"'),
        (completion_with("delete_customer", "{customerId:"), "not JSON"),
        (
            completion_with("refund_payment", '{"customerId":"cus_1001","amountCents":-5}'),
            "invalid arguments",
        ),
        (completion_with("delete_customer", '{"customerId":"cus_1001","force":true}'), "invalid arguments"),
        (json.dumps({"choices": [{"message": {"content": "Sure!"}}]}), "unexpected model response"),
        ("<html>", "unexpected model response"),
    ],
    ids=["unknown-tool", "not-json", "out-of-schema", "extra-argument", "no-tool-call", "not-a-json-body"],
)
async def test_refuses_invalid_output(provider: StubProvider, body: str, message: str) -> None:
    provider.replies.append((200, body))
    with pytest.raises(AgentFailedError, match=message):
        await make_agent(provider).propose_next(list(SEED_CUSTOMERS))


async def test_provider_error_reported_by_status_only(
    provider: StubProvider, spans: InMemorySpanExporter
) -> None:
    provider.replies.append((401, '{"error":{"message":"bad key sk-test"}}'))
    with pytest.raises(AgentFailedError) as raised:
        await make_agent(provider, spans, api_key="sk-test").propose_next(list(SEED_CUSTOMERS))
    assert str(raised.value) == "the model provider answered HTTP 401"
    [span] = spans.get_finished_spans()
    assert (span.attributes or {})["error.type"] == "AgentFailedError"


async def test_unreachable_provider() -> None:
    def refuse(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused", request=request)

    agent = OpenAiCompatibleAgent(
        base_url="https://model.test/v1",
        model="m",
        max_requests_per_minute=10,
        timeout_ms=2_000,
        transport=httpx.MockTransport(refuse),
    )
    with pytest.raises(AgentFailedError, match="the model provider is unreachable"):
        await agent.propose_next(list(SEED_CUSTOMERS))


async def test_rate_limit_stops_requests_until_the_window_moves(provider: StubProvider) -> None:
    now = 0.0
    agent = make_agent(provider, limiter=SlidingWindowRateLimiter(2, now=lambda: now))
    await agent.propose_next(list(SEED_CUSTOMERS))
    await agent.propose_next(list(SEED_CUSTOMERS))
    with pytest.raises(AgentRateLimitedError):
        await agent.propose_next(list(SEED_CUSTOMERS))
    assert len(provider.requests) == 2
    now = 60.0
    assert await agent.propose_next(list(SEED_CUSTOMERS)) is not None


async def test_nothing_to_propose_calls_nobody(provider: StubProvider) -> None:
    assert await make_agent(provider).propose_next([]) is None
    assert provider.requests == []
