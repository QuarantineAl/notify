# Factories

> Scope: creating objects when it takes more than a constructor call: the forms a factory can take (named constructor, function, class, selecting factory, abstract factory), how to build each, and what a factory must not do. The "should I create a factory?" tree is owned by architectural-decisions.
> Rule ID prefix: `FCT`
> Related: [architectural-decisions](../01-architecture/architectural-decisions.md), [entities-and-models](./entities-and-models.md), [domain-services](./domain-services.md), [dependency-injection](./dependency-injection.md), [strategy-pattern](../04-design-patterns/strategy-pattern.md), [pattern-selection](../04-design-patterns/pattern-selection.md), [test-data-management](../09-testing/test-data-management.md)

## At a glance

- **FCT-01** Any factory (named constructor, function or class) returns a fully initialised, valid object or fails with a domain error. Never return an object the caller completes with setters.
- **FCT-02** A factory that selects a concrete type from input fails explicitly on unknown input, naming the value. Never fall back silently to a default implementation.
- **FCT-03** A factory never persists, opens transactions, calls external systems or publishes events. It may read data it is given or use an injected read-only lookup; the use case saves.
- **FCT-04** No factory class for an object a constructor or named constructor can create (few parameters, no type branching, no dependencies). Call the constructor.
- **FCT-05** Never use a factory as a service locator (`ServiceFactory.get("orders")`, a factory handed the DI container).
- **FCT-06** When an entity has creation rules, one creation path enforces them and every caller uses it.
- **FCT-07** Rebuild an object from stored data through a path separate from creation (`Order.restore(...)`, not `Order.place(...)`).
- **Default:** Use the lightest form that works: constructor, then named constructor, then factory function, then factory class.

## 1. Purpose

A factory is the place responsible for creating an object when creating it is real work: several inputs must be combined, rules decide what gets built, or the caller should not know which concrete type it receives. It keeps that knowledge in one place so that every `Invoice` is built the same valid way and callers do not repeat ten lines of assembly.

A factory should exist only when object creation has meaningful complexity. Most objects are created with a constructor, and that is correct. A `CustomerFactory` whose `create(name, email)` calls `new Customer(name, email)` is a detour, not a design. This file defines the levels of "factory", from none to a dedicated class, and when each is warranted.

## 2. Core Principles

- **The constructor is the default factory.** Reach past it only when it cannot express what is needed.
- **Creation produces a valid object or fails.** Whatever creates an entity guarantees its invariants; there is no "create then fix up".
- **Use the lightest form that works.** Constructor, then named constructor (static factory method), then a factory function, then a factory class. Each step up must be bought by a concrete need.
- **Creating is not persisting.** A factory returns an object. Saving it is the repository's and use case's job.
- **Wiring is not a factory's job either.** Assembling services and their dependencies belongs to the composition root, not to factory classes scattered through the code.

## 3. Mandatory Rules

**MUST**

