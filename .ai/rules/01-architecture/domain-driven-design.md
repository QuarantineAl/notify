# Domain-Driven Design

> Scope: DDD as an architectural approach: ubiquitous language, bounded contexts and context mapping (strategic), and aggregates, entities, value objects, domain services, domain events and repositories as a set (tactical); when each is worth using and when it is not; the component-level rules for entities, domain services, factories and repositories are in 03-components-and-responsibilities.
> Rule ID prefix: `DDD`
> Related: [architecture-principles](./architecture-principles.md), [clean-architecture](./clean-architecture.md), [modular-monolith](./modular-monolith.md), [architectural-decisions](./architectural-decisions.md), [entities-and-models](../03-components-and-responsibilities/entities-and-models.md), [domain-services](../03-components-and-responsibilities/domain-services.md), [repositories](../03-components-and-responsibilities/repositories.md), [observer-and-events](../04-design-patterns/observer-and-events.md)

## At a glance

- **DDD-01** Name business concepts with the business's terms, consistently within a bounded context. Never use one term for two concepts in the same context.
- **DDD-02** When one word means different things in two parts of the system, each part has its own model. Never share one class or table for both meanings.
- **DDD-03** Same as ENT-02: in tactical DDD modules, change an aggregate only through root methods that enforce its invariants. Outside code never modifies its inner objects or fields.
- **DDD-04, DDD-05** Load and save an aggregate whole through one repository for its root; changing several in one transaction is a deliberate, stated decision. DDD-05 is the same as ENT-08: refer to other aggregates by ID, never by holding the object.
- **DDD-06** Same as ENT-04, ENT-01: value objects are immutable and validated on creation.
- **DDD-07** Never apply tactical DDD (aggregates, value-object wrappers per field, domain events, per-aggregate repositories, factories) to a CRUD module with few rules.
- **DDD-08** In an independent domain, domain objects never call repositories, external services or the clock, and hold no persistence logic. The use case passes data in.
- **DDD-09** Never consume another context's foreign, unstable or legacy model directly. Translate at the boundary (anti-corruption layer).

## 1. Purpose

Domain-Driven Design (Evans) is a way of building software whose structure and names follow the business it serves. It has two halves that are adopted separately. **Strategic design** (shared language, bounded contexts) is cheap and useful in almost any medium or large project. **Tactical design** (aggregates, value objects, domain events and the rest) is a toolkit for rich, rule-heavy domains and is overhead elsewhere. This file explains both, says when each applies, and gives the rules that hold once tactical patterns are in use. It prevents "DDD" from meaning a folder of `Aggregate`, `ValueObject` and `DomainEvent` base classes wrapped around CRUD.

## 2. Core Principles

- **The code speaks the business's language.** Classes, methods and modules use the words domain experts use, with the same meanings. If the business says "place an order", the code has `placeOrder`, not `createOrderRecord`. A mismatch between the words in conversation and the words in code is a defect in the model.
- **A model is valid within a boundary.** "Product" means price and description to the catalog, weight and dimensions to shipping, a line with tax to invoicing. One model serving all three becomes a tangle. Each bounded context has its own model, and translation happens at the boundary.
- **Invariants are protected by the object that owns them.** An aggregate is a cluster of objects changed together under rules, with one entry point (the root). Nothing outside can put it into an invalid state.
- **Spend modelling effort where the business is distinctive.** The core domain (what makes this business different) deserves a rich model. Supporting and generic parts (user management, notifications) get simple solutions or bought ones.
- **Tactical patterns follow from complexity; they do not create value on their own.** An entity with no behaviour, wrapped in an aggregate with a repository and domain events, is CRUD with more files.

## 3. Mandatory Rules

DDD-01 and DDD-02 apply to any medium or large project. The others apply only in modules that use tactical DDD (stated in the profile or evident from the code).

**MUST**

