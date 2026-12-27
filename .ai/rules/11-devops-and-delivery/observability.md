# Observability

> Scope: metrics, distributed tracing, monitoring and alerting, health checks, and the difference between logging, monitoring and observability; how to write log entries (structure, levels, correlation IDs, redaction) is owned by the logging file.
> Rule ID prefix: `OBS`
> Related: [logging](../07-quality-and-maintainability/logging.md), [error-handling](../07-quality-and-maintainability/error-handling.md), [deployment](./deployment.md), [containers](./containers.md), [resilience-and-retries](../10-performance-and-reliability/resilience-and-retries.md), [background-processing](../10-performance-and-reliability/background-processing.md), [data-protection](../08-security/data-protection.md)

## At a glance

- **OBS-01, OBS-05** Every long-lived service exposes a health check. With an orchestrator or multi-instance load balancer, separate liveness and readiness. Liveness never depends on the database, cache or other services.
- **OBS-02** Readiness reports not ready during start-up, while a dependency every request needs is unreachable, and from the moment shutdown starts.
- **OBS-03** When the system uses distributed tracing, propagate W3C Trace Context (`traceparent`, `tracestate`) across every process boundary, including queues.
- **OBS-04** Every alert that notifies a person is actionable: tied to a user-visible symptom, owned, and states what to check first.
- **OBS-06** No unbounded metric label values (customer IDs, order IDs, emails, full URLs, error messages). Use the route template (`/orders/{id}`).
- **OBS-07, OBS-08** No secrets, tokens or personal data in metrics, trace attributes or health responses. Public health endpoints return a status only, no internals.

## 1. Purpose

Once software is running, the only way to know what it is doing is through the signals it emits. This file defines those signals beyond logs: metrics, traces, health checks and alerts. It prevents the two usual failures: a system that is down for an hour before a customer reports it, and a system with so many dashboards and alerts that nobody reads them. It applies to every deployed project, with the amount scaled by size (section 6).

## 2. Core Principles

**Logging, monitoring and observability are three different things.**

| | What it is | Question it answers | Example |
| --- | --- | --- | --- |
| **Logging** | Recording discrete events with context, as they happen | "What exactly happened in this request?" | `Payment capture failed` with `orderId`, `gatewayStatus`, `correlationId` |
| **Monitoring** | Watching known signals against expectations and alerting when they are off | "Is the system healthy right now? Is something I predicted going wrong?" | Alert: checkout error rate above 2% for 5 minutes |
| **Observability** | A property of the system: how well its internal state can be understood from its outputs (logs, metrics, traces), including for problems nobody predicted | "Why is it behaving this way?" for a question you did not plan for | Finding that slow checkouts all involve one shipping carrier, by slicing traces |

Logging is one input. Monitoring tells you *that* something is wrong and only covers failures you thought of in advance. Observability is what lets you find out *why*, including for the failures you did not think of. A system can have many logs and still be unobservable (unstructured, uncorrelated), and can be monitored and still be unobservable (the alert fires, and nobody can tell why).

The other principles:

- **Three signals, one thread.** Logs give detail, metrics give trends cheaply, traces give the path of one request across components. They are useful together only when they share identifiers (trace ID, service name, environment).
- **Measure what users experience.** Request rate, errors and latency of the things users do say more about health than CPU graphs.
- **An alert is a request for a human to act.** If nobody needs to act, it is not an alert.
- **Telemetry is production code.** It costs money and can leak data, so it is bounded and reviewed.

## 3. Mandatory Rules

**MUST**

