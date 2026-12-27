# Observer and In-Process Domain Events

> Scope: the Observer pattern and domain events raised and handled inside one process. Messages between processes, brokers, the outbox and Event-Driven Architecture belong to messaging-and-events.
> Rule ID prefix: `DOMEVT`
> Related: [messaging-and-events](../06-api-and-integration/messaging-and-events.md), [architectural-decisions](../01-architecture/architectural-decisions.md), [transactions](../05-data-and-persistence/transactions.md), [modular-monolith](../01-architecture/modular-monolith.md), [background-processing](../10-performance-and-reliability/background-processing.md), [pattern-selection](./pattern-selection.md)

## At a glance

- **DOMEVT-01, DOMEVT-04** Name events as past-tense business facts (`OrderPlaced`) and make them immutable. Payloads carry IDs, amounts and occurrence time, never live entities, ORM models or open connections.
- **DOMEVT-02** Handlers with effects outside the database transaction (email, HTTP, broker, non-transactional enqueue) run only after the transaction commits.
- **DOMEVT-03** A reaction that must not be lost never relies on an in-memory after-commit handler alone. Write a transactional outbox row or persistent job in the same transaction.
- **DOMEVT-05** The dispatcher catches each handler's failure, logs it with event and handler name, and isolates it from the other after-commit handlers.
- **DOMEVT-06** A step required for the operation to be correct is a direct call in the use case, never an event handler in the same module.
- **DOMEVT-07, DOMEVT-08** Handlers never depend on the run order of other handlers of the same event. Never use an event to get a result back from another component.

## 1. Purpose

**Problem it solves.** After a business action, other things must happen that are not part of the action itself: when an order is placed, send a confirmation email, award loyalty points, update the sales dashboard. If `PlaceOrder` calls each of those directly, it grows with every new reaction, it depends on modules that have nothing to do with placing orders, and one module cannot add a reaction without editing another module's use case.

A domain event states a fact in the past tense (`OrderPlaced`). The code that did the action raises it. Any number of handlers subscribe and react. The publisher does not know them.

**Simplest alternative.** Call the next step directly from the use case, in order:

```ts
await orders.save(order);
await confirmationEmail.send(order);
```

This is easier to read, to debug and to step through, and the order of execution is on the page. It is the right choice while there are one or two reactions in the same module. Whether to introduce an event at all is decided in [architectural-decisions](../01-architecture/architectural-decisions.md); this file covers how in-process events work once you do.

## 2. Core Principles

- **An event is a fact that already happened.** Named in the past tense, immutable, carrying the data that describes what happened. It is not a request (`SendEmail`) and handlers cannot veto it.
- **Events buy decoupling and cost visibility.** You can no longer read one function and see everything that happens when an order is placed. Use them where the decoupling is worth that.
- **Core steps are not side effects.** If the business operation is not complete without a step (reserving stock when placing an order), that step is a direct call in the use case, not a handler that might not be registered.
- **Handlers are independent.** No handler relies on another having run, or on running in a particular order.
- **"In-process" means "not durable".** If the process dies after commit and before a handler runs, that reaction is lost. Reactions that must not be lost need the outbox or a job queue.

## 3. Mandatory Rules

**MUST**

- **DOMEVT-01** An event MUST be named as a past-tense fact in business language (`OrderPlaced`, `PaymentCaptured`, `ShipmentDispatched`) and MUST be immutable, because handlers run later and elsewhere, and an event that can be changed, or that is phrased as a command, makes the publisher responsible for what handlers do.
- **DOMEVT-02** Handlers with effects outside the database transaction (email, HTTP calls, publishing to a broker, enqueuing work that is not transactional) MUST run only after the transaction that produced the event has committed, because otherwise a rollback leaves a confirmation email sent for an order that does not exist.
- **DOMEVT-03** A reaction that must not be lost (creating the invoice for a paid order, notifying the warehouse) MUST NOT depend on an in-memory, after-commit handler alone; it MUST be made durable through a transactional outbox or a persistent job written in the same transaction, because a crash between commit and handler loses the event with no trace. The outbox is described in [messaging-and-events](../06-api-and-integration/messaging-and-events.md).
- **DOMEVT-04** An event's payload MUST carry the identifiers and facts a handler needs to act (IDs, amounts, the time it occurred) and MUST NOT carry live entities, ORM models or open connections, because handlers may run after the unit of work is closed and a lazy-loading entity then fails or reads different data.
- **DOMEVT-05** Each handler's failure MUST be caught at the dispatcher, logged with the event name and handler name, and isolated from the other after-commit handlers, because one failing email must not stop loyalty points from being awarded, and must not be reported to the customer as a failed order that in fact succeeded.

**MUST NOT**

