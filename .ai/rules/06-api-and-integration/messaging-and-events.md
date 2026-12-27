# Messaging and Event-Driven Architecture

> Scope: messages that cross a process boundary (queues, topics, brokers) and Event-Driven Architecture as an architectural approach; in-process domain events and the observer pattern belong to observer-and-events.md.
> Rule ID prefix: `MSG`
> Related: [observer-and-events](../04-design-patterns/observer-and-events.md), [idempotency](./idempotency.md), [webhooks](./webhooks.md), [api-versioning](./api-versioning.md), [transactions](../05-data-and-persistence/transactions.md), [background-processing](../10-performance-and-reliability/background-processing.md), [resilience-and-retries](../10-performance-and-reliability/resilience-and-retries.md), [microservices](../01-architecture/microservices.md), [modular-monolith](../01-architecture/modular-monolith.md), [architectural-decisions](../01-architecture/architectural-decisions.md), [logging](../07-quality-and-maintainability/logging.md)

## At a glance

- **MSG-01** When a state change and its message must both happen or neither, write the message to an outbox in the same transaction and publish it with a separate relay (or change data capture).
- **MSG-02, MSG-08** Consumers are idempotent and acknowledge only after their effects are durably committed. Never assume order or exactly-once delivery unless the broker guarantees order for the key and the consumer relies on it deliberately.
- **MSG-03** Every message carries an envelope: unique ID, type, schema version, occurred-at (UTC), producer, correlation ID.
- **MSG-04** Events are past-tense facts in domain language (`OrderPlaced`) with zero or more subscribers. Commands are imperatives (`CapturePayment`) with exactly one handler.
- **MSG-05, MSG-10** Published schemas change only additively; a breaking change is a new version published alongside the old. Never publish a serialised entity or ORM model: design the contract.
- **MSG-06** Each consumer has bounded retries and a dead-letter destination that is monitored, with a documented inspect-and-replay procedure.
- **MSG-07** Record adding a broker or event-driven communication between deployables as an architectural decision with its concrete reason.
- **MSG-09, MSG-11** Domain and application code never use the broker client: publish via outbox or publisher port, consume via a thin handler calling a use case. No secrets, credentials or unneeded sensitive personal data in messages.
- **MSG-12** Never publish an event and wait for another service's reaction to finish a synchronous request. Use a request/response call.
- **Default:** No broker for a small or medium app: use background jobs or in-process events. Add one only for several deployables or consumers that must be decoupled.

## 1. Purpose

This file covers two things: the mechanics of sending messages between processes reliably, and Event-Driven Architecture (EDA), the style in which parts of a system react to events instead of calling each other. Messaging removes coupling in time, and in exchange brings duplicates, reordering, delay and a harder system to debug. The rules here keep the benefit and contain the cost. They apply only to projects that actually have asynchronous communication between deployables; **a small or medium application usually does not need a broker at all** (see section 6).

Where the points of the architecture description are: what it is (section 2), when to use it and when not (section 6), folder structure (section 5), boundaries, dependency direction and communication (section 4), implementation example (section 7), anti-patterns (section 8).

## 2. Core Principles

### What Event-Driven Architecture is

In an event-driven system, a component that changes state publishes an **event**, a record that something happened (`OrderPlaced`). Other components subscribe and react on their own time: reserve stock, send a confirmation, start an invoice. The publisher does not know who listens or whether anyone does. Communication is asynchronous and usually goes through a broker (a queue or log) that stores messages until consumers have processed them.

The ideas the rules follow from:

- **An event is a fact; a command is a request.** `OrderPlaced` has happened and cannot be refused. `ReserveStock` asks one specific owner to do something and can fail. Mixing them up produces events that are secretly orders to one consumer.
- **The network gives at-least-once, unordered, delayed delivery.** Everything else (once-only effects, ordering) is something the design must build, not assume.
- **Saving state and publishing a message are two writes.** Without a mechanism that ties them together, one will eventually happen without the other.
- **Published events are a public API.** Other teams and deployables depend on their names and fields. They need the same care as an HTTP contract.
- **Asynchrony is a cost paid for a reason.** Eventual consistency, harder tracing and more infrastructure are worth it only when decoupling in time, load levelling or independent consumers are real needs.

