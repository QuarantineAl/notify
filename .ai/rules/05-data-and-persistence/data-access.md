# Data Access

> Scope: choosing how application code reaches the database: direct ORM use, Repository Pattern, Data Mapper, query services or CQRS read models, and where queries live. The mechanics of each option are in their own files.
> Rule ID prefix: `DACC`
> Related: [repositories](../03-components-and-responsibilities/repositories.md), [cqrs](../04-design-patterns/cqrs.md), [orm-guidelines](./orm-guidelines.md), [transactions](./transactions.md), [architectural-decisions](../01-architecture/architectural-decisions.md), [integration-testing](../09-testing/integration-testing.md)

## At a glance

- **DACC-01, DACC-06** Follow the section 6 decision tree and the module's existing approach before adding a repository, data mapper, query service or read model. Never add repositories that only forward to the ORM and return its models.
- **DACC-02** Within one module, the same kind of operation uses one approach: all aggregate writes through repositories, or all through the ORM in services.
- **DACC-03** Data access lives in the layer the project assigns (services, repositories, query handlers). None in views, templates, middleware or entities, nor in controllers outside the relaxed-layering case and the stated exceptions.
- **DACC-04** Pass every value as a bound parameter. Never build SQL by concatenating input.
- **DACC-05** Reads and writes that enforce a cross-row invariant go through one path that applies it, inside one transaction.
- **DACC-07, DACC-08** Never return an unexecuted query, query builder or lazy collection across a data access boundary. Never return ORM models or rows as API responses: map to a DTO.
- **Default:** Use the ORM directly in services for CRUD and simple modules. Add a repository per aggregate only when cross-row invariants or complex write logic call for it.

## 1. Purpose

There are several sound ways to get data in and out of a database, and each fits a different kind of application. This file is the owner of that choice. Its main job is to stop two opposite mistakes: wrapping a capable ORM in repository layers that add nothing, and scattering query code through business logic that is complex enough to need protecting from it. It applies to every project that persists data. Read `.ai/project/profile.md` first: if the project has already recorded its data access approach, that decision stands and this file only fills gaps.

## 2. Core Principles

- **The Repository Pattern is not a default.** It is one option. Using the ORM directly in a service is a legitimate, professional choice for a large share of applications, and it is the right one when the service's logic is simple.
- **Your ORM already implements patterns.** Most full ORMs are a repository (a queryable collection per entity) and a unit of work (change tracking plus one commit). A hand-written layer on top must provide something the ORM does not: a domain language, a boundary, or a seam. If it only forwards, it is cost.
- **Reads and writes can choose differently.** Writes with rules benefit from aggregates and repositories. Reads for screens benefit from direct, shaped queries. One application commonly uses both.
- **Choose per module, by complexity.** A product-category CRUD module and an order-fulfilment module in the same codebase may rightly use different approaches. The approach must be consistent within a module.
- **Testability does not require mocking the database.** Business rules belong in code that can be tested without any persistence at all; persistence code is tested against a real database. An abstraction added only to mock queries usually tests the mock.
- **"We might change the database" is not a reason.** It almost never happens, and when it does, repositories do not make it free. Decide for today's needs.

## 3. Mandatory Rules

**MUST**

- **DACC-01** Before adding a repository, data mapper, query service or read model, you MUST follow the decision tree in section 6 and the existing approach of the module, because the Repository Pattern applied by habit produces pass-through layers, and a second approach inside one module forces readers to learn both.
- **DACC-02** Within one module, the same kind of operation MUST use the same data access approach (all aggregate writes through repositories, or all through the ORM in services), because a mix lets some writes bypass the rules the others enforce and makes it impossible to know where a table is written.
- **DACC-03** Whatever approach is chosen, data access code MUST live in the layer the project assigns to it (services or repositories or query handlers), and MUST NOT appear in views, templates, middleware or domain entities, nor in controllers outside the relaxed-layering case, because queries scattered in the presentation and domain layers cannot be found, optimised or secured consistently. The relaxed-layering case is a plain read or single-record write with no business rule in layered code; its conditions are in [layered-architecture](../01-architecture/layered-architecture.md), section 5, and CTRL-06 in [controllers](../03-components-and-responsibilities/controllers.md). The technical lookups MW-07 allows in [middleware](../03-components-and-responsibilities/middleware.md) and active-record models saving themselves (ENT-06 in [entities-and-models](../03-components-and-responsibilities/entities-and-models.md)) are the other two stated exceptions.
- **DACC-04** Every query, in every approach, MUST pass values as bound parameters and never build SQL by concatenating input, because string-built SQL is the cause of SQL injection. See [input-validation](../08-security/input-validation.md).
- **DACC-05** Code that enforces a business invariant across rows (stock cannot go below zero, an order total equals its lines) MUST perform its reads and writes through one path that applies the invariant, inside one transaction, because a second write path that skips the check will eventually be used. See [transactions](./transactions.md).

