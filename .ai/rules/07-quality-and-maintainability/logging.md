# Logging

> Scope: what to log, at which level, with which fields, where errors are logged, correlation and request IDs, audit logs and redaction; error classification and translation belong to error-handling.md, and metrics, tracing and monitoring belong to observability.md.
> Rule ID prefix: `LOG`
> Related: [error-handling](./error-handling.md), [observability](../11-devops-and-delivery/observability.md), [data-protection](../08-security/data-protection.md), [secrets-management](../08-security/secrets-management.md), [middleware](../03-components-and-responsibilities/middleware.md), [background-processing](../10-performance-and-reliability/background-processing.md), [external-integrations](../06-api-and-integration/external-integrations.md)

## At a glance

- **LOG-01, LOG-09, LOG-16** In deployed environments, log structured records (JSON): constant message, data in named fields, UTC ISO 8601 timestamps with milliseconds. Never concatenate user-controlled text into the message.
- **LOG-02, LOG-03** Every entry carries the correlation ID from the execution context. The entry point accepts a valid incoming ID or generates one, returns it, and forwards it on outgoing calls, messages and jobs.
- **LOG-04, LOG-10** Log an error exactly once, at the boundary that handles it, with code, message, stack and full cause chain. Never log and rethrow, or return it for another log.
- **LOG-05, LOG-12, LOG-13** Never log secrets, tokens, keys, full card data or sensitive personal data. Redact the never-log list centrally in the logger. No whole bodies, headers, entities or provider payloads by default.
- **LOG-06** Log a failed external call with provider, operation, host (no query string), status or error class, duration, attempt, whether it retries, and the provider's request ID.
- **LOG-07** Log a failed job or handler with type, ID, attempt and maximum, business IDs (not the payload), originating correlation ID, the error, and retry or dead-lettered.
- **LOG-08** Where audit is required, write audit records through a dedicated channel unaffected by log level, sampling or diagnostic retention.
- **LOG-11** Logging is not handling: a `catch` that logs and continues as if it succeeded is a swallowed error.
- **LOG-14, LOG-15** Use the project logger, never direct stdout (`console.log`, `print`, `echo`). Never log expected client errors (validation, 404, 401, business refusal) at ERROR.

## 1. Purpose

Logs exist so that someone who was not there can work out what the system did and why it failed. This file makes logs searchable (structured), connected (correlation IDs), trustworthy (one entry per error, meaningful levels) and safe (no secrets or personal data). It applies to every project that runs outside a developer's machine.

## 2. Core Principles

- **A log entry is data, not prose.** Machines search and aggregate logs before people read them. Fixed message plus named fields beats a sentence with values glued in.
- **One event, one entry.** The same error logged at four layers looks like four errors and buries the real one.
- **Every entry can be tied to the request that caused it.** Without a shared ID, the logs of a busy system are an unordered pile.
- **Levels are a contract with whoever is on call.** If ERROR does not mean "someone must look", people stop looking.
- **Logs are a data store with the weakest access control in the system.** Whatever is written there will be read by more people, kept longer and copied to more systems than the database. Do not put secrets or personal data in it.
- **Logging describes; it does not handle.** Writing a line about a failure changes nothing about the failure.

## 3. Mandatory Rules

**MUST**

