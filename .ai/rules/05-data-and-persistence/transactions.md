# Transactions and Concurrency Control

> Scope: where transaction boundaries go, how long they last, the unit of work, isolation levels, optimistic and pessimistic concurrency control, deadlocks and retry on conflict. Consistency across services (outbox, sagas) is in messaging-and-events; application-level concurrency is in concurrency-and-parallelism.
> Rule ID prefix: `TXN`
> Related: [orm-guidelines](./orm-guidelines.md), [repositories](../03-components-and-responsibilities/repositories.md), [database-design](./database-design.md), [idempotency](../06-api-and-integration/idempotency.md), [messaging-and-events](../06-api-and-integration/messaging-and-events.md), [concurrency-and-parallelism](../10-performance-and-reliability/concurrency-and-parallelism.md), [resilience-and-retries](../10-performance-and-reliability/resilience-and-retries.md)

## At a glance

- **TXN-01, TXN-02** All writes of one business operation run in one transaction, opened in one visible place at the use case / application service level.
- **TXN-03** Protect every check-then-write (stock, balance, uniqueness) with a constraint, one atomic conditional statement, an optimistic version check or a row lock taken before the read.
- **TXN-04, TXN-05** Concurrently edited entities use a version column unless a pessimistic lock covers the whole cycle. A failed version check is a conflict: reload and retry, or report 409. Never overwrite or ignore it.
- **TXN-06, TXN-11** On any error inside a transaction, roll back and propagate. Never swallow an error in a transaction callback so it commits after a failed step.
- **TXN-07** Lock several rows or tables in a consistent order (for example ascending primary key).
- **TXN-08, TXN-09** Effects that must follow a commit (events, jobs, calls) go through an outbox or job row written in the transaction. Never keep a transaction open across external calls, file processing or user input.
- **TXN-10** Retry after a conflict, deadlock or serialisation failure is bounded, with backoff, re-runs the whole transaction from its first read, and never repeats non-idempotent side effects.
- **TXN-12** Never base a decision or a displayed fact on uncommitted data (`READ UNCOMMITTED`, "no lock" hints).
- **TXN-13, TXN-14** After a failed commit, discard the tracked in-memory objects; never reuse them. Every repository in an operation uses the same transaction or unit of work.
- **TXN-15** No custom Unit of Work class over an ORM that already tracks changes and flushes transactionally, unless the application layer is deliberately kept ORM-free.

## 1. Purpose

Two things go wrong with data when several writes or several users are involved: an operation stops half-way and leaves partial data, or two operations run at once and one silently undoes or contradicts the other. Transactions solve the first; concurrency control solves the second. This file says where to put transaction boundaries, how to keep them short, and how to choose between optimistic and pessimistic control. It applies to every project that writes to a database. SQL is PostgreSQL flavour; default isolation levels and locking syntax differ between databases and that is noted.

## 2. Core Principles

- **One business operation, one transaction.** The boundary matches what the user sees as one action: placing an order either happened entirely or not at all.
- **The use case owns the boundary.** Only the code that knows the whole operation knows where it starts and ends. Not the controller, not the repository.
- **Transactions are short.** A transaction holds locks and a connection. Its duration should be database work only, measured in milliseconds.
- **A database transaction covers one database.** It cannot roll back an email, a card charge or a message to a broker. Those need a different technique.
- **Concurrent users are the normal case.** Any read-then-write sequence is a race unless something prevents it: a constraint, an atomic statement, a version check or a lock.
- **Choose the cheapest mechanism that is correct.** Constraint or atomic statement first, optimistic versioning next, locks when contention is real.

## 3. Mandatory Rules

**MUST**