- **DDD-01** Code MUST name business concepts with the terms the business uses, consistently within a bounded context, and one term MUST NOT be used for two concepts in the same context, because a reader translating between ticket language and code language makes mistakes, and an ambiguous term hides a missing concept. Keep a glossary in the project profile or module README when terms are not obvious.
- **DDD-02** When the same word means different things in two parts of the system, each part MUST have its own model for it and MUST NOT share one class or table for both meanings, because the shared model accumulates every context's fields and rules and no change to it is safe. See section 5, bounded contexts.
- **DDD-03** Same rule as ENT-02 in [entities-and-models](../03-components-and-responsibilities/entities-and-models.md): state changes to an aggregate MUST go through methods on its root that enforce its invariants, and code outside the aggregate MUST NOT modify its inner objects or fields directly.
- **DDD-04** An aggregate MUST be loaded and saved as a whole through one repository for its root, and changing several aggregates in one transaction MUST be a deliberate, stated decision, because the aggregate is the unit of consistency and partial saves break its invariants.
- **DDD-05** Same rule as ENT-08 in [entities-and-models](../03-components-and-responsibilities/entities-and-models.md): one aggregate MUST refer to another by identity (`customerId`), not by holding the other object.
- **DDD-06** Same rule as ENT-04 and ENT-01 in [entities-and-models](../03-components-and-responsibilities/entities-and-models.md): value objects MUST be immutable and validated on creation.

**MUST NOT**

- **DDD-07** You MUST NOT apply tactical DDD patterns (aggregates, value-object wrappers for every field, domain events, repositories per aggregate, factories) to a module that is CRUD with few rules, because they add files and mapping while protecting nothing. Use plain models there.
- **DDD-08** Domain objects in a module that keeps its domain independent MUST NOT call repositories, external services or the clock directly, or contain persistence logic, because the model then cannot be tested or reasoned about on its own. Needed data is passed in by the use case; services are passed as parameters to domain services ([domain-services](../03-components-and-responsibilities/domain-services.md)).
- **DDD-09** One bounded context MUST NOT consume another's model directly when the upstream model is foreign, unstable or legacy; it translates at the boundary (anti-corruption layer), because otherwise the other model's concepts and changes spread through your own.

**SHOULD**

- A transaction SHOULD modify one aggregate instance.
- Aggregates SHOULD be small: the root plus what must be consistent with it in the same transaction. Start with one entity per aggregate and add to it only for a true invariant.
- Rules about one object's state SHOULD be methods on that object. Rules spanning several aggregates SHOULD be a domain service.
- Concepts with rules or units SHOULD be value objects (`Money`, `Quantity`, `EmailAddress`, `DateRange`).
- Domain events SHOULD be named in the past tense in business language (`OrderPlaced`, `PaymentCaptured`).
- Module boundaries in a modular monolith and service boundaries in microservices SHOULD follow bounded contexts.

**SHOULD NOT**

- You SHOULD NOT wrap every primitive in a value object. A free-text `notes: string` has no rule to hold.
- You SHOULD NOT build shared `AggregateRoot`, `Entity<T>`, `ValueObject<T>` base-class frameworks before several aggregates show the same need.
- You SHOULD NOT model reads through aggregates; use queries and read DTOs.
- You SHOULD NOT create a domain event nobody consumes.

**MAY**

- A system MAY use strategic DDD (language, contexts) without any tactical patterns.
- An aggregate MAY be persisted with the ORM's own entity classes if the ORM can map it without forcing infrastructure concerns into its behaviour.

## 4. Responsibilities

### What it is

**Strategic design** decides how the system is divided and named:

| Concept | Meaning |
| --- | --- |
| Ubiquitous language | One vocabulary shared by domain experts and code, per context |
| Subdomain | A part of the business: **core** (distinctive), **supporting** (necessary, specific), **generic** (same everywhere: auth, email) |
| Bounded context | A boundary inside which one model and one language apply. Usually a module or service |
| Context map | How contexts relate: who is upstream, who conforms, where translation happens |
| Anti-corruption layer | A translation layer protecting a context from a foreign model |
| Shared kernel | A small model deliberately shared by two contexts, changed only by agreement |

**Tactical design** is the set of building blocks inside one context:

