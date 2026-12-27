# Resilience and Retries

> Scope: timeouts, retries, circuit breakers, bulkheads, fallbacks and graceful degradation for calls that leave the process; idempotency keys and job retries are covered in their own files.
> Rule ID prefix: `RESIL`
> Related: [idempotency](../06-api-and-integration/idempotency.md), [external-integrations](../06-api-and-integration/external-integrations.md), [background-processing](./background-processing.md), [resource-management](./resource-management.md), [error-handling](../07-quality-and-maintainability/error-handling.md), [logging](../07-quality-and-maintainability/logging.md), [observability](../11-devops-and-delivery/observability.md)

## At a glance

- **RESIL-01** Give every outbound call (HTTP, database, cache, queue, SMTP, network SDK) an explicit timeout; set both connect and total (or read) timeout where the client offers them.
- **RESIL-02, RESIL-04** Retry automatically only idempotent operations (reads, naturally idempotent writes, writes with an honoured idempotency key). Never retry non-transient failures (400, 401, 403, 404, 409, 422); only connection errors, timeouts, 429, 502, 503, 504.
- **RESIL-03, RESIL-05** Bound retries by a maximum attempt count, with exponential backoff and random jitter between attempts. All attempts and waits together fit inside the caller's own deadline.
- **RESIL-06** Log or count every activated fallback, exhausted retry and open circuit.
- **RESIL-07** Retry an operation at one layer only (HTTP client, SDK, service or job queue), and turn retries off in the others.
- **RESIL-08, RESIL-09** A fallback never reports success for work that did not happen, and never defaults a value affecting money, stock, authorisation or legal records. Never swallow a dependency failure: retry, use a designed fallback, or propagate.

## 1. Purpose

Every call that leaves the process (database, cache, payment gateway, shipping API, another service) will at some point be slow, fail, or never answer. This file defines how code behaves when that happens, so that one slow dependency does not take the whole shop down and a retry does not charge a customer twice. Timeouts apply to every project. The heavier tools (circuit breakers, bulkheads) apply only where the criteria in section 6 say so.

## 2. Core Principles

- **Slow is worse than down.** A dependency that refuses connections fails fast. One that hangs holds a thread, a connection and a user until something times out. Timeouts turn slow into a fast, handleable failure.
- **A retry is a second request.** It is safe only if doing the operation twice has the same effect as doing it once.
- **Retries multiply load on a system that is already struggling.** Unbounded or synchronised retries turn a brief blip into an outage. Backoff, jitter and budgets exist to prevent that.
- **Decide what the user sees when a dependency is down.** Some features can degrade (no recommendations); some must fail clearly (payment). Decide per dependency, on purpose.
- **Failure handling must be visible.** A fallback that hides a broken dependency for a month is a bug with a delay.

## 3. Mandatory Rules

Words carry their RFC 2119 meaning. Every MUST and MUST NOT has an ID and a reason.

**MUST**

- **RESIL-01** Every outbound call (HTTP, database, cache, queue, SMTP, any SDK that uses the network) MUST have an explicit timeout, because the default of many clients is to wait forever, and one hung dependency then consumes every worker. Set a connect timeout and a total (or read) timeout where the client offers both.
- **RESIL-02** An operation MUST be retried automatically only if it is idempotent: a read, a write that is idempotent by nature (set status to `shipped`), or a write sent with an idempotency key the other side honours. A timeout does not tell you whether the first attempt happened, so retrying a non-idempotent `capture payment` can charge twice. See [idempotency](../06-api-and-integration/idempotency.md).
- **RESIL-03** Retries MUST be bounded by a maximum number of attempts and MUST wait between attempts using exponential backoff with random jitter, because immediate or fixed-interval retries from many clients arrive in synchronised waves and keep the dependency down.
- **RESIL-05** The total time of all attempts and waits MUST fit inside the caller's own deadline, because a retry that completes after the user's request has timed out does work nobody receives.
- **RESIL-06** Every activated fallback, exhausted retry and open circuit MUST be logged or counted as a metric, because silent degradation hides outages. What to log is in [logging](../07-quality-and-maintainability/logging.md).

**MUST NOT**

- **RESIL-04** Non-transient failures MUST NOT be retried; only transient failures may be: connection errors, timeouts, HTTP 429, 502, 503 and 504, and errors the provider documents as retryable. A 400, 401, 403, 404, 409 or 422 will fail the same way every time; retrying it wastes time and can trigger rate limits or lockouts.
- **RESIL-07** An operation MUST NOT be retried at more than one layer (HTTP client, SDK, service, job queue), because three layers of three attempts make 27 calls. Retry at one layer only, and turn retries off in the others.
- **RESIL-08** A fallback MUST NOT report success for an operation that did not happen, and MUST NOT substitute a default for a value that affects money, stock, authorisation or legal records. A payment that could not be confirmed is "pending" or "failed", never "paid", because a faked success is acted on downstream (goods shipped, access granted) and cannot be taken back.
- **RESIL-09** Code MUST NOT catch a dependency failure and continue as if nothing happened without one of: a retry, a designed fallback, or a propagated error, because the caller then reports success for work that did not happen. Swallowing rules are in [error-handling](../07-quality-and-maintainability/error-handling.md).

