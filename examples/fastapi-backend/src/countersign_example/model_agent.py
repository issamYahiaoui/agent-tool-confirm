"""Agent adapter for any OpenAI-compatible Chat Completions endpoint.

The answer is validated with Pydantic before it reaches Countersign: one known tool, arguments that
parse as JSON and match that tool's model. Each request is a `chat {model}` span (GenAI semantic
conventions v0.1.0); prompts and completions are never recorded.
"""

import json
from typing import Any, Literal

import httpx2 as httpx
from agent_tool_confirm import ToolCall
from opentelemetry import trace
from opentelemetry.trace import Span, SpanKind, Status, StatusCode
from pydantic import BaseModel, Field, ValidationError

from .application import AgentFailedError, AgentRateLimitedError
from .domain import TOOL_ARGUMENTS, Customer
from .rate_limit import SlidingWindowRateLimiter

SYSTEM_PROMPT = " ".join(
    (
        "You are the admin agent of a small online shop.",
        "Propose exactly one action on one of the customers listed by calling one tool.",
        "A human reviews every call before it runs, and may reject it.",
    )
)


class _Function(BaseModel):
    name: str
    arguments: str


class _ToolCall(BaseModel):
    type: Literal["function"]
    function: _Function


class _Message(BaseModel):
    tool_calls: list[_ToolCall] = Field(min_length=1)


class _Choice(BaseModel):
    finish_reason: str | None = None
    message: _Message


class _Usage(BaseModel):
    prompt_tokens: int
    completion_tokens: int


class ChatCompletion(BaseModel):
    """The part of a chat completion this adapter reads. Anything else in the response is ignored."""

    model: str | None = None
    choices: list[_Choice] = Field(min_length=1)
    usage: _Usage | None = None


def _tool_definitions() -> list[dict[str, Any]]:
    tools: list[dict[str, Any]] = []
    for name, schema in TOOL_ARGUMENTS.items():
        parameters = schema.model_json_schema(by_alias=True)
        description = parameters.pop("description", "")
        parameters.pop("title", None)
        for field in parameters.get("properties", {}).values():
            field.pop("title", None)
        tools.append(
            {
                "type": "function",
                "function": {"name": name, "description": description, "parameters": parameters},
            }
        )
    return tools


TOOLS = _tool_definitions()


class OpenAiCompatibleAgent:
    def __init__(
        self,
        *,
        base_url: str,
        model: str,
        max_requests_per_minute: int,
        timeout_ms: int,
        api_key: str | None = None,
        transport: httpx.AsyncBaseTransport | None = None,
        tracer: trace.Tracer | None = None,
        limiter: SlidingWindowRateLimiter | None = None,
    ) -> None:
        self._url = httpx.URL(f"{base_url.rstrip('/')}/chat/completions")
        self._model = model
        self._api_key = api_key
        self._max_per_minute = max_requests_per_minute
        self._timeout = timeout_ms / 1000
        self._transport = transport
        self._tracer = tracer or trace.get_tracer("countersign-example")
        self._limiter = limiter or SlidingWindowRateLimiter(max_requests_per_minute)

    def reset(self) -> None:
        """Stateless: every proposal is one request with the current customers."""

    async def propose_next(self, customers: list[Customer]) -> ToolCall | None:
        if not customers:
            return None
        if not self._limiter.try_acquire():
            raise AgentRateLimitedError(
                f"at most {self._max_per_minute} model requests per minute; try again shortly"
            )
        attributes = {
            "gen_ai.operation.name": "chat",
            "gen_ai.provider.name": "openai",
            "gen_ai.request.model": self._model,
            "server.address": self._url.host,
        }
        with self._tracer.start_as_current_span(
            f"chat {self._model}",
            kind=SpanKind.CLIENT,
            attributes=attributes,
            record_exception=False,
            set_status_on_exception=False,
        ) as span:
            try:
                completion = await self._complete(customers)
                _record_response(span, completion)
                return _to_tool_call(completion)
            except Exception as error:
                error_type = type(error).__name__
                span.set_attribute("error.type", error_type)
                span.set_status(Status(StatusCode.ERROR, error_type))
                raise

    async def _complete(self, customers: list[Customer]) -> ChatCompletion:
        listed = json.dumps([c.model_dump(by_alias=True) for c in customers], separators=(",", ":"))
        body = {
            "model": self._model,
            "messages": [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": f"Customers:\n{listed}"},
            ],
            "tools": TOOLS,
            "tool_choice": "required",
            "parallel_tool_calls": False,
        }
        headers = {"authorization": f"Bearer {self._api_key}"} if self._api_key else {}
        try:
            async with httpx.AsyncClient(transport=self._transport, timeout=self._timeout) as client:
                response = await client.post(self._url, json=body, headers=headers)
        except httpx.TimeoutException:
            raise AgentFailedError("the model provider timed out") from None
        except httpx.HTTPError:
            raise AgentFailedError("the model provider is unreachable") from None
        if not response.is_success:
            raise AgentFailedError(f"the model provider answered HTTP {response.status_code}")
        try:
            return ChatCompletion.model_validate_json(response.content)
        except ValidationError as error:
            first = error.errors()[0]["msg"] if error.errors() else ""
            raise AgentFailedError(f"unexpected model response: {first}") from None


def _record_response(span: Span, completion: ChatCompletion) -> None:
    if completion.model:
        span.set_attribute("gen_ai.response.model", completion.model)
    reasons = [c.finish_reason for c in completion.choices if c.finish_reason]
    if reasons:
        span.set_attribute("gen_ai.response.finish_reasons", reasons)
    if completion.usage:
        span.set_attribute("gen_ai.usage.input_tokens", completion.usage.prompt_tokens)
        span.set_attribute("gen_ai.usage.output_tokens", completion.usage.completion_tokens)


def _to_tool_call(completion: ChatCompletion) -> ToolCall:
    """First tool call of the first choice, checked against the tool's own model."""
    function = completion.choices[0].message.tool_calls[0].function
    schema = TOOL_ARGUMENTS.get(function.name)
    if schema is None:
        raise AgentFailedError(f'the model called an unknown tool "{function.name}"')
    try:
        arguments: object = json.loads(function.arguments)
    except json.JSONDecodeError:
        raise AgentFailedError(f'the model sent arguments for "{function.name}" that are not JSON') from None
    try:
        validated = schema.model_validate(arguments)
    except ValidationError:
        raise AgentFailedError(f'the model sent invalid arguments for "{function.name}"') from None
    return ToolCall(name=function.name, arguments=validated.model_dump(by_alias=True))