## 3. Mandatory Rules

**MUST**

- **MSG-01** When a state change and the message announcing it must both happen or neither, the message MUST be written to an outbox table in the same database transaction as the state change and published by a separate relay (or an equivalent atomic mechanism such as change data capture). Writing to the database and then to the broker loses messages when the process dies between the two, and publishing first announces things that never committed.
- **MSG-02** Every consumer MUST be idempotent and MUST acknowledge a message only after its own effects are durably committed, because brokers redeliver and an early acknowledgement turns a crash into a lost message. Techniques are in [idempotency](./idempotency.md) (IDEM-05).
- **MSG-03** Every message MUST carry a standard envelope: unique message ID, type name, schema version, time it occurred (UTC), producer, and correlation ID. Consumers need the ID to deduplicate, the type and version to parse, and the correlation ID to trace (see [logging](../07-quality-and-maintainability/logging.md), LOG-03).
- **MSG-04** Events MUST be named as past-tense facts in domain language (`OrderPlaced`, `PaymentCaptured`, `ShipmentDispatched`) and commands as imperatives addressed to one owner (`CapturePayment`). A command has exactly one handling component; an event has zero or more subscribers. The names tell every reader who decides and who merely reacts. Event naming is the same constraint as DOMEVT-01 in [observer-and-events](../04-design-patterns/observer-and-events.md).
- **MSG-05** A change to a published message's schema MUST be backward compatible (add optional fields only). A breaking change MUST be published as a new version alongside the old one until all consumers have moved, because producers and consumers deploy at different times and old messages remain in queues and logs. What counts as breaking is in [api-versioning](./api-versioning.md).
- **MSG-06** Every consumer MUST have a bounded retry policy and a dead-letter destination for messages that keep failing, and the dead-letter queue MUST be monitored and have a documented way to inspect and replay it. One unprocessable ("poison") message otherwise blocks the queue forever, or is silently dropped.
- **MSG-07** Introducing a message broker or adopting event-driven communication between deployables MUST be recorded as an architectural decision with the concrete reason (see section 6), because it adds infrastructure, eventual consistency and operational load that a project should take on knowingly.

**MUST NOT**

- **MSG-08** A consumer MUST NOT assume messages arrive in order or exactly once, unless the broker guarantees ordering for the key in use and the consumer is written for that guarantee. Otherwise late or repeated messages overwrite newer state.
- **MSG-09** Domain and application code MUST NOT use the broker's client library directly. Publishing goes through the outbox or a publisher port; consuming goes through a thin handler adapter that calls a use case. Otherwise broker details spread through business code and nothing can be tested without a running broker.
- **MSG-10** A published event MUST NOT be the internal entity or ORM model serialised as is. It is a deliberately designed contract with only the fields consumers need, because internal models change freely and published contracts cannot.
- **MSG-11** Messages MUST NOT carry secrets, credentials or sensitive personal data beyond what the consumers need, because brokers retain messages, replicate them and are readable by every subscriber. Prefer IDs and let authorised consumers fetch detail.
- **MSG-12** A service MUST NOT publish an event and then wait for another service's reaction to complete a synchronous request. If the caller needs the answer now, that is a request/response call; disguising it as events adds latency and failure modes with no decoupling.

**SHOULD**

- Events SHOULD describe what happened in business terms, with enough data for common consumers to act without calling back (`OrderPlaced` with order ID, customer ID, lines and total), but not the producer's whole state.
- Message schemas SHOULD be defined in a shared, versioned place (schema files or a registry) and validated by producer tests and at the consumer boundary.
- Where order matters per entity, messages SHOULD be partitioned by that entity's ID and carry a version or sequence number so a consumer can discard stale ones.
- Consumers SHOULD process quickly and hand long work to their own background jobs.
- Long-running processes that span services SHOULD be modelled explicitly as a saga (section 5), with a compensation for each step.
- Each consumer SHOULD have its own queue or subscription, so one slow consumer does not hold back the others.

