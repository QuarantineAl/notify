# Idempotency

> Scope: making operations safe to repeat: natural idempotency, idempotency keys on APIs and outgoing calls, deduplication storage, and idempotent consumers of at-least-once messages; retry policy itself belongs to resilience-and-retries.md.
> Rule ID prefix: `IDEM`
> Related: [resilience-and-retries](../10-performance-and-reliability/resilience-and-retries.md), [messaging-and-events](./messaging-and-events.md), [webhooks](./webhooks.md), [external-integrations](./external-integrations.md), [rest-conventions](./rest-conventions.md), [transactions](../05-data-and-persistence/transactions.md), [background-processing](../10-performance-and-reliability/background-processing.md), [error-handling](../07-quality-and-maintainability/error-handling.md)

## At a glance

- **IDEM-01, IDEM-10** Any operation that can run twice for one intent (retried endpoint, message or webhook handler, retried job) with an unrepeatable effect is idempotent, by nature or by deduplication. The HTTP method alone proves nothing.
- **IDEM-02** A non-naturally-idempotent create or irreversible endpoint accepts an `Idempotency-Key` header when its clients retry automatically or money is involved.
- **IDEM-03, IDEM-09** Write the dedup record atomically with the effect: same transaction, or a unique constraint the effect's write hits. Never dedupe with in-process memory, a time window alone, or client behaviour.
- **IDEM-04** Same key and payload returns the stored first result without re-executing. Same key, different payload: 422. Same key while the first is still running: 409 or wait.
- **IDEM-05** Every message, event and webhook consumer tolerates duplicates and, where order is not guaranteed, out-of-order delivery.
- **IDEM-06** For unsafe provider calls that support keys, generate the key once per logical operation, persist it before the first attempt, and reuse it on every retry.
- **IDEM-07, IDEM-08** Scope records to caller and operation (tenant or client + operation + key). Never store a rolled-back transient failure (timeout, unavailable, deadlock) as a key's final result.
- **Default:** Prefer natural idempotency: set-to-value or guarded transitions, or a unique constraint on a natural or client reference, before a generic key table.

## 1. Purpose

Networks lose responses, clients time out and retry, brokers redeliver, users double-click, jobs restart. So every operation that matters will sooner or later be requested twice. An operation is idempotent when doing it twice has the same effect as doing it once. This file says which operations need that property and how to get it, so a retry never produces a second charge, a second order or a second email. It applies wherever something can be retried: HTTP endpoints, message consumers, webhook receivers, background jobs and calls to external providers.

## 2. Core Principles

- **The caller cannot know whether a timed-out request happened.** The only safe reaction is to retry, and that is only safe if the receiver is idempotent. Retries and idempotency are two halves of one mechanism.
- **Exactly-once delivery does not exist; exactly-once effect does.** Delivery is at-least-once. The effect happens once because the receiver recognises repeats.
- **Prefer operations that are idempotent by nature.** "Set status to cancelled" needs no bookkeeping. "Add 10 to balance" does. Design the first kind where you can.
- **Deduplication must be atomic with the effect.** If recording "I did this" and doing it can be separated by a crash or a race, duplicates get through.
- **The same request gets the same answer.** A retry should receive what the first attempt would have received, so the client's logic need not know a retry happened.

## 3. Mandatory Rules

**MUST**

- **IDEM-01** Every operation that can be invoked more than once for the same intent (an HTTP endpoint clients retry, a message or webhook handler, a retried background job) and that has an effect which must not be repeated (charging, creating an order, sending a notification, decrementing stock, calling a provider) MUST be idempotent, by nature or by deduplication, because duplicates will arrive and their effects are visible to customers and hard to reverse.
- **IDEM-02** An HTTP endpoint that creates a resource or triggers an irreversible effect, and is not naturally idempotent, MUST accept a client-supplied idempotency key (header `Idempotency-Key`) when its clients retry automatically or the effect involves money. Without a key, the server cannot tell a retry from a second genuine request.
- **IDEM-03** The record that an operation was performed (idempotency key, processed message ID) MUST be written atomically with the operation's effect: in the same database transaction, or enforced by a unique constraint that the effect's own write hits. A check followed by a separate write lets two concurrent duplicates both pass the check.
- **IDEM-04** A repeated request with the same key and the same payload MUST return the stored result of the first execution without executing again. A request with the same key and a different payload MUST be rejected (422), and a request arriving while the first is still running MUST be rejected or made to wait (409), because silently executing or silently ignoring either one gives the client a wrong picture of what happened.
- **IDEM-05** Every consumer of messages, events and webhooks MUST tolerate receiving the same message more than once and, where order is not guaranteed, out of order, because every practical broker and webhook sender delivers at least once.
- **IDEM-06** When calling an external provider that supports idempotency keys for an unsafe operation (payments, transfers, order submission), the adapter MUST send a key that is generated once per logical operation, persisted before the first attempt, and reused on every retry. A new key per attempt makes each retry a new operation at the provider.
- **IDEM-07** Idempotency records MUST be scoped to the caller and the operation (tenant or API client + endpoint or operation name + key), because a bare key shared across callers lets one caller receive another's stored response.

