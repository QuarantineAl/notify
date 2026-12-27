# Repositories

> Scope: repositories: what one is responsible for, what it must not do, when a project should have one, and how to build it (variants, method shapes, aggregates). The choice between direct ORM, repository, data mapper, query service and CQRS read model is in data-access.
> Rule ID prefix: `REPO`
> Related: [data-access](../05-data-and-persistence/data-access.md), [entities-and-models](./entities-and-models.md), [services-and-use-cases](./services-and-use-cases.md), [interfaces-and-abstractions](./interfaces-and-abstractions.md), [orm-guidelines](../05-data-and-persistence/orm-guidelines.md), [transactions](../05-data-and-persistence/transactions.md), [specification-pattern](../04-design-patterns/specification-pattern.md), [domain-driven-design](../01-architecture/domain-driven-design.md)

## At a glance

- **REPO-01, REPO-02** Where a project uses repositories, name and type methods in domain terms and never expose ORM models, query builders, `IQueryable`, cursors or raw rows. Write paths load and accept whole, valid aggregates.
- **REPO-03** Use parameterised queries or the ORM's binding for every value.
- **REPO-04, REPO-05** Make absence explicit, one convention per project: `getById` throws not-found, `findById` returns absent. List methods that could be unbounded take a limit or pagination input, unless the result is bounded by nature (the lines of one order).
- **REPO-06, REPO-08** No business rules in a repository, and no external service calls, messages, mail or calls to other repositories' use cases. A domain-named query criterion (`findOverdue`) is fine.
- **REPO-07** Never start, commit or roll back the business transaction inside `save`. Take part in the transaction or unit of work you are given.
- **REPO-09** No pass-through repository over an ORM that already provides the same operations, unless the project has recorded an architectural reason. Use the ORM directly.
- **REPO-10** When a repository has an interface, define it where it is used (application or domain layer) and implement it in infrastructure.
- **REPO-11** No generic `Repository<T>` layer (`getAll`, `find`, `add`, `update`, `delete`) over an ORM as the application's data access API.
- **REPO-12** A repository method never accepts raw SQL fragments, ORM filter objects or column names from its callers.

## 1. Purpose

A repository gives the application a way to load and store domain objects in the application's own terms, with the database hidden behind it. The use case says `orders.getById(id)` and `orders.save(order)`; how that becomes SQL, which tables are involved and how rows turn into an `Order` is the repository's business.

