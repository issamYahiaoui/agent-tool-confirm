"""Deterministic agent and in-memory customers."""

from agent_tool_confirm import ToolCall

from .domain import SEED_CUSTOMERS, Customer


class ScriptedAgent:
    """Stand-in for an LLM agent: alternates a refund and a deletion for the first customer."""

    def __init__(self) -> None:
        self._turn = 0

    def reset(self) -> None:
        self._turn = 0

    async def propose_next(self, customers: list[Customer]) -> ToolCall | None:
        if not customers:
            return None
        target = customers[0]
        self._turn += 1
        if self._turn % 2 == 1:
            return ToolCall(name="refund_payment", arguments={"customerId": target.id, "amountCents": 4999})
        return ToolCall(name="delete_customer", arguments={"customerId": target.id})


class MemoryCustomerRepository:
    def __init__(self) -> None:
        self._customers = {c.id: c for c in SEED_CUSTOMERS}

    async def list(self) -> list[Customer]:
        return list(self._customers.values())

    async def delete(self, customer_id: str) -> bool:
        return self._customers.pop(customer_id, None) is not None

    async def refund(self, customer_id: str, amount_cents: int) -> Customer | None:
        customer = self._customers.get(customer_id)
        if customer is None:
            return None
        updated = customer.model_copy(update={"refunded_cents": customer.refunded_cents + amount_cents})
        self._customers[customer_id] = updated
        return updated

    async def reset(self) -> None:
        self._customers = {c.id: c for c in SEED_CUSTOMERS}