**SHOULD NOT**

- A project SHOULD NOT add a broker for work that a database-backed job queue or an in-process event handles (section 6).
- Events SHOULD NOT be used inside a single module as a substitute for a direct method call.
- A flow SHOULD NOT be chained through many event hops (A reacts to B reacts to C …) without a place that describes the whole flow; use orchestration or document the chain.
- Event sourcing (storing events as the source of truth) SHOULD NOT be adopted as part of "going event-driven". It is a separate and much heavier decision that needs its own ADR.

**MAY**

- A notification that can be lost without harm (cache invalidation hint, live UI update) MAY be published directly without an outbox.
- A modular monolith MAY use in-process events between modules, moving to a broker only if a module is later extracted. See [observer-and-events](../04-design-patterns/observer-and-events.md).

## 4. Responsibilities

### Architectural boundaries

| Element | Responsible for | Must not |
| --- | --- | --- |
| **Producer** (the service or module that owns the state) | Deciding the state change; writing state and outbox row atomically; owning the event's schema | Know its consumers; publish other owners' facts |
| **Outbox relay** | Reading unpublished rows, publishing them, marking them sent; retrying | Contain business logic |
| **Broker** | Storing and delivering messages; retry and dead-letter plumbing | Hold business rules or transformations |
| **Consumer handler** (adapter) | Parsing and validating the message, deduplicating, calling one use case, acknowledging | Contain business rules itself |
| **Consumer's use case** | The reaction, inside the consumer's own boundary and transaction | Reach into the producer's database |
| **Message contracts** | The shared schema: names, fields, versions | Expose internal models |

Each service or module owns its data. A consumer that needs the producer's data either gets it from the event, keeps its own copy built from events, or calls the producer's API. It never reads the producer's tables.

### Dependency direction

```text
Producer ──publishes──▶ Event contract ◀──subscribes── Consumer
```

- The producer depends on the event contract only. It has no reference to any consumer.
- The consumer depends on the event contract, not on the producer's code.
- At runtime both depend on the broker; in code, both reach it through adapters (MSG-09). Inside each service the usual direction holds: domain ← application ← adapters (see [dependency-management](../01-architecture/dependency-management.md)).
- A command reverses the knowledge: the sender depends on the receiver's command contract, so the sender knows the receiver exists.

### Communication

| Style | Use for | Coupling |
| --- | --- | --- |
| **Event (publish/subscribe)** | Announcing a fact that several parties may react to | Producer does not know consumers |
| **Command on a queue** | Asking one owner to do work later, with buffering and retry | Sender knows the receiver |
| **Synchronous request/response (HTTP/RPC)** | The caller needs the answer to continue | Both must be up at once |
| **In-process call or event** | Same deployable | Compile-time |

## 5. Implementation Guidelines

### Folder structure

For a service (or a module of a modular monolith) that publishes and consumes messages:

```text
src/
  orders/
    domain/
      order.ts                      # entity; records domain events, knows nothing about brokers
      events/order-placed.ts        # in-process domain event
    application/
      place-order.ts                # use case; saves order + outbox row in one transaction
      ports/event-publisher.ts      # port: publish(integrationEvent), implemented by the outbox
    integration-events/             # PUBLISHED contracts of this module (public API)
      order-placed.v1.ts
    infrastructure/
      messaging/
        outbox-event-publisher.ts   # writes the envelope to the outbox table
        outbox-relay.ts             # polls outbox, publishes to broker, marks sent
        handlers/
          payment-captured.handler.ts   # consumer adapter: validate → dedupe → call use case → ack
  shared/
    messaging/
      envelope.ts                   # message envelope type
      broker-client.ts              # the only place the broker library is imported
```