- **LOG-01** In every deployed environment, logs MUST be structured: one machine-parseable record (normally JSON) per event, with a constant message and variable data in named fields, because free-text lines cannot be filtered by order ID or counted by error code.
- **LOG-02** Every entry written while handling a request, message or job MUST carry the correlation ID automatically, taken from the execution context and not passed by hand to each call, because hand-passing is forgotten and the entries that lack the ID are the ones needed during an incident.
- **LOG-03** The entry point MUST accept an incoming correlation ID when it has a valid format, generate one otherwise, return it in the response, and send it on every outgoing HTTP call, published message and enqueued job, because a trail that stops at the first process boundary cannot explain a cross-service failure.
- **LOG-04** An error MUST be logged exactly once, by the boundary that handles it: the central error handler of the entry point (see [error-handling](./error-handling.md), ERR-02), or the place that deliberately recovers from it. The entry includes the error code, message, stack trace and the full cause chain, because one complete entry per failure is what lets on-call count failures and find the cause without piecing fragments together. Per-attempt WARN lines from a retry wrapper (section 5) are attempt records, not the error log entry this rule counts.
- **LOG-05** The logger MUST redact the fields in the never-log list (section 4) centrally, by field name and pattern, because relying on every call site to remember fails the first time someone logs a whole object.
- **LOG-06** A failed call to an external system MUST be logged with: provider name, operation, target host (no query string), status or error class, duration, attempt number, whether it will be retried, and the provider's request ID when it returns one. These are the facts needed to open a ticket with the provider and to tell an outage from a bug.
- **LOG-07** A failed background job or message handler MUST be logged with: job or message type, job/message ID, attempt number and maximum, the business identifiers it carries (order ID, not the payload), the correlation ID of the request that created it, the error, and whether it will retry or has been dead-lettered. A job has no user watching it; the log is the only witness.
- **LOG-08** Where audit logging is required (section 5), audit records MUST be written through a dedicated audit channel that is not affected by log level, sampling or the retention of diagnostic logs. Diagnostic logs get sampled, rotated and deleted; audit evidence must not. What an entry contains and how it is protected from change are DPROT-08, DPROT-09 and DPROT-14 in [data-protection](../08-security/data-protection.md).
- **LOG-09** Timestamps MUST be UTC in ISO 8601 with at least millisecond precision, because mixed time zones make ordering events across machines guesswork.

**MUST NOT**

- **LOG-10** Code MUST NOT log an error and then rethrow it (or return it for the caller to log again), because each layer repeats the same error and the on-call engineer cannot tell one failure from five.
- **LOG-11** Logging MUST NOT stand in for error handling: a `catch` that logs and then continues as though the operation succeeded is a swallowed error (ERR-09 in [error-handling](./error-handling.md)). Either the failure is acceptable and the code says why, or it must propagate.
- **LOG-12** Logs MUST NOT contain anything on the never-log list in section 4: passwords, tokens, keys, secrets, full payment card data, or sensitive personal data. Logs are widely readable and long-lived, so one line is a reportable data breach.
- **LOG-13** Code MUST NOT log whole request bodies, response bodies, headers, entities or provider payloads by default, because that is how never-log data arrives in logs without anyone deciding it should. Log named, chosen fields.
- **LOG-14** Application code MUST NOT write to standard output directly (`console.log`, `print`, `echo`) in place of the project logger, because such lines have no level, no correlation ID and no redaction.
- **LOG-15** An expected client error (validation failure, 404, 401, business rule refusal) MUST NOT be logged at ERROR, because it pages people for a user's typo and hides real faults. Use INFO or WARN as in section 4.
- **LOG-16** User-controlled text MUST NOT be concatenated into the message string, because line breaks and forged fields in it can fake log entries (log injection). Put it in a field; the structured encoder escapes it.

**SHOULD**

- Each request SHOULD produce one access-log entry at completion with method, route template (not the raw URL), status, duration and authenticated user ID. Let the framework or middleware write it; do not add "entering/leaving" logs in controllers.
- State changes that matter to the business SHOULD be logged at INFO once, where they happen: `order.placed`, `payment.captured`, `shipment.dispatched`.
- Field names SHOULD be consistent across the codebase (`orderId` everywhere, not `order_id`, `oid` and `id`). Keep the list in one place.
- The log level SHOULD be configurable per environment without a rebuild.
- When distributed tracing is in use, logs SHOULD carry the trace ID and span ID so logs and traces join. See [observability](../11-devops-and-delivery/observability.md).

**SHOULD NOT**

- Code SHOULD NOT log inside tight loops or per row of a large batch; log the batch summary (count, failures, duration).
- Code SHOULD NOT build expensive log arguments for a level that is disabled.
- DEBUG SHOULD NOT be enabled in production except temporarily and scoped, because of volume and the larger chance of leaking data.

**MAY**

- Local development MAY use a human-readable log format.
- High-volume INFO and DEBUG logs MAY be sampled. ERROR, WARN and audit records are never sampled.

## 4. Responsibilities

### Log levels