**SHOULD**

- A client SHOULD honour a `Retry-After` header when the server sends one.
- Timeouts SHOULD be set from the dependency's observed latency (a little above its p99), not from a round number, and SHOULD be configuration, not constants spread through code.
- An inbound request's remaining deadline SHOULD be passed down, so inner calls do not outlive the outer one.
- A dependency called at high volume SHOULD be wrapped in a circuit breaker when its failure would otherwise tie up the application (section 6).
- Calls to different dependencies SHOULD use separate connection pools or concurrency limits (a bulkhead) when one of them being slow could starve the others.
- Resilience logic SHOULD live in one place per dependency, in the adapter or client wrapper for it ([external-integrations](../06-api-and-integration/external-integrations.md)), not in each caller.

**SHOULD NOT**

- A user-facing request SHOULD NOT retry more than two or three times in total. Longer recovery belongs in a background job.
- A small project SHOULD NOT hand-write a circuit breaker. Use the HTTP client's or a well-known library's, or go without one.

**MAY**

- A call MAY skip retries entirely and fail fast when the caller can show the error and let the user try again.

## 4. Responsibilities

| Belongs here | Does not belong here (and where it goes instead) |
| --- | --- |
| Timeouts on every outbound call | Designing idempotency keys → [idempotency](../06-api-and-integration/idempotency.md) |
| Retry policy for synchronous calls | Job retries and dead letters → [background-processing](./background-processing.md) |
| Circuit breakers, bulkheads, fallbacks | Wrapping a third-party API in an adapter → [external-integrations](../06-api-and-integration/external-integrations.md) |
| What the user gets when a dependency is down | Error types and HTTP translation → [error-handling](../07-quality-and-maintainability/error-handling.md) |

## 5. Implementation Guidelines

**Timeouts.** Starting values when nothing is measured yet: connect 1–3 s; database query 5 s for interactive paths; internal service 2–5 s; third-party API 5–10 s. Replace them with measured values. Check how the client library names and applies its timeout: some limit only the idle time between bytes, not the whole call.

**Retry policy.** A good default for an idempotent call inside a request: 3 attempts in total, base delay 200 ms, doubling, full jitter, capped at 2 s.

```text
delay(attempt) = random(0, min(cap, base × 2^(attempt − 1)))
```

**Retry budget.** At volume, also cap retries as a share of traffic (for example, retries may add at most 10% to the calls made in the last minute). When the budget is spent, fail without retrying. This stops a full outage from tripling load. Small projects can skip the budget; bounded attempts are enough.

**Circuit breaker.** Three states:

- *Closed*: calls pass. Failures are counted.
- *Open*: after the failure threshold (for example 50% of at least 20 calls in 30 s), calls fail immediately without touching the dependency, for a cool-down (for example 30 s).
- *Half-open*: after the cool-down a few trial calls pass. Success closes the circuit; failure opens it again.

One breaker per dependency (or per endpoint group), shared by all callers in the process. Count only failures that indicate the dependency is unhealthy (timeouts, 5xx), not 4xx.

**Bulkhead.** Give each dependency its own limit: a separate HTTP connection pool, a semaphore, or a separate worker pool. If the shipping-rate API hangs, checkout calls to the payment gateway still have connections.

**Fallbacks and graceful degradation.** Decide per feature:

| Dependency down | Acceptable behaviour |
| --- | --- |
| Product recommendations | Hide the section |
| Shipping-rate API | Show cached or flat rates, flagged as estimates, if the business agreed; otherwise ask the user to retry |
| Search service | Fall back to a simple database search, or show "search is unavailable" |
| Payment gateway | Fail clearly; keep the cart; never mark as paid |
| Email provider | Queue the email as a job and retry later |
| Primary database | Fail the request; readiness goes unready ([observability](../11-devops-and-delivery/observability.md)) |

## 6. Decision Criteria

```text
Does the code call something over the network?
├─ no  → nothing in this file applies. Stop.
└─ yes → set a timeout (always).
         Is the operation idempotent (or sent with an idempotency key)?
         ├─ no  → do not auto-retry. Fail clearly, or make it idempotent first.
         └─ yes → Does a transient failure matter to the user or the data?
                  ├─ no  → fail fast, let the user retry. Stop.
                  └─ yes → bounded retries with backoff and jitter, at one layer.
         Can the work wait? → hand it to a background job instead of retrying inline.
         Is the dependency called at volume, and does its slowness exhaust
         workers or connections of the whole application?
         ├─ no  → stop. Timeouts and bounded retries are enough.
         └─ yes → add a circuit breaker and a bulkhead for that dependency.
```