- **OBS-01** Every deployed service that runs as a long-lived process MUST expose a health check that the platform or an uptime monitor can call. Where the platform acts on the two signals differently (an orchestrator, or a load balancer in front of more than one instance), it MUST expose a liveness check and a readiness check as separate signals; a small single-instance application MAY answer both from one endpoint as long as OBS-05 holds. Liveness means "the process is not stuck; restarting it would not help" and readiness means "this instance can serve traffic now". Platforms act differently on each (restart versus stop routing), so merging them causes the wrong action.
- **OBS-02** Readiness MUST report not ready while the instance cannot serve: during start-up before dependencies are connected and migrations are confirmed, when a dependency every request needs (the primary database) is unreachable, and from the moment shutdown starts. Otherwise the load balancer sends users to an instance that will fail them ([deployment](./deployment.md), DEPLOY-04).
- **OBS-03** In a system that uses distributed tracing, when a request crosses process boundaries (service to service, service to queue to worker), trace context MUST be propagated using the W3C Trace Context headers (`traceparent`, `tracestate`): accept it on the way in, pass it on every outbound call and message. Whether to adopt tracing at all is a size decision (section 6); a system without it still propagates the correlation ID (LOG-03 in [logging](../07-quality-and-maintainability/logging.md)). Without propagation each service sees an unrelated fragment and no end-to-end view exists.
- **OBS-04** Every alert that notifies a person MUST be actionable: it is tied to a user-visible symptom or an imminent one, it has an owner, and it links or states what to check first. Alerts that need no action train people to ignore alerts, and then the real one is missed.

**MUST NOT**

- **OBS-05** The liveness check MUST NOT depend on external dependencies (database, cache, other services), because when the database is down every instance fails liveness, the platform restarts them all in a loop, and a recoverable outage becomes a longer one.
- **OBS-06** Metric labels (tags, dimensions) MUST NOT contain unbounded values such as customer IDs, order IDs, emails, full URLs with IDs, or error messages. Each distinct value creates a new time series; unbounded labels exhaust the metrics backend's memory and budget. Use the route template (`/orders/{id}`) and put identifiers in logs and trace attributes.
- **OBS-07** Metrics, trace attributes and health responses MUST NOT contain secrets, credentials, tokens or personal data beyond what the logging rules permit, because telemetry is widely readable and often leaves the company to a vendor. The redaction rules in [logging](../07-quality-and-maintainability/logging.md) apply to all telemetry.
- **OBS-08** Publicly reachable health endpoints MUST NOT reveal internals (dependency hostnames, versions, stack traces, configuration), because that is a free map of the system for anyone probing it. Return a status; keep the detail for an authenticated or internal-only endpoint.

**SHOULD**

- Services SHOULD emit the request-level signals for every inbound endpoint and outbound dependency: rate, errors, duration (as a histogram, so percentiles can be computed).
- Instrumentation SHOULD use OpenTelemetry APIs and its auto-instrumentation for HTTP, database and messaging clients, so the code is not tied to one vendor.
- Logs SHOULD carry the trace ID and span ID so a trace links to its log lines ([logging](../07-quality-and-maintainability/logging.md) owns the correlation ID rules).
- Business-level metrics SHOULD exist for the few events that define the product working: orders placed, payments failed, invoices generated.
- Latency SHOULD be tracked and alerted on as percentiles (p95, p99), not averages.
- Alerts SHOULD fire on symptoms (error rate, latency, queue age) with a duration window, and causes (CPU, memory) SHOULD be dashboards, not pages.
- Traces SHOULD be sampled in production at a rate the budget allows, keeping errors and slow requests preferentially.
- Health check handlers SHOULD be cheap and have a short timeout.

**SHOULD NOT**

- A span or metric SHOULD NOT be added for every function. Instrument boundaries: inbound requests, outbound calls, queue operations, and the few business operations that matter.
- Health check requests SHOULD NOT be logged at info level or traced; they drown real traffic.
- A project SHOULD NOT run its own metrics and tracing stack when the hosting platform or an existing shared one covers the need.

**MAY**

- A single-service application, or a small system of two or three processes, MAY skip distributed tracing (OBS-03 then does not apply) and rely on structured logs with a correlation ID.

## 4. Responsibilities

| Belongs here | Does not belong here (and where it goes instead) |
| --- | --- |
| Metrics: what to measure, naming, labels | Log structure, levels, correlation and request IDs, redaction, audit logs → [logging](../07-quality-and-maintainability/logging.md) |
| Trace propagation and span boundaries | Where errors are caught and translated → [error-handling](../07-quality-and-maintainability/error-handling.md) |
| Liveness and readiness semantics | Wiring probes into the container or platform → [containers](./containers.md), [deployment](./deployment.md) |
| Alerts and dashboards | Circuit breaker and retry behaviour (which emit signals) → [resilience-and-retries](../10-performance-and-reliability/resilience-and-retries.md) |