| Level | Meaning | Examples | Who acts |
| --- | --- | --- | --- |
| **FATAL** | The process cannot continue and will exit | Cannot load configuration, cannot bind port, unrecoverable corruption | Paged now |
| **ERROR** | An operation failed and the system could not recover; a person needs to look | Unexpected exception (500), job failed after final retry, message dead-lettered, data inconsistency detected | Alert / ticket |
| **WARN** | Something abnormal that the system coped with, or that will become an error if it continues | Retry succeeded after failure, provider slow, fallback used, deprecated endpoint called, repeated failed logins | Reviewed in bulk; alert on rate |
| **INFO** | A normal, significant business or lifecycle event | Service started, order placed, payment captured, job completed, expected client errors if logged at all | Nobody; used for timelines |
| **DEBUG** | Detail for diagnosing a problem | Decision branches, chosen strategy, external call summaries | Off in production by default |
| **TRACE** | Very fine-grained detail | Loop iterations, payload sizes | Off outside local debugging |

How errors map: an unexpected error or an infrastructure failure that reaches the central handler is ERROR. A domain or application error (a 4xx) is INFO or WARN at most. An infrastructure failure that a retry will cover is WARN on each failed attempt and ERROR only when retries are exhausted.

### Request ID and correlation ID

| ID | Scope | Created | Purpose |
| --- | --- | --- | --- |
| **Request ID** | One hop: a single request handled by a single service | By each service for each incoming request | Tell apart two calls inside the same flow, for example a retry |
| **Correlation ID** | The whole flow: the first request plus every downstream call, message and job it causes | Once, at the edge; then propagated unchanged | Find everything that happened because of one user action |

In a single-service application the two can be the same value; one ID is enough. When distributed tracing with W3C Trace Context is in place, the trace ID is the correlation ID and the span ID plays the role of the request ID. Do not invent a second scheme.

### The never-log list

| Never log | Log this instead |
| --- | --- |
| Passwords, password hashes, password-reset and email-verification tokens, one-time codes | Nothing |
| Access tokens, refresh tokens, session IDs, API keys, signing secrets, `Authorization` and `Cookie` headers, webhook signatures | Key ID or last 4 characters, only if needed |
| Private keys, connection strings, any value from the secrets store | Name of the secret |
| Card number, CVV, expiry, bank account numbers | Provider payment reference, card brand, last 4 |
| Government identifiers, health data, biometric data, precise location | Nothing |
| Full name, email, phone, postal address, date of birth | Internal `customerId` |
| Free-text fields written by users (notes, messages, support tickets) | Length, or nothing |
| Raw request/response bodies, uploaded file contents, provider payloads | Selected safe fields, sizes |
| Full URLs with query strings from external calls | Host and path template |

If the project has a legal need to log something on this list, it is a recorded exception (section 9), not a judgement call at a call site.

### What belongs where

| Belongs in logs | Does not belong in logs (and where it goes) |
| --- | --- |
| Discrete events and failures with context | Counters, rates, latency distributions → metrics ([observability](../11-devops-and-delivery/observability.md)) |
| Correlation of one flow | Timing breakdown across services → traces ([observability](../11-devops-and-delivery/observability.md)) |
| Who did what (audit channel) | Business reporting data → the database |
| | Deciding what to tell the client about a failure → [error-handling](./error-handling.md) |

## 5. Implementation Guidelines

**Standard fields.** Every entry: `timestamp`, `level`, `message`, `service`, `environment`, `version`, `correlationId`. Request-scoped entries add `requestId`, `userId` when authenticated, and route. Error entries add `error.code`, `error.message`, `error.stack`, `error.cause`.

**Context propagation.** Middleware at the entry point reads or creates the correlation ID and stores it in the runtime's request-scoped context (the mechanism is framework-specific; see the technology files). The logger reads it from there. Outgoing HTTP clients and the message publisher add it as a header; job enqueueing stores it in the job metadata, and the worker restores it before running the handler. Validate an incoming ID (length and character set) before trusting it, since it is caller-controlled text.

**Where each failure is logged.**

