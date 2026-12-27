# Webhooks

> Scope: receiving webhooks from external providers and sending webhooks to consumers: signatures, replay protection, fast acknowledgement with asynchronous processing, retries and idempotent handling; deduplication techniques are owned by idempotency.md and broker-based messaging by messaging-and-events.md.
> Rule ID prefix: `WHOOK`
> Related: [idempotency](./idempotency.md), [messaging-and-events](./messaging-and-events.md), [external-integrations](./external-integrations.md), [api-versioning](./api-versioning.md), [request-response-contracts](./request-response-contracts.md), [resilience-and-retries](../10-performance-and-reliability/resilience-and-retries.md), [background-processing](../10-performance-and-reliability/background-processing.md), [input-validation](../08-security/input-validation.md), [secrets-management](../08-security/secrets-management.md), [logging](../07-quality-and-maintainability/logging.md)

## At a glance

- **WHOOK-01, WHOOK-07** Receiving: verify the signature on every request before using it, over the raw bytes, in constant time. A secret URL, IP allow-list or query-string token is never the only check.
- **WHOOK-02, WHOOK-04** Reject replays outside the signed-timestamp window (commonly 5 minutes) and deduplicate by event ID. Handling is idempotent and order-independent (version, timestamp or fetch of current state).
- **WHOOK-03, WHOOK-05** Store the verified event durably, then answer 2xx (also for ignored types and duplicates), then process asynchronously. 4xx for bad signature or malformed request, 5xx only when storing failed.
- **WHOOK-06** Signing secrets live in the secrets store, distinct per provider and environment, rotatable without downtime (old and new accepted during rotation).
- **WHOOK-08** Never act on payload IDs or amounts alone: check the payment exists, belongs to that order, and amount and currency match your own records.
- **WHOOK-09, WHOOK-10** Sending: sign each webhook with a per-endpoint secret (HMAC-SHA256 over timestamp plus exact body, or asymmetric), timestamp and signature in headers. Each event has a stable ID across retries, a type and a creation time.
- **WHOOK-11, WHOOK-12** Record the event in the outbox with the state change and deliver from a background worker. Short timeout per attempt, bounded retries with growing delays, disable a failing endpoint and notify its owner.
- **WHOOK-13** Validate consumer URLs against SSRF at registration and at delivery: HTTPS only, no private, loopback or link-local addresses after DNS resolution, no redirects.
- **WHOOK-14, WHOOK-15** No secrets, credentials or sensitive personal data in outgoing payloads. Use only the status code of a consumer's response: never store its body in full or show it unescaped.

## 1. Purpose

A webhook is an HTTP request one system sends to another to say that something happened: the payment provider tells the shop a payment was captured; the shop tells a merchant's system an order was shipped. The receiving endpoint is public and unauthenticated by ordinary means, the sender retries, and deliveries arrive late, twice or out of order. This file sets the rules for both directions so webhooks are authentic, processed once, and do not lose events. It applies to any project that receives or sends them.

## 2. Core Principles

- **A webhook endpoint is an open door.** Anyone who learns the URL can post to it. The only proof of origin is a signature made with a shared secret.
- **A webhook is a message, delivered at least once.** Treat it like a message from a queue: deduplicate, tolerate reordering, acknowledge only when it is safely stored.
- **Acknowledge fast, work later.** The sender waits a few seconds and then retries or gives up. Receiving and processing are separate steps joined by durable storage.
- **The payload is a notification, not the truth.** It may be stale by the time it is handled. For decisions that matter, the current state comes from the sender's API or from version checks.
- **When sending, you are someone else's unreliable dependency.** Sign, retry with patience, never block your own business flow on a consumer's endpoint, and give consumers the means to recover.

## 3. Mandatory Rules

### Receiving

**MUST**