- **TXN-01** All writes belonging to one business operation MUST run in a single transaction that either commits them all or rolls them all back, because partial state (an order without lines, stock reduced without an order) is corrupt data.
- **TXN-02** The transaction boundary MUST be set at the use case / application service level, in one visible place per operation, because repositories cannot know what else belongs to the operation and controllers should not know about persistence.
- **TXN-03** A decision that depends on current data followed by a write based on it (check stock then decrement, check balance then debit, check uniqueness then insert) MUST be protected against concurrent execution by one of: a database constraint, a single atomic conditional statement, an optimistic version check, or a row lock taken before the read, because otherwise two concurrent requests both pass the check and both write (lost update, overselling, duplicates).
- **TXN-04** An entity that users or processes can edit concurrently through a read-modify-write cycle MUST use optimistic concurrency control (a version column or equivalent checked on update) unless a pessimistic lock is held for the whole cycle, because without it the last writer silently overwrites the other's changes.
- **TXN-05** When an optimistic check fails, the code MUST treat it as a conflict: reload and retry the whole operation when it is safe and automatic, or report a conflict to the caller (HTTP 409 for APIs); it MUST NOT overwrite regardless or ignore the failed update, because both reintroduce the lost update the check detected.
- **TXN-06** On any error inside a transaction, the transaction MUST be rolled back and the error propagated, because continuing after a failed statement commits a partial operation (and in some databases the transaction is already unusable).
- **TXN-07** Code that locks several rows or tables MUST acquire the locks in a consistent order (for example ascending primary key), because two transactions locking the same rows in opposite orders deadlock.
- **TXN-08** A side effect that must happen if and only if the transaction commits (publishing an event, enqueuing a job, calling another service) MUST be made reliable by writing an outbox or job record inside the transaction and delivering it afterwards, because doing the effect before commit risks an effect without the data, and after commit risks data without the effect. See [messaging-and-events](../06-api-and-integration/messaging-and-events.md).
- **TXN-13** When a commit fails, the in-memory objects the session or unit of work tracked MUST be discarded, not reused, because after the rollback they no longer match the database and saving them again writes wrong data.
- **TXN-14** Every repository taking part in an operation MUST use the same transaction or unit of work as the others, because two repositories on two connections are two transactions, and one can commit while the other rolls back.

**MUST NOT**

- **TXN-09** A transaction MUST NOT stay open across calls to external systems (HTTP APIs, payment providers, email, message brokers), file processing, or waiting for user input, because locks and a pooled connection are held for the duration of something the database cannot control, and the external effect cannot be rolled back anyway.
- **TXN-10** Automatic retry of a transaction after a conflict, deadlock or serialisation failure MUST NOT re-run non-idempotent side effects, and MUST be bounded (a small number of attempts with backoff), because unbounded or unsafe retries turn a conflict into duplicates or a retry storm. Re-run the whole transaction from its first read, not just the failed statement.
- **TXN-11** Errors MUST NOT be caught and swallowed inside a transaction callback in a way that lets it commit after a failed step, because the transaction mechanism only rolls back when it sees the failure.
- **TXN-12** Code MUST NOT rely on reading uncommitted data (`READ UNCOMMITTED`, "no lock" hints) for anything that feeds a decision or is shown as fact, because that data may never be committed.
- **TXN-15** You MUST NOT build a custom Unit of Work class on top of an ORM that already provides change tracking and transactional flush, unless the application layer is deliberately kept free of the ORM (section 5), because the wrapper duplicates the ORM's job and usually exposes less of it, incorrectly.

**SHOULD**

- Transactions SHOULD do their reading of unrelated data, validation and computation before they begin, and contain only the statements that must be atomic.
- You SHOULD prefer an atomic conditional statement (`UPDATE … SET stock = stock - $1 WHERE id = $2 AND stock >= $1`) to a read followed by a write whenever the rule fits in one statement.
- You SHOULD use the database's default isolation level unless a specific anomaly must be prevented, and document the reason where a stricter level is set.
- Read-only operations that need a consistent view over several queries SHOULD run in a read-only transaction; single-query reads need no explicit transaction.
- APIs that accept updates to versioned resources SHOULD carry the version from read to write (an `ETag` / `If-Match` header or a `version` field); see [api-design](../06-api-and-integration/api-design.md).
- With a change-tracking ORM, you SHOULD let it order the inserts, updates and deletes, and flush mid-operation only to obtain a generated ID.