| Failure | Logged by | Level |
| --- | --- | --- |
| Error reaching the HTTP central handler | The handler, once | By category, as above |
| External call failed, will be retried | The adapter or retry wrapper, per attempt | WARN |
| External call failed, retries exhausted | Nobody at the adapter: it throws, and the boundary logs once (LOG-04). The thrown error carries the fields from LOG-06 | ERROR at the boundary |
| Job attempt failed, will retry | The job runner | WARN |
| Job failed finally / dead-lettered | The job runner | ERROR |
| Best-effort step failed and was skipped on purpose | The code that catches it | WARN |

**Audit logging.** This file owns only the mechanics: audit records go through their own channel (LOG-08), are never sampled or filtered by level, carry the correlation ID like any other record, and are stored separately from diagnostic logs (a database table or a dedicated sink) with their own retention. Which events need an entry, what an entry contains and how it is kept append-only are owned by [data-protection](../08-security/data-protection.md) (*Audit events*, DPROT-08, DPROT-09, DPROT-14); the duty to record them is SECP-07 in [security-principles](../08-security/security-principles.md). A small internal tool where none of those events occur, and no law or contract asks for one, does not need an audit log; do not build one speculatively.

**Small projects.** Use the framework's logger with a JSON formatter, one middleware for the correlation ID, the framework's access log, and the central error handler. That is the whole logging setup. Do not write a logging facade over the framework's logger.

## 6. Decision Criteria

```text
Should this line be logged?
├─ Is it an error that I am rethrowing or returning?          → No. The boundary logs it (LOG-10).
├─ Is it "entering function X" / "got here"?                  → No. Delete it, or DEBUG while diagnosing.
├─ Is it a number I want to graph or alert on?                → Metric, not log.
├─ Is it a business event someone will ask about later?       → INFO, once, with IDs.
├─ Is it an audit event (data-protection, Audit events)?      → Audit record.
├─ Did the system cope with something abnormal?               → WARN.
└─ Did an operation fail with nobody left to handle it?       → ERROR, at the boundary.
```

Before choosing ERROR, ask: "if this fires at 03:00, should someone be woken or find a ticket in the morning?" If the answer is no, it is not ERROR.

## 7. Recommended Examples

```ts
// Correct: constant message, named fields, IDs instead of personal data (LOG-01, LOG-12).
logger.info('order.placed', {
  orderId: order.id,
  customerId: order.customerId,
  lineCount: order.lines.length,
  totalMinor: order.total.amountMinor,
  currency: order.total.currency,
});
```

```ts
// Correct: the central handler logs once, with level by category (LOG-04, LOG-15).
export function handleHttpError(error: unknown, ctx: RequestContext): ProblemDetails {
  const problem = toProblem(error, ctx.correlationId);
  const fields = { status: problem.status, code: problem.code, route: ctx.routeTemplate, error };

  if (problem.status >= 500) logger.error('request.failed', fields);
  else if (problem.status === 401 || problem.status === 403) logger.warn('request.denied', fields);
  else logger.info('request.rejected', { status: problem.status, code: problem.code, route: ctx.routeTemplate });

  return problem;
}
```

```ts
// Correct: retry wrapper logs each failed attempt at WARN; the final failure is thrown, not logged here (LOG-06, LOG-10).
logger.warn('external_call.failed', {
  provider: 'payment-gateway',
  operation: 'capturePayment',
  host: 'api.payments.example',
  status: 503,
  durationMs: 2004,
  attempt: 2,
  maxAttempts: 3,
  willRetry: true,
  providerRequestId: response.headers['x-request-id'],
  paymentId,
});
```

```ts
// Correct: job failure with everything needed to find and replay it (LOG-07).
logger.error('job.failed', {
  jobType: 'SendInvoiceEmail',
  jobId: job.id,
  attempt: job.attempt,
  maxAttempts: job.maxAttempts,
  invoiceId: job.data.invoiceId,
  deadLettered: true,
  error,
});
```

```ts
// Correct: audit record through its own channel (LOG-08).
await auditLog.record({
  actor: { type: 'user', id: admin.id },
  action: 'order.refund_issued',
  target: { type: 'Order', id: order.id },
  outcome: 'success',
  metadata: { refundId: refund.id, amountMinor: refund.amount.amountMinor, currency: refund.amount.currency },
  sourceIp: ctx.clientIp,
  correlationId: ctx.correlationId,
  occurredAt: clock.now(),
});
```