- **WHOOK-01** A webhook receiver MUST verify the sender's signature (or the provider's equivalent authenticity mechanism) on every request before using any of its content, computing it over the raw request bytes exactly as received and comparing in constant time. Without verification, anyone can forge "payment succeeded"; verifying over a re-serialised body fails because parsing changes the bytes; a non-constant-time comparison leaks the signature through timing.
- **WHOOK-02** The receiver MUST reject replays: when the scheme includes a signed timestamp, requests outside a tolerance window (commonly 5 minutes) are refused; and every event MUST be deduplicated by its event ID, because a captured valid request can otherwise be sent again later, and legitimate senders repeat deliveries too. Deduplication follows [idempotency](./idempotency.md) (IDEM-03, IDEM-05).
- **WHOOK-03** The receiver MUST store the verified event durably (a table, a queue, a job) and only then answer 2xx, and MUST do the business processing asynchronously from that stored record. Answering before storing loses events on a crash; processing before answering exceeds the sender's timeout and triggers duplicate deliveries.
- **WHOOK-04** Webhook handling MUST be idempotent and MUST NOT depend on delivery order, because senders retry and do not guarantee order. Use the event's ID for deduplication and a version, timestamp or a fetch of current state to discard stale updates.
- **WHOOK-05** The receiver MUST answer with status codes the sender can act on: 2xx once the event is stored (including for event types it ignores and duplicates it has already seen), 4xx for a failed signature or malformed request, 5xx only when it could not store the event and wants a retry. A wrong code either causes endless redelivery or makes the sender drop an event that was never stored.
- **WHOOK-06** Webhook signing secrets MUST be kept in the secrets store, be distinct per provider and per environment, and be replaceable without downtime (accept the old and the new secret during rotation), because a leaked signing secret lets anyone forge events and a rotation that needs downtime does not get done. See [secrets-management](../08-security/secrets-management.md).

**MUST NOT**

- **WHOOK-07** A receiver MUST NOT rely on a secret URL, a source IP allow-list or a shared token in the query string as its only authenticity check, because URLs leak through logs and IP ranges change and can be shared with other customers of the provider. These are extra layers at most.
- **WHOOK-08** A receiver MUST NOT trust identifiers or amounts in the payload to authorise an action on their own (mark an order paid because the body says so) without checking them against its own records: that the referenced payment exists, belongs to that order, and that amount and currency match. This is because a valid signature proves who sent the event, not that its content applies to this order.

### Sending

**MUST**

- **WHOOK-09** Every outgoing webhook MUST be signed with a per-endpoint secret (HMAC-SHA256 over a timestamp plus the exact body, or an asymmetric signature), with the timestamp and signature in headers, so the consumer can verify origin and freshness.
- **WHOOK-10** Every outgoing event MUST carry a unique, stable event ID that is the same on every retry of that event, plus its type and creation time, because that ID is what lets the consumer deduplicate.
- **WHOOK-11** Delivery MUST be asynchronous and decoupled from the business transaction: the event is recorded atomically with the state change (outbox; see [messaging-and-events](./messaging-and-events.md), MSG-01) and delivered by a background worker. A consumer's slow or failing endpoint must never slow or fail the operation that caused the event, and an event must not be lost because the delivery attempt failed.
- **WHOOK-12** Each delivery attempt MUST have a short timeout, failed deliveries MUST be retried with increasing delays up to a bounded limit, and an endpoint that keeps failing MUST be disabled with its owner notified, because one dead or slow endpoint otherwise ties up delivery workers and is retried forever. Policy mechanics are in [resilience-and-retries](../10-performance-and-reliability/resilience-and-retries.md).
- **WHOOK-13** Consumer-supplied webhook URLs MUST be validated against server-side request forgery at registration and again at delivery time: HTTPS only, no private, loopback or link-local addresses after DNS resolution, redirects not followed. A registered URL is otherwise a tool for making your servers call your internal network. See [input-validation](../08-security/input-validation.md).

**MUST NOT**

