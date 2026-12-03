"""FastMCP integration. Requires the `mcp` extra: `pip install agent-tool-confirm[mcp]`.

A countersigned tool never executes when the model calls it: the call is signed into a preview
token and the token is returned instead. The `confirm` tool verifies and spends the token, then
runs the tool with the exact arguments it carries.
"""

import json
from collections.abc import Awaitable, Callable
from contextvars import ContextVar
from typing import Any

import jsonschema
from fastmcp import Context, FastMCP
from fastmcp.server.middleware import CallNext, Middleware, MiddlewareContext
from fastmcp.tools import Tool, ToolResult
from mcp.types import CallToolRequestParams, TextContent, ToolAnnotations

from ..application.countersign import Countersign, Preview, VerifiedCall
from ..domain.canonical_json import canonical_json
from ..domain.errors import CountersignError, InvalidToolCallError, ToolMismatchError

APPROVAL_META_KEY = "io.github.issamyahiaoui/countersign"
"""`_meta` key advertised on every countersigned tool."""

CONFIRM_TOOL = "confirm"
"""Name of the tool that executes an approved call."""

type McpAudienceResolver = Callable[[Context], str | None] | Callable[[Context], Awaitable[str | None]]
"""Returns the approver for an MCP call, for example the access token's client id."""

_approved: ContextVar[VerifiedCall | None] = ContextVar("countersign_approved_call", default=None)


def countersigned_tool_options(**options: Any) -> dict[str, Any]:
    """Keyword arguments for `mcp.tool(...)` that mark the tool as countersigned.

    Use with `install_countersign`: `@mcp.tool(**countersigned_tool_options(description=...))`.
    The tool is annotated as destructive and needs no output schema: a call answers with a preview.
    """
    annotations = ToolAnnotations.model_validate(
        {
            "destructive_hint": True,
            **_annotations_dict(options.pop("annotations", None)),
            "read_only_hint": False,
        }
    )
    meta: dict[str, Any] = {**(options.pop("meta", None) or {}), APPROVAL_META_KEY: _approval_meta()}
    return {**options, "annotations": annotations, "meta": meta, "output_schema": None}


def install_countersign(
    mcp: FastMCP, countersign: Countersign, *, audience: McpAudienceResolver | None = None
) -> None:
    """Add the preview gate and the `confirm` tool to a FastMCP server."""
    gate = _CountersignGate(countersign, audience)
    mcp.add_middleware(gate)
    mcp.add_tool(
        Tool.from_function(
            gate.confirm,
            name=CONFIRM_TOOL,
            title="Confirm an approved tool call",
            description=(
                "Executes a tool call that a human has approved. Pass the token the tool returned; the "
                "call runs with the arguments signed into the token, once. Call it only after the user "
                "approves."
            ),
            annotations=ToolAnnotations(destructive_hint=True, read_only_hint=False, idempotent_hint=False),
            output_schema=None,
        )
    )


def is_countersigned(tool: Tool) -> bool:
    """Whether the tool was declared with `countersigned_tool_options`."""
    return APPROVAL_META_KEY in (tool.meta or {})


class _CountersignGate(Middleware):
    def __init__(self, countersign: Countersign, audience: McpAudienceResolver | None) -> None:
        self._countersign = countersign
        self._audience = audience

    async def on_call_tool(
        self,
        context: MiddlewareContext[CallToolRequestParams],
        call_next: CallNext[CallToolRequestParams, ToolResult],
    ) -> ToolResult:
        ctx = context.fastmcp_context
        name = context.message.name
        tool = None if ctx is None else await ctx.fastmcp.get_tool(name)
        if ctx is None or tool is None or not is_countersigned(tool):
            return await call_next(context)
        arguments = dict(context.message.arguments or {})
        approved = _approved.get()
        if approved is not None and approved.call.name == name and _same(approved, arguments):
            return await call_next(context)
        try:
            jsonschema.validate(arguments, tool.parameters)
            preview = self._countersign.preview(
                {"name": name, "arguments": arguments}, audience=await self._resolve(ctx)
            )
        except jsonschema.ValidationError as error:
            return _refusal(InvalidToolCallError(error.message))
        except CountersignError as error:
            return _refusal(error)
        return _pending(preview)

    async def confirm(self, token: str, ctx: Context) -> ToolResult:
        try:
            name = self._countersign.inspect(token).call.name
            tool = await ctx.fastmcp.get_tool(name)
            if tool is None or not is_countersigned(tool):
                raise ToolMismatchError(f'"{name}" is not a countersigned tool on this server')
            verified = await self._countersign.confirm(token, tool=name, audience=await self._resolve(ctx))
        except CountersignError as error:
            return _refusal(error)
        reset = _approved.set(verified)
        try:
            return await ctx.fastmcp.call_tool(name, dict(verified.call.arguments))
        finally:
            _approved.reset(reset)

    async def _resolve(self, ctx: Context) -> str | None:
        if self._audience is None:
            return None
        resolved = self._audience(ctx)
        return await resolved if isinstance(resolved, Awaitable) else resolved


def _same(approved: VerifiedCall, arguments: dict[str, Any]) -> bool:
    return canonical_json(approved.call.arguments) == canonical_json(arguments)


def _approval_meta() -> dict[str, str]:
    return {"approval": "required", "confirmTool": CONFIRM_TOOL}


def _annotations_dict(value: ToolAnnotations | dict[str, Any] | None) -> dict[str, Any]:
    if value is None:
        return {}
    if isinstance(value, ToolAnnotations):
        return value.model_dump(exclude_none=True)
    return value


def _pending(preview: Preview) -> ToolResult:
    pending = {
        "status": "pending_approval",
        "token": preview.token,
        "call": preview.call.model_dump(mode="json"),
        "expiresAt": preview.expires_at,
    }
    text = (
        f'Not executed. "{preview.call.name}" needs a human to approve it. '
        f'Show the user this call, and if they approve, call "{CONFIRM_TOOL}" with the token.\n'
        + json.dumps(pending, separators=(",", ":"))
    )
    return ToolResult(content=[TextContent(type="text", text=text)], structured_content=pending)


def _refusal(error: CountersignError) -> ToolResult:
    return ToolResult(
        content=[TextContent(type="text", text=f"{error.code}: {error}")],
        structured_content={"status": "refused", "code": error.code, "message": str(error)},
        is_error=True,
    )