**MUST NOT**

- **DACC-06** You MUST NOT wrap an ORM in repositories whose methods only forward to the ORM's own methods and return the ORM's own models, because such a layer adds files and indirection while hiding nothing: callers still depend on the ORM's types and behaviour.
- **DACC-07** A data access component (repository, query service) MUST NOT return an unexecuted query, query builder, lazily loading collection or unloaded ORM proxy across its boundary, because the caller can then trigger database work in places where there is no connection, no transaction or no error handling.
- **DACC-08** ORM models or database rows MUST NOT be returned directly as API responses, because every column, including ones added later (password hashes, internal flags), becomes part of the public contract. Map to a response DTO; see [dto-and-data-transfer](../03-components-and-responsibilities/dto-and-data-transfer.md).

**SHOULD**

- A small project SHOULD use its ORM or query builder directly in services (or in the handler, for the relaxed-layering case in DACC-03), in the way the framework documents.
- A query that is long, reused or performance-sensitive SHOULD be moved out of the service body into a named function, ORM scope or query object, even when the project uses the ORM directly.
- List, search and report endpoints SHOULD read through dedicated query functions that select the needed columns, in any approach.
- Persistence code SHOULD be covered by integration tests against the real database engine; see [integration-testing](../09-testing/integration-testing.md).

**SHOULD NOT**

- You SHOULD NOT introduce a repository interface solely so a unit test can mock it, when the logic under test is only "call the database". Test that code with the database.
- You SHOULD NOT introduce separate domain entities and ORM models (the full Data Mapper split) unless the domain model's shape or rules are distorted by the ORM's requirements.

**MAY**

- A module MAY combine approaches across the read/write split: repositories for aggregate writes, query services for reads (this is light CQRS; see [cqrs](../04-design-patterns/cqrs.md)).
- Raw SQL MAY be used wherever it is the clearest or fastest way to express a query, with bound parameters.

## 4. Responsibilities

### The options

| Approach | What it is | Strengths | Costs and risks | Fits |
| --- | --- | --- | --- | --- |
| **Direct ORM access** | Services call the ORM (models, session/context, query builder) themselves. | Least code; full ORM features (eager loading, projections, bulk operations); what framework docs and new team members expect. | Queries can spread and duplicate; services depend on the ORM; logic mixed with queries is only testable with a database. | Small projects; CRUD modules; services with little logic; prototypes. |
| **Repository Pattern** | A class per aggregate with business-named methods that load and save domain objects, hiding queries and mapping. | Business code reads in business terms; one place for each aggregate's persistence; in-memory fake for fast use-case tests; protects aggregate invariants. | More code; poorly done, it is a pass-through or a leaky wrapper; tends to collect screen queries it is bad at. | Medium and large projects' rule-heavy modules; Clean Architecture modules; rich domain models. |
| **Data Mapper (separate domain and persistence models)** | Domain entities know nothing of persistence; a mapper converts between them and rows or ORM models. Usually sits inside a repository. | Domain model shaped only by the business; ORM changes do not touch it; domain fully unit-testable. | Two models and a mapper for every aggregate; mapping bugs; easy to over-apply. | Complex domains where ORM constraints (public setters, required default constructors, relation shapes) would bend the model. |
| **Query service / query object** | A read-only component with methods per screen or report, returning DTOs selected directly from the database. | Exactly the needed columns in one query; no aggregates loaded for display; easy to optimise. | A second place that knows the schema; must repeat authorisation filters. | Any project once list and report queries outgrow simple finders; the read side next to repositories. |
| **CQRS read model** | A separate, denormalised store or table kept up to date from the write side and read by queries. | Very fast, purpose-built reads; scales independently; supports search engines. | Eventual consistency, projections, rebuilds, monitoring: a distributed-data problem. | Measured read bottlenecks or read needs the write store cannot serve. Rare. See [cqrs](../04-design-patterns/cqrs.md). |