Keep `integration-events` separate from in-process domain events: the first is a published contract, the second is free to change. In a system of several services, the contracts live in a shared schema repository or package that both sides consume.

### Event design

- **Envelope** (MSG-03): `id`, `type` (wire name `orders.order-placed`, as in [naming-conventions](../02-code-organization/naming-conventions.md), section 5.7; the type in code is `OrderPlaced`), `version`, `occurredAt`, `producer`, `correlationId`, optional `causationId` (the message that caused this one), `data`.
- **Naming**: `<Aggregate><PastTenseVerb>`; one event per meaningful business fact, not `OrderUpdated` for everything, and not one per changed field.
- **Payload**: the facts of what happened plus identifiers. Follow the formats in [request-response-contracts](./request-response-contracts.md) (ISO 8601 UTC dates, money as minor units plus currency, string IDs).
- **Versioning**: additive changes keep the version; consumers ignore unknown fields. Breaking changes publish `v2` in parallel, then retire `v1` after consumers move (MSG-05).

### Transactional outbox

1. In the use case's transaction: save the aggregate and insert a row into `outbox` (`id`, `type`, `payload`, `occurred_at`, `published_at` null).
2. A relay (a loop or scheduled job) selects unpublished rows in order, publishes each, and sets `published_at`. If it crashes after publishing and before marking, the row is published again: hence at-least-once and MSG-02.
3. Purge published rows after a retention period.

### Ordering

Do not rely on global order. Where order per entity matters: use the entity ID as the partition or ordering key, include a version in the event, and in the consumer apply an event only if its version is newer than the last one applied. Design handlers so that most do not care about order at all.

### Failure handling and dead letters

Retry transient failures with backoff (policy in [resilience-and-retries](../10-performance-and-reliability/resilience-and-retries.md)). Do not retry messages that can never succeed (schema invalid, business rule refuses): send them straight to the dead-letter queue. Log per [logging](../07-quality-and-maintainability/logging.md), LOG-07. Alert on dead-letter depth. Keep a runbook for replaying after the fix.

### Sagas

A saga is a business process spanning several services or transactions, where each step commits locally and a failure is undone by **compensating actions** (release stock, refund payment) instead of a rollback. Two forms:

- **Choreography**: each service reacts to the previous one's event. Fine for two or three steps; beyond that nobody can see the whole flow.
- **Orchestration**: one component (the orchestrator, for example an `OrderFulfilment` process) sends commands and reacts to replies, holding the state of the process. Prefer it when there are more than three steps, timeouts or compensations.

Persist saga state, make every step and compensation idempotent, and give every wait a timeout. Inside a single database, use a transaction instead of a saga.

## 6. Decision Criteria

### When to use event-driven communication

- Several independent parts must react to the same fact, and the producer should not change when a new reaction is added.
- The work can happen later and the user should not wait (emails, invoices, search indexing, third-party notifications).
- Producer and consumer must be able to fail, deploy and scale independently; load spikes need buffering.
- Separate teams or deployables need to integrate without tight runtime coupling.
- An audit stream of business facts is itself a requirement.

### When NOT to use it

- The caller needs the result to answer the user (price check, stock check, payment authorisation). Use a direct call.
- The steps must be atomic and live in one database. Use a transaction.
- One deployable, one team: an in-process call or in-process event is simpler and has no delivery problems.
- The team has no capacity to run and monitor a broker, dead-letter queues and consumer lag.
- The only motive is "decoupling" in the abstract, or that a later split into services might happen.
- The flow is a strict sequence with one consumer per step; that is a workflow, and events only hide it.

### Do I need a broker?

```text
Is there more than one deployable that must communicate asynchronously?
├─ no  → Do I need to do work after the request (email, PDF, sync to a provider)?
│        ├─ no  → direct calls. No events needed. Stop.
│        └─ yes → background job on the existing job queue (database- or framework-backed),
│                 or an in-process event with a handler. No broker. Stop.
└─ yes → Does the caller need the answer immediately?
         ├─ yes → synchronous API call. Stop.
         └─ no  → Is it one sender asking one receiver to do work?
                  ├─ yes → command on a queue (or a job queue both can reach).
                  └─ no  → several consumers of a fact → publish/subscribe through a broker,
                           with outbox, idempotent consumers, DLQ. Record an ADR (MSG-07).
```