A repository is **not required**. It is one of several ways to reach data, and for trivial cases it is the wrong one. Modern ORMs already implement repository and unit-of-work behaviour (Entity Framework's `DbSet`, Doctrine, Spring Data, Eloquent). Wrapping them in a hand-written repository that forwards `find`, `save` and `delete` adds a layer and removes ORM features without separating anything. This file says what a repository does when you have one, and when you should not.

## 2. Core Principles

- **A repository exists when it provides useful persistence abstraction.** Useful means: it hides real mapping or query complexity, it protects an aggregate's consistency, it is an architectural boundary the project has chosen, or it is the seam that makes the domain testable without a database.
- **It speaks the domain's language.** `findOverdueInvoices(asOf)` is a contract. `findAll(where, orderBy, include)` is the database with a different name.
- **It stores and retrieves. It does not decide.** Business rules live in entities and use cases; the repository does not know when an order may be cancelled.
- **One repository per aggregate, not per table.** `OrderRepository` loads and saves an `Order` with its lines. There is no `OrderLineRepository`.
- **The simple alternative is legitimate.** Using the ORM directly from a service is a valid, complete design for small projects and for reads.

## 3. Mandatory Rules

These apply where a project uses repositories.

**MUST**

- **REPO-01** A repository's methods MUST be named for the business question or action (`findByEmail`, `findAwaitingShipment`, `save`), MUST be typed in terms of the domain (entities, value objects, IDs, domain criteria, plain data) and MUST NOT expose persistence concepts to its callers (ORM models, query builders, `IQueryable`, cursors, table or column names, raw rows), because any leaked persistence type becomes a dependency of the application layer and the separation the repository exists for is gone. Results are fully loaded: see DACC-07 in [data-access](../05-data-and-persistence/data-access.md).
- **REPO-02** For write paths a repository MUST load and save the whole, valid aggregate (root plus its owned children) through the root: what `getById` returns can be modified through the entity's methods and passed to `save`, because a partially loaded entity that is saved back silently deletes or corrupts the parts that were not loaded, and saving children separately bypasses the invariants the root enforces.
- **REPO-03** A repository MUST use parameterised queries or the ORM's binding for every value, because string-built SQL is the injection vector. See [input-validation](../08-security/input-validation.md).
- **REPO-04** A repository MUST make absence explicit and consistent: `getById` throws a not-found error, `findById` returns an absent value (null, `Optional`, `undefined`), because callers that cannot tell "missing" from "error" either crash or carry on with nothing. One convention per project.
- **REPO-05** List methods that can return an unbounded number of rows MUST take a limit or pagination input, unless the result is bounded by nature (the lines of one order), because an unbounded read works in development and takes the service down in production. See [pagination-filtering-sorting](../05-data-and-persistence/pagination-filtering-sorting.md).
- **REPO-10** When a repository has an interface, the interface MUST be defined where it is used (the application or domain layer) and the implementation where the database code lives (infrastructure), because the point of the interface is that business code does not depend on persistence. Dependency direction is owned by [dependency-management](../01-architecture/dependency-management.md).

**MUST NOT**

- **REPO-06** A repository MUST NOT contain business rules (pricing, eligibility, state transitions, "only paid orders can ship"), because rules hidden in data access are invisible to readers of the domain and are skipped by any code path that queries differently. A query *criterion* that the domain names (`findOverdue`) is fine; the *decision* about what to do with the results is not the repository's.
- **REPO-07** A repository MUST NOT start, commit or roll back the business transaction, or any transaction that spans more than its own single operation, because the use case decides which writes belong together; a repository that commits by itself makes it impossible to save two aggregates atomically. It takes part in the unit of work or transaction it is given. See [transactions](../05-data-and-persistence/transactions.md).
- **REPO-08** A repository MUST NOT call external services, publish messages, send mail or call other repositories' use cases, because persistence must be predictable and side-effect free apart from the database write itself.
- **REPO-09** A repository MUST NOT be introduced as a pure pass-through over an ORM that already provides the same operations (a class whose methods are `findById`, `findAll`, `save`, `delete` each forwarding one ORM call), unless the project has recorded an architectural reason for the boundary, because it adds a file, an interface and a mock per entity while hiding the ORM's query, paging and projection features. Use the ORM directly.
- **REPO-11** You MUST NOT add a generic repository layer (`Repository<T>` with `getAll`, `find`, `add`, `update`, `delete`) on top of an ORM as the application's data access API, because it reproduces what the ORM already offers, removes its useful features (eager loading, projections, bulk operations), and offers every operation on every aggregate whether or not it is valid (deleting an `Invoice`, for example). Section 9 shows the narrow exception.
- **REPO-12** A repository method MUST NOT accept raw SQL fragments, ORM filter objects or column names from its callers, because that leaks the schema through the abstraction and, when the values originate from a request, opens an injection path. Sorting and filtering inputs follow [pagination-filtering-sorting](../05-data-and-persistence/pagination-filtering-sorting.md).

**SHOULD**

- A repository SHOULD have a small number of intention-revealing methods, added when a use case needs them. Past roughly ten finder methods, the extra ones are usually screen queries that belong in a query service.
- Read paths for lists, reports and screens SHOULD NOT go through the aggregate repository. Use a query service or direct ORM projection that returns DTOs; see [data-access](../05-data-and-persistence/data-access.md).
- Mapping between rows/ORM models and entities SHOULD be inside the repository or a mapper it owns.
- A repository SHOULD load what the aggregate needs in a bounded number of queries; see [query-optimization](../05-data-and-persistence/query-optimization.md) for N+1.

**SHOULD NOT**

- A repository SHOULD NOT be created for an entity that has no behaviour and is only read and written whole by CRUD screens in a project that otherwise uses the ORM directly.
- A repository SHOULD NOT call another repository. If two aggregates must be loaded together, the use case loads both.
- A repository SHOULD NOT grow a method per screen (`findForDashboardWidget3`). That is a read model.

**MAY**

- A repository MAY be a concrete class without an interface when there is one implementation and tests run against a real or in-memory database.
- Repository implementations MAY extend a small shared base class for mechanical code (mapping, `findById`) as long as each public interface stays specific (REPO-11).
- A repository MAY accept a specification object when the project uses them; see [specification-pattern](../04-design-patterns/specification-pattern.md).
- A repository MAY offer bulk operations (`saveAll`, `markExpiredBefore(date)`) when a use case needs set-based work that would be too slow one aggregate at a time.

## 4. Responsibilities

| Belongs in a repository | Does not belong (and where it goes instead) |
| --- | --- |
| Loading an aggregate by identity or by a domain-named criterion | Business decisions on the result → entity / use case |
| Saving a new or changed aggregate, including its child rows | Transaction boundary → use case / unit of work ([transactions](../05-data-and-persistence/transactions.md)) |
| Deleting, where the domain allows deletion | Input validation → [validation](../07-quality-and-maintainability/validation.md) |
| Mapping between persistence shape and domain object | Response shaping for the API → DTO mapping ([dto-and-data-transfer](./dto-and-data-transfer.md)) |
| Query construction, eager loading, optimistic-lock version checks | Screen- and report-specific projections → query service |
| Translating database errors (unique violation → `DuplicateEmailError`) into domain or application errors | Caching policy across features → [caching](../05-data-and-persistence/caching.md) |
| | Calls to external APIs, events, mail → use case via ports |

**Dependencies**

| May depend on | Must not depend on |
| --- | --- |
| The ORM, database driver or query builder (implementation) | Controllers, HTTP types |
| Entities and value objects (to build and read them) | Application services / use cases |
| The current transaction or unit of work | External API clients, message broker |
| Mappers, the persistence model | Another aggregate's repository (compose in the use case instead) |

**What may depend on a repository:** use cases, application services and, sparingly, domain services (through the contract). Controllers do not, except for a plain read under relaxed layering ([layered-architecture](../01-architecture/layered-architecture.md), section 5). Entities never call repositories.

## 5. Implementation Guidelines

### 5.1 Naming

- Contract: aggregate name + `Repository`: `OrderRepository`, `CustomerRepository`.
- Implementation: named for the technology: `SqlOrderRepository`, `PrismaOrderRepository`, `InMemoryOrderRepository`. Not `OrderRepositoryImpl`.
- Methods: `getById` (throws when absent), `findById` / `findByEmail` (may be absent), `findOverdue(asOf)`, `save`, `remove`, `exists…`, `nextId()` where IDs are generated by the repository. Avoid `update(partialFields)` and `findBy(filterObject)` in an aggregate repository.
- A read-side counterpart is named for what it returns: `OrderSummaryQuery`, `OrderListQueryService`.

### 5.2 Folder location

| Project structure | Contract | Implementation |
| --- | --- | --- |
| Layer-based | `src/repositories/order.repository.ts` (often one concrete class) | same file |
| Feature-based | `src/orders/order.repository.ts` | `src/orders/sql-order.repository.ts` or same file |
| Modular, layered module | `modules/orders/application/order-repository.ts` (or `domain/`) | `modules/orders/infrastructure/sql-order-repository.ts` |

### 5.3 Two variants

| Variant | Contract | Fits |
| --- | --- | --- |
| **Collection-like** | `findById`, `add(order)`, `remove(order)`. No `update`: load an object, change it, and the unit of work writes the change at commit. | ORMs that track changes (data mapper style) |
| **Save-based** | `findById`, `save(order)`, which writes the aggregate's current state, lines included. | Active-record ORMs, query builders, raw SQL, document stores |

Pick the one that matches how the project's ORM works and use it across the project. Do not offer both `add` and `save` on one repository.

### 5.4 Query methods

- One method per business question: `findAwaitingShipment(limit)`, not `findByStatusAndShippedAtIsNull`. Parameters are business values (`CustomerId`, `Date`, an enum).
- `findById` on an aggregate loads the children its rules need, every time, so behaviour does not depend on which finder was used.
- When finders multiply by combination (status × date × customer × carrier), stop adding methods. That is a screen query (move it to a query service with an explicit filter object) or a case for [specification-pattern](../04-design-patterns/specification-pattern.md).

### 5.5 Aggregates

- Owned children (`OrderLine`) have no repository; they are reached through the root. Other aggregates are referenced by ID (`order.customerId`), and the use case loads them separately.
- Saving compares or replaces the children as a set. A change-tracking ORM does this for you. With SQL, delete-and-reinsert inside the use case's transaction is the simplest correct approach for small child sets; for large ones, diff by child ID.
- If loading an `Order` pulls in the customer, all their other orders and every product, the aggregate boundary is wrong; see [domain-driven-design](../01-architecture/domain-driven-design.md).

### 5.6 The simple alternatives

| Situation | Use instead of a repository |
| --- | --- |
| Small CRUD project, ORM models are the model | The ORM directly in the service or controller |
| A list, search or report screen | A query function / query service returning DTOs |
| The ORM already exposes a per-entity repository (Spring Data, Doctrine, EF `DbSet`) | That, as it is; add custom queries to it rather than wrapping it |
| One awkward query used by one use case | A named query function in the feature folder |

Details and trade-offs: [data-access](../05-data-and-persistence/data-access.md).

## 6. Decision Criteria

**When to introduce a repository** (essentials; the full tree is [Should I create a repository?](../01-architecture/architectural-decisions.md#should-i-create-a-repository)):

- The project already puts persistence behind repositories. → Yes: add to or extend the repository for this aggregate.
- The domain model is separate from the ORM model (rich entities, Clean Architecture module) and something must map between them. → Yes.
- The aggregate has children and invariants, and it must always be loaded and saved whole. → Yes.
- The same non-trivial query or mapping logic is repeated in several places, or business logic needs unit tests that cannot reasonably run against a real or in-memory database. → Yes, or a query service for reads.
- The project's architecture declares persistence a boundary (recorded in the profile or an ADR). → Yes.
- Small project, ORM models used directly, operations are CRUD. → **No.** Use the ORM.
- "To be able to switch databases later" or "to make mocking easier" with nothing else. → **No.** Database switches are rare and are not made cheap by a pass-through; tests can use a real or in-memory database.

**Stopping condition:** if every method of the repository you are about to write would be one line forwarding to the ORM, do not write it.

## 7. Recommended Examples

```ts
// Correct: the contract, in the application layer
export interface OrderRepository {
  getById(id: OrderId): Promise<Order>;                 // throws OrderNotFoundError
  findOpenByCustomer(customerId: CustomerId): Promise<Order[]>;
  save(order: Order): Promise<void>;
}

// Correct: the implementation, in infrastructure
export class SqlOrderRepository implements OrderRepository {
  constructor(private readonly db: TransactionalDatabase) {}   // uses the ambient transaction (REPO-07)

  async getById(id: OrderId): Promise<Order> {
    const row = await this.db.query<OrderRow>("SELECT * FROM orders WHERE id = $1", [id]);
    if (!row) throw new OrderNotFoundError(id);
    const lines = await this.db.queryAll<OrderLineRow>(
      "SELECT * FROM order_lines WHERE order_id = $1 ORDER BY position", [id]);
    return toOrder(row, lines);                                // whole aggregate (REPO-02)
  }

  async findOpenByCustomer(customerId: CustomerId): Promise<Order[]> {
    const rows = await this.db.queryAll<OrderRow>(
      "SELECT * FROM orders WHERE customer_id = $1 AND status IN ('pending','paid') ORDER BY placed_at DESC LIMIT 100",
      [customerId]);
    return this.loadWithLines(rows);                           // one extra query for all lines, not one per order
  }

  async save(order: Order): Promise<void> {
    const updated = await this.db.execute(
      `INSERT INTO orders (id, customer_id, status, total_amount_minor, currency, version)
       VALUES ($1,$2,$3,$4,$5,1)
       ON CONFLICT (id) DO UPDATE SET status = $3, total_amount_minor = $4, version = orders.version + 1
       WHERE orders.version = $6`,
      [order.id, order.customerId, order.status, order.total.amountMinor, order.total.currency, order.version]);
    if (updated === 0) throw new ConcurrentModificationError("Order", order.id);
    await this.replaceLines(order);
  }
}
```

Callers see `Order`, `OrderId` and domain-named queries only. The repository maps, parameterises, checks the version and leaves the commit to the use case.

```ts
// Correct: no repository, because none is needed (small project, read for a screen)
export async function listRecentOrders(db: Database, customerId: string, page: PageRequest): Promise<Page<OrderSummary>> {
  const rows = await db.order.findMany({
    where: { customerId },
    select: { id: true, status: true, totalAmountMinor: true, currency: true, placedAt: true },
    orderBy: { placedAt: "desc" },
    skip: page.offset,
    take: page.size,
  });
  return toPage(rows.map(toOrderSummary), page);
}
```

## 8. Anti-Patterns

```ts
// Incorrect: pass-through over the ORM (REPO-09)
export interface IProductRepository {
  findById(id: string): Promise<ProductModel | null>;
  findAll(): Promise<ProductModel[]>;                 // unbounded (REPO-05)
  save(p: ProductModel): Promise<ProductModel>;
  delete(id: string): Promise<void>;
}
export class ProductRepository implements IProductRepository {
  constructor(private readonly db: Database) {}
  findById(id: string) { return this.db.product.findUnique({ where: { id } }); }
  findAll() { return this.db.product.findMany(); }
  save(p: ProductModel) { return this.db.product.upsert({ where: { id: p.id }, create: p, update: p }); }
  delete(id: string) { return this.db.product.delete({ where: { id } }).then(() => undefined); }
}
```

It returns the ORM model, so nothing is hidden; it offers less than the ORM; and it will need a mock in every test. Delete it and call `db.product` where it is used.

```ts
// Incorrect: leaking persistence and holding rules (REPO-01, REPO-06, REPO-07)
export class OrderRepository {
  query(): QueryBuilder<OrderModel> { return this.db.createQueryBuilder(OrderModel, "o"); }  // callers now write SQL

  async cancel(orderId: string) {
    const o = await this.db.findOne(OrderModel, orderId);
    if (o.status === "shipped") throw new Error("too late");   // business rule in data access
    o.status = "cancelled";
    await this.db.transaction(async (tx) => { await tx.save(o); });  // own transaction
    await this.mailer.sendCancellation(o);                     // side effect (REPO-08)
  }
}
```

Other shapes to avoid:

- **Repository per table**: `OrderLineRepository` used to change lines behind `Order`'s back, bypassing the order's total and status rules.
- **Generic repository** (REPO-11, REPO-12): `Repository<Order>.find({ where, relations, order })` called from use cases is the ORM with worse types. `getAll()` loads the whole table, `Repository<OrderLine>` lets anyone change a line without the order knowing, and `delete` exists for invoices that must never be deleted. Use the ORM directly, or write specific repositories for the aggregates that have rules.
- **Method explosion**: `findByCustomerAndStatusAndDateBetweenOrderByTotalDesc`, one per screen. Move reads to a query service with a filter object.
- **Repository returning DTOs for the API**: it now knows about the presentation layer.

## 9. Exceptions

- **ORM-provided repositories** (Spring Data interfaces, Doctrine repositories, EF Core `DbSet`): these *are* the repository. REPO-01 is relaxed to what the framework idiom allows; the technology file gives the limits. Do not wrap them again.
- **Shared mechanical base.** A base class with protected helpers (`mapRow`, `findOneBy`) is not the generic repository of REPO-11, because callers never see the generic surface.
- **Admin back office over reference data.** A generic CRUD mechanism for lookup tables with no rules (countries, tax rates) is acceptable, kept apart from the business aggregates.
- **Active Record ORMs** (Eloquent, some TypeScript ORMs): models save themselves. A repository on top is justified only by the criteria in section 6; otherwise use query scopes and the model directly.
- **Read models and reporting** are exempt from REPO-02 (they return projections, not aggregates) and belong to query services.
- **Legacy projects** with generic or pass-through repositories everywhere: follow the existing convention for consistency in existing features; do not extend the pattern to new features without checking section 6, and raise it as technical debt ([technical-debt](../07-quality-and-maintainability/technical-debt.md)).

When deviating, name the REPO rule and the reason; record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] I checked section 6 before creating a repository; it is not a one-line-per-method forward to the ORM.
- [ ] The repository's public methods use domain types and names; no ORM model, query builder, filter object, column name or row type appears in its contract.
- [ ] Write-path loads return the whole aggregate; there is no repository for a child entity.
- [ ] Every query uses bound parameters.
- [ ] Absence is handled by the project's one convention (`get` throws, `find` returns absent).
- [ ] List methods are bounded or paginated.
- [ ] No business rule, external call, event or mail is inside the repository.
- [ ] The repository does not commit on its own; the use case owns the transaction.
- [ ] List and report screens use a query path, not the aggregate repository.
- [ ] An interface exists for the repository only if [interfaces-and-abstractions](./interfaces-and-abstractions.md) justifies it, and it sits with the code that uses it.