## 5. Implementation Guidelines

**Metrics**

- Types: *counter* (only goes up: requests, errors, orders placed), *gauge* (current value: queue depth, pool connections in use), *histogram* (distribution: request duration).
- For request-driven components use **RED**: Rate, Errors, Duration. For resources (pools, queues, hosts) use **USE**: Utilisation, Saturation, Errors.
- Names say what is measured and in what unit: `http_server_request_duration_seconds`, `orders_placed_total`, `job_queue_oldest_age_seconds`. Follow OpenTelemetry semantic conventions where one exists.
- Labels are low-cardinality: `route`, `method`, `status_class`, `dependency`, `outcome`, `queue`.

A useful minimum set:

| Area | Metrics |
| --- | --- |
| Inbound HTTP | request count, error count, duration histogram, by route and status class |
| Outbound calls | the same, by dependency; retries and circuit state |
| Database | query duration, pool in use / waiting |
| Jobs | enqueued, succeeded, failed, duration, queue depth, age of oldest job |
| Business | orders placed, payment failures, by reason category |
| Runtime | memory, CPU, event-loop lag or thread pool saturation (usually automatic) |

**Tracing**

- A *trace* is one request's journey; a *span* is one step in it (inbound request, database query, outbound call, job execution).
- Let auto-instrumentation create spans for HTTP, database and messaging. Add manual spans only around significant business operations (`PlaceOrder`), and set a few attributes (`order.id`, `payment.provider`).
- Propagate across queues by putting the trace context in message or job metadata and continuing or linking the trace in the consumer.
- Record errors on the span and set its status; do not also invent an error metric per exception type.
- Initialise telemetry once at start-up, before other modules load, and flush it on shutdown.

**Health checks**

| | Liveness | Readiness |
| --- | --- | --- |
| Question | Is the process alive and not deadlocked? | Can this instance serve traffic now? |
| Checks | The process answers; nothing else | Start-up finished; required dependencies reachable; not shutting down |
| On failure the platform | Restarts the instance | Stops routing to it; leaves it running |
| Typical path | `/health/live` (or `/livez`) | `/health/ready` (or `/readyz`) |

Only *required* dependencies affect readiness. If the recommendations service is down, the shop still serves; stay ready and degrade ([resilience-and-retries](../10-performance-and-reliability/resilience-and-retries.md)). A slow-starting application also uses a start-up probe (or a generous initial delay) so liveness does not kill it while it boots. Workers without HTTP expose health through whatever the platform supports (a file touched per loop, a small port, a heartbeat metric).

**Monitoring and alerting**

- Start with one dashboard per service: traffic, error rate, latency percentiles, saturation of its main resource, and deploy markers.
- Page-worthy alerts for a shop: site or API unreachable (external uptime check); error rate above threshold for several minutes; p95 latency above budget for several minutes; payment failure rate abnormal; oldest job age above threshold; failed-job count above zero; disk or database storage nearly full; certificate near expiry.
- Everything else is a dashboard or a ticket, not a page.
- Medium and large projects express targets as service level objectives (for example 99.9% of checkout requests succeed over 30 days) and alert on the rate at which the error budget is being spent.

## 6. Decision Criteria

```text
How much observability does this project need?

Small (one service):
  structured logs with a correlation ID (logging.md)
  + liveness and readiness endpoints
  + an external uptime check with a notification
  + the platform's built-in request and resource metrics
  + an error tracker.
  Stop. No tracing backend, no custom dashboards, no metrics server to operate.

Medium:
  the above + RED metrics per route and dependency, job metrics,
  a few business metrics, one dashboard per service, symptom alerts,
  OpenTelemetry auto-instrumentation (tracing becomes necessary as soon
  as a request crosses a queue or a second service).

Large / several services:
  the above + trace propagation everywhere (OBS-03), sampling policy,
  SLOs and error-budget alerts, on-call ownership per alert.
```

Add a custom metric or span when you can name the question it answers or the alert it feeds. If you cannot, do not add it.

## 7. Recommended Examples