Notes on terms:

- **Active Record vs Data Mapper ORMs.** In an active-record ORM the model object saves itself and is tied to its table. In a data-mapper ORM a separate session or entity manager persists plain objects. Both count as "direct ORM access" above. A data-mapper ORM's entities can often serve as the domain model without a hand-written mapper. Which kind each framework uses is in [13-technology-specific](../13-technology-specific/README.md).
- **Data Mapper as a row in the table** means the hand-written split into two models. Using a data-mapper-style ORM does not mean you have adopted it.

### What the ORM already gives you

Check this list against the project's ORM before writing a layer:

| Capability | Typically provided by a full ORM | Consequence |
| --- | --- | --- |
| Per-entity collection with find/add/remove | Yes | A generic repository duplicates it (REPO-11). |
| Change tracking and single commit | Data-mapper ORMs: yes. Active-record: per-model save plus a transaction helper. | A custom unit of work duplicates it (TXN-15 in [transactions](./transactions.md)). |
| Identity map (same row → same object in a session) | Usually | Do not cache entities yourself within a request. |
| Named, reusable query fragments | Often (scopes, query objects, specifications) | Use them before inventing a specification layer. |
| In-memory or lightweight test database | Sometimes | Prefer the real engine in tests; in-memory substitutes behave differently. |

## 5. Implementation Guidelines

### Query organisation: where queries live

| Approach | Writes live in | Reads live in |
| --- | --- | --- |
| Direct ORM | The service / use case | The service; long or reused queries in named functions or ORM scopes next to the model (`orders/order-queries.ts`) |
| Repository | `infrastructure/<x>-repository` | Aggregate loads in the repository; screens in query services |
| Repository + query services (light CQRS) | Repository, called by command handlers | `application/queries/*` or `infrastructure/queries/*` |
| Read models | Repository | Read-model query classes over projected tables |

In every approach:

- A given table has a small, known set of files that query it. If a text search for the table or model name finds it across the codebase, the organisation has failed.
- Queries are named for the business question they answer.
- A query used by one use case stays with that use case. Move it to a shared place on the second use.
- Authorisation filters (tenant, owner) are applied in the query itself, not afterwards in memory.

### Direct ORM, done well

Direct use is not permission for disorder. Keep the service readable:

- The service method shows the business steps; the ORM calls are short.
- Rules that do not need the database (price calculation, eligibility) are extracted as pure functions or entity methods and unit tested without it.
- Transactions wrap the method ([transactions](./transactions.md)).
- Responses are mapped to DTOs (DACC-08).
- When a service gathers many queries or the same query appears in a second service, extract named query functions. When rules multiply and need the entity to protect itself, that is the trigger to move this module to repositories.

### Moving from one approach to another

Change approach per module, as a deliberate refactoring, not file by file: direct ORM → extract query functions → introduce an aggregate with a repository for the rule-heavy writes → move screen reads to query services. Each step is useful on its own; stop at the step that removes the pain. Record a module-level change in `.ai/project/profile.md`.

## 6. Decision Criteria

Start at the top for each module. "Stop" means do not add more.

