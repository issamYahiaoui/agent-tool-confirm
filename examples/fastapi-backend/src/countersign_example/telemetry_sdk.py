"""Starts the OpenTelemetry SDK only when a collector is configured and reachable.

The compose `obs` profile runs one at `lgtm`; without the profile the host does not resolve and
nothing is exported.
"""

import socket
from collections.abc import Callable
from urllib.parse import urlsplit

from fastapi import FastAPI

from .config import Settings


def collector_reachable(endpoint: str, resolve: Callable[[str], object] = socket.gethostbyname) -> bool:
    """True when the collector's host resolves, which in compose means the `obs` profile is up."""
    host = urlsplit(endpoint).hostname
    if not host:
        return False
    try:
        resolve(host)
    except OSError:
        return False
    return True


def start_telemetry(app: FastAPI, settings: Settings) -> bool:
    """Export traces and metrics over OTLP/HTTP; exporters read `OTEL_EXPORTER_OTLP_ENDPOINT` themselves."""
    endpoint = settings.otel_exporter_otlp_endpoint
    if endpoint is None or not collector_reachable(str(endpoint)):
        return False

    from opentelemetry import metrics, trace
    from opentelemetry.exporter.otlp.proto.http.metric_exporter import OTLPMetricExporter
    from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
    from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
    from opentelemetry.sdk.metrics import MeterProvider
    from opentelemetry.sdk.metrics.export import PeriodicExportingMetricReader
    from opentelemetry.sdk.resources import Resource
    from opentelemetry.sdk.trace import TracerProvider
    from opentelemetry.sdk.trace.export import BatchSpanProcessor

    resource = Resource.create({"service.name": settings.otel_service_name})
    tracer_provider = TracerProvider(resource=resource)
    tracer_provider.add_span_processor(BatchSpanProcessor(OTLPSpanExporter()))
    trace.set_tracer_provider(tracer_provider)
    reader = PeriodicExportingMetricReader(
        OTLPMetricExporter(), export_interval_millis=settings.otel_metric_export_interval
    )
    metrics.set_meter_provider(MeterProvider(resource=resource, metric_readers=[reader]))
    FastAPIInstrumentor.instrument_app(app)
    return True
