# Modules and the Modular Monolith

> Scope: business modules with public APIs, private internals and owned data, and the modular monolith built from them: what a module is, how it is laid out inside and wired, how modules communicate, share a database and stay independent. Top-level folder choices are in project-structure, boundary enforcement in architectural-boundaries, extraction to services in microservices.
> Rule ID prefix: `MODMON`
> Related: [architecture-principles](./architecture-principles.md), [architectural-boundaries](./architectural-boundaries.md), [dependency-management](./dependency-management.md), [microservices](./microservices.md), [domain-driven-design](./domain-driven-design.md), [project-structure](../02-code-organization/project-structure.md), [shared-code](../02-code-organization/shared-code.md), [observer-and-events](../04-design-patterns/observer-and-events.md)

## At a glance

- **MODMON-01, MODMON-04** Each module has one public entry point and others import only from it. Its API exchanges plain data (IDs, DTOs, shared-kernel values), never entities, ORM models or repositories.
- **MODMON-02, MODMON-06** Each table is owned by exactly one module; only it reads or writes the table. No joins, queries or foreign-key-dependent logic on another module's tables, reports included.
- **MODMON-03** Dependencies between modules are acyclic.
- **MODMON-05** Once an operation has more than one unrelated reaction in other modules, the owner publishes a domain event and the others subscribe. Call a single essential synchronous collaborator directly.
- **MODMON-07** Never create a module for something that is not a separate business capability (per entity, per layer, a `common` module with business logic).
- **MODMON-08** Shared code (`shared/`, `common/`, shared kernel) holds no module's business rules, and depends on no module (same as DEP-09).
- **MODMON-09** A module's wiring (implementations, registrations) lives in one file or folder of the module, called from the composition root.
- **Default:** Start a module flat and add `api / application / domain / infrastructure` only past about 15 files or when rules need protection. Never add layers to match a sibling.

## 1. Purpose

A modular monolith gives most of what teams want from microservices (clear ownership, independent change, a codebase that shows the business) without the network between the parts. It is this rule set's default for new business applications of medium size and above. This file defines a module, the rules that keep modules independent inside one process and one database, and the signs that a module should be split, merged or extracted. It prevents the monolith from decaying into a big ball of mud, and prevents the opposite error of jumping to distributed services to get modularity.

## 2. Core Principles

- **Modularity is a property of the code, not of the deployment.** If the parts cannot be kept separate in one process where the compiler can help, they will not stay separate across a network where it cannot.
- **A module is a business capability.** `orders`, `payments`, `shipping`, `invoicing`: each owns its rules, its data and its vocabulary. A module is not a technical layer (`services`) or a single entity (`order-line`).
- **A module has a small public API and a private inside.** Other modules see only what it exports. Everything else can be restructured freely. This is information hiding applied at the largest scale inside a process.
- **A module owns its data.** Only its code reads and writes its tables. One shared database is fine; shared tables are not.
- **Coupling between modules is deliberate and one-directional.** Module dependencies form a graph without cycles. Where two modules would need each other, an event, a moved responsibility or a merge resolves it.
- **In-process is a feature.** Calls between modules are function calls, and a use case can be one database transaction. Do not give that up by simulating a network (internal HTTP, serialising between modules) without a reason.

## 3. Mandatory Rules

MODMON-01 to MODMON-04, MODMON-06 and MODMON-09 apply once a project is organised in modules or feature folders with a boundary. MODMON-05, MODMON-07 and MODMON-08 apply to projects structured as a modular monolith. A small layer-based project has no modules and can skip this file.

**MUST**