- **WHOOK-14** Outgoing payloads MUST NOT contain secrets, credentials or sensitive personal data, because they go to endpoints you do not control and are logged there. Send identifiers and let the consumer fetch detail through the authenticated API.
- **WHOOK-15** Responses from a consumer's endpoint MUST NOT be trusted or processed beyond the status code, and their bodies MUST NOT be stored in full or shown unescaped, because the endpoint is attacker-controllable input.

**SHOULD**

- Receivers SHOULD record every received event (ID, type, received-at, processing status, attempts) so failures can be inspected and replayed.
- Receivers SHOULD ignore unknown event types and unknown fields with a 2xx, and log them at INFO, so the provider adding an event type does not cause redelivery storms.
- For events that drive money or stock, receivers SHOULD fetch the current object from the provider's API before acting, and SHOULD run a periodic reconciliation for events that never arrived.
- Senders SHOULD document the retry schedule, the signature scheme with sample verification code, the event catalogue with schemas, and the ordering and duplicate guarantees (namely: none).
- Senders SHOULD keep a delivery log per endpoint (attempts, status codes, durations), visible to the consumer, and offer manual redelivery and an API to list recent events.
- Outgoing payloads SHOULD carry only what the event needs, because every extra field is data the consumer's logs keep and a field you cannot remove later without breaking them.
- Senders SHOULD version event payloads and follow [api-versioning](./api-versioning.md) for changes.
- Senders SHOULD spread retries over hours to days (for example 1 minute, 5 minutes, 30 minutes, 2 hours, then every 8 hours for 3 days) with jitter.

**SHOULD NOT**

- A receiver SHOULD NOT do slow work (calling other services, sending email, heavy queries) before answering.
- A sender SHOULD NOT guarantee ordering; include a sequence or the object's version so the consumer can order if it needs to.
- A project SHOULD NOT build an outgoing webhook system because integrations "might want it". Build it when a consumer needs to be notified and polling the API is not adequate (section 6).

**MAY**

- A receiver for a low-volume, low-stakes webhook MAY process inline when processing is a single fast, idempotent database write (section 6).
- A sender MAY offer consumers a choice of subscribed event types per endpoint.

## 4. Responsibilities

### Receiving

| Step | Component | Does | Does not |
| --- | --- | --- | --- |
| 1 | Webhook endpoint (controller) | Reads the raw body, verifies signature and timestamp, parses the envelope, stores the event (deduplicated by event ID), answers | Run business logic; call other services |
| 2 | Stored event (inbox table or queue) | Holds the event durably with status | |
| 3 | Worker / job | Loads the event, maps the provider's payload to an application command, calls a use case, marks processed or failed with retry | Verify signatures again; know HTTP |
| 4 | Use case | Applies the business change idempotently, checking against own records | Know which provider or transport delivered the news |

The mapping from provider payloads to application types sits with that provider's adapter code (see [external-integrations](./external-integrations.md)): provider vocabulary does not leak past step 3.

### Sending

| Component | Does |
| --- | --- |
| Use case | Changes state and records the event in the outbox in the same transaction |
| Dispatcher (worker) | Finds subscribed endpoints, creates one delivery per endpoint, signs, sends with timeout, records the attempt, schedules retries |
| Endpoint registry | Stores each consumer's URL, secret, subscribed event types, status (active/disabled) |
| Delivery log | Stores attempts for support and replay |

## 5. Implementation Guidelines

### Receiving, step by step

1. **Capture the raw body** before any parsing. Configure the route so the framework hands over the unmodified bytes.
2. **Verify** following the provider's documented scheme (use their library where it only verifies). Typical scheme: header carries `t=<timestamp>,v1=<hex HMAC-SHA256 of "<timestamp>.<raw body>">`. Reject on mismatch with 400 or 401, logging at WARN without the body.
3. **Check the timestamp** against the tolerance window.
4. **Parse the envelope** minimally: event ID, type, created-at.
5. **Insert into the inbox** with a unique constraint on (`provider`, `event_id`). On conflict, it is a duplicate: answer 200.
6. **Enqueue processing** (or let a poller pick up unprocessed rows) and **answer 200** with an empty body.
7. **Process** in the worker: validate the payload shape, map to a command, call the use case inside a transaction that also marks the inbox row processed. On failure, retry with backoff; after the limit, mark failed and alert (LOG-07 in [logging](../07-quality-and-maintainability/logging.md)).

