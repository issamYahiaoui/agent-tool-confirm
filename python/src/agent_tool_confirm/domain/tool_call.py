"""The tool call a model proposed, validated with Pydantic."""

from pydantic import BaseModel, ConfigDict, Field, JsonValue

TOOL_NAME_PATTERN = r"^[A-Za-z0-9_.:-]{1,128}$"


class ToolCall(BaseModel):
    """A tool call exactly as the model proposed it."""

    model_config = ConfigDict(frozen=True, extra="forbid", strict=True)

    name: str = Field(pattern=TOOL_NAME_PATTERN)
    arguments: dict[str, JsonValue]