- **FCT-01** A factory (in any form: named constructor, function or class) MUST return a fully initialised, valid object or fail with a domain error, and MUST NOT return an object the caller has to complete with setters, because a half-built object can be used or saved before it is completed, and the invariants in [entities-and-models](./entities-and-models.md) (ENT-01) no longer hold.
- **FCT-02** When a factory selects among concrete types from input (a type code, a configuration value), an unknown input MUST fail explicitly with an error that names the value, and MUST NOT fall back to a default implementation silently, because a silent fallback (unknown payment method handled as card) produces wrong business behaviour that surfaces far from its cause.
- **FCT-06** When creation rules exist for an entity (required fields, starting status, generated identity, at least one line), there MUST be one creation path that enforces them, and callers MUST use it, because rules enforced by some creation sites and not others are not rules.
- **FCT-07** Rebuilding an object from stored data MUST use a path that is separate from creating a new one (`Order.restore(...)`, or the repository's mapper, vs `Order.place(...)`), because creation runs business rules and raises events that must not run again each time a row is loaded.

**MUST NOT**

- **FCT-03** A factory MUST NOT persist what it creates, open transactions, call external systems or publish events, because callers expect creation to be free of side effects, and creation that writes cannot be used in tests, previews or dry runs. A factory MAY read data it is given, or use a read-only lookup injected into it; the use case saves.
- **FCT-04** A factory class MUST NOT be introduced for an object that a constructor or a named constructor can create (few parameters, no branching on type, no dependencies needed), because it adds a class, an injection and an indirection that tell the reader nothing. Call the constructor.
- **FCT-05** A factory MUST NOT be used as a service locator (a `ServiceFactory.get("orders")` or a factory handed the DI container to pull arbitrary services), because that hides dependencies exactly as a service locator does. See [dependency-injection](./dependency-injection.md), DI-06.

**SHOULD**

- Creation with a business meaning SHOULD be a named constructor on the entity or value object: `Order.place(...)`, `Invoice.forOrder(order, issuedAt)`, `Money.of(amount, currency)`. The name documents intent, and the entity keeps control of its own validity.
- A separate factory (function or class) SHOULD be used when creation needs things the entity must not depend on: other aggregates, a domain service or policy, an ID or number generator, configuration.
- A factory that picks among implementations SHOULD return the common interface type and SHOULD keep the selection in one place (a map or a single `switch`), so that adding a variant is one edit.
- A factory SHOULD receive non-deterministic inputs (time, IDs, random values) as arguments or injected dependencies, not read them itself, so creation is testable.
- When a named constructor exists, the plain constructor SHOULD be private or otherwise restricted where the language allows, so the checked path is the only path.

**SHOULD NOT**

- A project SHOULD NOT have a factory per entity by convention. Add one where creation is complex.
- A factory SHOULD NOT contain the business workflow that surrounds creation (checking stock, charging payment). It builds the object; the use case runs the operation.
- An abstract factory (a factory interface with several factory implementations) SHOULD NOT be introduced unless whole families of related objects are swapped together. This is rare in business applications.
- A builder SHOULD NOT be introduced for production objects with a handful of parameters; a parameter object passed to a constructor is simpler. Builders are mainly useful for test data ([test-data-management](../09-testing/test-data-management.md)).
- A factory SHOULD NOT take a boolean, a mode flag or a long list of optional parameters that changes what kind of object is produced. Those are several creation paths; give each its own named method.

**MAY**

- A plain function (`createInvoiceFor(order, taxRates, number, now)`) MAY serve as the factory where the language and project favour functions.
- The DI container's own factory facilities MAY be used for runtime-parameterised construction of services (section 5.4), following the technology file.
- Test code MAY use builders and factory functions with defaults freely; see [test-data-management](../09-testing/test-data-management.md). The restraint in this file is about production code.

## 4. Responsibilities

| Belongs in a factory | Does not belong (and where it goes instead) |
| --- | --- |
| Assembling an object from several inputs or sources | Saving it → [repositories](./repositories.md) via the use case |
| Enforcing creation-time rules, or delegating them to the entity's named constructor | The operation's workflow → [services-and-use-cases](./services-and-use-cases.md) |
| Choosing the concrete type from input or configuration | Input format validation → [validation](../07-quality-and-maintainability/validation.md) |
| Using identity and numbers it is given (a gap-free invoice number is reserved by the use case and passed in) or gets from a side-effect-free generator (random IDs) | The behaviour of the created object → the object |
| Translating from another model into this one (order → invoice, cart → order) | Wiring services and their dependencies → composition root ([dependency-injection](./dependency-injection.md)) |
| Hiding which concrete class is returned behind an interface | Rules spanning existing aggregates → [domain-services](./domain-services.md) |

**Forms of factory, lightest first**

| Form | Use when | Example |
| --- | --- | --- |
| Constructor | Parameters map directly to a valid object | `new Address(street, city, postalCode, countryCode)` |
| Named constructor on the type | Creation has a business meaning, defaults or rules that need only the inputs | `Order.place(id, customerId, lines, now)`; `Money.of(1999, "EUR")` |
| Factory function / class in the domain | Creation needs other aggregates, policies, number generators | `InvoiceFactory.createFor(order, customer, number, now)` |
| Selecting factory | The concrete type depends on runtime input or configuration. For stateless cases a lookup table is the whole factory; often paired with [strategy-pattern](../04-design-patterns/strategy-pattern.md) | `ShippingCarrierFactory.for(carrierCode)` |
| Composition-root factory | A service needs a runtime value to be constructed | `(tenantId) => new TenantReportGenerator(db, tenantId)` |

**Dependencies**

| May depend on | Must not depend on |
| --- | --- |
| The types it creates and their inputs | Repositories for writing, unit of work |
| Domain services and policies, ID/number generators, clock (injected) | Controllers, HTTP types, API DTOs (a domain factory takes domain values) |
| Immutable configuration | The DI container itself |
| Read-only lookups, when needed | External systems with side effects |

**What may depend on a factory:** use cases, domain services, other factories, repositories' mappers (for `restore`) and tests. Entities do not depend on factory classes; they offer named constructors.

## 5. Implementation Guidelines

### 5.1 Naming

- Named constructors say what happens in the business: `Order.place`, `Invoice.forOrder`, `Shipment.forOrder`, `Customer.register`, `Money.of`, `DateRange.between`. Not `create`, `build`, `newInstance`, `make` when a domain word exists.
- Factory classes: product + `Factory`: `InvoiceFactory`, `ShippingCarrierFactory`. Method: `createFor(...)`, `for(code)`, `fromCart(cart)`.
- Restoring from storage: `restore` (FCT-07). Other codebases call it `rehydrate` or `fromPersistence`; use `restore` here.
- Test builders: `anOrder().withLines(3).paid().build()`, in test folders only.

### 5.2 Folder location

| Project structure | Location |
| --- | --- |
| Named constructor | On the entity, in the entity's file |
| Feature-based | `src/invoices/invoice-factory.ts`, beside the entity |
| Modular, layered module | Domain creation → `modules/invoicing/domain/invoice-factory.ts`; factories that choose infrastructure adapters → `modules/shipping/infrastructure/shipping-carrier-factory.ts` |
| Composition-root factories | `src/bootstrap/` or the module's wiring file |

No top-level `factories/` folder collecting every factory of the project.

### 5.3 Creation vs restore

Creating a new order runs creation rules and may raise `OrderPlaced`. Loading order #1234 from the database must not: it might be in a state that could not be *created* today (an old order with a product that no longer exists). Keep the two paths separate, and keep the `restore` path (FCT-07) out of reach of application code where the language allows.

### 5.4 Runtime-parameterised services

When a service needs a value known only at runtime (a tenant, a carrier code), inject a small factory function or the container's factory mechanism for exactly that product. Do not pass the container around.

## 6. Decision Criteria

Essentials (the full tree is [Should I create a factory?](../01-architecture/architectural-decisions.md#should-i-create-a-factory)):

```text
How should this object be created?
├─ A constructor call with its fields is valid and clear → constructor. Stop.
├─ Creation has a business name, defaults or rules using only the inputs
│  → named constructor on the type. Stop.
├─ Creation needs other aggregates, a policy, a number generator or configuration
│  → factory function or class in the domain.
├─ The concrete type depends on runtime input, and there are two or more real types
│  → selecting factory returning the interface.
│  (Implementations the container manages are chosen in the composition root instead.)
└─ The same multi-step assembly is repeated in two or more callers
   → extract it to one of the forms above.
```

**Do not introduce a factory when:** the "factory" would be one line calling `new`; there is one concrete type and no selection; the goal is only "to be able to mock construction" (mock the collaborator, not the call to `new`); or the convention would be "every entity has a factory".

## 7. Recommended Examples

```ts
// Correct: a named constructor is enough for Order
export class Order {
  static place(id: OrderId, customerId: CustomerId, lines: OrderLine[], placedAt: Date): Order {
    if (lines.length === 0) throw new EmptyOrderError(id);
    return new Order(id, customerId, [...lines], "pending", placedAt, null);
  }

  static restore(state: OrderState): Order {           // used by the repository only; no rules, no events (FCT-07)
    return new Order(state.id, state.customerId, state.lines, state.status, state.placedAt, state.cancelledAt);
  }
}
```

```ts
// Correct: a factory class, because creating an invoice needs things an Invoice must not know
export class InvoiceFactory {
  constructor(private readonly taxPolicy: TaxPolicy) {}

  // number: the gap-free legal number, reserved by the use case inside its transaction
  createFor(order: Order, customer: Customer, number: InvoiceNumber, issuedAt: Date): Invoice {
    if (order.status !== "paid") throw new OrderNotInvoiceableError(order.id, order.status);

    const lines = order.lines.map((line) => {
      const net = line.unitPrice.multiply(line.quantity);
      const tax = this.taxPolicy.taxFor(net, line.taxCategory, customer.billingAddress.countryCode);
      return InvoiceLine.of(line.productName, line.quantity, net, tax);
    });

    return Invoice.issue(number, order.id, customer.billingDetails(), lines, issuedAt);   // valid or throws (FCT-01)
  }
}
```

It combines two aggregates and a tax policy, and every use case that issues an invoice gets the same result. Reserving the next gap-free number is a write, so `IssueInvoice` does it in its transaction and passes the number in; the factory has no side effect and does not save the invoice (FCT-03).

```ts
// Correct: selecting factory with explicit failure (FCT-02)
export class ShippingCarrierFactory {
  constructor(private readonly carriers: ReadonlyMap<string, ShippingCarrier>) {}

  for(carrierCode: string): ShippingCarrier {
    const carrier = this.carriers.get(carrierCode);
    if (!carrier) throw new UnknownShippingCarrierError(carrierCode);
    return carrier;
  }
}

// composition root
const carrierFactory = new ShippingCarrierFactory(new Map<string, ShippingCarrier>([
  ["dhl", new DhlCarrier(dhlClient)],
  ["ups", new UpsCarrier(upsClient)],
]));
```

## 8. Anti-Patterns

```ts
// Incorrect: factory that adds nothing (FCT-04)
export class CustomerFactory {
  create(name: string, email: string): Customer {
    return new Customer(name, email);
  }
}
// …with ICustomerFactory, a DI registration, and a mock in every test.
```

Call `new Customer(name, email)` or `Customer.register(name, email)`.

```ts
// Incorrect: half-built object, side effects, silent fallback (FCT-01, FCT-02, FCT-03)
export class OrderFactory {
  constructor(private readonly db: Database, private readonly mailer: Mailer) {}

  async create(type: string): Promise<Order> {
    let order: Order;
    switch (type) {
      case "subscription": order = new SubscriptionOrder(); break;
      default: order = new StandardOrder();                    // typo "subscripton" becomes a standard order
    }
    await this.db.order.create({ data: order });               // persisted, empty
    await this.mailer.send("ops@shop.example", "New order");
    return order;                                              // caller must now set customer, lines, status…
  }
}
```

```ts
// Incorrect: factory as service locator (FCT-05)
export class ServiceFactory {
  constructor(private readonly container: Container) {}
  get<T>(name: string): T { return this.container.resolve<T>(name); }
}
const orders = serviceFactory.get<OrderRepository>("orderRepository");
```

Other shapes to avoid: `create(order, isDraft: boolean, isCopy: boolean)` flag soup; an `AbstractOrderFactory` with a single subclass; using the creation factory to load from the database, re-running rules and re-raising `OrderPlaced` on every read; a fluent builder for a three-field value object.

## 9. Exceptions

- **ORM and framework factories** (model factories for seeding and tests, Laravel factories, test fixtures) are test-data tools, not domain factories; they may persist. Keep them out of production code paths. See [test-data-management](../09-testing/test-data-management.md).
- **Framework-required factories** (provider factories in DI containers, `IHttpClientFactory`, connection factories) are infrastructure mechanisms; use them as documented in the technology file.
- **ORMs that build entities by reflection**: there is no hand-written `restore`. FCT-07 is met by the ORM not calling the creating path.
- **Deserialisation and mapping** (JSON → DTO, row → entity) is not a factory decision; it is the validator's and repository's job.
- **Legacy factory-per-entity convention**: follow it in existing features for consistency; do not extend it to new entities whose creation is a constructor call without checking with the profile.

When deviating, name the FCT rule and the reason; record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] I used the lightest form that works: constructor, named constructor, function, then class.
- [ ] Any factory class I added does something a constructor or named constructor cannot (needs other aggregates, a policy, a generator, or selects a type).
- [ ] What it returns is complete and valid; callers do not set fields afterwards.
- [ ] It does not save, call external systems, publish events or open transactions.
- [ ] Unknown type codes fail with an explicit, named error.
- [ ] Time, IDs and randomness are injected or passed in.
- [ ] An entity with creation rules has one creating path, and restoring from storage (`restore`) is separate from it.
- [ ] The factory is not handed the DI container and does not resolve arbitrary services.
- [ ] The surrounding workflow stayed in the use case.
- [ ] I did not add an interface or abstract factory without a second product or variant.
