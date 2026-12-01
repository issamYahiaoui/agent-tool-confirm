"""Ports of the example application."""

from typing import Protocol

from agent_tool_confirm import ToolCall

from .domain import Customer


class AgentPort(Protocol):
    """Whatever decides which tool to call: an LLM in production, a script in the demo."""

    def propose_next(self, customers: list[Customer]) -> ToolCall | None: ...
    def reset(self) -> None: ...


class CustomerRepository(Protocol):
    async def list(self) -> list[Customer]: ...
    async def delete(self, customer_id: str) -> bool: ...
    async def refund(self, customer_id: str, amount_cents: int) -> Customer | None: ...
    async def reset(self) -> None: ...