```ts
// Correct: liveness is trivial; readiness reflects start-up, required dependencies and shutdown.
class HealthController {
  constructor(private readonly lifecycle: AppLifecycle, private readonly database: DatabaseHealth) {}

  live(): HealthResponse {
    return { status: 'ok' };                         // answering at all proves the process is alive
  }

  async ready(): Promise<HealthResponse> {
    if (!this.lifecycle.isStarted() || this.lifecycle.isShuttingDown()) {
      return { status: 'unavailable', httpStatus: 503 };
    }
    const databaseOk = await this.database.ping({ timeoutMs: 1_000 });
    return databaseOk ? { status: 'ok' } : { status: 'unavailable', httpStatus: 503 };
  }
}
```

```ts
// Correct: bounded labels; identifiers go on the span and in the log, not on the metric.
async function placeOrder(command: PlaceOrderCommand): Promise<Order> {
  return tracer.startActiveSpan('PlaceOrder', async (span) => {
    try {
      const order = await placeOrderUseCase.execute(command);
      span.setAttribute('order.id', order.id);
      ordersPlacedTotal.add(1, { channel: command.channel });          // 'web' | 'mobile' | 'api'
      return order;
    } catch (error) {
      span.recordException(error as Error);
      span.setStatus({ code: SpanStatusCode.ERROR });
      orderFailuresTotal.add(1, { reason: classifyFailure(error) });   // small fixed set of reasons
      throw error;
    } finally {
      span.end();
    }
  });
}
```

```text
# Correct: an actionable alert.
Name:      Checkout error rate high
Condition: 5xx share of POST /checkout above 2% for 5 minutes
Owner:     shop backend on-call
First look: dashboard "Checkout" → errors by dependency; payment gateway status page;
            last deployment marker. Roll back if it started with a deploy.
```

## 8. Anti-Patterns

```ts
// Incorrect: liveness that checks the database, and a public endpoint that leaks internals.
async function health(): Promise<object> {
  await database.query('SELECT 1');                  // database down → all instances restart forever
  return {
    status: 'ok',
    version: '4.12.1',
    database: 'postgres://shop@prod-db-1.internal:5432/shop',
    env: process.env,
  };
}
```

Violates OBS-01, OBS-05, OBS-07 and OBS-08.

```ts
// Incorrect: unbounded label values.
requestDuration.record(elapsedMs, {
  path: request.url,            // /orders/8f1c…, a new series per order
  customerEmail: customer.email,
  error: error.message,
});
```

Violates OBS-06 and OBS-07.

Other anti-patterns:

- **Alert on everything**: CPU above 70%, any single 500, every job retry. The channel is muted within a week (OBS-04).
- **Averages for latency**: the average is 120 ms while one request in twenty takes eight seconds.
- **Logs as the only signal**, with dashboards built by counting log lines, when a counter would be cheaper and more reliable.
- **A span per function call**, producing traces nobody can read and a bill nobody wants.
- **Trace context dropped at the queue**, so the trace ends at "job enqueued" and the failure in the worker looks unrelated (OBS-03).
- **A self-hosted metrics, logs and tracing stack for a small internal tool**, which now needs its own monitoring.
- **Readiness that stays green during shutdown**, so the last requests hit a closing instance (OBS-02).

## 9. Exceptions

- Batch jobs, CLIs and serverless functions have no long-lived process to probe; OBS-01 and OBS-02 are replaced by the platform's invocation metrics plus an alert on failures and on "did not run".
- A static site has no application health check; an external uptime check is enough.
- A dependency that every request needs but which has its own fallback (a cache with database fall-through) does not make the instance unready.
- A lasting deviation is recorded in `.ai/project/profile.md` with the rule ID.

## 10. Verification Checklist

- [ ] The service has a health check; separate liveness and readiness checks where the platform acts on them differently (OBS-01), wired to the platform's probes.
- [ ] Liveness touches no external dependency; readiness reflects start-up, required dependencies and shutdown.
- [ ] New metrics have bounded labels and a unit in the name.
- [ ] New outbound calls and queue messages carry trace context where the system has more than one instrumented process.
- [ ] No secret or personal data in metric labels, span attributes or health responses.
- [ ] New alerts have an owner, a duration window and a first step.
- [ ] Failures introduced by the change (new dependency, new job) are visible in at least one signal.
- [ ] Nothing was instrumented that answers no question; no telemetry stack was added that the project's size does not justify.