| Building block | Role | Owner file |
| --- | --- | --- |
| Entity | Has identity and a lifecycle; holds rules about its own state | [entities-and-models](../03-components-and-responsibilities/entities-and-models.md) |
| Value object | Defined by its values; immutable; holds rules about a concept | [entities-and-models](../03-components-and-responsibilities/entities-and-models.md) |
| Aggregate | Entities and value objects changed together under invariants, through a root | this file |
| Domain service | Stateless domain rule that does not belong to one entity | [domain-services](../03-components-and-responsibilities/domain-services.md) |
| Domain event | A fact that happened in the domain | [observer-and-events](../04-design-patterns/observer-and-events.md) |
| Repository | Collection-like access to aggregates | [repositories](../03-components-and-responsibilities/repositories.md) |
| Factory | Creates complex aggregates in a valid state | [factories](../03-components-and-responsibilities/factories.md) |

### When to use it

- **Strategic:** any medium or large system. Naming things as the business does and splitting where language changes costs little and guides module boundaries.
- **Tactical:** modules in the core domain with many invariants, state machines and rules that interact (order lifecycle, pricing, billing, scheduling), where correctness matters and rules change often.

### When not to use it

- **Tactical in CRUD modules** (DDD-07): product descriptions, reference data, user profile editing.
- **Small projects:** use the business's words (DDD-01) and stop there.
- **Data-centric or technical systems** with little business behaviour: reporting, ETL, proxies.
- **When no domain knowledge is available.** A rich model built on guesses is worse than a simple one; keep it plain until the rules are known.

## 5. Implementation Guidelines

### Finding the language and the contexts

1. List the nouns and verbs from requirements and conversations with the business. Use them as names. Where developers have invented a term, ask what the business calls it.
2. Mark terms that mean different things to different people or areas. Each cluster of consistent meaning is a candidate bounded context.
3. Classify each context: core, supporting or generic. This sets how much modelling effort it gets, and whether to buy instead of build.
4. Map each context to a module ([modular-monolith](./modular-monolith.md)). Sketch which context depends on which and where translation is needed.

