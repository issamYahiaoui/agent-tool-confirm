"""Ports of the example application."""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Literal, Protocol

from agent_tool_confirm import ToolCall

from .domain import Customer


class AgentPort(Protocol):
    """Whatever decides which tool to call: a script by default, or a model behind an OpenAI-compatible API.

    Raises `AgentRateLimitedError` or `AgentFailedError`.
    """

    async def propose_next(self, customers: list[Customer]) -> ToolCall | None: ...
    def reset(self) -> None: ...


class CustomerRepository(Protocol):
    async def list(self) -> list[Customer]: ...
    async def delete(self, customer_id: str) -> bool: ...
    async def refund(self, customer_id: str, amount_cents: int) -> Customer | None: ...
    async def reset(self) -> None: ...


@dataclass(frozen=True)
class Decision:
    """What the approval card decided, and how Countersign answered: `accepted` or an error code."""

    action: Literal["confirm", "reject"]
    outcome: str
    tool: str | None = None


class ApprovalTelemetry(Protocol):
    """Traces tool executions and counts decisions. The OpenTelemetry adapter is a no-op without an SDK."""

    async def execute_tool[T](self, tool: str, run: Callable[[], Awaitable[T]]) -> T: ...
    def record_decision(self, decision: Decision) -> None: ...