**SHOULD NOT**

- You SHOULD NOT nest transactions expecting independent commits. An inner "transaction" is usually a savepoint or joins the outer one; know which your framework does.
- You SHOULD NOT take pessimistic locks for the duration of user think-time (opening an edit screen). Use optimistic versioning there.
- You SHOULD NOT wrap a single write statement in explicit transaction ceremony; it is already atomic.
- You SHOULD NOT use distributed (two-phase commit) transactions across services or databases; use the outbox and compensating actions.
- A unit of work SHOULD NOT be injected into entities or domain services. They change state; the use case commits.
- A unit of work interface SHOULD NOT expose every repository in the system as a property. That turns it into a service locator and couples every use case to every aggregate.

**MAY**

- A project that hides persistence behind interfaces MAY define a one-method `TransactionRunner` interface (section 5), so use cases state the boundary without importing the ORM.
- You MAY use `SERIALIZABLE` isolation for operations whose invariants span rows you cannot lock individually, provided the retry on serialisation failure in TXN-10 is in place.
- You MAY commit deliberately separate transactions for records that must survive a rollback (an audit entry, a failed payment attempt).

## 4. Responsibilities

| Component | Transaction responsibility |
| --- | --- |
| Controller / handler | None. It calls the use case. |
| Use case / application service | Opens and closes the transaction; decides what is inside; handles conflict (retry or report). |
| Repository / data access | Runs statements on the transaction it is given; performs the version check or lock; never commits. |
| Entity | Protects its invariants in memory; carries the version. |
| Database | Atomicity, isolation, constraints, deadlock detection. |
| After-commit machinery (outbox relay, event dispatcher) | Delivers effects once the data is committed; see [observer-and-events](../04-design-patterns/observer-and-events.md). |

## 5. Implementation Guidelines

### The unit of work: which form you need

A unit of work collects the changes of one operation and commits them together. You probably already have one: a change-tracking ORM session is a unit of work. Its scope is one request, job or message (ORM-02 in [orm-guidelines](./orm-guidelines.md)).

| Form | Use when |
| --- | --- |
| **The transaction callback** of the driver or ORM: `db.transaction(async (tx) => { … })`. Called in the use case; pass `tx` to the code that writes. | The default. Nothing else is needed. |
| **The ORM's own session.** Load entities, change them, commit once. Know what it tracks and when it flushes by itself; a failed flush leaves the session unusable (TXN-13). | The ORM tracks changes and the application layer may use it |
| **A `TransactionRunner` interface** with one method that runs a callback, implemented in infrastructure so that all repositories in the callback share the transaction (TXN-14). | The application layer must not import the ORM (a Clean Architecture module), or a raw driver has no helper of its own |

Do not add an explicit unit of work for single-statement operations, or a class whose `commit()` only calls the ORM's `commit()`. A unit of work cannot make writes to two databases or services atomic; that needs an outbox or a saga ([messaging-and-events](../06-api-and-integration/messaging-and-events.md)).

Domain events raised inside the operation: handlers that must be atomic with the change run before commit in the same transaction, everything else after a successful commit ([observer-and-events](../04-design-patterns/observer-and-events.md)).

### Keeping transactions short around external calls

Restructure "load → call provider → save" into three phases:

1. **Transaction 1**: validate, write the intent (`payment` row with status `pending`, and an idempotency key), commit.
2. **No transaction**: call the provider with that idempotency key ([idempotency](../06-api-and-integration/idempotency.md)).
3. **Transaction 2**: record the outcome (`captured` / `declined`), update the order, commit.