By size: a **small** application needs no broker and usually no events; use background jobs. A **medium** application, typically a modular monolith, uses in-process events between modules and an outbox plus job queue for anything that leaves the process. A broker earns its place in **large** systems with several deployables or teams, or where an external party requires it.

## 7. Recommended Examples

```ts
// Correct: published contract, designed for consumers (MSG-03, MSG-04, MSG-10).
export interface Envelope<TType extends string, TData> {
  id: string;                 // unique per message; consumers deduplicate on it
  type: TType;
  version: number;
  occurredAt: string;         // ISO 8601 UTC
  producer: string;
  correlationId: string;
  data: TData;
}

export type OrderPlacedV1 = Envelope<'orders.order-placed', {
  orderId: string;
  customerId: string;
  lines: Array<{ productId: string; quantity: number; unitPrice: { amountMinor: number; currency: string } }>;
  total: { amountMinor: number; currency: string };
}>;
```

```ts
// Correct: state change and outbox row commit together (MSG-01); the use case never touches the broker (MSG-09).
class PlaceOrder {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly orders: OrderRepository,
    private readonly events: EventPublisher,      // implemented by OutboxEventPublisher
    private readonly clock: Clock,
  ) {}

  async execute(command: PlaceOrderCommand): Promise<OrderId> {
    return this.unitOfWork.run(async (tx) => {
      const order = Order.place(command.customerId, command.lines, this.clock.now());
      await this.orders.save(tx, order);
      await this.events.publish(tx, toOrderPlacedV1(order, command.correlationId));
      return order.id;
    });
  }
}

class OutboxEventPublisher implements EventPublisher {
  async publish(tx: Transaction, event: Envelope<string, unknown>): Promise<void> {
    await tx.insert('outbox', { id: event.id, type: event.type, payload: JSON.stringify(event), occurred_at: event.occurredAt });
  }
}
```

```ts
// Correct: relay publishes at least once.
class OutboxRelay {
  async publishPending(batchSize = 100): Promise<void> {
    const rows = await this.outbox.lockUnpublished(batchSize);          // ordered by occurred_at, skip locked
    for (const row of rows) {
      await this.broker.publish(row.type, row.payload, { messageId: row.id });
      await this.outbox.markPublished(row.id);
    }
  }
}
```

```ts
// Correct: thin consumer adapter. Validate, dedupe, call a use case, then ack (MSG-02).
class PaymentCapturedHandler {
  async onMessage(raw: unknown, ack: () => Promise<void>, deadLetter: (reason: string) => Promise<void>): Promise<void> {
    const parsed = paymentCapturedV1Schema.safeParse(raw);
    if (!parsed.success) return deadLetter('schema_invalid');           // will never succeed: no retry

    await this.markOrderPaid.execute({ messageId: parsed.data.id, orderId: parsed.data.data.orderId });
    await ack();                                                         // only after the use case committed
  }
}

class MarkOrderPaid {
  async execute(input: { messageId: string; orderId: string }): Promise<void> {
    await this.unitOfWork.run(async (tx) => {
      if (!(await this.processedMessages.markProcessed(tx, 'MarkOrderPaid', input.messageId))) return;
      const order = await this.orders.getById(tx, input.orderId);
      order.markPaid(this.clock.now());                                  // no-op if already paid
      await this.orders.save(tx, order);
    });
  }
}
```

A thrown infrastructure error leaves the message unacknowledged, so the broker redelivers it under the retry policy and dead-letters it when retries run out.

## 8. Anti-Patterns

```ts
// Incorrect: dual write (MSG-01). A crash after commit loses the event; publishing before commit
// would announce an order that may never exist.
await orderRepository.save(order);
await broker.publish('OrderPlaced', order);        // also publishes the internal entity (MSG-10)
```

