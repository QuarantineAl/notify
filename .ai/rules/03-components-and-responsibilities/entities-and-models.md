# Entities and Domain Models

> Scope: the components that represent business concepts: entities, value objects and aggregates, how they protect their invariants, and how they relate to ORM persistence models. DDD strategy (bounded contexts, aggregate design) is in domain-driven-design; ORM mapping detail is in orm-guidelines.
> Rule ID prefix: `ENT`
> Related: [domain-services](./domain-services.md), [factories](./factories.md), [repositories](./repositories.md), [dto-and-data-transfer](./dto-and-data-transfer.md), [validation](../07-quality-and-maintainability/validation.md), [domain-driven-design](../01-architecture/domain-driven-design.md), [orm-guidelines](../05-data-and-persistence/orm-guidelines.md), [clean-architecture](../01-architecture/clean-architecture.md)

## At a glance

- **ENT-01, ENT-02** An entity with invariants enforces them at creation and in every state-changing method. Rule-bound changes go through methods named for the business action (`cancel`, `markPaid`); no public setters for those fields.
- **ENT-03, ENT-04** Entities have stable, explicit identity and are equal by ID. Value objects are immutable and compared by value; operations return a new instance.
- **ENT-05** Represent money exactly (integer minor units or a decimal type) with its currency, never as binary floating point.
- **ENT-06** No I/O in entities or value objects: no database, repository, HTTP, messaging, files, or direct clock or environment reads. Pass in what is needed (`cancel(now)`); Active Record is the stated exception.
- **ENT-07** No transport or presentation concerns in an entity (HTTP types, response formatting, JSON field naming, UI labels).
- **ENT-08** An aggregate refers to another aggregate by ID, never by direct object reference, and never modifies its internals.
- **Default:** start with one class (the ORM model is the entity); split into entity plus persistence model only when the ORM prevents keeping it valid or the architecture requires an ORM-free domain.

## 1. Purpose

Entities and value objects are where the business's concepts and rules are written in code: what an order is, what it must always satisfy, and what can be done to it. When they do this job, a rule such as "a shipped order cannot be cancelled" exists once, next to the data it protects, and cannot be bypassed. When they do not, the same rule is re-implemented (and sometimes forgotten) in every service that touches the data.

"Model" means different things in different stacks. This file uses:

- **Entity**: an object with identity and a lifecycle (`Order`, `Customer`, `Invoice`). Two orders with the same data are still different orders.
- **Value object**: an immutable object defined only by its values (`Money`, `Address`, `EmailAddress`, `OrderId`).
- **Aggregate**: an entity plus the children it owns and keeps consistent (`Order` with its `OrderLine`s), loaded and saved as a unit.
- **Persistence model / ORM model**: the class the ORM maps to a table. It may or may not be the same class as the entity (section 5.3).

## 2. Core Principles

- **An object is responsible for its own validity.** If `Order` can be put into an invalid state from outside, every caller must know every rule. If it cannot, nobody has to.
- **Behaviour lives with the data it needs.** "Tell, don't ask": call `order.cancel(now)` instead of reading `status`, deciding outside, and writing `status` back.
- **The domain model is sized to the domain.** Rich entities pay off where there are rules. A table of product categories with a name has no rules; a plain record is the correct model for it.
- **The domain should outlive the framework where independence is needed.** In complex modules, entities that import the web framework or ORM cannot be tested or reasoned about without them.
- **Value objects remove whole classes of bugs.** `Money` cannot be added across currencies; an `EmailAddress` that exists is valid.

## 3. Mandatory Rules

**MUST**

- **ENT-01** An entity that has invariants MUST enforce them in its constructor/factory and in every method that changes its state, so that no instance can exist in an invalid state, because an invariant checked only by callers is checked only by the callers who remember. An invariant is a rule that must hold at all times for the data to be meaningful: an order has at least one line; a total equals the sum of its lines; a refund never exceeds the captured amount.
- **ENT-02** State changes that are subject to a rule MUST go through a method named for the business action (`cancel`, `markPaid`, `addLine`), and the fields involved MUST NOT be publicly settable, because a public setter is a way around every rule the entity has.
- **ENT-03** Entity identity MUST be stable and explicit: equality of entities is by ID, never by comparing all fields, because two loads of the same order must be the same order even if one has changed.
- **ENT-04** Value objects MUST be immutable and compared by value, because a shared mutable value (one `Address` instance on two orders) changes in both places at once. Operations return a new instance.
- **ENT-05** Monetary amounts MUST be represented exactly (integer minor units or a decimal type) together with their currency, never as binary floating point, because `0.1 + 0.2 !== 0.3` and rounding drift in totals and invoices is a correctness and legal problem.

