# Clean Architecture and Hexagonal Architecture

> Scope: Clean Architecture and Hexagonal Architecture (Ports and Adapters): what they are, when a module earns them, their layers, ports, adapters, dependency rule, data crossing boundaries and anti-patterns; plain layering is in layered-architecture.md, modelling the domain in domain-driven-design.md.
> Rule ID prefix: `CARCH`
> Related: [architecture-principles](./architecture-principles.md), [layered-architecture](./layered-architecture.md), [modular-monolith](./modular-monolith.md), [domain-driven-design](./domain-driven-design.md), [dependency-management](./dependency-management.md), [architectural-boundaries](./architectural-boundaries.md), [solid-principles](../00-foundation/solid-principles.md), [services-and-use-cases](../03-components-and-responsibilities/services-and-use-cases.md), [repositories](../03-components-and-responsibilities/repositories.md)

## At a glance

- **CARCH-01** In Clean or Hexagonal modules, dependencies point inward only: domain and application import nothing from infrastructure, presentation, the web framework, the ORM or any HTTP, queue or SDK client.
- **CARCH-02, CARCH-05** Everything the core needs from outside is a port defined in the core, in domain language (`PaymentGateway.charge`, not `StripeClient.createPaymentIntent`), implemented by an adapter in infrastructure.
- **CARCH-03** A use case accepts and returns plain application or domain data, never request objects, ORM models or framework types.
- **CARCH-04** Bind adapters to ports in one place: the composition root or the framework's module wiring.
- **CARCH-06, CARCH-07** Never apply Clean Architecture to a small project or simple CRUD module. Never add a layer, port, mapper or DTO a flow does not need: a port only when the core calls out, a mapper only when shapes differ.
- **CARCH-08** Inbound adapters never call repositories or outbound adapters to perform a business operation, bypassing the use case. Read-only queries may use a query service.

## 1. Purpose

Clean Architecture keeps business rules independent of frameworks, databases, UIs and external services, so they can be understood, tested and kept while those details change. It is this rule set's strong default for **complex business modules** and is not a default for anything else. This file defines the layers and the dependency rule, describes Hexagonal Architecture as the same idea in other words, and states the minimum form that delivers the benefit. It prevents two failures: complex rules welded to an ORM and a web framework, and simple CRUD buried under ports, mappers and use-case classes it never needed.

## 2. Core Principles

- **The dependency rule.** Source-code dependencies point inward only: infrastructure and presentation depend on application, application depends on domain, domain depends on nothing outside itself. Inner code never names anything from an outer layer.
- **Business rules are the centre.** The database, the web framework and third-party APIs are details that plug into the core. The core defines what it needs from them as interfaces (ports); the details implement those interfaces (adapters).
- **Use cases are first-class.** Each thing the system does for a user is a named application operation (`PlaceOrder`, `CancelOrder`). Reading the application folder tells you what the system does.
- **Data crossing a boundary is plain.** Inward-facing data is simple input objects; outward-facing data is simple results. Framework types, ORM entities and HTTP objects do not travel inward.
- **Clean Architecture is a direction of dependency, not a number of layers.** Martin's four rings are an illustration. Two rings with the dependency rule honoured (core and adapters) are Clean Architecture. Four rings of pass-through are not.
- **You pay for it at every boundary crossing.** Mapping between persistence models and domain objects, an interface per external dependency, and more files per feature. The payment is worth it only where the rules are complex enough to need protection.

## 3. Mandatory Rules

These rules apply to modules that have adopted Clean or Hexagonal Architecture (stated in the project profile or evident from `domain/ application/ infrastructure/` structure). They do not apply to small projects or simple modules.

**MUST**