- **DOMEVT-06** A step that is required for the business operation to be correct MUST NOT be implemented as an event handler in the same module, because the use case then reads as complete while its essential behaviour depends on a registration elsewhere.
- **DOMEVT-07** Handlers MUST NOT depend on the order in which handlers of the same event run, because dispatch order is an implementation detail of the dispatcher and changes with registration order. If B must follow A, make it one handler or have A raise its own event.
- **DOMEVT-08** Events MUST NOT be used to get a result back from another component (raise an event, then read a field a handler set), because that is a hidden function call with none of a function call's guarantees.

**SHOULD**

- Events SHOULD be raised by the aggregate or use case that made the change, and dispatched by infrastructure around the transaction, not dispatched from inside entities.
- Handlers SHOULD be small, do one thing, and be idempotent when they can be re-run.
- You SHOULD use the framework's event dispatcher when it has one, instead of writing your own (PATSEL-07 in [pattern-selection](./pattern-selection.md)).
- Slow handlers (email, PDF generation) SHOULD enqueue a background job instead of doing the work inline; see [background-processing](../10-performance-and-reliability/background-processing.md).

**SHOULD NOT**

- A handler SHOULD NOT raise an event that leads back to itself; keep event chains shallow (two levels is a warning sign).
- You SHOULD NOT define events that no handler listens to "for later".
- A small project SHOULD NOT introduce domain events at all until the tree [Should I introduce an event?](../01-architecture/architectural-decisions.md#should-i-introduce-an-event) gives a yes: a use case has several unrelated side effects, or a second module needs to react.

**MAY**

- A handler MAY run before commit, inside the same transaction, when its change must be atomic with the original change (updating a denormalised total in the same database). Mark such handlers clearly.

## 4. Responsibilities

| Part | Does | Does not |
| --- | --- | --- |
| Aggregate / use case | Records that something happened (`order.pullEvents()` returns `OrderPlaced`) | Know the handlers; perform the side effects |
| Dispatcher | Delivers events to handlers at the right time relative to commit; isolates failures | Contain business logic |
| Handler | One reaction to one event | Decide whether the original action was valid; depend on other handlers |
| Event | Describes the fact with plain data | Carry behaviour, entities or services |

In-process events are also the normal way for modules of a modular monolith to react to each other without direct dependencies. Which events a module makes public is part of its contract; see [modular-monolith](../01-architecture/modular-monolith.md).

## 5. Implementation Guidelines

**Raising.** The aggregate collects events in a list as its methods run; the use case (or the repository on save) hands them to the dispatcher. This keeps entities free of infrastructure.

**Timing.** Two phases, and every handler belongs to exactly one:

| Phase | Runs | Use for | On failure |
| --- | --- | --- | --- |
| Before commit | Inside the use case's transaction | Changes in the same database that must be atomic with the original | The whole operation rolls back |
| After commit | After the transaction succeeded | Email, external calls, cache invalidation, enqueuing jobs | Logged and isolated (DOMEVT-05); the operation stays successful |

**Durability ladder.** Pick the lowest rung that is safe for the reaction:

1. After-commit in-memory handler: acceptable loss (a cache refresh, a metrics counter).
2. Handler that writes a job or outbox row inside the transaction, processed afterwards with retries: must-not-lose reactions.
3. Cross-process message through a broker: another service needs to know. Owned by [messaging-and-events](../06-api-and-integration/messaging-and-events.md).

**Naming and location.**

```text
src/orders/
├─ domain/
│  ├─ order.ts
│  └─ events/order-placed.ts                    # the event: plain immutable data
├─ application/place-order.ts                   # raises it
src/notifications/
└─ application/handlers/
   └─ send-order-confirmation-on-order-placed.ts  # handler named <reaction>On<Event>
```

The plain Observer pattern (an object keeping a list of callbacks and notifying them) is the same idea at object scale. Use it for UI state or a local component; for business events use the dispatcher described here.

## 6. Decision Criteria

```text
Must the step happen for the operation to be correct?
├─ yes → direct call in the use case. Not an event. Stop.              (DOMEVT-06)
└─ no  → Is the reaction in another process / service?
         ├─ yes → cross-process message; see messaging-and-events. Stop.
         └─ no  → Is it the only reaction, in the same module?
                  ├─ yes → direct call after the main work. Stop.
                  └─ no  → (another module reacts, or several unrelated reactions)
                           in-process domain event.
                           Must the reaction never be lost?
                           ├─ yes → job / outbox row written in the transaction.
                           └─ no  → after-commit handler.
```

**Use events when** another module must react and the publishing module should not depend on it; a use case is accumulating unrelated side effects; or reactions are added and removed over time without changes to the core action.

**Do not use events when** there is one reaction; the "reaction" is the next step of the same workflow; you need the reaction's result; the order of steps matters; or the flow would become impossible to follow from the use case ("where does the invoice get created?").

## 7. Recommended Examples

```ts
// Correct: the event is plain, immutable, past tense.
export class OrderPlaced {
  constructor(
    readonly orderId: OrderId,
    readonly customerId: CustomerId,
    readonly totalCents: number,
    readonly occurredAt: Date,
  ) {}
}

// The aggregate records it.
export class Order {
  private events: object[] = [];

  static place(id: OrderId, customerId: CustomerId, lines: OrderLine[], now: Date): Order {
    const order = new Order(id, customerId, lines, 'pending', now);
    order.events.push(new OrderPlaced(id, customerId, order.totalCents(), now));
    return order;
  }

  pullEvents(): object[] {
    const events = this.events;
    this.events = [];
    return events;
  }
}
```

```ts
// Correct: required steps are direct calls; reactions run inside the transaction and write durable job rows.
export class PlaceOrder {
  constructor(
    private readonly tx: TransactionRunner,
    private readonly events: EventDispatcher,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  async execute(cmd: PlaceOrderCommand): Promise<OrderId> {
    const order = await this.tx.run(async (unit) => {
      const placed = Order.place(this.ids.next(), cmd.customerId, cmd.lines, this.clock.now());
      await unit.stock.reserve(placed.lines);     // required: direct call, same transaction
      await unit.orders.save(placed);
      await this.events.dispatch(placed.pullEvents(), unit);   // handlers write only to this transaction
      return placed;
    });
    return order.id;
  }
}

// In the notifications module: knows about OrderPlaced, not about PlaceOrder.
export class SendOrderConfirmationOnOrderPlaced {
  async handle(event: OrderPlaced, unit: TransactionScope): Promise<void> {
    // A job row in the same transaction: committed with the order or not at all (DOMEVT-03).
    // A worker sends the email after commit.
    await unit.jobs.add('send-order-confirmation', { orderId: event.orderId });
  }
}
```

## 8. Anti-Patterns

**The pattern where it was not needed.**

```ts
// Incorrect: one reaction, same module, and the workflow now hides in a handler.
class PlaceOrder {
  async execute(cmd: PlaceOrderCommand) {
    const order = Order.place(/* … */);
    await this.orders.save(order);
    await this.events.dispatch(new OrderPlaced(order.id));
  }
}
class ReserveStockOnOrderPlaced {            // the only handler, and a required step
  async handle(e: OrderPlaced) { await this.stock.reserveForOrder(e.orderId); }
}
```

Reserving stock is part of placing an order. Reading `PlaceOrder` no longer shows it, and if the handler is not registered, orders are accepted for stock that is not reserved. Breaks DOMEVT-06. Call `stock.reserve` directly.

**Side effect before commit.**

```ts
// Incorrect
await this.tx.run(async ({ orders }) => {
  await orders.save(order);
  await this.mailer.sendConfirmation(order);   // sent
  await this.payments.record(order);           // throws → rollback; the email is already out
});
```

Breaks DOMEVT-02.

**Event as a hidden call.**

```ts
// Incorrect
const event = new PriceRequested(order);
await this.events.dispatch(event);
return event.calculatedPrice;      // some handler is expected to have set it
```

Breaks DOMEVT-08 and DOMEVT-01. Call the pricing function.

**Other forms:** `OrderEvent` with a `type` string and an untyped payload; passing the `Order` entity in the event (DOMEVT-04); handler B reading a row handler A wrote (DOMEVT-07); a must-not-lose invoice created in an in-memory after-commit handler (DOMEVT-03); an event for every setter (`OrderNoteChanged`) with no handler; chains of five events where nobody can say what placing an order does.

## 9. Exceptions

- **Framework model hooks** (ORM lifecycle callbacks such as "after save") are a form of observer. They MAY be used for purely technical concerns (timestamps, search-index updates). Business reactions should use explicit events, because lifecycle hooks fire on every save, including imports and fixes, and are hard to see. Details are in the technology files.
- **Audit trails** that must be atomic with the change are written before commit in the same transaction, by a before-commit handler or directly.
- **Tests** may use a synchronous in-memory dispatcher that runs handlers immediately.

Name the rule ID and the reason when deviating; record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] A direct call was considered, and there is a stated reason it is not enough (another module, or more than one unrelated reaction).
- [ ] No step that the operation needs for correctness is in a handler.
- [ ] Every event is past tense, immutable and carries plain data, not entities.
- [ ] Handlers with external effects run after commit.
- [ ] Reactions that must not be lost are backed by a job or outbox row written in the transaction.
- [ ] A handler failure is logged and does not fail the committed operation or other handlers.
- [ ] No handler depends on another handler's execution or order.
- [ ] Every event has at least one handler, and I can list everything that happens when it is raised.