A crash between phases leaves a `pending` row that a reconciliation job resolves by asking the provider. This is more code than one transaction, and it is the only version that is correct.

### Isolation levels

| Level | Prevents | Still possible | Notes |
| --- | --- | --- | --- |
| Read committed | Dirty reads | Non-repeatable reads, phantoms, lost updates in read-modify-write | Default in PostgreSQL, SQL Server, Oracle. Fine for most work combined with TXN-03. |
| Repeatable read / snapshot | The above plus non-repeatable reads | Write skew (two transactions each read, each write a different row, together break a rule) | Default in MySQL InnoDB. In PostgreSQL a conflicting update fails with a serialisation error: retry. |
| Serializable | All anomalies | Nothing, but transactions fail and must be retried | Highest cost. Use for narrow, critical operations. |

Do not raise the isolation level globally to fix one race. Fix the race with the tools below.

### Concurrency control: the options

| Mechanism | How | Use when | Cost |
| --- | --- | --- | --- |
| **Constraint** | `UNIQUE`, `CHECK (stock >= 0)`, foreign key | The rule can be stated on the row or a set of columns | None. Always first choice. Translate the violation into a domain error. |
| **Atomic conditional statement** | `UPDATE … WHERE <condition>`; check affected-row count | The rule fits one statement (counters, stock, state transitions: `WHERE status = 'paid'`) | None. No retry needed; zero rows means "condition not met". |
| **Optimistic (version column)** | Read the row with its `version`; `UPDATE … SET version = version + 1 WHERE id = $1 AND version = $2`; zero rows affected means someone else changed it | Read-modify-write on an entity or aggregate; conflicts are uncommon; user edit forms | A conflict path to handle (TXN-05). No locks held. |
| **Pessimistic (row lock)** | `SELECT … FOR UPDATE` inside the transaction, then decide and write | Conflicts are frequent and retries would be wasteful or unfair (allocating the last items, sequential numbering, queue workers with `FOR UPDATE SKIP LOCKED`) | Other writers wait; deadlock risk (TXN-07); needs short transactions and a lock timeout. |
| **Serializable isolation** | Database detects conflicting transactions | Invariant spans rows that do not exist yet or cannot be enumerated (no overlapping bookings) | Retries; throughput. |

Optimistic details: version the aggregate root, and bump it when any owned child changes, so that two edits to different lines of one order still conflict. Most ORMs support a version column natively; use it. A set-based statement that bypasses the ORM must bump the version itself ([orm-guidelines](./orm-guidelines.md)).

Pessimistic details: lock the minimum (rows, not tables), always inside a transaction, with a lock timeout so a stuck holder produces an error instead of a pile-up. `FOR UPDATE NOWAIT` and `SKIP LOCKED` are PostgreSQL, MySQL 8 and Oracle syntax; SQL Server uses locking hints.

### Deadlocks and retries

The database resolves a deadlock by aborting one transaction with a specific error. Treat deadlock and serialisation-failure errors as retryable: roll back, wait briefly with jitter, re-run the whole use-case transaction, at most a few times, then surface the error. Reduce their frequency with TXN-07 and short transactions. General retry policy is owned by [resilience-and-retries](../10-performance-and-reliability/resilience-and-retries.md).

### Declarative transactions

Framework annotations or decorators that wrap a method in a transaction are fine and are the idiom in several frameworks. Apply them at the use-case level (TXN-02), know the propagation behaviour when one annotated method calls another, and remember that an annotation makes it easy to wrap an external call by accident (TXN-09).

## 6. Decision Criteria

