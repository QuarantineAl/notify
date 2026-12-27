# Concurrency and Parallelism

> Scope: shared state, race conditions, async pitfalls, locking, and when parallel work is worth it; database isolation levels and optimistic or pessimistic locking mechanics are owned by the transactions file.
> Rule ID prefix: `CONC`
> Related: [transactions](../05-data-and-persistence/transactions.md), [idempotency](../06-api-and-integration/idempotency.md), [resource-management](./resource-management.md), [scalability](./scalability.md), [background-processing](./background-processing.md), [performance-principles](./performance-principles.md)

## At a glance

- **CONC-01** Make every check-then-write on shared data atomic: unique or check constraint, one conditional update, optimistic version check, or a transaction holding a row lock.
- **CONC-02, CONC-03** Await or return every async operation, or hand it off deliberately with its own error handling. Concurrent work over a collection that is not small and fixed uses a concurrency limit.
- **CONC-04, CONC-06** Cross-process locks have an expiry, and the protected work stays correct if the lock expires mid-work. Never rely on an in-process lock to protect a shared store when more than one instance can run.
- **CONC-05** Never store per-request or per-user data in module-level variables, static fields or singleton instance fields.
- **CONC-07, CONC-08** Never run long CPU-bound work or blocking I/O on an event loop; move it to a worker, thread pool or job. Never hold a transaction or row lock open while waiting on another system.

## 1. Purpose

Concurrency bugs pass every test and then lose money in production: two customers buy the last item, a payment is captured twice, an error disappears because nobody awaited it. This file gives the rules that prevent those bugs and the criteria for when running things in parallel is worth the extra risk. It applies to every project, because every web application is concurrent even when its code looks sequential: two requests run at the same time.

## 2. Core Principles

- **Concurrency is not parallelism.** Concurrency is several things in progress at once (two requests interleaving). Parallelism is several things executing at the same instant (two CPU cores). A single-threaded runtime still has races between requests at every `await`.
- **The dangerous pattern is read, decide, write.** Between the read and the write another request can change the data. The fix is to make the three steps one atomic operation, not to hope the window is small.
- **Shared mutable state is the root cause.** Remove the sharing or the mutation and the bug class disappears. Prefer that to adding locks.
- **Let the database arbitrate.** It is the one place every instance shares, and it has constraints, atomic updates, transactions and row locks built for this. An in-memory lock protects one process only.
- **Parallelism is an optimisation.** It follows the same rule as every other optimisation: measure first ([performance-principles](./performance-principles.md)).

## 3. Mandatory Rules

Words carry their RFC 2119 meaning. Every MUST and MUST NOT has an ID and a reason.

**MUST**

- **CONC-01** A check followed by a write on shared data ("is there stock? then decrement", "does this email exist? then insert", "is the order unpaid? then mark paid") MUST be made atomic with one of: a unique or check constraint, a single conditional update, an optimistic version check, or a transaction holding a row lock. Otherwise two concurrent requests both pass the check and both write.
- **CONC-02** Every asynchronous operation MUST be awaited, returned, or deliberately handed off with its own error handling, because an unawaited operation fails silently, can outlive the request, and runs outside the transaction the caller thinks it is in.
- **CONC-03** Running work concurrently over a collection whose size is not small and fixed MUST use a concurrency limit, because starting ten thousand operations at once exhausts connection pools, memory and the other side's rate limit.
- **CONC-04** A lock that spans processes (distributed lock, lease, job lock) MUST have an expiry, and the protected operation MUST remain correct if the lock expires mid-work (idempotent writes or a version check), because a crashed holder otherwise blocks everyone forever and a paused holder otherwise overwrites newer data.

**MUST NOT**

