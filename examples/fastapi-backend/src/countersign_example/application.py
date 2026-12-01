"""Use cases: ask the agent for a proposal, execute an approved call."""

from agent_tool_confirm import Countersign, Preview, ToolCall, VerifiedCall
from pydantic import ValidationError

from .domain import TOOL_ARGUMENTS, Customer, DeleteCustomerArgs, RefundPaymentArgs
from .ports import AgentPort, CustomerRepository


class NothingToProposeError(Exception):
    """No customer is left for the agent to act on."""


class UnsupportedToolError(Exception):
    """The call names a tool this service does not execute, or its arguments are invalid."""


def _validate(call: ToolCall) -> None:
    schema = TOOL_ARGUMENTS.get(call.name)
    if schema is None:
        raise UnsupportedToolError(f'unknown tool "{call.name}"')
    try:
        schema.model_validate(call.arguments)
    except ValidationError:
        raise UnsupportedToolError(f'invalid arguments for "{call.name}"') from None


class ApprovalsService:
    def __init__(self, countersign: Countersign, agent: AgentPort, customers: CustomerRepository) -> None:
        self._countersign = countersign
        self._agent = agent
        self._customers = customers

    async def propose(self) -> Preview:
        call = self._agent.propose_next(await self._customers.list())
        if call is None:
            raise NothingToProposeError("no customers left; reset the demo")
        _validate(call)
        return self._countersign.preview(call)

    async def execute(self, verified: VerifiedCall) -> str:
        call = verified.call
        _validate(call)
        if call.name == "refund_payment":
            refund = RefundPaymentArgs.model_validate(call.arguments)
            customer = await self._customers.refund(refund.customer_id, refund.amount_cents)
            if customer is None:
                return f"customer {refund.customer_id} not found; nothing refunded"
            return f"refunded {refund.amount_cents / 100:.2f} EUR to {customer.name}"
        delete = DeleteCustomerArgs.model_validate(call.arguments)
        if await self._customers.delete(delete.customer_id):
            return f"deleted customer {delete.customer_id}"
        return f"customer {delete.customer_id} was already gone"

    async def list_customers(self) -> list[Customer]:
        return await self._customers.list()

    async def reset(self) -> None:
        self._agent.reset()
        await self._customers.reset()