```text
Does the operation perform more than one write?
├─ no  → no explicit transaction. (Still check: is it a read-then-write race? See below.)
└─ yes → one transaction at the use-case level. Any external call inside?
         ├─ yes → split: intent → call → outcome, with idempotency and an outbox.
         └─ no  → done.

Is there a decision based on data another request could change?
├─ no  → nothing more.
└─ yes → Can a constraint express the rule?            → constraint. Stop.
         Can one conditional statement do check+write? → atomic statement. Stop.
         Is it read-modify-write of one aggregate,
         conflicts uncommon?                           → optimistic version. Stop.
         Are conflicts frequent, or must requests queue
         for a scarce resource?                        → SELECT … FOR UPDATE, ordered, short.
         Does the rule span rows you cannot lock?      → SERIALIZABLE + retry, or a lock
                                                         on a parent row that represents the set.
```

A small CRUD project typically needs: a transaction around multi-write operations, unique constraints, and a version column on the few entities users edit concurrently. It does not need serialisable isolation, lock hierarchies or sagas.

## 7. Recommended Examples

```ts
// Correct: atomic conditional statement. No oversell, no lock held across statements.
export async function reserveStock(tx: Transaction, productId: string, quantity: number): Promise<void> {
  const result = await tx.execute(
    `UPDATE products SET stock = stock - $1 WHERE id = $2 AND stock >= $1`,
    [quantity, productId],
  );
  if (result.rowCount === 0) throw new InsufficientStockError(productId);
}
```

```ts
// Correct: optimistic concurrency on an aggregate, with a conflict the caller can handle.
export class SqlOrderRepository implements OrderRepository {
  async save(order: Order): Promise<void> {
    const result = await this.tx.execute(
      `UPDATE orders
          SET status = $1, total_cents = $2, version = version + 1
        WHERE id = $3 AND version = $4`,
      [order.status, order.totalCents, order.id, order.version],
    );
    if (result.rowCount === 0) throw new ConcurrentModificationError('Order', order.id);
    await replaceOrderLines(this.tx, order);
  }
}

// Use case: boundary in one place; bounded retry of the whole operation.
export class AddOrderLine {
  async execute(cmd: AddOrderLineCommand): Promise<void> {
    await retryOnConflict(3, () =>
      this.tx.run(async ({ orders }) => {
        const order = await orders.findById(cmd.orderId);   // fresh read on every attempt
        if (!order) throw new OrderNotFoundError(cmd.orderId);
        order.addLine(cmd.productId, cmd.quantity, cmd.unitPrice);
        await orders.save(order);
      }),
    );
  }
}
```

```ts
// Correct: a one-method interface for an application layer that does not import the ORM.
export interface TransactionRunner {
  run<T>(work: (repos: { orders: OrderRepository; stock: StockRepository }) => Promise<T>): Promise<T>;
}

export class PlaceOrder {
  constructor(private readonly tx: TransactionRunner) {}

  async execute(cmd: PlaceOrderCommand): Promise<OrderId> {
    return this.tx.run(async ({ orders, stock }) => {
      const order = Order.place(cmd.customerId, cmd.lines);
      await stock.reserve(order.lines);         // throws InsufficientStockError → everything rolls back
      await orders.save(order);
      return order.id;                          // commit happens when the callback returns
    });
  }
}
```

`repos` holds what this module's use cases need, not the whole system, and both repositories are bound to one transaction (TXN-14).

```sql
-- Correct: pessimistic lock for gap-free invoice numbers (PostgreSQL)
BEGIN;
SELECT last_number FROM invoice_sequences WHERE country = 'AL' FOR UPDATE;
UPDATE invoice_sequences SET last_number = last_number + 1 WHERE country = 'AL';
INSERT INTO invoices (number, order_id, issued_on) VALUES ('AL-000124', $1, current_date);
COMMIT;
```

Numbering must be sequential with no gaps, so requests must queue; that is what the row lock does. The transaction contains three fast statements and nothing else.

## 8. Anti-Patterns

```ts
// Incorrect: check-then-act with no protection.
const product = await orm.products.findUnique({ where: { id } });
if (product.stock < quantity) throw new InsufficientStockError(id);
await orm.products.update({ where: { id }, data: { stock: product.stock - quantity } });
```