Out-of-order handling: an "order shipped" notice may arrive before "order paid". Either make transitions tolerant (fetch current state from the provider and set to that), or compare the event's object version or timestamp with the last one applied and skip older ones.

### Sending, step by step

1. **Record** the event in the outbox within the business transaction.
2. **Fan out**: for each active endpoint subscribed to the type, create a delivery record.
3. **Build the request**: JSON body with `id`, `type`, `createdAt`, `apiVersion`, `data`; headers for event ID, timestamp and signature; a `User-Agent` naming your service. Formats follow [request-response-contracts](./request-response-contracts.md).
4. **Send** with HTTPS, a connect timeout and a total timeout of a few seconds, no redirects, to a re-validated address (WHOOK-13).
5. **Interpret**: 2xx is delivered. 410 means the consumer no longer wants it: disable the endpoint. Other 4xx, 5xx, timeouts and connection errors are failures to retry (429 honouring `Retry-After`).
6. **Retry** on the schedule; after the last attempt mark the delivery failed. After a sustained failure period, disable the endpoint and notify its owner.
7. **Secrets**: generate a random secret per endpoint, show it once, store it encrypted, support rotation with an overlap period.

### Testing

Receiver tests: valid signature accepted; wrong signature, altered body and stale timestamp rejected; the same event delivered twice causes one effect; events delivered in reverse order leave the correct final state; an unknown event type returns 2xx. Sender tests: signature verifies with the documented algorithm; retries reuse the event ID; a failing endpoint does not affect the business operation; private addresses are refused.

## 6. Decision Criteria

```text
Receiving: inline or stored-then-asynchronous?
├─ Is processing one fast idempotent write to our own database, low volume, no other calls?
│     → MAY verify, deduplicate and process in one transaction, then answer.
│       The transaction itself is the durable store (WHOOK-03 is met).
└─ Anything else (calls other services, sends email, several steps, real volume)
      → store, answer, process in a worker.
```

```text
Should we offer outgoing webhooks at all?
├─ Is the "consumer" another module in this deployable?        → in-process call or event. No webhook.
├─ Is it another service of ours?                              → messaging or a direct API call.
├─ Is it an external party that needs timely notification?     → webhooks.
└─ Would the external party be served by polling a list endpoint with a `since` filter
   (few consumers, minutes of delay acceptable)?               → offer that first; add webhooks when needed.
```

```text
Trust the payload or fetch current state?
├─ The event changes money, stock or access                    → verify against own records and,
│                                                                 where available, fetch from the provider's API.
└─ Informational (email opened, tracking update)               → payload is enough, with version/timestamp check.
```

For a small project receiving one provider's webhooks: one endpoint, signature verification, an inbox table with a unique event ID, the existing job runner. That is the whole design. Outgoing webhooks are a product feature with real operating cost (registry, delivery log, retries, support); do not add them speculatively.

## 7. Recommended Examples

```ts
// Correct: receiver verifies over raw bytes, rejects stale requests, stores once, answers fast (WHOOK-01..05).
const TOLERANCE_SECONDS = 300;

export async function receivePaymentProviderWebhook(request: RawHttpRequest): Promise<HttpResponse> {
  const header = parseSignatureHeader(request.headers['acmepay-signature']);       // { timestamp, signatures }
  if (!header) return { status: 400 };

  const expected = hmacSha256Hex(`${header.timestamp}.${request.rawBody}`, config.acmePayWebhookSecrets);  // current + previous
  const authentic = expected.some((candidate) =>
    header.signatures.some((given) => constantTimeEquals(candidate, given)));
  if (!authentic) {
    logger.warn('webhook.signature_invalid', { provider: 'acme-pay' });
    return { status: 400 };
  }
  if (Math.abs(clock.nowEpochSeconds() - header.timestamp) > TOLERANCE_SECONDS) return { status: 400 };

  const envelope = acmePayEnvelopeSchema.safeParse(JSON.parse(request.rawBody));
  if (!envelope.success) return { status: 400 };

  const isNew = await webhookInbox.insertIfAbsent({
    provider: 'acme-pay', eventId: envelope.data.id, type: envelope.data.type,
    payload: request.rawBody, receivedAt: clock.now(),
  });
  if (isNew) await jobs.enqueue('ProcessPaymentWebhook', { provider: 'acme-pay', eventId: envelope.data.id });

  return { status: 200 };                                                           // duplicates also get 200
}
```