**MUST NOT**

- **IDEM-08** A transient failure (timeout, dependency unavailable, deadlock) whose effects were rolled back MUST NOT be stored as the final result for a key, because the client's retry, which is the whole purpose of the key, would then replay the failure forever.
- **IDEM-09** Deduplication MUST NOT rely on in-process memory, a time window alone ("ignore the same request within 5 seconds"), or the client behaving well (a disabled button), because none of these survives a second instance, a restart, a slow retry or a script.
- **IDEM-10** An operation MUST NOT be assumed idempotent because of its HTTP method. `PUT` and `DELETE` handlers must actually behave idempotently (IDEM-01), and a `PUT` that appends or increments is a defect. This is because the method only tells clients and proxies that a retry is allowed; they retry on that promise, and only the handler's behaviour makes the retry safe.

**SHOULD**

- State changes SHOULD be modelled as "set to X" or as transitions with a guard ("cancel if not already cancelled"), not as relative changes, wherever the domain allows.
- Resource creation SHOULD use a natural or client-generated unique identifier with a unique constraint when one exists (an order's client reference, a provider's event ID); that is a simpler deduplication than a key table.
- Idempotency records SHOULD expire after a retention longer than the longest retry window of any caller: 24 hours for interactive APIs is common; days for webhooks and messages.
- The stored result SHOULD include the status code and response body, or enough to rebuild them.
- A replayed response SHOULD be distinguishable in logs (a field such as `idempotentReplay: true`), not in the response body.
- Jobs SHOULD carry a deterministic deduplication key derived from their intent (`send-invoice-email:{invoiceId}`), so enqueueing twice is harmless.

**SHOULD NOT**

- Idempotency keys SHOULD NOT be added to operations that are already idempotent by nature (reads, `PUT` of full state, `DELETE`, guarded transitions).
- A general-purpose idempotency layer SHOULD NOT be built for a small application whose only non-idempotent operation is one "create" endpoint; a unique constraint on a client reference handles it.

**MAY**

- An endpoint MAY make the key optional for clients that do not retry, as long as automatic-retry clients are documented as required to send it.
- A consumer MAY skip deduplication storage when its handler is naturally idempotent, and says so in a comment.

## 4. Responsibilities

| Place | Responsible for | Not responsible for |
| --- | --- | --- |
| API client / caller | Generating one key per intent; reusing it on retry; persisting it if the retry may happen after a restart | Deciding whether the server deduplicates |
| HTTP boundary (middleware or handler) | Reading and validating the key; scoping it to the caller | Business rules |
| Use case + persistence | Atomic "record + effect" (IDEM-03); returning the stored result | Retry timing |
| Message / webhook consumer | Deduplicating by message ID or being naturally idempotent | Assuming the broker did it |
| Adapter to a provider | Sending the persisted key on unsafe calls (IDEM-06) | Generating a key per attempt |
| Retry mechanism | When and how often to retry: [resilience-and-retries](../10-performance-and-reliability/resilience-and-retries.md) | Making the operation safe to repeat |

### Natural idempotency

| Operation | Idempotent by nature? | Note |
| --- | --- | --- |
| `GET`, `HEAD` | Yes | No effect |
| `PUT` full replacement | Yes | Same body, same state |
| `DELETE` | Yes | Second call finds nothing; answer 204 or 404 consistently |
| "Set status to shipped" / guarded transition | Yes | Already in the state → no-op |
| Upsert by natural key | Yes | Unique constraint does the work |
| `POST` create | No | Needs a key or a natural unique reference |
| Increment, append, "add line", send email, charge card | No | Needs deduplication |
| `PATCH` | Depends | Setting fields: yes. Relative changes: no |

## 5. Implementation Guidelines

### Idempotency key on an HTTP endpoint

1. Client generates a random unique key (UUID) per user intent and sends it as `Idempotency-Key`.
2. Server computes a fingerprint of the request (hash of the normalised body and route).
3. In one transaction: insert the key record (unique on scope + key). If the insert conflicts, load the existing record:
   - finished and fingerprint matches → return the stored response;
   - fingerprint differs → 422, code `idempotency.key_reused`;
   - still in progress → 409, code `idempotency.in_progress`, with `Retry-After`.