- **CARCH-01** Dependencies MUST point inward only: domain and application code import nothing from infrastructure, presentation, the web framework, the ORM, or any HTTP, queue or SDK client. One outward import makes the core untestable without that detail and removes the reason for the architecture. Enforce it with an import rule or architecture test ([architectural-boundaries](./architectural-boundaries.md)).
- **CARCH-02** Everything the core needs from outside (persistence, payment, email, clock, ID generation, other modules) MUST be expressed as a port: an interface defined in the application or domain layer, in the core's own terms. An adapter in infrastructure MUST implement it. The core then dictates the contract and the detail conforms.
- **CARCH-03** A use case MUST accept and return plain data defined by the application layer (commands, queries, result objects or domain objects), never request objects, ORM models or framework types, because those types carry outer-layer dependencies inward.
- **CARCH-04** Concrete adapters MUST be bound to ports in one place, the composition root (application start-up or the framework's module wiring), because wiring scattered through the code hides which implementation is in use and reintroduces outward imports.
- **CARCH-05** Port names and signatures MUST use domain language, not the vocabulary of the technology behind them (`OrderRepository.save(order)`, not `OrderDao.executeUpsert(row)`; `PaymentGateway.charge`, not `StripeClient.createPaymentIntent`), because a port that mirrors a vendor leaks the vendor into the core and cannot be re-implemented.

**MUST NOT**

- **CARCH-06** You MUST NOT apply Clean Architecture to a small project or a simple CRUD module, because the ports, mappers and use-case classes then outnumber and obscure the trivial logic they wrap. Use [layered-architecture](./layered-architecture.md) there.
- **CARCH-07** You MUST NOT create a layer, port, mapper or DTO that a flow does not need in order to "complete the pattern", because each such piece is mapping and reading cost that protects nothing. Create a port when the core calls something outside; create a separate persistence model and mapper only when the domain object and the stored shape actually differ or the ORM would force infrastructure concerns into the domain.
- **CARCH-08** Controllers and other inbound adapters MUST NOT call repositories or outbound adapters to perform a business operation, bypassing the use case, because the operation's rules and transaction boundary live in the use case. Read-only queries MAY use a query service directly (section 5).

**SHOULD**

- Each use case SHOULD be one class or function with one public operation, named as verb plus noun.
- Domain objects SHOULD hold the rules about their own state; use cases SHOULD coordinate, not decide.
- Ports SHOULD be small and shaped by what the use cases call.
- Reads that only display data SHOULD bypass the domain model and go through a query service returning read DTOs.
- Domain and application code SHOULD be unit-tested with in-memory adapters; adapters SHOULD be integration-tested against the real technology.

**SHOULD NOT**

- You SHOULD NOT create an inbound port interface for each use case when controllers can depend on the use-case class directly; add one only if the language or framework needs it.
- You SHOULD NOT map through more object types than the boundaries require (request DTO → command → domain → persistence model is the maximum, and commonly one or two of these are the same object).
- You SHOULD NOT put framework annotations in the domain, unless the project profile accepts that trade for a specific framework.

**MAY**

- A module MAY use the ORM's entities as its domain objects when the ORM supports persistence-ignorant mapping and the domain stays free of infrastructure imports.
- Different modules in one system MAY differ: Clean Architecture in `orders` and `pricing`, layered in `shipping`.

## 4. Responsibilities

### What it is

Four responsibilities, inner to outer:

| Layer | Contains | May depend on | Never contains |
| --- | --- | --- | --- |
| **Domain** | Entities, value objects, aggregates, domain services, domain events, domain errors, repository interfaces (if the project keeps them here) | Nothing but the language and small pure libraries | Framework, ORM, HTTP, SQL, logging of infrastructure, DTOs for the API |
| **Application** | Use cases, commands and queries, ports for outbound dependencies, application errors, transaction demarcation | Domain | HTTP types, SQL, concrete clients |
| **Infrastructure** (outbound adapters) | Repository implementations, ORM models and mappers, API clients, message publishers, clock and ID implementations | Application, domain, frameworks and drivers | Business rules |
| **Presentation** (inbound adapters) | Controllers, route handlers, message consumers, CLI commands, request/response DTOs | Application (and domain types where returned) | Business rules, direct database access for writes |

**Hexagonal Architecture (Ports and Adapters)** describes the same structure from the core's point of view. The **application core** (domain plus application) sits inside; it exposes **driving (inbound) ports**, which are the use cases, and requires **driven (outbound) ports**, such as `OrderRepository` and `PaymentGateway`. **Driving adapters** (HTTP controller, queue consumer, CLI, test) call the core. **Driven adapters** (SQL repository, Stripe client, SMTP mailer, in-memory fake) are called by it. Any adapter can be swapped without touching the core. Onion Architecture is another name for the same dependency rule. This rule set treats the three as one approach and uses these terms: use case, port, adapter.

### When to use it

- A module with many business rules and invariants that interact (pricing, order lifecycle, billing).
- Rules that must be tested exhaustively and quickly, without a database.
- Long-lived systems where frameworks, providers or storage are expected to change under stable rules.
- Several delivery mechanisms for the same operations (HTTP API, queue consumer, scheduled job, CLI).

### When not to use it

- Small projects and CRUD modules: no rules to protect (CARCH-06).
- Prototypes and short-lived tools.
- Read-heavy reporting modules: there is no domain behaviour; query the data directly.
- A team or codebase committed to an active-record framework where separating the domain fights the framework at every step and the domain is not complex enough to justify the fight.

## 5. Implementation Guidelines

### Folder structure

Inside one module of a modular monolith (or the whole `src/` of a single-module service):

```text
orders/
├─ domain/
│  ├─ order.ts                      # aggregate root: state and rules
│  ├─ order-line.ts
│  ├─ money.ts                      # value object (or imported from a shared kernel)
│  ├─ order-errors.ts               # OrderNotCancellableError …
│  └─ order-repository.ts           # port: interface in domain terms
├─ application/
│  ├─ place-order.ts                # use case + its command type
│  ├─ cancel-order.ts
│  ├─ ports/
│  │  ├─ payment-gateway.ts         # outbound port
│  │  └─ clock.ts
│  └─ queries/
│     └─ order-queries.ts           # read-side port returning DTOs
├─ infrastructure/
│  ├─ sql-order-repository.ts       # adapter: implements OrderRepository
│  ├─ order-record.mapper.ts        # only if stored shape ≠ domain shape
│  ├─ sql-order-queries.ts
│  └─ stripe-payment-gateway.ts     # adapter: implements PaymentGateway
├─ api/
│  ├─ orders.controller.ts          # inbound adapter
│  └─ order.dto.ts                  # request/response shapes
└─ index.ts                         # module public API and wiring
```

Create folders when they have content. A module with no external calls has no `ports/` folder.

### Boundaries and dependency direction

```text
        api (controllers)            infrastructure (adapters)
              │                               │
              ▼                               ▼   implements ports
        ┌──────────── application (use cases, ports) ────────────┐
        │                         │                              │
        │                         ▼                              │
        │                 domain (entities, rules)               │
        └────────────────────────────────────────────────────────┘
   Source-code dependencies: api → application → domain ← infrastructure → application
```

At runtime control flows controller → use case → port → adapter → database. At compile time the adapter depends on the port, not the reverse. That inversion is the whole mechanism ([solid-principles](../00-foundation/solid-principles.md), SOLID-03).

### Communication between layers

1. The controller validates the request and builds a **command** (plain object).
2. It calls the **use case**. The use case loads aggregates through a repository port, calls domain methods, calls other ports, saves, and returns a result (an ID, a small result object).
3. The controller maps the result to a response DTO.
4. Errors: the domain throws domain errors, the use case lets them pass or throws application errors, and the presentation layer's error handler translates them to HTTP ([error-handling](../07-quality-and-maintainability/error-handling.md)).
5. Transactions are opened by the use case through a port or by a decorator/middleware around it, never by the controller or inside the domain ([transactions](../05-data-and-persistence/transactions.md)).

### The minimum viable form

Do not start with every element. A module qualifies as Clean Architecture with:

- a `domain` folder that imports nothing from outside,
- use cases that depend on ports,
- adapters that implement them,
- one wiring point.

Add only on need: a separate persistence model and mapper (when the ORM cannot map the domain object cleanly); a query side (when reads through aggregates are awkward or slow); domain events (when other parts react); presenters or output ports (rarely; returning a value is enough for most applications).

### Reads

Use cases that change state go through the domain. Screens and list endpoints do not need aggregates: define a query port in `application/queries` that returns read DTOs, and implement it with direct SQL or ORM projections in infrastructure. This is a light read/write split, not full CQRS; see [cqrs](../04-design-patterns/cqrs.md) for when to go further.

## 6. Decision Criteria

```text
Should this module use Clean / Hexagonal Architecture?
├─ Does the project profile already say so? → yes, follow it. Stop.
├─ Is the module mostly CRUD with few rules? → no. Layered. Stop.
├─ Do its rules interact, carry invariants, and need tests without a database?
│  ├─ no  → layered inside the module; revisit when that changes.
│  └─ yes → Clean Architecture for this module only.

Inside an adopted module: do I need this element?
├─ Port?            → only if the core calls something outside itself.
├─ Mapper + record? → only if the domain object and stored shape differ, or the ORM
│                     would put infrastructure in the domain.
├─ Use-case class?  → yes for every state-changing operation.
├─ Use case for a plain read? → no; query service.
├─ Inbound port interface? → no, unless the framework requires one.
└─ Domain service / event / factory? → see architectural-decisions.md.
```

## 7. Recommended Examples

```ts
// Correct
// orders/domain/order-repository.ts — port, domain terms
export interface OrderRepository {
  getById(id: OrderId): Promise<Order>;          // throws OrderNotFoundError
  save(order: Order): Promise<void>;
}

// orders/application/cancel-order.ts — use case
export interface CancelOrderCommand { orderId: string; requestedBy: string; }

export class CancelOrder {
  constructor(
    private readonly orders: OrderRepository,
    private readonly payments: PaymentGateway,
    private readonly clock: Clock,
  ) {}

  async execute(command: CancelOrderCommand): Promise<void> {
    const order = await this.orders.getById(OrderId.of(command.orderId));
    order.cancel(CustomerId.of(command.requestedBy), this.clock.now());   // rule lives in the entity
    if (order.paymentId) await this.payments.refund(order.paymentId, order.total);
    await this.orders.save(order);
  }
}

// orders/infrastructure/sql-order-repository.ts — adapter
export class SqlOrderRepository implements OrderRepository {
  constructor(private readonly db: Database) {}

  async getById(id: OrderId): Promise<Order> {
    const record = await this.db.order.findUnique({ where: { id: id.value }, include: { lines: true } });
    if (!record) throw new OrderNotFoundError(id);
    return toDomain(record);
  }

  async save(order: Order): Promise<void> { /* upsert order and lines */ }
}

// orders/api/orders.controller.ts — inbound adapter
router.post('/orders/:orderId/cancel', requireCustomer, async (req, res) => {
  const { orderId } = cancelOrderParams.parse(req.params);
  await cancelOrder.execute({ orderId, requestedBy: req.auth.customerId });
  res.status(204).end();
});

// orders/index.ts — composition root for the module
export function createOrdersModule(deps: { db: Database; payments: PaymentGateway; clock: Clock }) {
  const orders = new SqlOrderRepository(deps.db);
  return { cancelOrder: new CancelOrder(orders, deps.payments, deps.clock) };
}
```

`CancelOrder` and `Order` import nothing from the ORM, the web framework or Stripe. A unit test builds `CancelOrder` with an in-memory repository and a fake gateway and exercises every cancellation rule in milliseconds.

## 8. Anti-Patterns

```ts
// Incorrect: outward dependency from the core (CARCH-01, CARCH-03)
// orders/application/cancel-order.ts
import { Request } from 'express';
import { PrismaClient } from '@prisma/client';
import Stripe from 'stripe';

export class CancelOrder {
  constructor(private prisma: PrismaClient, private stripe: Stripe) {}
  async execute(req: Request) { /* … */ }
}
```

The folder names say Clean Architecture; the imports say layered. This is the most common failure: structure adopted, dependency rule ignored.

```ts
// Incorrect: port that mirrors the vendor (CARCH-05)
export interface PaymentPort {
  createPaymentIntent(params: Stripe.PaymentIntentCreateParams): Promise<Stripe.PaymentIntent>;
}
```

The core still depends on Stripe's types; no other provider can implement this.

```text
// Incorrect: ceremony for CRUD (CARCH-06, CARCH-07)
"Rename product" implemented as:
RenameProductRequestDto → RenameProductCommand → IRenameProductUseCase → RenameProductUseCase
→ IProductRepository → ProductRepository → ProductMapper → ProductOrmEntity
+ RenameProductResponseDto + RenameProductPresenter
```

Ten types for `UPDATE products SET name = …`. There is no rule to protect. In a simple module this is a controller and an ORM call.

```ts
// Incorrect: anemic domain, all rules in the use case
class Order { status: string; customerId: string; paymentId?: string; }   // data only

class CancelOrder {
  async execute(command: CancelOrderCommand) {
    const order = await this.orders.getById(command.orderId);
    if (order.customerId !== command.requestedBy) throw new Error('Forbidden');
    if (order.status !== 'placed' && order.status !== 'paid') throw new Error('Not cancellable');
    order.status = 'cancelled';
    /* … */
  }
}
```

The architecture's cost is paid, but the rules are in use cases where the next use case will duplicate them. Move the rule into `Order.cancel()`.

Other forms: a controller that calls `orderRepository.save()` directly for a state change (CARCH-08); domain entities returned as API responses so a field rename breaks clients; `new SqlOrderRepository()` inside a use case (CARCH-04); a generic `IRepository<T>` port with `findAll/update/delete` that no use case asked for; one mapper per layer hop with identical fields on both sides.

## 9. Exceptions

- **Pragmatic domain annotations.** Some stacks make it costly to keep mapping metadata out of the domain. A project MAY allow ORM mapping annotations or attributes on domain classes if the profile records it and the domain still has no behavioural dependency on the ORM (no queries, sessions or lazy-loading calls in domain code). The technology file says what is idiomatic.
- **Shared kernel.** A few small, stable value types (`Money`, IDs) MAY be imported by several modules' domains from a shared kernel ([shared-code](../02-code-organization/shared-code.md)).
- **Simple operations in a complex module.** A trivial lookup endpoint in an otherwise complex module uses a query service, not a use case with an aggregate. That is the read path, not a deviation.
- **Logging and tracing.** Use cases MAY call a logger through a minimal port or the project's ambient logger; this does not break CARCH-01 as long as no concrete logging framework type is imported into the domain.
- **Legacy modules being migrated.** New use cases follow the target structure; old ones are moved when touched. The profile names the module as in migration.

Any other deviation from a MUST: name the rule ID and reason in the change, and record lasting ones in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] No file under `domain/` or `application/` imports from `infrastructure/`, `api/`, the web framework, the ORM or a vendor SDK (CARCH-01). Run the project's import or architecture check.
- [ ] Every external thing a use case calls is a port in the core's vocabulary with an adapter in infrastructure (CARCH-02, CARCH-05).
- [ ] Use cases take and return plain application or domain types (CARCH-03).
- [ ] Adapters are constructed only in the composition root or the framework's wiring (CARCH-04).
- [ ] State-changing endpoints call a use case; none calls a repository directly (CARCH-08).
- [ ] Business rules added in this change are in domain objects or domain services, not in controllers or adapters.
- [ ] No port, mapper, DTO or interface was added that has identical shape to its neighbour and no boundary reason (CARCH-07).
- [ ] The module being changed is one the profile (or its structure) marks as using this architecture; nothing was "upgraded" to it in passing (CARCH-06).
- [ ] New rules have unit tests that run without a database.