Shop example: `catalog` (Product = name, description, images, list price), `orders` (Product = a line's product ID, name and price at time of purchase), `shipping` (Product = weight, dimensions, hazard class), `invoicing` (Product = line text, tax category). Four small models connected by `productId`, not one `Product` class with forty fields.

### Folder structure

Tactical DDD lives in the `domain` folder of a Clean Architecture module ([clean-architecture](./clean-architecture.md)):

```text
orders/                           # bounded context = module
├─ domain/
│  ├─ order/                      # one folder per aggregate when there are several
│  │  ├─ order.ts                 # aggregate root
│  │  ├─ order-line.ts            # entity inside the aggregate
│  │  ├─ order-status.ts          # value object / enum with transition rules
│  │  ├─ order-events.ts          # OrderPlaced, OrderCancelled
│  │  └─ order-repository.ts      # repository interface for the aggregate
│  ├─ services/
│  │  └─ order-pricing.ts         # domain service: rule spanning order + price list
│  └─ shared/
│     └─ money.ts                 # value objects used across this context
├─ application/                   # use cases orchestrate the domain
├─ infrastructure/                # repository implementations, ACL adapters to other contexts
└─ api/
```

### Boundaries and dependency direction

- **Aggregate boundary:** outside code holds only the root, calls only the root's methods, and never keeps references to inner entities.
- **Context boundary:** contexts exchange IDs, DTOs and events. A context that consumes another's data translates it into its own model at an adapter. The dependency points from downstream (consumer) to upstream (provider); the upstream does not know its consumers.
- **Layer direction:** the domain depends on nothing; application depends on domain; infrastructure implements domain and application interfaces. Same as Clean Architecture.

### Communication

- **Within an aggregate:** direct method calls from the root down.
- **Between aggregates in one context:** the use case loads each by ID and coordinates; or a domain service takes them as parameters; or one raises a domain event the other's handler reacts to (usually eventual, in a separate transaction).
- **Between contexts:** the other context's public API, or its published events, through an adapter that translates ([modular-monolith](./modular-monolith.md), [messaging-and-events](../06-api-and-integration/messaging-and-events.md)).

### Designing an aggregate

1. List the invariants: statements that must be true after every transaction ("an order's total equals the sum of its lines", "a paid order cannot gain lines").
2. Put in the aggregate only the objects those invariants span. `Order` and its `OrderLine`s share invariants. `Customer` does not share one with `Order`; it is referenced by ID.
3. Give the root methods named for business operations (`addLine`, `place`, `cancel`), each checking the invariants and updating state.
4. Keep it small enough to load in one query. If a collection inside can grow without bound (all shipments of a customer), it is probably its own aggregate.
5. Rules that need another aggregate's data: have the use case fetch that data and pass it in, or use a domain service.

## 6. Decision Criteria

```text
How much DDD does this module need?
├─ Always (medium/large): use the business's terms; separate models where meanings differ.
├─ Is the module CRUD with few rules?
│  └─ yes → no tactical patterns. Plain models, layered. Stop.
├─ Does the module have invariants across several fields or objects, a state lifecycle,
│  or calculations the business cares about being exactly right?
│  ├─ no  → plain models; maybe one or two value objects (Money). Stop.
│  └─ yes → tactical DDD inside this module:
│           entity with behaviour → aggregate where invariants span objects →
│           value objects for concepts with rules → domain service / event / factory
│           only by their own decision trees in architectural-decisions.md.

Entity or value object?
├─ Do two instances with the same values count as the same thing? → value object.
└─ Does it have an identity that persists while its values change? → entity.

Inside this aggregate or separate?
├─ Must it be consistent with the root immediately, in the same transaction? → inside.
└─ Is "consistent a moment later" acceptable, or can it grow without bound? → separate; link by ID.
```

## 7. Recommended Examples

```ts
// Correct
// orders/domain/shared/money.ts — value object (DDD-06)
export class Money {
  private constructor(readonly amountMinor: number, readonly currency: Currency) {}

  static of(amountMinor: number, currency: Currency): Money {
    if (!Number.isInteger(amountMinor)) throw new InvalidMoneyError(amountMinor);
    return new Money(amountMinor, currency);
  }

  add(other: Money): Money {
    if (other.currency !== this.currency) throw new CurrencyMismatchError(this.currency, other.currency);
    return new Money(this.amountMinor + other.amountMinor, this.currency);
  }

  multiply(quantity: number): Money { return new Money(this.amountMinor * quantity, this.currency); }
  equals(other: Money): boolean { return this.amountMinor === other.amountMinor && this.currency === other.currency; }
}

// orders/domain/order/order.ts — aggregate root (DDD-03, DDD-05)
export class Order {
  private lines: OrderLine[] = [];
  private status: OrderStatus = 'draft';
  private readonly events: OrderEvent[] = [];

  constructor(readonly id: OrderId, readonly customerId: CustomerId) {}   // other aggregate by ID

  addLine(productId: ProductId, productName: string, unitPrice: Money, quantity: number): void {
    this.assertDraft();
    if (quantity <= 0) throw new InvalidQuantityError(quantity);
    const existing = this.lines.find((line) => line.productId.equals(productId));
    if (existing) existing.increaseBy(quantity);
    else this.lines.push(new OrderLine(productId, productName, unitPrice, quantity));
  }

  place(now: Date): void {
    this.assertDraft();
    if (this.lines.length === 0) throw new EmptyOrderError(this.id);
    this.status = 'placed';
    this.events.push({ type: 'OrderPlaced', orderId: this.id.value, total: this.total, placedAt: now });
  }

  get total(): Money {
    return this.lines.reduce((sum, line) => sum.add(line.subtotal), Money.of(0, 'EUR'));
  }

  pullEvents(): OrderEvent[] { return this.events.splice(0); }

  private assertDraft(): void {
    if (this.status !== 'draft') throw new OrderAlreadyPlacedError(this.id);
  }
}
```

Every way of changing an order passes through a method that checks the rules. The line stores the product's name and price at purchase time; the orders context does not hold a `Product` from the catalog. The time is passed in, so the domain needs no clock.

An anti-corruption layer translating the catalog's model into the orders context's terms:

```ts
// Correct
// orders/infrastructure/catalog-product-lookup.ts
export class CatalogProductLookup implements ProductLookup {     // ProductLookup is an orders port
  constructor(private readonly catalog: CatalogApi) {}

  async find(productId: ProductId): Promise<PurchasableProduct | null> {
    const item = await this.catalog.getItem(productId.value);
    if (!item || item.lifecycle !== 'ACTIVE') return null;
    return { productId, name: item.title, unitPrice: Money.of(item.listPriceCents, item.currency) };
  }
}
```

## 8. Anti-Patterns

```ts
// Incorrect: anemic model with rules outside (DDD-03)
class Order {
  id: string; status: string; lines: OrderLine[] = []; total = 0;
}

// in some service
order.lines.push(line);
order.total += line.price * line.quantity;      // a second service forgets this line
order.status = 'placed';                         // no check that lines exist
```

```ts
// Incorrect: reference to another aggregate, reaching through it (DDD-05)
class Order {
  customer: Customer;
  place() {
    if (this.customer.creditLimit < this.total) throw new CreditLimitExceededError();
    this.customer.creditUsed += this.total;      // modifies a second aggregate through the first
  }
}
```

Load the customer's available credit in the use case and pass it to `order.place(...)`, or use a domain service taking both.

```ts
// Incorrect: tactical DDD on CRUD (DDD-07)
class ProductDescription extends ValueObject<{ value: string }> {}
class ProductName extends ValueObject<{ value: string }> {}
class Product extends AggregateRoot<ProductProps> {
  rename(name: ProductName) { this.props.name = name; this.addDomainEvent(new ProductRenamedEvent(this.id)); }
}
// + IProductRepository, ProductMapper, ProductFactory, ProductRenamedEvent (no subscribers)
```

A catalog editing screen with no rules beyond "name is required". Input validation and an ORM update are the whole feature.

```ts
// Incorrect: domain object doing I/O (DDD-08)
class Order {
  async place() {
    const stock = await inventoryApi.check(this.lines);
    await orderRepository.save(this);
    await mailer.send(/* … */);
  }
}
```

Other forms:

- **One model for everything (DDD-02).** A single `Product` or `Customer` class used by catalog, orders, shipping, invoicing and support, with nullable fields for each.
- **Huge aggregate.** `Customer` containing all orders, all invoices, all addresses; every change loads thousands of rows and conflicts with every other change.
- **Repository per table.** `OrderLineRepository` letting callers save a line without its order (DDD-04).
- **Technical language.** `OrderManager.processOrderData()`, `OrderHelper`, `handleOrderStatusUpdate(type: number)` where the business says "place", "cancel", "ship" (DDD-01).
- **Primitive obsession in a rich domain.** Money as `number`, mixed currencies added together, quantities and prices swapped in a parameter list.
- **Generic CRUD verbs on an aggregate.** `order.update(fields)` and `order.setStatus(s)` in place of intention-revealing methods.

## 9. Exceptions

- **Performance-driven shortcuts.** A bulk operation (re-price 200,000 products) MAY bypass aggregates with a set-based update, provided it applies the same rule, the rule's single source is referenced in a comment, and events that normal changes would raise are handled.
- **Aggregates spanning a transaction.** Changing two aggregates in one transaction (DDD-04) is acceptable in a monolith when immediate consistency is a business requirement and the alternative is a saga for no gain. Note it at the use case.
- **ORM constraints.** Some ORMs need public setters, parameterless constructors or navigation properties. Follow the technology file; keep such members out of use by application code.
- **Legacy shared models.** Splitting a shared `Product` model is its own project. Until then, add new context-specific concepts to the context that needs them, not to the shared class.

Record lasting deviations in `.ai/project/profile.md` with the rule ID.

## 10. Verification Checklist

- [ ] New classes, methods and events use the business's terms, and no term is used with two meanings in the module (DDD-01).
- [ ] No class or table was extended to serve a second context's meaning of a concept (DDD-02).
- [ ] The module being changed is one that uses tactical DDD; no aggregate, value-object or event machinery was added to a CRUD module (DDD-07).
- [ ] All state changes to an aggregate go through root methods; no outside code mutates its fields or inner entities (DDD-03).
- [ ] Aggregates reference each other by ID (DDD-05), and each has one repository for its root that saves it whole (DDD-04).
- [ ] New value objects are immutable and validate in their factory or constructor (DDD-06).
- [ ] Domain objects make no repository, HTTP, clock or mail calls (DDD-08).
- [ ] Data from another context enters through an adapter that maps it to this context's types (DDD-09).
- [ ] Every domain event added has at least one consumer.
- [ ] Each invariant introduced has a unit test that tries to break it.
