"""Only bounded dimensions. Never include the traveler's words or provider credentials."""
import hmac
import os
from fastapi import HTTPException, Header, Response
from opentelemetry import propagate, trace
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from prometheus_client import Counter, Histogram, generate_latest, CONTENT_TYPE_LATEST

if os.getenv("OTEL_EXPORTER_OTLP_ENDPOINT"):
    provider = TracerProvider(resource=Resource.create({"service.name":"planner"}))
    provider.add_span_processor(BatchSpanProcessor(OTLPSpanExporter(timeout=2)))
    trace.set_tracer_provider(provider)

tracer = trace.get_tracer("triploom")
tokens = Counter("triploom_tokens", "Tokens reported by the inference provider", ["backend","direction"])
calls = Counter("triploom_inference", "Provider attempts", ["backend","outcome"])
duration = Histogram("triploom_model_seconds","Latency per inference call",["stage"],
                     buckets=(0.1,0.5,1,2,5,10,20,40,60))
advice = Counter("triploom_advice", "Source of advice", ["source"])
cache = Counter("triploom_weather_cache","Weather cache lookups",["result"])


async def metrics(authorization: str = Header("")):
    secret = os.getenv("METRICS_TOKEN")
    if not secret or not hmac.compare_digest(authorization,"Bearer "+secret):
        raise HTTPException(401)
    return Response(content=generate_latest(),media_type=CONTENT_TYPE_LATEST)


def install(app):
    app.get("/metrics")(metrics)

    @app.middleware("http")
    async def trace_turn(request, call_next):
        if request.url.path not in ("/plan","/film","/concierge"):
            return await call_next(request)
        parent = propagate.extract(request.headers)
        with tracer.start_as_current_span("POST "+request.url.path, context=parent, kind=trace.SpanKind.SERVER,
                                          record_exception=False) as span:
            response = await call_next(request)
            span.set_attribute("http.response.status_code",response.status_code)
            if response.status_code>=500:
                span.set_status(trace.StatusCode.ERROR)
            return response
tools = Counter("triploom_route_tools", "Model-selected route searches", ["strategy"])