Two requests for the last item both read `stock = 1`, both pass, both write `0`. Two orders, one item. Breaks TXN-03. Wrapping these lines in a read-committed transaction does not fix it.

```ts
// Incorrect: external call inside the transaction, and a swallowed error.
await db.transaction(async (tx) => {
  await insertOrder(tx, order);
  try {
    await paymentGateway.charge(order.id, order.total, token);   // TXN-09
  } catch (e) {
    logger.warn('payment failed', e);                            // TXN-11: commits anyway
  }
  await sendConfirmationEmail(order);                            // before commit; cannot be undone
});
```

```ts
// Incorrect: wrapping the ORM's unit of work (TXN-15).
class UnitOfWork {
  constructor(private readonly session: OrmSession) {}
  get orders() { return new GenericRepository<Order>(this.session); }
  get customers() { return new GenericRepository<Customer>(this.session); }
  // …one property per entity in the system
  async commit() { await this.session.commit(); }
}
```

`session` already tracked changes and already had `commit()`. The class must be edited for every new entity and gives each use case access to every table. Delete it and use the session.

**Other forms:**

- A transaction opened in the controller and passed through every layer; or one opened in each repository method (TXN-02).
- A repository that commits inside `save` while the use case still has stock to reserve (REPO-07 in [repositories](../03-components-and-responsibilities/repositories.md)).
- Two repositories each constructed with their own connection (TXN-14).
- Catching a commit error, changing the same entities and committing again on the same session (TXN-13).
- Last-write-wins on a customer profile edited by the customer and by support at once (TXN-04).
- Catching the optimistic lock error and saving again without reloading (TXN-05).
- Locking order 7 then order 9 in one code path, and 9 then 7 in another (TXN-07).
- Publishing `OrderPlaced` to a broker and then committing, or committing and then publishing with no outbox (TXN-08).
- Retrying a failed transaction that already sent an email (TXN-10).
- `SERIALIZABLE` set globally "for safety", with no retry logic, producing random failures.
- A lock taken when the user opens a form and released when they save, or never.
- A long report running inside a write transaction.

## 9. Exceptions

- **Bulk imports and batch jobs** commit per batch, not once, and must be restartable; a single multi-hour transaction is worse than partial progress that can resume. See [background-processing](../10-performance-and-reliability/background-processing.md).
- **Deliberately separate transactions.** An audit record or a "payment attempt failed" row that must survive the rollback of the main operation is written in its own transaction on purpose. Say so in a comment at that line.
- **Counters and statistics where exactness does not matter** (view counts) may use last-write-wins or eventual updates. Say so in a comment.
- **Last-write-wins by product decision** for a low-stakes field (a UI preference) is acceptable when recorded; TXN-04 targets business data.
- **Databases without multi-statement transactions** (some key-value and document stores): use their atomic single-document operations and conditional writes, design aggregates to fit one document, and record the limits in an ADR.

Name the rule ID and the reason when deviating; record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] Each multi-write operation runs in exactly one transaction, opened in the use case.
- [ ] I used the ORM's or driver's own transaction mechanism, and wrapped it only if the application layer is kept ORM-free.
- [ ] All repositories in an operation share its transaction, and nothing reuses tracked objects after a failed commit.
- [ ] No external call, file processing or wait happens inside a transaction.
- [ ] Every read-then-write decision is protected by a constraint, an atomic statement, a version check or a lock.
- [ ] Concurrently edited entities have a version column, and the conflict is retried or reported, never ignored.
- [ ] No error is swallowed inside a transaction callback.
- [ ] Multi-row locks are taken in a consistent order, with a lock timeout.
- [ ] Effects that must follow a commit go through an outbox or a job row written in the transaction.
- [ ] Retries are bounded, re-run the whole transaction, and repeat no non-idempotent effect.
- [ ] Any non-default isolation level has a written reason and retry handling.