4. Otherwise perform the operation and store the response in the record, committing both together.
5. If the operation fails transiently and rolls back, the key record rolls back with it (IDEM-08). A definitive business refusal (422 "insufficient stock") may be stored and replayed.

When the effect includes an external call that cannot join the transaction (a payment capture), store the key record as "in progress" first, pass a derived key to the provider (IDEM-06), then complete the record. A crash in between is resolved by the retry: the provider recognises its key and returns the original result.

### Deduplication storage

| Field | Purpose |
| --- | --- |
| `scope` | Caller / tenant + operation |
| `key` | The idempotency key or message ID |
| `request_hash` | Detect reuse with a different payload |
| `status` | `in_progress` / `completed` |
| `response_status`, `response_body` | Replay |
| `created_at`, `expires_at` | Clean-up |

Unique index on (`scope`, `key`). Keep it in the same database as the business data so it can share the transaction. A cache or key-value store is acceptable only for effects that are themselves outside the database and where the store's durability matches the risk. Purge expired rows with a scheduled job.

### Idempotent consumers

Choose the lightest technique that works:

1. **Natural idempotency.** The handler sets state or upserts by a business key (`markOrderPaid(orderId)` when already paid → no-op).
2. **Unique business constraint.** Inserting `shipment` with a unique `order_id` fails on the duplicate; treat the violation as "already done".
3. **Processed-message table (inbox).** Insert the message ID in the same transaction as the handler's writes; on conflict, acknowledge and skip.
4. **Version check.** For out-of-order updates, store the last applied version or timestamp and ignore older ones.

Acknowledge the message only after the transaction commits. Messaging detail is in [messaging-and-events](./messaging-and-events.md); webhook detail in [webhooks](./webhooks.md).

### Effects that cannot be rolled back

Sending an email or calling a provider without idempotency support cannot be made exactly-once. Record intent first (a row "email X to be sent", unique per intent), perform the effect, then mark done; on restart, retry only unmarked rows. This gives at-least-once with a small duplicate window. Decide per effect whether a rare duplicate (email) or a rare omission is the lesser harm; for money, use a provider with idempotency keys.

## 6. Decision Criteria

```text
Does this operation need idempotency work?
Can it be called twice for one intent (client retry, redelivery, job retry, double submit)?
├─ no  (pure in-process call inside one transaction) → nothing to do. Stop.
└─ yes → Is repeating it harmless by nature (read, set-to-value, delete, guarded transition)?
         ├─ yes → nothing more; add a test that calls it twice. Stop.
         └─ no  → Is there a natural unique reference (client order reference, provider event ID)?
                  ├─ yes → unique constraint on it + treat violation as "already done". Stop.
                  └─ no  → Is it an HTTP API?            → Idempotency-Key + key table (section 5).
                           Is it a message/webhook?      → processed-message table in the same transaction.
                           Is it a job?                  → deterministic job key + one of the above in the handler.
```

A small application with one web client and no automatic retries still has double submits. Handle them with a unique client-generated reference on the create endpoints that matter (orders, payments); skip the generic key table until an integration or mobile client that retries automatically appears.

## 7. Recommended Examples

```ts
// Correct: key record and effect in one transaction; replay on repeat (IDEM-03, IDEM-04, IDEM-08).
class PlaceOrder {
  async execute(command: PlaceOrderCommand, idempotency: { clientId: string; key: string }): Promise<PlaceOrderResult> {
    const scope = `${idempotency.clientId}:PlaceOrder`;
    const requestHash = hashOf(command);

    return this.unitOfWork.run(async (tx) => {
      const existing = await this.idempotencyStore.tryBegin(tx, scope, idempotency.key, requestHash);

      if (existing?.requestHash !== undefined && existing.requestHash !== requestHash) {
        throw new UnprocessableError('idempotency.key_reused', 'This idempotency key was used with a different request.');
      }
      if (existing?.status === 'in_progress') {
        throw new ConflictError('idempotency.in_progress', 'The original request is still being processed.');
      }
      if (existing?.status === 'completed') return existing.result as PlaceOrderResult;

      const order = Order.place(command.customerId, command.lines, this.clock.now());
      await this.orders.save(tx, order);

      const result = { orderId: order.id, status: order.status };
      await this.idempotencyStore.complete(tx, scope, idempotency.key, result);
      return result;
    });
  }
}
```

`tryBegin` inserts the record and returns `null`, or returns the existing record when the unique index rejects the insert. If anything throws, the transaction rolls back and the key is free for the retry.

