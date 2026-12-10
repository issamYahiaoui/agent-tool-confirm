"""Customers and the destructive tools the agent may propose."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class Customer(BaseModel):
    model_config = ConfigDict(frozen=True, populate_by_name=True, serialize_by_alias=True)

    id: str
    name: str
    email: str
    refunded_cents: int = Field(default=0, alias="refundedCents")


SEED_CUSTOMERS: tuple[Customer, ...] = (
    Customer(id="cus_1001", name="Ada Byron", email="ada@example.com"),
    Customer(id="cus_1002", name="Alan Turing", email="alan@example.com"),
    Customer(id="cus_1003", name="Grace Hopper", email="grace@example.com"),
    Customer(id="cus_1004", name="Edsger Dijkstra", email="edsger@example.com"),
)

_CUSTOMER_ID = r"^cus_\d+$"


_CUSTOMER_ID_HELP = "Id of the customer, as listed, for example cus_1001."


class DeleteCustomerArgs(BaseModel):
    """Delete a customer and all their data. Cannot be undone."""

    model_config = ConfigDict(extra="forbid", strict=True)

    customer_id: str = Field(alias="customerId", pattern=_CUSTOMER_ID, description=_CUSTOMER_ID_HELP)


class RefundPaymentArgs(BaseModel):
    """Refund part of a payment to a customer. Money leaves the shop."""

    model_config = ConfigDict(extra="forbid", strict=True)

    customer_id: str = Field(alias="customerId", pattern=_CUSTOMER_ID, description=_CUSTOMER_ID_HELP)
    amount_cents: int = Field(
        alias="amountCents", gt=0, le=100_000, description="Amount to refund, in euro cents."
    )


type ToolName = Literal["delete_customer", "refund_payment"]
TOOL_ARGUMENTS: dict[str, type[BaseModel]] = {
    "delete_customer": DeleteCustomerArgs,
    "refund_payment": RefundPaymentArgs,
}