```ts
// Correct: the worker maps provider vocabulary to a command; the use case checks its own records (WHOOK-04, WHOOK-08).
class ProcessPaymentWebhook {
  async handle(job: { provider: string; eventId: string }): Promise<void> {
    const event = await this.inbox.get(job.provider, job.eventId);
    if (event.processedAt) return;

    const command = toApplicationCommand(event);            // e.g. 'charge.captured' → RecordPaymentCaptured
    if (command) await this.dispatch(command);              // unknown types: nothing to do
    await this.inbox.markProcessed(job.provider, job.eventId, this.clock.now());
  }
}

class RecordPaymentCaptured {
  async execute(command: { providerReference: string; amount: Money }): Promise<void> {
    const payment = await this.payments.findByProviderReference(command.providerReference);
    if (!payment) throw new NotFoundError('payment.not_found', 'No payment matches this provider reference.');
    if (!payment.amount.equals(command.amount)) {
      throw new DomainError('payment.amount_mismatch', 'Captured amount differs from the amount we requested.');
    }
    payment.markCaptured(this.clock.now());                 // no-op if already captured
    await this.payments.save(payment);
  }
}
```

```ts
// Correct: sender signs timestamp + exact body, keeps the event ID stable across retries, uses a short timeout (WHOOK-09..12).
class WebhookDispatcher {
  async deliver(delivery: WebhookDelivery): Promise<void> {
    const endpoint = await this.endpoints.get(delivery.endpointId);
    if (!endpoint.isActive) return;
    await this.urlGuard.assertPublicHttps(endpoint.url);                         // re-checked at send time (WHOOK-13)

    const body = JSON.stringify(delivery.event);                                 // { id, type, createdAt, apiVersion, data }
    const timestamp = this.clock.nowEpochSeconds();
    const signature = hmacSha256Hex(`${timestamp}.${body}`, endpoint.secret);

    const result = await this.http.post(endpoint.url, {
      body,
      headers: {
        'Content-Type': 'application/json',
        'Shop-Event-Id': delivery.event.id,
        'Shop-Signature': `t=${timestamp},v1=${signature}`,
      },
      timeoutMs: 5000,
      followRedirects: false,
    }).catch(() => ({ status: 0 }));

    await this.deliveries.recordAttempt(delivery.id, { status: result.status, at: this.clock.now() });
    if (result.status >= 200 && result.status < 300) return this.deliveries.markDelivered(delivery.id);
    if (result.status === 410) return this.endpoints.disable(endpoint.id, 'gone');
    await this.deliveries.scheduleRetryOrFail(delivery.id);                      // bounded schedule with backoff
  }
}
```

## 8. Anti-Patterns

```ts
// Incorrect: no signature, parsed body, slow work before answering, not idempotent, trusts the payload
// (WHOOK-01, 03, 04, 08).
async function paymentWebhook(request: Request, response: Response) {
  const event = request.body;                                         // already parsed; raw bytes gone
  if (event.type === 'charge.captured') {
    await db.execute('UPDATE orders SET status = ? WHERE id = ?', ['paid', event.data.metadata.orderId]);
    await emailService.sendPaymentReceipt(event.data.metadata.orderId);   // slow; re-sent on every retry
    await inventory.reserve(event.data.metadata.orderId);
  }
  response.status(200).send('ok');
}
```