```ts
// Correct: redaction configured once, at the logger (LOG-05).
const logger = createLogger({
  redact: {
    fieldNames: ['password', 'token', 'accessToken', 'refreshToken', 'authorization', 'cookie',
                 'secret', 'apiKey', 'cardNumber', 'cvv', 'email', 'phone', 'address'],
    patterns: [CARD_NUMBER_PATTERN, BEARER_TOKEN_PATTERN],
    replacement: '[REDACTED]',
  },
});
```

`createLogger` stands for whatever the project's logging library offers; the point is that redaction lives in one place.

## 8. Anti-Patterns

```ts
// Incorrect: log and rethrow at every layer (LOG-10). One failure, three ERROR entries.
async function capturePayment(orderId: string) {
  try {
    await paymentGateway.capture(orderId);
  } catch (error) {
    logger.error('Failed to capture payment', error);
    throw error;
  }
}
```

Remove the `try/catch`. If context is missing, wrap the error with the context and rethrow without logging.

```ts
// Incorrect: logging instead of handling (LOG-11). The order is confirmed although the stock was never reserved.
try {
  await inventory.reserve(order.lines);
} catch (error) {
  logger.error('Stock reservation failed', error);
}
await orders.save(order.confirm());
```

```ts
// Incorrect: unstructured, personal data, secret, whole body (LOG-01, LOG-12, LOG-13, LOG-16).
console.log(`Login failed for ${email} with password ${password}`);
logger.info(`Creating customer: ${JSON.stringify(req.body)}`);
logger.debug('Calling provider', { headers: request.headers });
```

Other anti-patterns:

- **ERROR for everything.** Validation failures and 404s logged as errors; alerting becomes noise and real errors are missed.
- **Breadcrumb logging.** `"start"`, `"step 2"`, `"done"`. Use a debugger or tracing spans.
- **Message as data.** `"Order 123 placed by 456 for 78.90"`: nothing can filter on it.
- **Audit by grep.** Treating diagnostic logs as the audit trail; they are sampled, rotated and editable.
- **A different ID per service.** Each service generates its own ID and none forwards it.
- **Logging success of a failed thing.** A line written before the commit says "order placed"; the commit then fails. Log the event after it is true.

## 9. Exceptions

- **Legally required content.** If a regulation requires logging something on the never-log list (for example an identifier in an audit record), store it in the audit channel with restricted access, not in diagnostic logs. Record the requirement, the field and the retention in `.ai/project/profile.md`.
- **Temporary diagnostic logging.** Extra DEBUG lines during an incident are acceptable when scoped, still redacted, and removed afterwards.
- **Scripts and CLIs for humans.** A command-line tool may print human-readable output to the terminal; that is its user interface, not its log.
- **Boundary inside a boundary.** A code path that deliberately recovers (a fallback, a best-effort step) logs at WARN where it recovers. This is the one case where a non-entry-point `catch` logs, and it does not rethrow.

When deviating, name the rule ID and the reason in the change description.

## 10. Verification Checklist

- [ ] New log calls use the project logger, a constant message and named fields; no string concatenation of values.
- [ ] No `catch` block in the change both logs and rethrows; no `catch` logs and continues without a stated reason.
- [ ] Every new error path is logged exactly once: follow one failure from where it is thrown to the boundary and count the entries.
- [ ] Levels match the table: no ERROR for expected client errors, ERROR for exhausted retries and dead-lettered jobs.
- [ ] A request made locally shows the same correlation ID in its log entries, its response header, and any outgoing call or enqueued job.
- [ ] Searched the diff for logged request bodies, headers, entities and for every name on the never-log list; none are logged.
- [ ] Redaction is configured at the logger, and a test or manual check shows a `password` or `authorization` field is written as redacted.
- [ ] External call failures and job failures include the fields in LOG-06 and LOG-07.
- [ ] Audit events (listed in data-protection) write their record through the audit channel, not the diagnostic log.
- [ ] No leftover debugging output (`console.log`, `print`, `dump`) remains.