- **CONC-05** Per-request or per-user data MUST NOT be stored in module-level variables, static fields or singleton instance fields, because concurrent requests overwrite each other and one customer sees another's data.
- **CONC-06** Code MUST NOT rely on an in-process lock or mutex to protect data in a shared store when the application can run as more than one instance, because the other instance does not see the lock.
- **CONC-07** A handler in an event-loop or async runtime MUST NOT run long CPU-bound work or blocking I/O on the loop, because every other request waits behind it. Move it to a worker, a thread pool or a background job.
- **CONC-08** Code MUST NOT hold a database transaction or row lock open while waiting on a call to another system (payment gateway, email API), because a slow remote call then holds locks and connections for its whole duration. The alternatives are in [transactions](../05-data-and-persistence/transactions.md).

**SHOULD**

- Shared state SHOULD be avoided first, made immutable second, and synchronised only third.
- When several locks are needed, they SHOULD always be taken in the same order (for example by ascending ID) to avoid deadlock.
- Independent slow I/O calls with a small fixed count SHOULD run concurrently, and the result SHOULD be handled all-or-nothing or per-item on purpose (`all` versus `allSettled` semantics).
- Operations that can be delivered twice SHOULD be idempotent rather than locked. See [idempotency](../06-api-and-integration/idempotency.md).

**SHOULD NOT**

- The agent SHOULD NOT introduce threads, worker pools or parallel collections for CPU work without a profile showing CPU is the bottleneck.
- Sequential code SHOULD NOT be parallelised when the steps depend on each other or must run in one transaction.

**MAY**

- A single-instance application MAY use an in-process mutex to serialise a rarely used operation, when the profile records the single-instance constraint and CONC-01 is still met at the database for anything involving money or stock.

## 4. Responsibilities

| Belongs here | Does not belong here (and where it goes instead) |
| --- | --- |
| Recognising read-decide-write races | Isolation levels, `SELECT … FOR UPDATE`, version columns → [transactions](../05-data-and-persistence/transactions.md) |
| Async and await discipline | Idempotency keys → [idempotency](../06-api-and-integration/idempotency.md) |
| Concurrency limits and when to parallelise | Pool sizing → [resource-management](./resource-management.md) |
| Lock usage rules | Queue workers and job overlap → [background-processing](./background-processing.md) |

## 5. Implementation Guidelines

**Choosing how to make a check-then-write atomic**, simplest first:

| Situation | Tool |
| --- | --- |
| "Must be unique" (email, order number, idempotency key) | Unique constraint; catch the violation and translate it |
| "Must not go below zero", "only if status is X" | One conditional update: `UPDATE … SET stock = stock - 1 WHERE id = ? AND stock >= 1`, then check rows affected |
| Edit of a record a human had open (stale screen) | Optimistic version column |
| Multi-step change that must see a stable row | Transaction with a row lock, kept short |
| Work that must run once across instances and is not a row | Distributed lock with expiry, plus an idempotent body |

**Async pitfalls to look for in every change**

- A call to an async function with no `await`, `return` or `.catch`. Enable the linter rule for floating promises where the ecosystem has one.
- `forEach` with an async callback: the loop does not wait and errors are lost. Use `for … of` with `await`, or a limited concurrent map.
- `await` inside a loop when the calls are independent: correct but slow. Batch or limit-parallelise if it matters.
- Blocking calls in async code (synchronous file or crypto APIs, `Thread.sleep`, `.Result` / `.Wait()`, a synchronous driver inside an async handler).
- An unawaited operation started inside a transaction scope.
- Shared objects mutated by concurrent tasks (pushing into one array from parallel callbacks is fine in a single-threaded runtime and a data race in a multi-threaded one).

**When parallelism is worth it**

```text
Is the operation measurably too slow?
├─ no  → keep it sequential. Stop.
└─ yes → Is the time spent waiting on independent I/O calls?
         ├─ yes → Is there a batch form (one query, one bulk endpoint)?
         │        ├─ yes → use the batch form. Stop.
         │        └─ no  → run concurrently with a limit (CONC-03).
         └─ no (CPU) → Can the algorithm be fixed?
                  ├─ yes → fix it. Stop.
                  └─ no  → move to a worker or background job; parallelise there.
```

## 6. Decision Criteria

Use a lock only when all of these are true: the operation cannot be expressed as a constraint or a conditional update; it cannot be made idempotent; and running it twice causes real damage. Otherwise use the simpler tool from the table in section 5.