**MUST NOT**

- **ENT-06** An entity or value object MUST NOT perform I/O or call infrastructure: no database queries, repository calls, HTTP calls, message publishing, file access, or reading the system clock or environment directly, because that makes domain rules slow and non-deterministic to test and couples them to infrastructure. Pass in what is needed (`cancel(now: Date)`), and let the use case do the I/O. (Active Record models are the stated exception in section 9.)
- **ENT-07** An entity MUST NOT depend on transport or presentation concerns (HTTP request types, response formatting, JSON field naming, UI labels), because the same entity serves every entry point; presentation belongs to DTOs and mappers.
- **ENT-08** One aggregate MUST NOT hold direct object references to, or modify the internals of, another aggregate; it refers to it by ID (`order.customerId`, not `order.customer.addresses.push(...)`), because cross-aggregate object graphs make it impossible to load, save and lock one consistent unit.

**SHOULD**

- Entities SHOULD expose behaviour and read-only views of their state; collections SHOULD be returned as read-only copies so children cannot be modified behind the aggregate's back.
- A primitive that has rules or a unit SHOULD become a value object once it appears in more than a couple of places or has caused a bug: `Money`, `EmailAddress`, `Quantity`, `DateRange`. Do not wrap every string; see section 6.
- Where the project requires domain independence (Clean Architecture modules, complex domains), entities SHOULD have no imports from the ORM or framework, and mapping SHOULD happen in the repository.
- Where the ORM model is used as the entity (small and many medium projects), business methods SHOULD still be put on the model class rather than in services, as far as the ORM allows.
- Entities SHOULD raise domain errors named for the violated rule (`OrderNotCancellableError`), not generic errors. See [error-handling](../07-quality-and-maintainability/error-handling.md).
- Aggregates SHOULD be small. An `Order` that loads the `Customer`, all their other orders and every `Product` is an aggregate drawn too large.

**SHOULD NOT**

- A project SHOULD NOT create a separate domain entity that mirrors the ORM model field for field with no behaviour, plus a mapper between them. That is two classes and a mapper for nothing; use the ORM model until there is behaviour or a mapping mismatch to justify the split.
- Entities SHOULD NOT have a setter per field generated by habit.
- Entities SHOULD NOT contain logic that needs several aggregates or outside data to decide; that is a domain service or use case. See [domain-services](./domain-services.md).
- Inheritance hierarchies of entities (`DigitalOrder extends Order extends BaseEntity extends Auditable`) SHOULD NOT be used to share fields. Prefer composition; see [solid-principles](../00-foundation/solid-principles.md).

**MAY**

- A simple data holder with no rules MAY be a plain record, interface or ORM model with public fields.
- An entity MAY record domain events it produced (`order.pullEvents()`) for the use case to publish; see [observer-and-events](../04-design-patterns/observer-and-events.md).

## 4. Responsibilities

| Belongs in an entity / value object | Does not belong (and where it goes instead) |
| --- | --- |
| The data that defines the concept | Loading or saving itself → [repositories](./repositories.md) (except Active Record) |
| Invariants and their enforcement | Format validation of raw request input → [validation](../07-quality-and-maintainability/validation.md) |
| State transitions (`place`, `pay`, `ship`, `cancel`) | Workflow across aggregates, transactions → [services-and-use-cases](./services-and-use-cases.md) |
| Calculations on its own data (`total()`, `isOverdue(asOf)`) | Rules needing several aggregates or policies → [domain-services](./domain-services.md) |
| Equality: by ID (entity), by value (value object) | JSON shape, API field names → [dto-and-data-transfer](./dto-and-data-transfer.md) |
| Named constructors for valid creation | Complex assembly from many sources → [factories](./factories.md) |
| Domain errors and domain events it raises | Sending mail, calling payment, logging requests → use case / infrastructure |

**Dependencies**

