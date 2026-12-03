"""An MCP client drives a FastMCP server whose destructive tool is countersigned."""

import base64
import json
from typing import Any

import pytest
from fastmcp import Client, Context, FastMCP
from fastmcp.client.client import CallToolResult

from agent_tool_confirm.mcp import (
    APPROVAL_META_KEY,
    countersigned_tool_options,
    install_countersign,
)

from .conftest import Rig, make_rig


class Server:
    def __init__(self, rig: Rig, *, bind_to_user: bool = False) -> None:
        self.deleted: list[str] = []
        self.user: str | None = None
        self.mcp = FastMCP("customers")

        def current_user(_ctx: Context) -> str | None:
            return self.user

        install_countersign(self.mcp, rig.countersign, audience=current_user if bind_to_user else None)

        @self.mcp.tool(**countersigned_tool_options(description="Delete a customer"))
        def delete_customer(customer_id: str, hard: bool = False) -> dict[str, str]:  # pyright: ignore[reportUnusedFunction]
            self.deleted.append(customer_id)
            return {"deleted": customer_id}

        @self.mcp.tool(description="Look a customer up")
        def get_customer(customer_id: str) -> dict[str, str]:  # pyright: ignore[reportUnusedFunction]
            return {"customer_id": customer_id}


async def call(client: Client[Any], name: str, arguments: dict[str, Any]) -> CallToolResult:
    return await client.call_tool(name, arguments, raise_on_error=False)


def structured(result: CallToolResult) -> dict[str, Any]:
    assert result.structured_content is not None
    return result.structured_content


def pending_token(result: CallToolResult) -> str:
    assert not result.is_error
    body = structured(result)
    assert body["status"] == "pending_approval"
    return body["token"]


@pytest.fixture
def server(rig: Rig) -> Server:
    return Server(rig)


async def test_lists_the_wrapped_tool_as_destructive_beside_confirm(server: Server) -> None:
    async with Client(server.mcp) as client:
        tools = {tool.name: tool for tool in await client.list_tools()}
    assert sorted(tools) == ["confirm", "delete_customer", "get_customer"]
    wrapped = tools["delete_customer"]
    assert wrapped.annotations is not None
    assert wrapped.annotations.destructive_hint is True
    assert wrapped.meta is not None
    assert wrapped.meta[APPROVAL_META_KEY] == {"approval": "required", "confirmTool": "confirm"}


async def test_a_direct_call_never_executes_and_returns_a_preview(server: Server, rig: Rig) -> None:
    async with Client(server.mcp) as client:
        result = await call(client, "delete_customer", {"customer_id": "cus_42"})
    token = pending_token(result)
    assert server.deleted == []
    assert structured(result)["call"] == {"name": "delete_customer", "arguments": {"customer_id": "cus_42"}}
    assert rig.countersign.inspect(token).call.arguments == {"customer_id": "cus_42"}


async def test_confirm_executes_once_and_a_replay_is_refused(server: Server) -> None:
    async with Client(server.mcp) as client:
        token = pending_token(await call(client, "delete_customer", {"customer_id": "cus_7", "hard": True}))
        confirmed = await call(client, "confirm", {"token": token})
        assert not confirmed.is_error
        assert confirmed.structured_content == {"deleted": "cus_7"}
        assert server.deleted == ["cus_7"]

        replayed = await call(client, "confirm", {"token": token})
    assert replayed.is_error
    assert structured(replayed)["code"] == "spent"
    assert server.deleted == ["cus_7"]


async def test_altered_arguments_are_refused(server: Server) -> None:
    async with Client(server.mcp) as client:
        token = pending_token(await call(client, "delete_customer", {"customer_id": "cus_1"}))
        head, payload, signature = token.split(".")
        decoded = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
        decoded["call"]["arguments"]["customer_id"] = "cus_everyone"
        forged_payload = base64.urlsafe_b64encode(json.dumps(decoded).encode()).rstrip(b"=").decode()
        result = await call(client, "confirm", {"token": f"{head}.{forged_payload}.{signature}"})
    assert structured(result)["code"] == "bad_signature"
    assert server.deleted == []


async def test_an_expired_token_is_refused(server: Server, rig: Rig) -> None:
    async with Client(server.mcp) as client:
        token = pending_token(await call(client, "delete_customer", {"customer_id": "cus_2"}))
        rig.clock.advance(301)
        result = await call(client, "confirm", {"token": token})
    assert structured(result)["code"] == "expired"
    assert server.deleted == []


async def test_invalid_arguments_get_no_token(server: Server) -> None:
    async with Client(server.mcp) as client:
        result = await call(client, "delete_customer", {"customer_id": 42})
    assert result.is_error
    assert structured(result)["code"] == "invalid_call"


async def test_a_token_for_a_plain_tool_is_refused(server: Server, rig: Rig) -> None:
    token = rig.countersign.preview({"name": "get_customer", "arguments": {"customer_id": "cus_3"}}).token
    async with Client(server.mcp) as client:
        result = await call(client, "confirm", {"token": token})
    assert structured(result)["code"] == "wrong_tool"


async def test_garbage_is_malformed(server: Server) -> None:
    async with Client(server.mcp) as client:
        result = await call(client, "confirm", {"token": "not-a-token"})
    assert structured(result)["code"] == "malformed"


async def test_plain_tools_are_untouched(server: Server) -> None:
    async with Client(server.mcp) as client:
        result = await call(client, "get_customer", {"customer_id": "cus_4"})
    assert result.structured_content == {"customer_id": "cus_4"}


async def test_a_bound_preview_refuses_another_approver_unspent() -> None:
    server = Server(make_rig(), bind_to_user=True)
    async with Client(server.mcp) as client:
        server.user = "alice"
        token = pending_token(await call(client, "delete_customer", {"customer_id": "cus_9"}))

        server.user = "mallory"
        stolen = await call(client, "confirm", {"token": token})
        assert structured(stolen)["code"] == "wrong_audience"

        server.user = "alice"
        approved = await call(client, "confirm", {"token": token})
    assert not approved.is_error
    assert server.deleted == ["cus_9"]