Small projects need CONC-01, CONC-02 and CONC-05 on every change and almost never need anything else in this file.

## 7. Recommended Examples

```ts
// Correct: the check and the write are one statement. The database decides who gets the last item.
async function reserveStock(productId: string, quantity: number): Promise<void> {
  const updatedRows = await db.execute(
    `UPDATE products SET stock = stock - $2 WHERE id = $1 AND stock >= $2`,
    [productId, quantity],
  );
  if (updatedRows === 0) {
    throw new InsufficientStockError(productId, quantity);
  }
}
```

```ts
// Correct: bounded concurrency over a data-sized collection; failures collected, not lost.
async function resendShipmentNotifications(shipmentIds: string[]): Promise<ResendReport> {
  const results = await mapWithConcurrency(shipmentIds, 5, async (shipmentId) => {
    await shipmentNotifier.notify(shipmentId);
    return shipmentId;
  });
  return ResendReport.from(results); // each result is fulfilled or rejected
}
```

```ts
// Correct: two independent reads, small fixed count, awaited together.
const [customer, openOrders] = await Promise.all([
  customerRepository.getById(customerId),
  orderRepository.findOpenByCustomer(customerId),
]);
```

## 8. Anti-Patterns

```ts
// Incorrect: read, decide, write. Two requests both read stock = 1 and both succeed.
async function reserveStock(productId: string, quantity: number): Promise<void> {
  const product = await productRepository.getById(productId);
  if (product.stock < quantity) {
    throw new InsufficientStockError(productId, quantity);
  }
  product.stock -= quantity;
  await productRepository.save(product);
}
```

Violates CONC-01. The stock ends at 0 with two units sold, or at -1.

```ts
// Incorrect: floating promise and async forEach.
async function placeOrder(command: PlaceOrderCommand): Promise<Order> {
  const order = await orderRepository.save(Order.place(command));
  emailService.sendOrderConfirmation(order);            // not awaited: failure is invisible
  order.lines.forEach(async (line) => {                  // loop does not wait
    await reserveStock(line.productId, line.quantity);   // errors never reach the caller
  });
  return order;                                          // returned before stock is reserved
}
```

Violates CONC-02. The order is confirmed even when stock reservation fails.

```ts
// Incorrect: request data in a singleton.
class InvoiceService {
  private currentCustomer?: Customer; // shared by every concurrent request

  async createInvoice(orderId: string): Promise<Invoice> {
    const order = await this.orders.getById(orderId);
    this.currentCustomer = await this.customers.getById(order.customerId);
    return this.buildInvoice(order); // may read another request's customer
  }
}
```

Violates CONC-05. Pass the customer as an argument.

Other anti-patterns: an in-memory `Set` of "orders being processed" as a lock (CONC-06); `Promise.all` over every customer in the table (CONC-03); a transaction that stays open while the payment gateway is called (CONC-08); a distributed lock with no expiry (CONC-04).

## 9. Exceptions

- Deliberate fire-and-forget is allowed for work whose loss is acceptable (a best-effort metric). It still needs an attached error handler and a comment saying it is intentional. Anything that must not be lost goes to a job queue instead.
- Read-only, immutable module-level data (lookup tables, compiled regular expressions, configuration) is not shared mutable state.
- Request-scoped context mechanisms provided by the runtime or framework are the right place for per-request data and do not violate CONC-05.
- A lasting deviation is recorded in `.ai/project/profile.md` with the rule ID.

## 10. Verification Checklist

- [ ] Every read-decide-write on shared data in the change is atomic by one of the tools in section 5.
- [ ] No async call is left unawaited without an explicit handler and a comment.
- [ ] No `forEach` (or equivalent) with an async callback.
- [ ] Concurrent fan-out over data-sized collections has a limit.
- [ ] No per-request data in module-level, static or singleton state.
- [ ] No transaction or lock is held across a call to another system.
- [ ] Any new lock has an expiry and the work is safe if it runs twice.
- [ ] Where practical, a test runs the critical operation concurrently (two reservations of the last item) and asserts only one wins.