```text
0. Has the project recorded its data access approach (profile / ADR / clear existing convention)?
   ├─ yes → follow it for this module. Use this tree only for cases it does not cover.
   └─ no  → continue.

1. Is the module mostly CRUD: data goes in and out in the same shape, with few rules
   beyond input validation?
   ├─ yes → DIRECT ORM in services. Stop.
   └─ no  → continue.

2. Are there business rules that span several rows or must hold on every write
   (invariants), or is the write logic complex enough that you want to unit test
   it without a database?
   ├─ no  → DIRECT ORM in services, with long queries extracted into named functions. Stop.
   └─ yes → REPOSITORY per aggregate for writes. Continue.

3. Does the ORM force the domain model into a shape that weakens it (public setters,
   persistence-only fields, relations the rules do not want), or has the project
   decided the domain layer must not import the ORM?
   ├─ no  → use the ORM's entities as the domain model inside the repository. Continue.
   └─ yes → DATA MAPPER: separate domain entities, mapping inside the repository.
            Apply it to the aggregates that need it, not to every table.

4. Do screens, lists or reports need shapes that differ from the aggregates
   (joins, aggregates, partial columns)?
   ├─ no  → repositories serve the reads too. Stop.
   └─ yes → QUERY SERVICES for those reads, selecting DTOs directly. Continue.

5. Is there a measured read problem that indexes, views, materialised views, replicas
   and caching did not solve, or a read need the write database cannot serve?
   ├─ no  → Stop.
   └─ yes → CQRS READ MODEL for that view only, with an ADR.
```

The same decision by factor:

| Factor | Points toward direct ORM | Points toward repository (and beyond) |
| --- | --- | --- |
| Application complexity | Small; one team; mostly forms over data | Medium or large; several feature areas; long-lived |
| Business rules | Validation and simple state | Invariants across rows, state machines, calculations that must always hold |
| Testability | Little logic to unit test; integration tests cover it | Substantial use-case logic worth testing in milliseconds with fakes |
| ORM capabilities | Rich ORM whose models can hold behaviour; framework conventions built around it | Thin query builder or raw driver (someone must own mapping); or ORM whose constraints damage the model |
| Architecture | Layered / MVC | Clean Architecture module; modular monolith module with a strict public API |
| Read complexity | Reads look like the tables | Many shaped reads → add query services regardless of the write choice |

**Plainly: when direct ORM use in a service is the right answer.** The project is small; or the module is CRUD; or the service's job is "validate, save, return"; or the framework is built around its ORM and the team follows the framework's documented conventions. In those cases adding repositories makes the code worse, and an agent MUST NOT add them (DACC-01, DACC-06).

**Plainly: when it is not.** The same rule is being re-implemented in several services that all update the same tables; services are hundreds of lines of interleaved queries and decisions; use cases cannot be tested without a slow database setup although their logic is the valuable part; or the project has adopted Clean Architecture for this module.

## 7. Recommended Examples

A small shop back office. Updating a product is CRUD.

```ts
// Correct: direct ORM in the service. No repository. (Illustrative ORM API.)
export class ProductService {
  constructor(private readonly orm: Orm) {}

  async updateProduct(id: string, input: UpdateProductInput): Promise<ProductResponse> {
    const product = await this.orm.products.update({
      where: { id },
      data: { name: input.name, priceCents: input.priceCents, description: input.description },
    });
    return toProductResponse(product);          // DTO, not the ORM model
  }

  async listProducts(page: PageRequest): Promise<Page<ProductListItem>> {
    return listProductsQuery(this.orm, page);   // named query function next to the service
  }
}
```

The same shop's order module has invariants (stock, totals, status transitions), so writes go through an aggregate and repository, and screens read through a query service.

```ts
// Correct: repository for the rule-heavy write…
export class ShipOrder {
  constructor(private readonly tx: TransactionRunner, private readonly clock: Clock) {}

  async execute(orderId: OrderId, trackingNumber: string): Promise<void> {
    await this.tx.run(async ({ orders }) => {
      const order = await orders.findById(orderId);
      if (!order) throw new OrderNotFoundError(orderId);
      order.ship(trackingNumber, this.clock.now());   // throws unless status is 'paid'
      await orders.save(order);
    });
  }
}

// …and a query service for the screen.
export class OrderQueries {
  constructor(private readonly db: ReadDatabase) {}

  ordersAwaitingShipment(limit: number): Promise<AwaitingShipmentRow[]> {
    return this.db.query(
      `SELECT o.id, o.order_number, o.placed_at, c.full_name AS customer_name,
              count(l.*) AS line_count
         FROM orders o
         JOIN customers c ON c.id = o.customer_id
         JOIN order_lines l ON l.order_id = o.id
        WHERE o.status = 'paid'
        GROUP BY o.id, c.full_name
        ORDER BY o.placed_at
        LIMIT $1`,
      [limit],
    );
  }
}
```