By size: **small** projects need RESIL-01 to RESIL-09 and nothing more. **Medium** projects add breakers and bulkheads for the one or two dependencies on the critical path. **Large** projects add retry budgets, deadline propagation and tested degradation paths.

## 7. Recommended Examples

```ts
// Correct: timeout on every attempt, retries only for transient failures,
// exponential backoff with full jitter, bounded attempts, overall deadline.
async function withRetry<T>(operation: (signal: AbortSignal) => Promise<T>, policy: RetryPolicy): Promise<T> {
  const deadline = Date.now() + policy.totalTimeoutMs;

  for (let attempt = 1; ; attempt++) {
    const remainingMs = deadline - Date.now();
    try {
      return await operation(AbortSignal.timeout(Math.min(policy.attemptTimeoutMs, remainingMs)));
    } catch (error) {
      const delayMs = Math.random() * Math.min(policy.maxDelayMs, policy.baseDelayMs * 2 ** (attempt - 1));
      const outOfAttempts = attempt >= policy.maxAttempts;
      const outOfTime = Date.now() + delayMs >= deadline;
      if (!isTransient(error) || outOfAttempts || outOfTime) {
        throw error;
      }
      await sleep(delayMs);
    }
  }
}

// In the shipping adapter: a read, so safe to retry.
class HttpShippingRateProvider implements ShippingRateProvider {
  async getRates(shipment: ShipmentRequest): Promise<ShippingRate[]> {
    return withRetry(
      (signal) => this.http.post('/rates', shipment, { signal }),
      { maxAttempts: 3, baseDelayMs: 200, maxDelayMs: 2_000, attemptTimeoutMs: 3_000, totalTimeoutMs: 8_000 },
    );
  }
}
```

```ts
// Correct: a non-idempotent operation made safe to retry with an idempotency key.
async function capturePayment(order: Order): Promise<PaymentResult> {
  return withRetry(
    (signal) => paymentGateway.capture(
      { orderId: order.id, amount: order.total },
      { idempotencyKey: `capture-${order.id}`, signal },
    ),
    paymentRetryPolicy,
  );
}
```

The key is derived from the order, so every attempt carries the same key and the gateway charges once.

## 8. Anti-Patterns

```ts
// Incorrect: no timeout, retries a non-idempotent call forever, no delay, swallows the failure.
async function capturePayment(order: Order): Promise<PaymentResult> {
  while (true) {
    try {
      return await paymentGateway.capture({ orderId: order.id, amount: order.total });
    } catch {
      // try again
    }
  }
}
```

Violates RESIL-01, RESIL-02, RESIL-03 and RESIL-04. If the gateway processed the first call and the response was lost, the customer is charged on every loop.

```ts
// Incorrect: a fallback that invents success.
async function getPaymentStatus(orderId: string): Promise<PaymentStatus> {
  try {
    return await paymentGateway.getStatus(orderId);
  } catch {
    return 'paid'; // "so checkout keeps working"
  }
}
```

Violates RESIL-08 and RESIL-06. Orders ship unpaid whenever the gateway is slow.

Other anti-patterns:

- **Stacked retries.** The HTTP client retries 3 times, the service wraps it in 3 more, and the queue retries the job 5 times: 45 calls for one failure (RESIL-07).
- **Retrying a 422.** The request is invalid and will stay invalid.
- **One shared pool for everything**, so a hung image-resize service blocks checkout.
- **A circuit breaker around a call made twice a day.** It never gathers enough calls to be meaningful. Use a timeout and a job retry.
- **Timeout set to 60 s "to be safe".** The user gave up at 10 s; the worker is held for another 50.

## 9. Exceptions

- Streaming and long-poll connections have no total timeout by nature; they still need a connect timeout and an idle timeout.
- A long-running batch call (a nightly report query) may have a long timeout, set explicitly and only on that call.
- When the SDK of a provider already retries correctly, keep its policy and do not add another layer; note this where the client is configured.
- A lasting deviation is recorded in `.ai/project/profile.md` with the rule ID.

## 10. Verification Checklist

- [ ] Every new or changed outbound call has an explicit timeout.
- [ ] Every automatically retried operation is idempotent or carries an idempotency key.
- [ ] Retries have a maximum attempt count, exponential backoff and jitter.
- [ ] Only transient failures are retried; 4xx validation and auth failures are not.
- [ ] The operation is retried at one layer only; client or SDK default retries were checked.
- [ ] Worst-case total time (attempts plus waits) is below the caller's timeout.
- [ ] Each fallback is a deliberate, recorded choice, is logged or counted, and never fakes success.
- [ ] No circuit breaker or bulkhead was added where a timeout and bounded retries are enough.