Anyone can mark any order paid with one forged request. A slow email provider makes the sender time out and redeliver, sending the receipt again.

```ts
// Incorrect: delivering inside the business operation (WHOOK-11). A consumer's slow endpoint now slows
// order placement, and a failed delivery is lost.
async function placeOrder(command: PlaceOrderCommand) {
  const order = await orders.save(Order.place(command));
  for (const endpoint of await endpoints.forEvent('order.placed')) {
    await http.post(endpoint.url, { body: JSON.stringify(order) });   // unsigned, entity as payload, no timeout
  }
  return order;
}
```

Other anti-patterns:

- **Verifying the re-serialised body.** `JSON.stringify(request.body)` never matches the bytes that were signed.
- **`==` on signatures.** A plain string comparison instead of a constant-time one.
- **Security by URL.** `/webhooks/3f9a…` with no signature (WHOOK-07).
- **Answering 500 for events you do not handle.** The sender retries for days and may disable your endpoint.
- **Answering 200 before storing.** A crash in between and the event is gone; the sender believes it was delivered.
- **Assuming order.** Overwriting "delivered" with a late-arriving "dispatched".
- **Webhook-only integration.** No reconciliation, so one missed event leaves an order unpaid forever.
- **New event ID per retry** on the sending side; consumers cannot deduplicate.
- **Immediate, endless retries.** Hammering a consumer that is down, with no backoff and no cut-off.
- **Fat, sensitive payloads.** Full customer records posted to third-party URLs (WHOOK-14).
- **Unvalidated consumer URLs.** `http://169.254.169.254/…` registered as a webhook endpoint (WHOOK-13).

## 9. Exceptions

- **Providers without signatures.** If a provider offers no signing, use every alternative it does offer (mutual TLS, basic authentication over HTTPS, a secret header) and treat the payload purely as a hint: fetch the object from the provider's authenticated API before acting. Record this as a known weakness.
- **Provider-mandated behaviour.** Where a provider requires a specific response body, a challenge handshake or processing within the request, follow the provider's documentation at that endpoint.
- **Inline processing** under the conditions in section 6.
- **Internal webhooks between your own services** inside a trusted network still sign and deduplicate; they may relax SSRF checks for known internal addresses.
- **Loss-tolerant notifications** (usage pings, non-critical status updates) may skip the outbox and reconciliation; say so where they are sent.

When deviating, name the rule ID and the reason in the change description, and record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

Receiving:

- [ ] The signature is verified over the raw body with a constant-time comparison, before any other use of the request; tests cover a wrong signature and an altered body.
- [ ] Stale timestamps are rejected, and events are deduplicated by event ID with a unique constraint; a test delivers the same event twice and sees one effect.
- [ ] The event is stored durably before the 2xx; business processing runs from the stored record (or inline under the section 6 conditions).
- [ ] Handling is correct when events arrive out of order.
- [ ] Unknown event types and duplicates return 2xx; bad signatures return 4xx; storage failure returns 5xx.
- [ ] Payload identifiers and amounts are checked against the application's own records before state changes.
- [ ] Secrets come from the secrets store, differ per environment, and rotation with two valid secrets works.
- [ ] Failed processing is retried, then flagged and alerted, and can be replayed.

Sending:

- [ ] Every request is signed over timestamp and body with a per-endpoint secret, and carries a stable event ID, type and creation time.
- [ ] Events are recorded with the state change and delivered by a worker; a failing consumer endpoint does not affect the business operation.
- [ ] Each attempt has a timeout; retries back off and stop; persistently failing endpoints are disabled and their owner notified.
- [ ] Consumer URLs are checked for HTTPS and public addresses at registration and at delivery; redirects are not followed.
- [ ] Payloads contain no secrets or unnecessary personal data.
- [ ] A delivery log exists and an event can be redelivered manually.
- [ ] The signature scheme, retry schedule and event schemas are documented for consumers.
