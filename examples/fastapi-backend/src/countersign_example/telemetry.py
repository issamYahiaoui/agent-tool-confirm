"""OpenTelemetry adapter for the telemetry port, GenAI semantic conventions v0.1.0 (ADR 0006).

An `execute_tool {tool}` span and the `gen_ai.execute_tool.duration` histogram per execution, and a
`countersign.decisions` counter by action and outcome. Tool arguments and results are never recorded.
Without a configured SDK the global tracer and meter are no-ops.
"""

import json
import time
from collections.abc import Awaitable, Callable
from typing import Any

from opentelemetry import metrics, trace
from opentelemetry.trace import SpanKind, Status, StatusCode

from .ports import Decision

# Bucket boundaries GenAI semantic conventions v0.1.0 give for `gen_ai.execute_tool.duration`.
EXECUTE_TOOL_BUCKETS = (
    0.01, 0.02, 0.04, 0.08, 0.16, 0.32, 0.64, 1.28, 2.56, 5.12, 10.24, 20.48, 40.96, 81.92,
)  # fmt: skip

SCOPE = "countersign-example"

type LogLine = Callable[[dict[str, Any]], None]


def _stdout_json(fields: dict[str, Any]) -> None:
    print(json.dumps(fields), flush=True)


class OtelApprovalTelemetry:
    def __init__(
        self,
        tracer: trace.Tracer | None = None,
        meter: metrics.Meter | None = None,
        log: LogLine = _stdout_json,
    ) -> None:
        self._tracer = tracer or trace.get_tracer(SCOPE)
        meter = meter or metrics.get_meter(SCOPE)
        self._log = log
        self._duration = meter.create_histogram(
            "gen_ai.execute_tool.duration",
            unit="s",
            description="The duration of a single tool execution.",
            explicit_bucket_boundaries_advisory=EXECUTE_TOOL_BUCKETS,
        )
        self._decisions = meter.create_counter(
            "countersign.decisions",
            unit="{decision}",
            description="Approval decisions by action and outcome (accepted or a Countersign error code).",
        )

    async def execute_tool[T](self, tool: str, run: Callable[[], Awaitable[T]]) -> T:
        attributes: dict[str, str] = {"gen_ai.operation.name": "execute_tool", "gen_ai.tool.name": tool}
        with self._tracer.start_as_current_span(
            f"execute_tool {tool}",
            kind=SpanKind.INTERNAL,
            attributes={**attributes, "gen_ai.tool.type": "function"},
            record_exception=False,
            set_status_on_exception=False,
        ) as span:
            started = time.perf_counter()
            try:
                return await run()
            except Exception as error:
                error_type = type(error).__name__
                span.set_attribute("error.type", error_type)
                span.set_status(Status(StatusCode.ERROR, error_type))
                attributes["error.type"] = error_type
                raise
            finally:
                self._duration.record(time.perf_counter() - started, attributes)

    def record_decision(self, decision: Decision) -> None:
        attributes = {"countersign.action": decision.action, "countersign.outcome": decision.outcome}
        if decision.tool:
            attributes["gen_ai.tool.name"] = decision.tool
        self._decisions.add(1, attributes)
        context = trace.get_current_span().get_span_context()
        self._log(
            {
                "level": "info",
                "msg": "countersign decision",
                "action": decision.action,
                "outcome": decision.outcome,
                "tool": decision.tool,
                "trace_id": format(context.trace_id, "032x") if context.is_valid else None,
            }
        )
