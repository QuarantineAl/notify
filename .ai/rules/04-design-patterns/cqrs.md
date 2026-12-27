# CQRS (Command Query Responsibility Segregation)

> Scope: CQRS as an architectural approach: what it is, its two forms (light, full), folder structure, boundaries, dependency direction, communication and anti-patterns. The comparison with other data access approaches is in data-access; cross-process messaging used to feed read models is in messaging-and-events.
> Rule ID prefix: `CQRS`
> Related: [data-access](../05-data-and-persistence/data-access.md), [architectural-decisions](../01-architecture/architectural-decisions.md), [messaging-and-events](../06-api-and-integration/messaging-and-events.md), [observer-and-events](./observer-and-events.md), [services-and-use-cases](../03-components-and-responsibilities/services-and-use-cases.md), [clean-architecture](../01-architecture/clean-architecture.md), [repositories](../03-components-and-responsibilities/repositories.md)

## At a glance

- **CQRS-01** A query handler leaves business state unchanged: no inserts, updates, deletes, published events or effectful external calls. Technical records about the read (access logs, metrics) are allowed.
- **CQRS-02, CQRS-05** All state changes go through the command side and its rules. Read models are written only by their projection. Command decisions use write-model data read inside the command's transaction, never a read model.
- **CQRS-03, CQRS-04** With separate read models, the write model stays the source of truth and every read model is rebuildable by a documented, tested procedure. Identify and handle every place a caller can see stale data after a command.
- **CQRS-06** Record full CQRS or event sourcing in an ADR stating the measured problem it solves.
- **CQRS-07** No separate read stores, projections or command/query bus for CRUD features where read shape equals write shape.
- **CQRS-08, CQRS-09** A command never returns query-shaped data from the read side (only an ID, a version, the action's outcome). Query handlers never load full aggregates through write-side repositories to build list or report DTOs.
- **Default:** "CQRS" means light CQRS: commands through the domain model, queries selecting DTOs from the same database; full CQRS only per view, after cheaper fixes fail.

## 1. Purpose

### What it is

CQRS separates the code that **changes** state (commands) from the code that **reads** state (queries). A command (`PlaceOrder`, `CancelOrder`) performs a business action, enforces rules and returns little or nothing. A query (`GetOrderDetails`, `ListCustomerOrders`) returns data and changes nothing. The two sides are allowed to use different models, because they have different needs: writes need invariants and consistency; reads need the shape a screen wants, quickly.

CQRS comes in two forms, light and full, and they are very different in cost. Other texts number them level 1 and level 2; this rule set uses the names only.

| Form | What is separated | Data store | Consistency | Cost |
| --- | --- | --- | --- | --- |
| **None** | Nothing. One service with read and write methods on one model. | One | Immediate | Lowest. Right for CRUD. |
| **Light CQRS** (level 1) | Code only: command handlers use the domain model / repositories; query handlers read the same database directly and return DTOs. | One database, same tables | Immediate | Low. A folder convention and a rule. |
| **Full CQRS** (level 2) | Code and data: queries read from separate read models (tables, views, a search index, another store) that are updated from the write side. | Write model + one or more read models | Usually **eventual**: a read can lag behind a write | High. Projections, lag, rebuilds, monitoring. |

**Event sourcing is a separate decision and is not implied by any of these.** Event sourcing stores the history of events as the source of truth in place of current state. It is often combined with full CQRS because an event-sourced write model needs read models, but light and full CQRS both work with ordinary tables, and nothing in this file asks for event sourcing. Adopting event sourcing requires its own ADR.

When this rule set says "CQRS" without a qualifier in a recommendation, it means **light CQRS**.

### Problem it solves, and the simplest alternative

One model serving both sides gets pulled in two directions: list screens want joins across five tables and computed columns, so entities gain fields and lazy relations that exist only for display; and write rules get tangled with display concerns. **The simplest alternative** is to keep one service and add a query function that selects exactly what the screen needs. If that solves it, stop; you have informally reached most of light CQRS already.

## 2. Core Principles

- **Reads and writes have different jobs.** A write must protect invariants. A read must be fast and shaped for its consumer. One model optimised for both is optimised for neither once the domain is non-trivial.
- **Queries have no rules to bypass.** Reading does not change state, so a query may skip repositories and aggregates and go straight to the database. That is the main practical benefit of light CQRS.
- **Take the lightest form that solves the problem.** Each step adds real cost. Full CQRS adds a distributed-data problem (lag, ordering, rebuilds) to a single application.
- **Apply it per module, not per system.** The order module may benefit while the product-category CRUD module does not. CQRS is never an all-or-nothing project decision.
- **Eventual consistency is a product decision.** If a user can see stale data after their own action, someone responsible for the product must have accepted that, and the UI must handle it.

## 3. Mandatory Rules

**MUST**

- **CQRS-01** A query handler MUST leave business state unchanged: no inserts, updates, deletes, published events or external calls with effects, because callers, caches and retries all assume a read is safe to repeat. Writing technical records about the read itself (access logs, metrics) is allowed.
- **CQRS-02** All state changes MUST go through the command side and its domain rules; the read side's tables, views or indexes MUST NOT be written by anything except the projection that maintains them, because a write that bypasses the command side skips the invariants, and a hand-edited read model can no longer be rebuilt from the source.
- **CQRS-03** With separate read models (full CQRS), the write model MUST remain the single source of truth, and every read model MUST be rebuildable from it by a documented, tested procedure, because projections have bugs and miss messages, and a read model that cannot be rebuilt turns a projection bug into permanent data loss.
- **CQRS-04** With separate read models, every place where a user or caller can observe stale data after a successful command MUST be identified and handled deliberately (return what CQRS-08 allows (the new ID and version) and let the caller show its own submitted data, read that one screen from the write store, show a pending state, or wait for the projection up to a short timeout), because "the order I just placed is not in my list" is reported as a bug and leads to duplicate submissions.
- **CQRS-05** Decisions inside a command handler MUST be made on data read from the write model inside the command's transaction, not from a read model, because the read model may be stale and a decision made on stale stock or balance violates the invariant the command is meant to protect.
- **CQRS-06** Introducing full CQRS or event sourcing MUST be recorded in an ADR stating the measured problem it solves, because it is a costly, hard-to-reverse architectural choice. Use `.ai/templates/architecture-decision-record.md`.

**MUST NOT**

- **CQRS-07** You MUST NOT introduce separate read stores, projections or a command/query bus for CRUD features where the read shape equals the write shape, because every operation then needs a command, a handler, a query, a handler and two models to do what one service method did, with no problem being solved.
- **CQRS-08** A command MUST NOT return query-shaped data assembled from the read side, because that couples the two sides back together. A command MAY return the identifier of what it created, a version, and the result of the action itself (accepted / rejected with reason).
- **CQRS-09** Query handlers MUST NOT load full aggregates through write-side repositories in order to map them to list or report DTOs, because that pulls far more data than needed, causes N+1 queries, and pressures the aggregates to grow display fields. Select the DTO directly.

**SHOULD**

- A medium or large project with real business rules SHOULD use light CQRS inside its rule-heavy modules once read screens need shapes that differ from the write model (section 6): use cases split into commands and queries, queries reading the database directly.
- Query handlers SHOULD return DTOs designed for their consumer and SHOULD select only the columns those DTOs need.
- Commands SHOULD be named as imperative business actions (`CancelOrder`) and queries as questions or `Get`/`List`/`Search` (`ListCustomerOrders`).
- One handler SHOULD handle one command or one query.

**SHOULD NOT**

- You SHOULD NOT add a mediator / bus library only to dispatch commands and queries to handlers that could be injected and called directly. Add it when its pipeline (validation, transactions, logging for every handler) replaces real duplication, or when the framework's convention is to use one.
- Small projects SHOULD NOT adopt CQRS as a structure. A read method and a write method on the same service is fine.

**MAY**

- A query handler MAY use raw SQL, a query builder, database views or the ORM's projection features, whichever gives the clearest and fastest query.
- A module MAY use full CQRS for one or two expensive views (a dashboard, product search) while everything else stays at light CQRS.

## 4. Responsibilities and Boundaries

### Architectural boundaries

| Side | Owns | Allowed to use | Not allowed |
| --- | --- | --- | --- |
| **Command** (write) | Business rules, invariants, transactions, raising domain events | Domain model, repositories, unit of work, write database | Reading from read models to make decisions (CQRS-05); returning screen DTOs (CQRS-08) |
| **Query** (read) | Shaping data for consumers; paging, filtering, sorting | Read-only database access, views, read models, caches | Any state change (CQRS-01); domain entities' mutating methods; write-side repositories for list data (CQRS-09) |
| **Projection** (full CQRS only) | Keeping one read model in step with the write model | Events or change records from the write side; its own read tables | Business decisions; writing to the write model |

Authorisation applies on both sides: a query must filter by what the caller may see just as a command checks what the caller may do. See [authorization](../08-security/authorization.md).

### Dependency direction

```text
            Controllers / API
             │            │
             ▼            ▼
       Command handlers   Query handlers
             │                   │
             ▼                   ▼
   Domain model + repositories   Read access (SQL / views / read models)
             │                   ▲
             ▼                   │
        Write database ──(same tables in light CQRS; projections in full)
```

- Command and query handlers do not depend on each other.
- The domain model depends on neither side's handlers nor on any read DTO.
- Query handlers may depend on infrastructure for reading directly; in a Clean Architecture module this is done through a small read interface per query (`OrderQueries`) implemented in infrastructure, or by treating query handlers as infrastructure-facing application code. Follow what the project's [clean-architecture](../01-architecture/clean-architecture.md) decision says; do not add the interface where the project allows direct reads.
- In full CQRS, the read side depends on the write side's published events or change feed, never the reverse.

## 5. Implementation Guidelines

### Folder structure

Light CQRS inside a feature module:

```text
src/orders/
├─ domain/
│  ├─ order.ts                         # aggregate with rules
│  └─ order-repository.ts              # write-side persistence contract
├─ application/
│  ├─ commands/
│  │  ├─ place-order.ts                # command + handler in one file while small
│  │  └─ cancel-order.ts
│  └─ queries/
│     ├─ get-order-details.ts          # query + handler + result DTO
│     └─ list-customer-orders.ts
├─ infrastructure/
│  └─ sql-order-repository.ts
└─ api/
   └─ orders-controller.ts             # maps HTTP to commands and queries
```

Full CQRS adds, for the views that need it:

```text
src/orders/
├─ read-models/
│  ├─ order-summary-projection.ts      # handles OrderPlaced, OrderShipped … → updates table
│  ├─ order-summary-rebuild.ts         # rebuilds the table from the write model
│  └─ order-summary-queries.ts         # reads the projected table
```

Do not create both structures in advance. A project that keeps use cases in a flat `application/` folder may express light CQRS by naming alone, as long as the rules in section 3 hold.

### Communication

- **Controller → command handler**: a command object with plain data (already input-validated). The handler loads the aggregate through its repository, calls a method on it, saves, and returns an ID or nothing. One transaction per command; see [transactions](../05-data-and-persistence/transactions.md).
- **Controller → query handler**: a query object with parameters, paging and allowed filters. The handler runs one or a few read statements and returns a DTO.
- **Write side → read side, light CQRS**: nothing to do. They share tables, so reads are immediately consistent.
- **Write side → read side, full CQRS**: the command commits its change and its events together (transactional outbox); a projection consumes the events and updates the read model. Projections must be idempotent and tolerate redelivery and out-of-order arrival. Delivery mechanics are owned by [messaging-and-events](../06-api-and-integration/messaging-and-events.md). In a single database, a projection may also run in the same transaction as the command (a before-commit handler, see [observer-and-events](./observer-and-events.md)), which keeps consistency immediate at the cost of slower writes.
- **Direct call or bus**: inject handlers and call them directly by default. A bus changes how handlers are reached, not what CQRS is.

### Moving between forms

1. None → light: move read methods out of the service into query functions that select DTOs directly. No schema change.
2. Light → full for one view: first try an index, a database view, a materialised view or a cache ([query-optimization](../05-data-and-persistence/query-optimization.md), [caching](../05-data-and-persistence/caching.md)). Only if those are not enough, add a projected table or search index for that view, with its rebuild procedure and lag monitoring.

## 6. Decision Criteria

The owner of this decision is [Should I use CQRS?](../01-architecture/architectural-decisions.md#should-i-use-cqrs); the tree below is the same decision with the steps inside it.

```text
Are the module's operations CRUD: the same shape read as written, few rules?
├─ yes → no CQRS. One service or direct ORM use. Stop.
└─ no  → Do read screens need shapes that differ clearly from the write model
         (joins, aggregates, lists across aggregates), or are entities growing
         display-only fields?
         ├─ no  → keep one model. Stop.
         └─ yes → light CQRS in this module: commands via the domain model,
                  queries select DTOs directly from the same database.
                  Is there a MEASURED read problem that indexes, views,
                  materialised views, read replicas and caching did not fix,
                  or a read need the write store cannot serve (full-text search,
                  cross-module reporting)?
                  ├─ no  → stay at light CQRS. Stop.
                  └─ yes → Has the product owner accepted stale reads for that view?
                           ├─ no  → stay at light CQRS; optimise further.
                           └─ yes → full CQRS for that view only. Write the ADR. (CQRS-06)
```

**When to use it**

- Light: modules with real business rules and several read screens; whenever a repository is collecting finder methods that only serve lists.
- Full: read load far above write load with different scaling needs; complex views expensive to compute on demand; search; reporting across modules or services; an event-sourced write model.

**When NOT to use it**

- CRUD or admin modules, small projects, prototypes.
- When the team cannot yet operate projections (monitor lag, rebuild, handle poison messages).
- When users must always read their own writes everywhere and no mitigation is acceptable: stay at light CQRS.
- As a default "enterprise" structure. Full CQRS across a whole application is almost never justified.

## 7. Recommended Examples

Light CQRS.

```ts
// Correct: command side. Rules through the aggregate, one transaction, returns nothing.
export type CancelOrderCommand = { orderId: OrderId; requestedBy: CustomerId; reason: string };

export class CancelOrderHandler {
  constructor(private readonly tx: TransactionRunner) {}

  async handle(cmd: CancelOrderCommand): Promise<void> {
    await this.tx.run(async ({ orders }) => {
      const order = await orders.findById(cmd.orderId);
      if (!order || !order.belongsTo(cmd.requestedBy)) throw new OrderNotFoundError(cmd.orderId);
      order.cancel(cmd.reason);            // throws OrderAlreadyShippedError if not allowed
      await orders.save(order);
    });
  }
}
```

```ts
// Correct: query side. No aggregate, no repository; selects exactly the DTO.
export type ListCustomerOrdersQuery = { customerId: CustomerId; limit: number; after?: string };

export type OrderListItem = {
  orderId: string;
  placedAt: string;
  status: OrderStatus;
  totalCents: number;
  itemCount: number;
};

export class ListCustomerOrdersHandler {
  constructor(private readonly db: ReadDatabase) {}

  async handle(query: ListCustomerOrdersQuery): Promise<OrderListItem[]> {
    return this.db.query<OrderListItem>(
      `SELECT o.id            AS "orderId",
              o.placed_at     AS "placedAt",
              o.status,
              o.total_cents   AS "totalCents",
              (SELECT count(*) FROM order_lines l WHERE l.order_id = o.id) AS "itemCount"
         FROM orders o
        WHERE o.customer_id = $1
          AND ($2::uuid IS NULL OR o.id < $2)
        ORDER BY o.id DESC
        LIMIT $3`,
      [query.customerId, query.after ?? null, Math.min(query.limit, 100)],
    );
  }
}
```

The SQL uses PostgreSQL parameter and cast syntax and assumes time-ordered (UUID version 7) keys so that `ORDER BY o.id DESC` lists newest first. The query filters by `customer_id`, which is also the authorisation boundary for this read.

Full CQRS, for one view: a projection that is idempotent and rebuildable.

```ts
// Correct: projection keyed by order ID; applying the same event twice gives the same row.
export class OrderSummaryProjection {
  constructor(private readonly db: Database) {}

  async onOrderPlaced(event: OrderPlaced): Promise<void> {
    await this.db.execute(
      `INSERT INTO order_summaries (order_id, customer_id, status, total_cents, placed_at)
       VALUES ($1, $2, 'pending', $3, $4)
       ON CONFLICT (order_id) DO NOTHING`,
      [event.orderId, event.customerId, event.totalCents, event.occurredAt],
    );
  }

  async onOrderShipped(event: OrderShipped): Promise<void> {
    await this.db.execute(
      `UPDATE order_summaries SET status = 'shipped', shipped_at = $2
        WHERE order_id = $1 AND (shipped_at IS NULL OR shipped_at < $2)`,
      [event.orderId, event.occurredAt],
    );
  }
}
```

## 8. Anti-Patterns

**The pattern where it was not needed: ceremony for CRUD.**

```ts
// Incorrect: a product category has a name and nothing else.
class CreateCategoryCommand { constructor(readonly name: string) {} }
class CreateCategoryCommandHandler { /* inserts one row */ }
class UpdateCategoryCommand { /* … */ }
class UpdateCategoryCommandHandler { /* … */ }
class GetCategoryByIdQuery { /* … */ }
class GetCategoryByIdQueryHandler { /* selects one row */ }
class CategoryReadModel { /* same fields as Category */ }
class CategoryProjection { /* copies categories → category_read_models */ }
```

Eight types, a second table and eventual consistency for a one-column entity. Breaks CQRS-07. A `CategoryService` with four methods, or direct ORM use in the controller's service, is the whole feature.

**A query that writes.**

```ts
// Incorrect
async handle(query: GetOrderDetailsQuery) {
  const order = await this.orders.findById(query.orderId);
  order.markViewed();                 // state change inside a read
  await this.orders.save(order);
  return toDetails(order);
}
```

Breaks CQRS-01. If "viewed" matters to the business, it is a command the client sends.

**Deciding on stale data.**

```ts
// Incorrect
const summary = await this.stockReadModel.get(productId);     // may lag
if (summary.available >= quantity) await this.reserve(productId, quantity);
```

Two concurrent orders both see the old value and both reserve. Breaks CQRS-05. Check and decrement on the write model in one transaction; see [transactions](../05-data-and-persistence/transactions.md).

**Other forms:**

- Queries that load aggregates through repositories and map them to list DTOs, one extra query per row (CQRS-09).
- A command handler that ends by running the list query and returning its result (CQRS-08).
- Read tables patched by a support script instead of fixing and replaying the projection (CQRS-02, CQRS-03).
- A read model with no rebuild path (CQRS-03).
- Adopting event sourcing "because we do CQRS".
- A bus where finding the code for a request needs a text search, with no pipeline behaviour that justifies it.
- Full CQRS across every module, so that every screen is eventually consistent.
- The UI redirecting to a list straight after a command and showing the old state (CQRS-04).

## 9. Exceptions

- **Technical writes in queries.** Audit logging of who read sensitive data, metrics and cache population are allowed in the read path; they are not business state.
- **Commands that return results.** A command may return what the caller cannot otherwise know without a race: the new ID, the new version, a payment outcome. It still does not return screen DTOs.
- **Reading through the domain for a single item.** A detail screen that shows exactly the aggregate's own data MAY load it through the repository in a project that otherwise has no separate query side. Once a query side exists, prefer it.
- **Framework conventions.** Where the framework's standard structure is a mediator with handlers, use it; the cost-benefit of the bus has been decided at framework level.

Name the rule ID and the reason when deviating; record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] The module has rules and differing read shapes; it is not CRUD dressed as CQRS.
- [ ] I am using the lightest form (none, light, full) that solves the stated problem, and it is the form the module already uses.
- [ ] No query handler changes business state.
- [ ] No command handler makes a decision from a read model or cache.
- [ ] Query handlers select DTOs directly and do not go through aggregate repositories for lists.
- [ ] Commands return at most an ID, a version or the action's own outcome.
- [ ] Queries enforce what the caller is allowed to see.
- [ ] Full CQRS only: an ADR exists; each projection is idempotent; a rebuild procedure exists and has been run; lag is monitored; every read-your-own-write screen is handled.
- [ ] Event sourcing has not been introduced as a side effect.