- **MODMON-01** Each module MUST expose a single public entry point (an index file, a `public` or `api` folder, a package's exported surface, the language's visibility modifiers, a facade) and other modules MUST import only from it, because anything importable becomes depended on, and then the module cannot change its internals. Enforcement is in [architectural-boundaries](./architectural-boundaries.md).
- **MODMON-02** Each database table (or collection) MUST be owned by exactly one module, and only that module's code MUST read or write it. Other modules get the data through the owner's public API, because a table used by two modules is a hidden shared contract that neither can change safely. This is a data-integrity rule: the owner's invariants are bypassed by foreign writes.
- **MODMON-03** Dependencies between modules MUST be acyclic, because modules in a cycle can only be understood, tested, changed and extracted together; they are one module with extra ceremony. See [dependency-management](./dependency-management.md).
- **MODMON-04** A module's public API MUST exchange plain data (IDs, DTOs, value types from the shared kernel) and MUST NOT hand out its entities, ORM models or repositories, because a caller holding another module's entity can change its state without its rules and depends on its internal shape.
- **MODMON-05** Once an operation has more than one unrelated reaction in other modules, the module that owns it MUST publish a domain event that the others subscribe to, instead of the operation calling each reaction, because otherwise the upstream module depends on all its downstream modules and cycles follow. A single, essential, synchronous collaborator is called directly. See [Should I introduce an event?](./architectural-decisions.md#should-i-introduce-an-event).
- **MODMON-09** A module's wiring (which implementations it uses, what it registers with the application) MUST be in one file or folder of the module, called from the application's composition root, because scattered registration makes it impossible to see what a module consists of. See [dependency-injection](../03-components-and-responsibilities/dependency-injection.md).

**MUST NOT**

- **MODMON-06** A module MUST NOT join to, define foreign-key-dependent logic on, or query another module's tables, including in reports, because that is MODMON-02 broken through SQL. Cross-module read needs are met by the owner's query API, a read model built from events, or a dedicated reporting module with an agreed, documented read contract.
- **MODMON-07** You MUST NOT create a new module for something that is not a separate business capability (a module per entity, a module per layer, a `common` module holding business logic), because wrong boundaries are worse than none: every feature then crosses them. See [Should I create a new module?](./architectural-decisions.md#should-i-create-a-new-module).
- **MODMON-08** Shared code (`shared/`, `common/`, shared kernel) MUST NOT contain business rules belonging to one module, because shared code is a dependency of everything and must be the most stable code in the system. See [shared-code](../02-code-organization/shared-code.md). That it also depends on no module is the same rule as DEP-09 in [dependency-management](./dependency-management.md).

**SHOULD**

- Modules SHOULD reference each other's data by ID, not by object reference or cross-module ORM relation.
- A module SHOULD be named with the business's word for the area: `orders`, `payments`, `catalog`.
- A module's public API SHOULD be a handful of use-case-level functions and queries, the data types they take and return, and the events the module publishes. Nothing else, and not a generic CRUD surface.
- Cross-module reads for display (an order list showing customer names) SHOULD go through a query on the owning module's public API, or a read model; see [data-access](../05-data-and-persistence/data-access.md).
- The boundary SHOULD be checked by a tool where the stack has one (lint import rules, architecture tests, package visibility), because boundaries that rely on discipline alone do not survive deadlines.
- Each module SHOULD be testable with its neighbours replaced by fakes of their public API.
- Module internals SHOULD use the architecture their own complexity calls for (section 5), and SHOULD NOT add layers to match a sibling module.
- Each module SHOULD keep its own migrations, or clearly prefixed tables or a schema per module, so ownership is visible in the database.

**SHOULD NOT**

- Modules SHOULD NOT talk to each other over HTTP or a message broker inside the same process without a requirement (durability, planned extraction).
- You SHOULD NOT start with many small modules. Start with a few coarse ones and split when a seam shows: its own data, its own rules, and a name the business recognises.
- A module SHOULD NOT be created for a technical concern (`validation`, `database`, `helpers`). Those are infrastructure or shared code.
- A module SHOULD NOT depend on more than a handful of others. One that depends on most of them is either the composition root or a sign that the boundaries are wrong.
- A use case SHOULD NOT span a transaction over several modules' writes as a habit; see section 5 for when it is acceptable.

**MAY**

- A module MAY be a single flat folder with no internal layers.
- Foreign keys between tables of different modules MAY exist for referential integrity when the team accepts that they must be dropped on extraction; the profile SHOULD say which policy applies.
- A small `platform`/`infrastructure` area MAY provide technical services (database connection, HTTP server, config, logging, event bus) to all modules.

## 4. Responsibilities

### What it is

One application, built and deployed as a unit, whose code is divided into modules along business capabilities. Each module has a public API, private internals and its own data. Modules run in the same process and usually share one database server.

| A module owns | A module does not own |
| --- | --- |
| Its use cases and business rules | Another module's rules, even when it needs their result |
| Its entities and tables | Tables it merely reads from: ask the owner |
| Its public API: commands, queries, published events | Cross-cutting technical services: those are `platform` |
| Its inbound adapters (controllers, consumers) | Generic helpers: those are `shared` |

### When to use it

- New business applications of medium size or larger: several feature areas, real rules, one or a few teams.
- A layered monolith in which features have begun to interfere with each other.
- A system that may need to extract a service later and wants that option kept cheap.
- As the consolidation target for microservices that turned out to be too fine-grained.

### When not to use it

- Small projects with a handful of features: module boundaries would be overhead; use [layered-architecture](./layered-architecture.md) with feature folders.
- When a concrete requirement demands separately deployed parts (see [microservices](./microservices.md)); even then, usually only the part with the requirement is extracted and the rest remains a modular monolith.
- When the business capabilities are not yet understood. Begin with fewer, larger modules; guessed boundaries are expensive to move.

## 5. Implementation Guidelines

### Folder structure

```text
src/
├─ modules/
│  ├─ orders/
│  │  ├─ index.ts              # PUBLIC API: the only file other modules import
│  │  ├─ api/                  # controllers, request/response DTOs
│  │  ├─ application/          # use cases
│  │  ├─ domain/               # entities, rules (complex modules)
│  │  ├─ infrastructure/       # repositories, adapters
│  │  └─ migrations/           # this module's tables
│  ├─ payments/
│  │  ├─ index.ts
│  │  ├─ api/
│  │  ├─ application/
│  │  └─ data/                 # simple module: layered inside
│  ├─ shipping/
│  └─ invoicing/
├─ shared/                     # shared kernel: Money, ids, Result; tiny and stable
├─ platform/                   # db, config, http server, logger, event bus
└─ main.ts                     # composition root: builds modules, wires them, starts the server
```

### Inside a module

Choose the layout by the module's own complexity, not by its neighbours':

```text
# Simple module: flat. CRUD plus a little logic.
modules/newsletter/
├─ index.ts
├─ newsletter.module.ts        # wiring (MODMON-09)
├─ newsletter.controller.ts
├─ subscribe.ts
└─ subscriber.model.ts

# Module with real rules: layered.
modules/orders/
├─ index.ts
├─ orders.module.ts            # wiring (MODMON-09)
├─ api/                        # orders.controller.ts, place-order.request.ts
├─ application/                # place-order.ts, cancel-order.ts, get-order-summary.ts
├─ domain/                     # order.ts, order-line.ts, order-events.ts, order-errors.ts
└─ infrastructure/             # sql-order-repository.ts, order.mapping.ts
```

Start flat. Add the split when the module passes about 15 files or gains rules that deserve protection from framework code. The inner layering rules are in [clean-architecture](./clean-architecture.md) and [layered-architecture](./layered-architecture.md).

The wiring file is one function the composition root calls:

```ts
// Correct: modules/orders/orders.module.ts
export function createOrdersModule(deps: { db: Database; payments: PaymentsApi; events: EventPublisher }) {
  const orders = new SqlOrderRepository(deps.db);
  const placeOrder = new PlaceOrder(orders, deps.payments, deps.events);
  const getOrderSummary = new GetOrderSummary(deps.db);
  const api: OrdersApi = {
    placeOrder: (command) => placeOrder.execute(command),
    getOrderSummary: (orderId) => getOrderSummary.execute(orderId),
  };
  return { api, routes: ordersRoutes(api) };
}
```

### Boundaries

A module's public API (`index.ts`) typically exports:

- command functions or a facade (`orders.placeOrder(command)`),
- query functions returning DTOs (`orders.getOrderSummary(orderId)`),
- event types it publishes (`OrderPlaced`),
- DTO and ID types used in those signatures,
- a factory to construct the module with its dependencies.

It does not export entities, repositories, ORM models, internal services or controllers.

### Dependency direction

```text
        ┌──────────┐      ┌───────────┐
        │  orders  │─────▶│  payments │
        └────┬─────┘      └───────────┘
             │ publishes OrderPlaced
             ▼ (subscribed by)
   ┌──────────┐   ┌────────────┐
   │ shipping │   │ invoicing  │        all ──▶ shared, platform
   └──────────┘   └────────────┘        shared, platform ──▶ no module
```

`orders` calls `payments` directly because it needs the answer to proceed. `shipping` and `invoicing` depend on `orders` (they import its event type); `orders` does not know they exist. Decide the direction by asking which module could exist without the other.

### Communication between modules

Three mechanisms, in order of preference:

1. **Direct call to the public API.** Synchronous, same transaction if wanted, simplest to follow. Use when the caller needs the result now and the dependency direction is acceptable.
2. **In-process domain event.** The owner publishes a fact (`OrderPlaced`); subscribers react. Use when there are several reactions, when the owner should not know its consumers, or to break a would-be cycle. Decide and document whether handlers run inside the publisher's transaction (consistent, but a handler failure fails the operation) or after commit (the operation survives, but handlers need retry or an outbox). See [observer-and-events](../04-design-patterns/observer-and-events.md).
3. **Asynchronous message through a broker or outbox.** Only when the reaction must survive a crash, be retried independently, or the module is planned for extraction. See [messaging-and-events](../06-api-and-integration/messaging-and-events.md).

When two modules would need each other (a cycle, MODMON-03), in order of preference:

- One direction is often really a notification. Payments does not need to call orders; it publishes `PaymentCaptured` and orders listens.
- Or pass the data in. Payments does not need to fetch the order if orders gives it the amount and currency in the call.
- Or invert one direction: the caller defines an interface for what it needs, and the composition root supplies the other module's implementation.
- Or the two are one module. If they cannot be separated without contortions, merge them.

### Transactions and consistency

One database makes a cross-module transaction possible. Policy:

- A use case belongs to one module and its transaction covers that module's writes.
- A direct call into another module MAY join the same transaction when both writes must succeed or fail together and the team accepts the coupling (it will become a saga if a module is extracted).
- Reactions through events SHOULD be designed so that running after commit is acceptable.

Details: [transactions](../05-data-and-persistence/transactions.md).

### Finding module boundaries

- Start from business capabilities and the language people use: where the same word means different things ("product" in catalog versus in shipping), there is a boundary ([domain-driven-design](./domain-driven-design.md)).
- Look at what changes together in version control history: files that always change in the same commit belong together.
- A good module can be described in one sentence without naming another module.
- Too coarse: several people regularly collide in it; unrelated features share internals. Too fine: most features touch three modules; modules call each other chattily; a cycle keeps reappearing. Merge.

## 6. Decision Criteria

```text
Is a modular monolith right for this project?
├─ Small, a handful of features → no; layered with feature folders. Stop.
├─ Several feature areas with rules, one deployable is acceptable → yes.
└─ A written requirement forces separate deployment for some part →
   modular monolith for the rest; extract only that part (microservices.md).

How should module A use something from module B?
├─ A needs the result to continue, and A → B does not create a cycle
│  → call B's public API.
├─ B should react to something that happened in A, and A does not need the result
│  → A publishes an event; B subscribes.
├─ A needs B's data for display or filtering
│  → B's query API; or, if hot, A keeps a local copy updated from B's events.
└─ Any of these would require importing B's internals or tables
   → stop: extend B's public API instead (MODMON-01, MODMON-02).

New module or existing one? → architectural-decisions.md, "Should I create a new module?"
```

## 7. Recommended Examples

```ts
// Correct
// modules/payments/index.ts — public API
export interface PaymentsApi {
  charge(request: { orderId: string; amount: Money; method: PaymentMethodToken }): Promise<PaymentReceipt>;
  refund(paymentId: string, amount: Money): Promise<void>;
}
export type { PaymentReceipt } from './application/payment-receipt';
export { createPaymentsModule } from './payments.module';

// modules/orders/index.ts — public API
export interface OrdersApi {
  placeOrder(command: PlaceOrderCommand): Promise<{ orderId: string }>;
  getOrderSummary(orderId: string): Promise<OrderSummary | null>;
}
export type { OrderPlaced } from './domain/events';
export type { OrderSummary, PlaceOrderCommand } from './application/contracts';
export { createOrdersModule } from './orders.module';

// modules/orders/application/place-order.ts — orders depends on payments' API, by ID and DTO
export class PlaceOrder {
  constructor(
    private readonly orders: OrderRepository,
    private readonly payments: PaymentsApi,
    private readonly events: EventPublisher,
  ) {}

  async execute(command: PlaceOrderCommand): Promise<{ orderId: string }> {
    const order = Order.place(command.customerId, command.lines);
    const receipt = await this.payments.charge({ orderId: order.id, amount: order.total, method: command.paymentMethod });
    order.markPaid(receipt.paymentId);
    await this.orders.save(order);
    await this.events.publish(orderPlaced(order));
    return { orderId: order.id };
  }
}

// modules/shipping/application/on-order-placed.ts — shipping reacts; orders does not know
export class CreateShipmentOnOrderPlaced {
  constructor(private readonly shipments: ShipmentRepository) {}
  async handle(event: OrderPlaced): Promise<void> {
    await this.shipments.save(Shipment.forOrder(event.orderId, event.shippingAddress, event.lines));
  }
}

// main.ts — composition root
const payments = createPaymentsModule({ db, config });
const orders = createOrdersModule({ db, payments: payments.api, events: eventBus });
const shipping = createShippingModule({ db });
eventBus.subscribe('OrderPlaced', shipping.onOrderPlaced);
```

The event carries the data shipping needs (address, lines), so shipping does not call back into orders or read its tables.

## 8. Anti-Patterns

```ts
// Incorrect: reaching into another module's internals and tables (MODMON-01, MODMON-02, MODMON-04)
// modules/invoicing/application/create-invoice.ts
import { OrderEntity } from '../../orders/infrastructure/orm/order.entity';
import { OrderRepository } from '../../orders/infrastructure/sql-order-repository';

const order = await this.orderRepository.getById(orderId);
order.status = 'invoiced';                    // changes orders' state without orders' rules
await this.orderRepository.save(order);
```

```sql
-- Incorrect: cross-module join (MODMON-06)
SELECT i.number, o.status, c.email
FROM invoicing_invoices i
JOIN orders_orders o ON o.id = i.order_id
JOIN customers_customers c ON c.id = o.customer_id;
```

Invoicing now breaks when orders renames a column. Ask `orders` and `customers` through their query APIs, or have invoicing store the fields it needs when it handles `OrderPlaced`.

Other forms:

- **Cyclic modules (MODMON-03).** `orders` imports `shipping` to create shipments; `shipping` imports `orders` to update status. Replace one direction with an event.
- **The `common` dumping ground (MODMON-08).** `shared/` holding `OrderStatusHelper`, `CustomerValidator`, `PricingUtils`. Each belongs to a module.
- **Entity-per-module (MODMON-07).** `order`, `order-line`, `order-status` modules. One capability cut into three; every use case crosses all of them.
- **Distributed monolith in one process.** Modules calling each other over localhost HTTP with JSON, "to be ready for microservices". All the cost of a network, none of the benefit.
- **Public API as CRUD.** `orders.update(id, partial)` exported for anyone to set any field. The module no longer controls its state; export intent (`cancelOrder`, `changeShippingAddress`).
- **God module.** `core` or `main` containing half the system, with thin satellite modules around it.
- **Ceremony module.** `modules/newsletter/domain/entities/`, `application/use-cases/`, `infrastructure/persistence/`, each with one file, for a table with an email column.
- **Boundary in name only (MODMON-04).** An `index.ts` that does `export * from './domain/order'` and `export * from './infrastructure/sql-order-repository'`. Every internal type is now someone's dependency.

## 9. Exceptions

- **Reporting / analytics.** A dedicated reporting module MAY read other modules' tables through database views that the owning modules publish and maintain as a contract, when going through query APIs is impractical for large aggregations. The views are part of each owner's public API and are recorded in the profile.
- **Legacy tables shared before modularisation.** While migrating, a table MAY be read by more than one module. Assign one owner immediately, route all writes through it, and track the remaining foreign reads as debt ([technical-debt](../07-quality-and-maintainability/technical-debt.md)).
- **Legacy reach-ins.** Do not add new imports of another module's internals; remove existing ones when you are changing that code anyway and the task allows.
- **Framework module systems.** Where the framework has its own module mechanism (NestJS modules, Angular lazy routes, Java modules, .NET projects), use it for MODMON-01 and MODMON-09 instead of inventing an `index` convention; the technology file under [13-technology-specific](../13-technology-specific/README.md) explains how.
- **Small projects** do not adopt these rules at all (see "When not to use it"), but benefit from feature folders.

Record lasting deviations in `.ai/project/profile.md` with the rule ID.

## 10. Verification Checklist

- [ ] Every cross-module import in the change targets the other module's public entry point (MODMON-01).
- [ ] No code reads or writes a table owned by another module; no SQL joins across module ownership (MODMON-02, MODMON-06).
- [ ] The change introduced no dependency cycle between modules; the project's cycle or architecture check passes (MODMON-03).
- [ ] Types crossing module boundaries are IDs, DTOs or shared-kernel values, not entities or ORM models (MODMON-04).
- [ ] No upstream module was edited to call a second or third unrelated downstream reaction directly (MODMON-05).
- [ ] Nothing module-specific was added to `shared/` or `platform/` (MODMON-08).
- [ ] If a module was added, it is a distinct business capability and the decision tree in architectural-decisions.md was applied (MODMON-07).
- [ ] New tables are in the owning module's migrations and follow its naming or schema.
- [ ] New wiring is in the module's wiring file and reached from the composition root (MODMON-09).
- [ ] A new module starts flat, and no layers were added only to match another module.