| May depend on | Must not depend on |
| --- | --- |
| Other entities and value objects of the same aggregate | Repositories, ORM sessions, database |
| Shared value objects (`Money`) | Controllers, DTOs, HTTP types |
| Domain service contracts passed as method arguments, when needed | Application services / use cases |
| The language's standard library | External SDKs, framework classes (where domain independence is required) |

**What may depend on entities:** domain services, use cases, repositories, factories, mappers and tests. In a modular project, code outside the module does not; it receives DTOs.

## 5. Implementation Guidelines

### 5.1 Naming

- Entities and value objects carry the business's noun with no suffix: `Order`, `OrderLine`, `Customer`, `Money`, `Address`.
- Add a suffix only to tell two classes for the same concept apart: `Order` (entity) and `OrderRecord` or `OrderModel` (persistence model). Choose one suffix per project.
- Methods are business verbs: `place`, `addLine`, `markPaid`, `ship`, `cancel`. Not `setStatus`, `update`, `process`.
- Typed IDs where the language makes them cheap: `OrderId`, `CustomerId`.

### 5.2 Folder location

| Project structure | Location |
| --- | --- |
| Layer-based | `src/models/order.ts` (ORM model is the model) |
| Feature-based | `src/orders/order.ts`, `src/orders/order-line.ts` |
| Modular, layered module | `modules/orders/domain/order.ts`; persistence model in `modules/orders/infrastructure/order.mapping.ts` |
| Shared value objects | `src/shared/money/money.ts` (see [shared-code](../02-code-organization/shared-code.md)) |

### 5.3 Domain entity vs ORM persistence model

| Approach | What it is | Fits |
| --- | --- | --- |
| **One class**: the ORM model is the entity | Business methods are added to the mapped class | Small and many medium projects; ORMs that map plain classes well (EF Core, Hibernate, Doctrine) or Active Record models with modest rules |
| **Two classes**: domain entity + persistence model, mapped in the repository | The entity has no ORM imports; the repository converts | Complex domains; the table shape differs from the domain shape; the ORM forces public setters or empty constructors that break invariants; Clean Architecture modules |

Start with one class. Split when the ORM's requirements make it impossible to keep the entity valid, or when the project's architecture requires an ORM-free domain. The split costs a mapper and discipline on every schema change; it must buy something.

### 5.4 Anaemic vs rich

An **anaemic** model (data only, rules in services) is acceptable for data that has no rules. It is an anti-pattern for data that does: the rules exist anyway, scattered. Move a rule onto the entity when it concerns only that entity's own data.

## 6. Decision Criteria

**When to introduce a domain entity with behaviour:**

- The concept has invariants or a lifecycle with state transitions. → Entity with methods.
- The same check on the same data appears in two or more services. → Move it onto the entity.
- The data is a record with no rules (lookup table, log entry, settings row). → Plain model or record. Stop; do not add methods or a separate domain class.

**When to introduce a value object:**

- The value has validation, a unit or arithmetic (`Money`, `Quantity`, `EmailAddress`, `DateRange`). → Yes.
- Two primitives always travel together (`amount` + `currency`, `start` + `end`). → Yes.
- Mixing up arguments of the same primitive type has happened or is likely (`customerId` vs `orderId`). → Typed IDs, if cheap in the language.
- It is a free-text name or description with no rules. → No. A `string` is fine.

**When to separate the entity from the ORM model:** see 5.3. The module-level decision (how much domain modelling a project needs) is in [domain-driven-design](../01-architecture/domain-driven-design.md) and [architectural-decisions](../01-architecture/architectural-decisions.md).

## 7. Recommended Examples

```ts
// Correct: domain/order.ts
export type OrderStatus = "pending" | "paid" | "shipped" | "cancelled";

export class Order {
  private constructor(
    readonly id: OrderId,
    readonly customerId: CustomerId,            // reference by ID (ENT-08)
    private _lines: OrderLine[],
    private _status: OrderStatus,
    readonly placedAt: Date,
    private _cancelledAt: Date | null,
  ) {}

  static place(id: OrderId, customerId: CustomerId, lines: OrderLine[], placedAt: Date): Order {
    if (lines.length === 0) throw new EmptyOrderError(id);
    if (lines.length > MAX_ORDER_LINES) throw new TooManyOrderLinesError(id, lines.length);
    return new Order(id, customerId, [...lines], "pending", placedAt, null);
  }

  get status(): OrderStatus { return this._status; }
  get lines(): readonly OrderLine[] { return this._lines; }

  total(): Money {
    return this._lines
      .map((l) => l.unitPrice.multiply(l.quantity))
      .reduce((sum, m) => sum.add(m));
  }

  canBeCancelled(): boolean {
    return this._status === "pending" || this._status === "paid";
  }

  cancel(now: Date): void {                      // time is passed in (ENT-06)
    if (!this.canBeCancelled()) throw new OrderNotCancellableError(this.id, this._status);
    this._status = "cancelled";
    this._cancelledAt = now;
  }

  markPaid(): void {
    if (this._status !== "pending") throw new InvalidOrderTransitionError(this.id, this._status, "paid");
    this._status = "paid";
  }
}
```

