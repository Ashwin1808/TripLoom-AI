import { trace, context, propagation, SpanKind, SpanStatusCode } from '@opentelemetry/api';
import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node';
import { BatchSpanProcessor, TraceIdRatioBasedSampler } from '@opentelemetry/sdk-trace-base';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { Counter, Histogram, register } from 'prom-client';

const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
const provider = endpoint ? new NodeTracerProvider({
  resource: resourceFromAttributes({'service.name':'web'}),
  sampler: new TraceIdRatioBasedSampler(Number(process.env.TRACE_RATE || '1')),
  spanProcessors:[new BatchSpanProcessor(new OTLPTraceExporter({timeoutMillis:2000}))]
}) : null;
provider?.register();
const tracer = trace.getTracer('triploom');
const requests = new Counter({name:'triploom_requests_total',help:'API responses',labelNames:['route','method','status']});
const latency = new Histogram({
  name:'triploom_duration_seconds',help:'End-to-end API latency',labelNames:['route','method'],
  buckets:[.005,.01,.025,.05,.1,.25,.5,1,2,5,10,15,30,60,100]
});

export function instrument(app) {
  app.decorateRequest('rootSpan',null);
  app.addHook('onRequest',async (req,reply)=>{
    const route = req.routeOptions.url;
    if (!route?.startsWith('/api/')) return;
    req.rootSpan = tracer.startSpan(req.method+' '+route,{kind:SpanKind.SERVER,attributes:{
      'http.route':route,'http.request.method':req.method,'request.id':req.id
    }});
    if (endpoint) reply.header('X-Trace-Id',req.rootSpan.spanContext().traceId);
  });
  app.addHook('onResponse',async (req,reply)=>{
    const span = req.rootSpan;
    if (!span) return;
    const status = reply.statusCode;
    const route = req.routeOptions.url;
    requests.inc({route,method:req.method,status});
    latency.observe({route,method:req.method},reply.elapsedTime/1000);
    span.setAttribute('http.response.status_code',status);
    if (status>=500) span.setStatus({code:SpanStatusCode.ERROR});
    span.end();
    const {traceId,spanId,traceFlags} = span.spanContext();
    const line = JSON.stringify({id:req.id,route,status,method:req.method,ms:Math.round(reply.elapsedTime),traceId});
    console.log(line);
    // Correlated, allowlisted log fields only. Never send request bodies or user IDs.
    if (endpoint && traceFlags) {
      const record = {traceId,spanId,timeUnixNano:String(Date.now())+'000000',body:{stringValue:line}};
      const body = {resourceLogs:[{resource:{attributes:[{key:'service.name',value:{stringValue:'web'}}]},
        scopeLogs:[{logRecords:[record]}]}]};
      fetch(endpoint+'/v1/logs',{method:'POST',headers:{'content-type':'application/json'},
        signal:AbortSignal.timeout(1200),body:JSON.stringify(body)}).then(r=>r.body?.cancel()).catch(()=>{});
    }
  });
  app.get('/metrics',async (req,reply)=>{
    const secret=process.env.METRICS_TOKEN;
    if (!secret || req.headers.authorization!=='Bearer '+secret) return reply.code(401).send({});
    return reply.type(register.contentType).send(await register.metrics());
  });
  app.addHook('onClose',async ()=>{await provider?.shutdown()});
}

export function traceHeaders(req) {
  const carrier={};
  propagation.inject(trace.setSpan(context.active(),req.rootSpan),carrier);
  return carrier;
}
