"""Use cases: ask the agent for a proposal, execute an approved call."""

from typing import Literal

from agent_tool_confirm import Countersign, Preview, ToolCall, VerifiedCall
from pydantic import ValidationError

from .domain import TOOL_ARGUMENTS, Customer, DeleteCustomerArgs, RefundPaymentArgs
from .ports import AgentPort, ApprovalTelemetry, CustomerRepository, Decision


class NothingToProposeError(Exception):
    """No customer is left for the agent to act on."""


class UnsupportedToolError(Exception):
    """The call names a tool this service does not execute, or its arguments are invalid."""


class AgentRateLimitedError(Exception):
    """The agent is asked too often; the caller should wait and try again."""


class AgentFailedError(Exception):
    """The model provider failed, timed out, or answered with something that is not a valid tool call."""


def _validate(call: ToolCall) -> None:
    schema = TOOL_ARGUMENTS.get(call.name)
    if schema is None:
        raise UnsupportedToolError(f'unknown tool "{call.name}"')
    try:
        schema.model_validate(call.arguments)
    except ValidationError:
        raise UnsupportedToolError(f'invalid arguments for "{call.name}"') from None


class ApprovalsService:
    def __init__(
        self,
        countersign: Countersign,
        agent: AgentPort,
        customers: CustomerRepository,
        telemetry: ApprovalTelemetry,
    ) -> None:
        self._countersign = countersign
        self._agent = agent
        self._customers = customers
        self._telemetry = telemetry

    async def propose(self) -> Preview:
        call = await self._agent.propose_next(await self._customers.list())
        if call is None:
            raise NothingToProposeError("no customers left; reset the demo")
        _validate(call)
        return self._countersign.preview(call)

    async def execute(self, verified: VerifiedCall) -> str:
        """The token was confirmed: count the decision, then execute the signed call inside its span."""
        call = verified.call
        self._telemetry.record_decision(Decision("confirm", "accepted", call.name))
        return await self._telemetry.execute_tool(call.name, lambda: self._run(call))

    def reject(self, verified: VerifiedCall) -> ToolCall:
        """The token was spent by a rejection; nothing executes."""
        self._telemetry.record_decision(Decision("reject", "accepted", verified.call.name))
        return verified.call

    def record_refusal(self, action: Literal["confirm", "reject"], code: str) -> None:
        """Countersign refused the token (expired, spent, tampered...): count it by error code."""
        self._telemetry.record_decision(Decision(action, code))

    async def _run(self, call: ToolCall) -> str:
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