Two approaches in one codebase, each where it fits, each consistent within its module.

## 8. Anti-Patterns

**Repository enforced blindly.**

```ts
// Incorrect: the CRUD product module, wrapped "because we use the Repository Pattern".
interface IProductRepository {
  findById(id: string): Promise<ProductModel | null>;
  findAll(): Promise<ProductModel[]>;
  create(data: ProductCreateInput): Promise<ProductModel>;
  update(id: string, data: ProductUpdateInput): Promise<ProductModel>;
  delete(id: string): Promise<void>;
}
class ProductRepository implements IProductRepository {
  constructor(private readonly orm: Orm) {}
  findById(id: string) { return this.orm.products.findUnique({ where: { id } }); }
  findAll() { return this.orm.products.findMany(); }
  create(data: ProductCreateInput) { return this.orm.products.create({ data }); }
  update(id: string, data: ProductUpdateInput) { return this.orm.products.update({ where: { id }, data }); }
  delete(id: string) { return this.orm.products.delete({ where: { id } }); }
}
```

Every method forwards. The return types and input types are still the ORM's, so the service depends on the ORM anyway. `findAll()` has no limit. An interface with one implementation exists for mocks that would test nothing. Breaks DACC-06.

**The opposite: queries tangled into rule-heavy logic.**

```ts
// Incorrect: three services each do their own version of this.
async cancel(orderId: string) {
  const order = await this.orm.orders.findUnique({ where: { id: orderId } });
  if (order.status === 'shipped') throw new Error('too late');
  await this.orm.orders.update({ where: { id: orderId }, data: { status: 'cancelled' } });
  const lines = await this.orm.orderLines.findMany({ where: { orderId } });
  for (const line of lines) {
    await this.orm.products.update({
      where: { id: line.productId },
      data: { stock: { increment: line.quantity } },
    });
  }
}
```

No transaction, a rule copied per service, a query per line, and nothing stopping another service from setting `status` directly. Breaks DACC-05. This module has earned an `Order` aggregate with `cancel()` and a repository.

**Other forms:**

- Queries with business conditions in controllers, or any query in a template (DACC-03).
- Returning the ORM model as the JSON response (DACC-08).
- Half of the module's writes through `OrderRepository`, the other half through the ORM directly (DACC-02).
- A separate domain model, persistence model, two mappers and a repository for a `Country` lookup table.
- Loading aggregates through repositories to build a 50-row list, one query per row; see [query-optimization](./query-optimization.md).
- A read model introduced where an index would have solved it.
- Repository methods returning a query builder "so callers can add filters" (DACC-07).

## 9. Exceptions

- **Project decision.** A project that has recorded "repositories for all persistence" or "ORM directly everywhere" follows its decision; it ranks above this file (see `.ai/instructions.md`). When the decision clearly hurts a module, say so and propose an ADR; do not deviate silently.
- **Framework-supplied repositories.** Where the framework generates repositories from interfaces or provides one per entity, using them is the framework's "direct ORM access". The question in section 6 is then whether to add your own layer above them, and the same criteria apply.
- **Scripts, migrations and one-off data fixes** may query directly, outside the application's data access structure. DACC-04 still applies.
- **Legacy code.** When working in an existing project, follow the approach the surrounding module uses, even if this file would choose differently, and report the mismatch. See [refactoring-workflow](../12-agent-workflow/refactoring-workflow.md).

Name the rule ID and the reason when deviating; record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] I checked the project profile and the module's existing approach before choosing.
- [ ] For a CRUD module or simple service, I used the ORM directly and added no repository.
- [ ] Any repository I added contains business-named methods and hides something real (mapping, aggregate loading); none of its methods only forwards.
- [ ] Within the module, all writes of the same kind go through the same path.
- [ ] No query lives in a view, middleware or entity, and none in a controller outside the relaxed-layering case (DACC-03).
- [ ] All queries use bound parameters.
- [ ] No query builder or lazy collection crosses a data access boundary.
- [ ] No ORM model or raw row is returned as an API response.
- [ ] List and report reads select what they need and do not load aggregates per row.
- [ ] No read model or separate domain/persistence model was added without its trigger in section 6 being met.