There is no way to build an empty order or to cancel a shipped one. The rules are testable with no database, clock or framework.

```ts
// Correct: a record with no rules stays a record
export interface ProductCategory {
  id: string;
  name: string;
  parentId: string | null;
}
```

## 8. Anti-Patterns

```ts
// Incorrect: anaemic entity with rules scattered in services (ENT-01, ENT-02)
export class Order {
  id!: string;
  status!: string;
  lines: OrderLine[] = [];
  total!: number;                               // float money (ENT-05), stored separately from lines
}

// order.service.ts
if (order.status !== "shipped") { order.status = "cancelled"; }

// admin.service.ts
order.status = "cancelled";                     // forgot the rule

// import.job.ts
order.lines = []; order.total = 99.9;           // empty order with a total
```

Three writers, three versions of the rule. Any code can produce an order whose total does not match its lines.

```ts
// Incorrect: entity doing I/O and presentation (ENT-06, ENT-07)
export class Order {
  async cancel() {
    if (new Date().getHours() > 22) throw new HttpException(400, "Too late today");
    this.status = "cancelled";
    await db.orders.update(this);
    await stripe.refunds.create({ charge: this.chargeId });
    await mailer.send(this.customer.email, "Cancelled");
  }
  toJSON() { return { order_id: this.id, status_label: i18n.t(this.status) }; }
}
```

Testing the cancellation rule now needs a database, Stripe, a mail server and the right time of day.

```ts
// Incorrect: mirror classes with no purpose
export class OrderEntity { id: string; status: string; total: number; }   // domain
export class OrderModel  { id: string; status: string; total: number; }   // ORM
export class OrderMapper { toEntity(m: OrderModel): OrderEntity { /* copy every field */ } }
```

No behaviour, no mapping mismatch: the split costs a mapper and buys nothing.

Other shapes to avoid: primitive obsession where it hurts (`amount: number, currency: string` passed separately through ten functions); a `BaseEntity` with `save()`, `validate()`, `toDto()` and audit hooks that every entity inherits; an `Order` aggregate that eagerly contains `Customer`, `Product` and `Payment` objects.

## 9. Exceptions

- **Active Record ORMs** (Eloquent, Rails-style models): the model persists itself, so ENT-06 is relaxed for the model's own persistence calls. Rules about external calls, HTTP and presentation still apply; keep business methods on the model and orchestration in services or actions.
- **ORM-mapped entities** may need a protected parameterless constructor, annotations or attributes. That is acceptable under the one-class approach; keep setters non-public where the ORM allows it.
- **Read models, DTOs and projections** are not entities and may be plain data with public fields.
- **Languages without access modifiers or cheap value types**: apply the intent (named operations, no direct mutation from outside) by convention and review.
- **Importing and migration tools** may need to reconstruct entities in historical states; give them an explicit `rehydrate`/`fromPersistence` path rather than public setters.

When deviating, name the ENT rule and the reason; record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] Every invariant I know of for this entity is enforced inside it, at creation and on every change.
- [ ] No rule-bearing field has a public setter; changes go through named business methods.
- [ ] The entity performs no I/O and does not read the clock or environment itself.
- [ ] It imports nothing from HTTP, presentation or (where independence is required) the ORM or framework.
- [ ] Money is exact and carries its currency.
- [ ] Value objects are immutable and compared by value; entities are compared by ID.
- [ ] Other aggregates are referenced by ID.
- [ ] A rule I added to a service does not belong on the entity instead (it needs more than the entity's own data).
- [ ] I did not create a behaviour-free domain class that mirrors the ORM model, nor wrap primitives that have no rules.
- [ ] The rules I added have unit tests that need no database.