```ts
// Correct: provider key generated once, stored, reused on every retry (IDEM-06).
class CaptureOrderPayment {
  async execute(orderId: OrderId): Promise<void> {
    const payment = await this.payments.getByOrder(orderId);
    if (payment.isCaptured) return;                             // guarded transition: naturally idempotent

    // payment.captureKey was generated and saved when the payment was created.
    const outcome = await this.paymentGateway.capture(payment.providerReference, payment.amount, payment.captureKey);
    payment.recordCapture(outcome, this.clock.now());
    await this.payments.save(payment);
  }
}
```

```ts
// Correct: idempotent consumer with a processed-message record in the same transaction (IDEM-05).
class CreateShipmentOnOrderPaid {
  async handle(event: OrderPaidEvent): Promise<void> {
    await this.unitOfWork.run(async (tx) => {
      const firstTime = await this.processedMessages.markProcessed(tx, 'CreateShipmentOnOrderPaid', event.id);
      if (!firstTime) return;                                   // duplicate delivery: acknowledge and skip
      await this.shipments.save(tx, Shipment.forOrder(event.data.orderId, this.clock.now()));
    });
  }
}
```

## 8. Anti-Patterns

```ts
// Incorrect: check-then-act with no atomicity (IDEM-03). Two simultaneous retries both see "not processed".
if (await processedMessages.exists(event.id)) return;
await shipments.save(Shipment.forOrder(event.data.orderId, now));
await processedMessages.add(event.id);
```

```ts
// Incorrect: a fresh key per attempt (IDEM-06). Every retry is a new charge at the provider.
for (let attempt = 1; attempt <= 3; attempt++) {
  try {
    return await paymentGateway.capture(reference, amount, randomUUID());
  } catch { /* retry */ }
}
```

```ts
// Incorrect: in-memory, time-window deduplication (IDEM-09). Fails with two instances or a retry after 6 seconds.
const recentRequests = new Map<string, number>();
function isDuplicate(customerId: string): boolean {
  const last = recentRequests.get(customerId) ?? 0;
  recentRequests.set(customerId, Date.now());
  return Date.now() - last < 5000;
}
```

```ts
// Incorrect: relative update in a retried handler. A redelivered event removes the stock twice.
async function onOrderPlaced(event: OrderPlacedEvent) {
  for (const line of event.data.lines) {
    await db.execute('UPDATE products SET stock = stock - ? WHERE id = ?', [line.quantity, line.productId]);
  }
}
```

Record a stock reservation row unique per (`order_id`, `product_id`) in the same transaction as the decrement, so the repeat hits the constraint.

Other anti-patterns:

- **Trusting the UI.** Relying on a disabled submit button to prevent double orders.
- **"The broker is exactly-once."** Reading a product's marketing as a guarantee about your handler's side effects.
- **Storing the failure.** Caching a 503 under the key so the client can never succeed (IDEM-08).
- **Global keys.** One key namespace for all callers (IDEM-07).
- **Key as business identifier.** Using the idempotency key as the order ID or exposing it elsewhere; it is transport bookkeeping.
- **Acknowledge first, process later** with no durable record, so a crash loses the message, then "fixing" it by processing before the dedup insert.
- **Idempotency everywhere.** A key table and middleware on every endpoint of a CRUD admin tool, including reads.

## 9. Exceptions

- **Operations where duplicates are harmless and cheap** (writing a view-count metric, refreshing a cache) need no deduplication; say so in a comment if it is not obvious.
- **Effects that cannot be made idempotent** (a provider with no keys, physical actions) follow the "record intent first" approach in section 5, and the residual duplicate risk is stated in the code and, if significant, in the debt register.
- **Legacy public endpoints** that cannot add a required header keep it optional, document it, and deduplicate on a natural reference where one exists.
- **Analytics or log-like streams** where the consumer aggregates approximately may accept duplicates by design; record that decision.

When deviating, name the rule ID and the reason in the change description, and record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] For every new endpoint, handler and job: listed whether it can be invoked twice, and whether repeating it is harmless.
- [ ] Each non-naturally-idempotent operation has a deduplication mechanism: unique business constraint, idempotency key, or processed-message record.
- [ ] The deduplication write and the effect commit in the same transaction, or a unique constraint enforces it.
- [ ] A test calls the operation twice with the same key or message and asserts one effect and the same result.
- [ ] A test (or reasoning written in the change) covers two concurrent duplicates.
- [ ] Same key with a different payload returns 422; same key while in progress returns 409.
- [ ] Transient failures leave no stored result; a retry after one succeeds.
- [ ] Keys are scoped by caller and operation and have an expiry and a clean-up.
- [ ] Outgoing unsafe provider calls send a persisted key that is reused across retries.
- [ ] No deduplication relies on memory, timing or client behaviour.
- [ ] No idempotency machinery was added to operations that are idempotent by nature.
