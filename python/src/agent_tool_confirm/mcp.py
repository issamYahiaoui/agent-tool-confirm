"""FastMCP integration. Requires the `mcp` extra."""

from .integrations.mcp import (
    APPROVAL_META_KEY,
    CONFIRM_TOOL,
    McpAudienceResolver,
    countersigned_tool_options,
    install_countersign,
    is_countersigned,
)

__all__ = [
    "APPROVAL_META_KEY",
    "CONFIRM_TOOL",
    "McpAudienceResolver",
    "countersigned_tool_options",
    "install_countersign",
    "is_countersigned",
]