```ts
// Incorrect: a command disguised as an event, and a synchronous wait on an asynchronous flow (MSG-04, MSG-12).
await broker.publish('SendInvoiceEmailEvent', { invoiceId });
const reply = await broker.waitFor('InvoiceEmailSentEvent', { invoiceId, timeoutMs: 5000 });
return { emailed: reply !== null };
```

```ts
// Incorrect: consumer acknowledges first, is not idempotent, and assumes order (MSG-02, MSG-08).
async function onOrderStatusChanged(message: OrderStatusChanged, ack: () => void) {
  ack();
  await db.execute('UPDATE order_summaries SET status = ? WHERE order_id = ?', [message.status, message.orderId]);
  await emailService.sendStatusEmail(message.orderId);     // re-sent on every redelivery
}
```

Common EDA anti-patterns:

- **Broker for a small app.** A message broker, outbox and three consumers inside one CRUD application with one team. A job queue or a function call does the same work.
- **Distributed monolith.** Services that must all be deployed together because every request crosses four of them through events.
- **Event soup.** Long chains of reactions with no single description of the flow; nobody can say what happens after `OrderPlaced`.
- **Generic events.** `OrderUpdated` with the whole order, forcing every consumer to diff and guess what happened.
- **Chatty or thin-to-useless events.** An event with only an ID, so every consumer calls back and the producer is hit by a storm of reads. Or the reverse: the entire aggregate, including private fields.
- **Shared database behind the events.** Consumers read the producer's tables "because it is faster"; the events decouple nothing.
- **Unmonitored dead letters.** Failed messages pile up for months; orders silently never ship.
- **Infinite retry.** A poison message retried forever at full speed, blocking the partition.
- **Events instead of a transaction.** Splitting two writes to the same database across an event to "be event-driven", gaining eventual consistency for nothing.
- **Event sourcing by accident.** Treating the broker's log as the system of record without having decided to.

## 9. Exceptions

- **Loss-tolerant notifications** (cache hints, live dashboard updates, metrics-like streams) may be published without an outbox and consumed without deduplication; say so where they are published.
- **Broker-provided transactions or exactly-once features** may replace parts of the outbox or deduplication when the whole effect stays inside that broker's guarantee. Effects outside it (a database write, an email) still need MSG-01 and MSG-02.
- **Framework job queues** used inside one application are background processing, not EDA. Follow [background-processing](../10-performance-and-reliability/background-processing.md); MSG-02 and MSG-06 still describe good behaviour for handlers.
- **Third-party message formats** (a partner's queue, a platform's event format) are accepted as they are at the adapter and translated to internal contracts.
- **Existing systems** with direct dual writes: record it as debt (see [technical-debt](../07-quality-and-maintainability/technical-debt.md)) and move to an outbox when the affected flow is next changed.

When deviating, name the rule ID and the reason in the change description, and record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] A written reason exists for using asynchronous messaging here, and a simpler option (direct call, transaction, background job, in-process event) was considered. A new broker has an ADR.
- [ ] Each message is clearly an event (past tense, any number of subscribers) or a command (imperative, one handler).
- [ ] Every message has the envelope fields: ID, type, version, occurred-at, producer, correlation ID.
- [ ] State change and message are committed atomically (outbox or equivalent); no save-then-publish.
- [ ] No broker library is imported outside the messaging adapters.
- [ ] Published payloads are designed contracts, contain no internal models, secrets or unneeded personal data, and their schema is in the shared location.
- [ ] Schema changes are additive, or a new version is published in parallel.
- [ ] Each consumer is idempotent (a test delivers the same message twice), acknowledges after commit, and does not depend on ordering it is not guaranteed.
- [ ] Each consumer has bounded retries, a dead-letter destination, an alert on it, and a replay procedure.
- [ ] Multi-step cross-service processes have compensations and timeouts defined.
- [ ] No consumer reads another service's database.
