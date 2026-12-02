import asyncio
from typing import Any

import pytest
from fastapi import FastAPI
from opentelemetry.sdk.metrics import MeterProvider
from opentelemetry.sdk.metrics.export import HistogramDataPoint, InMemoryMetricReader, Metric, NumberDataPoint
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter
from opentelemetry.trace import SpanKind, StatusCode

from countersign_example.config import Settings
from countersign_example.ports import Decision
from countersign_example.telemetry import EXECUTE_TOOL_BUCKETS, OtelApprovalTelemetry
from countersign_example.telemetry_sdk import collector_reachable, start_telemetry

SECRET = "ZXhhbXBsZS1zZWNyZXQtZm9yLXRoZS1lMmUtdGVzdHMtMDE"


class Harness:
    def __init__(self) -> None:
        self.spans = InMemorySpanExporter()
        tracer_provider = TracerProvider()
        tracer_provider.add_span_processor(SimpleSpanProcessor(self.spans))
        self.reader = InMemoryMetricReader()
        self.logs: list[dict[str, Any]] = []
        self.telemetry = OtelApprovalTelemetry(
            tracer_provider.get_tracer("test"),
            MeterProvider(metric_readers=[self.reader]).get_meter("test"),
            self.logs.append,
        )

    def metric(self, name: str) -> Metric:
        data = self.reader.get_metrics_data()
        assert data is not None
        found = [
            m for r in data.resource_metrics for s in r.scope_metrics for m in s.metrics if m.name == name
        ]
        return found[-1]


@pytest.fixture
def harness() -> Harness:
    return Harness()


async def _ok() -> str:
    return "ok"


class LedgerDownError(Exception):
    pass


async def _fail() -> str:
    raise LedgerDownError


def test_execute_tool_span_without_arguments(harness: Harness) -> None:
    assert asyncio.run(harness.telemetry.execute_tool("refund_payment", _ok)) == "ok"
    [span] = harness.spans.get_finished_spans()
    assert span.name == "execute_tool refund_payment"
    assert span.kind == SpanKind.INTERNAL
    assert dict(span.attributes or {}) == {
        "gen_ai.operation.name": "execute_tool",
        "gen_ai.tool.name": "refund_payment",
        "gen_ai.tool.type": "function",
    }
    duration = harness.metric("gen_ai.execute_tool.duration")
    assert duration.unit == "s"
    [point] = duration.data.data_points
    assert isinstance(point, HistogramDataPoint)
    assert tuple(point.explicit_bounds) == EXECUTE_TOOL_BUCKETS
    assert point.count == 1


def test_failed_execution_sets_error_type_and_reraises(harness: Harness) -> None:
    with pytest.raises(LedgerDownError):
        asyncio.run(harness.telemetry.execute_tool("delete_customer", _fail))
    [span] = harness.spans.get_finished_spans()
    assert span.status.status_code == StatusCode.ERROR
    assert (span.attributes or {})["error.type"] == "LedgerDownError"
    [point] = harness.metric("gen_ai.execute_tool.duration").data.data_points
    assert (point.attributes or {})["error.type"] == "LedgerDownError"


def test_decisions_counted_by_outcome_and_logged(harness: Harness) -> None:
    harness.telemetry.record_decision(Decision("confirm", "accepted", "refund_payment"))
    harness.telemetry.record_decision(Decision("confirm", "spent"))
    harness.telemetry.record_decision(Decision("confirm", "spent"))
    points = harness.metric("countersign.decisions").data.data_points
    counts = {
        (p.attributes or {})["countersign.outcome"]: p.value for p in points if isinstance(p, NumberDataPoint)
    }
    assert counts == {"accepted": 1, "spent": 2}
    assert harness.logs[1] | {"trace_id": None} == {
        "level": "info",
        "msg": "countersign decision",
        "action": "confirm",
        "outcome": "spent",
        "tool": None,
        "trace_id": None,
    }


def test_collector_reachable_only_when_host_resolves() -> None:
    resolved: list[str] = []

    def down(_: str) -> object:
        raise OSError("unknown host")

    assert collector_reachable("http://lgtm:4318", resolved.append)
    assert not collector_reachable("http://lgtm:4318", down)
    assert resolved == ["lgtm"]


def test_telemetry_stays_off_without_endpoint_or_collector() -> None:
    assert not start_telemetry(FastAPI(), Settings(countersign_secret=SECRET))
    unreachable = Settings(countersign_secret=SECRET, otel_exporter_otlp_endpoint="http://lgtm.invalid:4318")  # pyright: ignore[reportArgumentType]
    assert not start_telemetry(FastAPI(), unreachable)
