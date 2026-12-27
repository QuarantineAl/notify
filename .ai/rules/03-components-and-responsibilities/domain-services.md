# Domain Services

> Scope: the domain service component: stateless domain logic that does not belong to a single entity or value object, and how to tell it from entity behaviour and from an application service/use case. The decision tree "should I create a domain service?" is owned by architectural-decisions.
> Rule ID prefix: `DSVC`
> Related: [entities-and-models](./entities-and-models.md), [services-and-use-cases](./services-and-use-cases.md), [factories](./factories.md), [architectural-decisions](../01-architecture/architectural-decisions.md), [domain-driven-design](../01-architecture/domain-driven-design.md), [strategy-pattern](../04-design-patterns/strategy-pattern.md), [specification-pattern](../04-design-patterns/specification-pattern.md)

## At a glance

- **DSVC-01** Where a project has a domain layer, a domain service is stateless: no per-call or per-request mutable state, same arguments give the same result.
- **DSVC-02** Take and return domain types (entities, value objects, primitives, domain results) and express failure with domain errors.
- **DSVC-03** Never put logic that needs only one entity's or value object's data in a domain service. Put it on that entity.
- **DSVC-04** No orchestration or infrastructure: no transactions, repository saves, HTTP or message calls, mail, direct clock or config reads, transport or DTO types. The use case passes in what the rule needs.
- **DSVC-05** Never modify an entity's internal state directly. Change entities only through their own methods.

## 1. Purpose

Most domain behaviour belongs on the entity that owns the data. Some does not: a rule that needs two or three aggregates to decide, a calculation defined by business policy rather than by any one object, a decision that would force one entity to know another's internals. A domain service is the home for that logic: a stateless object or function in the domain layer, named in the business's language, that takes domain objects and returns a decision or a result.

It is a small, specific tool. Two mistakes surround it. The first is putting entity behaviour into "services" until the entities are empty data bags. The second is calling every application service a domain service. This file draws both lines.

Domain services matter in projects with a domain layer (medium and large, real rules). A small CRUD project has none and does not need any.

## 2. Core Principles

- **Entity first.** If the logic needs only one entity's own data, it is a method on that entity. A domain service is what remains after that question has been asked honestly.
- **Pure domain: decides, does not fetch.** A domain service works on objects it is given. The use case loads them, calls the service, and persists the outcome.
- **Named by the business.** `ShippingCostCalculator`, `PricingPolicy`, `RefundPolicy`, `StockAllocator`: a concept a domain expert would recognise as a thing the business does, not `OrderDomainService`.
- **Stateless.** It has no fields that change between calls. All state is in its arguments and its return value.
- **Different from an application service.** The application service coordinates (transaction, repositories, external calls, events). The domain service contains a rule. If you removed the database and the network from the program, domain services would still make sense.

## 3. Mandatory Rules

These apply where a project has a domain layer.

**MUST**

- **DSVC-01** A domain service MUST be stateless: it holds no per-call or per-request mutable state, and calling it twice with the same arguments gives the same result, because hidden state makes a business rule's outcome depend on call history and makes the service unsafe to share between requests.
- **DSVC-02** A domain service MUST take and return domain types (entities, value objects, primitives, domain results) and MUST express failure with domain errors, because it is part of the domain model and must be usable from any use case and testable with plain objects.

**MUST NOT**

- **DSVC-03** A domain service MUST NOT contain logic that needs only the data of a single entity or value object, because moving that logic out of the entity is how anaemic models are made: the entity loses its ability to protect its invariants and the rule can be bypassed by not calling the service. Put it on the entity ([entities-and-models](./entities-and-models.md), ENT-01 and ENT-02).
- **DSVC-04** A domain service MUST NOT perform orchestration or infrastructure work: no transactions, no saving through repositories, no HTTP or message calls, no sending mail, no reading the clock or configuration directly, no transport or DTO types, because that turns it into an application service inside the domain layer and the rule can no longer be tested or reused without infrastructure. The use case does these and passes in what the rule needs (including the current time and policy parameters).
- **DSVC-05** A domain service MUST NOT modify the internal state of an entity directly; it changes entities only through their own methods, because the entity's invariants are enforced by those methods.

**SHOULD**

- A domain service SHOULD have one responsibility expressed as one or two public methods (`calculate`, `allocate`, `isSatisfiedBy`).
- A domain service SHOULD be a pure function or a class of pure methods where the language allows. If it has no dependencies and no configuration, a plain exported function is enough.
- Data a rule needs SHOULD be loaded by the use case and passed in. Where a rule truly needs a lookup that cannot be done up front (checking uniqueness across a set too large to load), the domain service MAY depend on a narrow, read-only domain contract (`DiscountCodeLookup`), never on a concrete repository implementation or the ORM.
- When a policy varies by case (shipping rules per carrier, pricing per customer tier) and has two or more real variants, it SHOULD be modelled as a [strategy](../04-design-patterns/strategy-pattern.md) behind a domain-level interface.
- Domain services SHOULD be concrete classes or functions. Add an interface only under the criteria in [interfaces-and-abstractions](./interfaces-and-abstractions.md).

**SHOULD NOT**

- A domain service SHOULD NOT be created per entity (`OrderDomainService`, `CustomerDomainService`). That naming means "the methods that should have been on `Order`".
- A domain service SHOULD NOT call application services or use cases, and SHOULD NOT publish events itself; it may return the events or the result for the use case to publish.
- A domain service SHOULD NOT grow into a collection of unrelated rules. Split by business concept.
- A domain service SHOULD NOT be introduced for logic used once that fits naturally inside the use case and has no domain name. A private function in the use case is fine until the rule is reused or grows.

**MAY**

- A domain service MAY be passed into an entity method as an argument when the entity needs a policy to complete its own behaviour (`order.applyDiscount(code, discountPolicy)`); this is "double dispatch" and keeps the state change inside the entity.
- A domain service MAY receive configuration values (tax rate table, free-shipping threshold) through its constructor as immutable data.

## 4. Responsibilities

| Belongs in a domain service | Does not belong (and where it goes instead) |
| --- | --- |
| A rule or calculation that spans several aggregates or entities | Logic needing one entity's data → that entity |
| A business policy with a name of its own (pricing, shipping cost, refund eligibility, stock allocation) | Loading and saving → use case + [repositories](./repositories.md) |
| A decision that would force one entity to know another's internals | Transaction boundary, retries → use case |
| Coordinating a change across two entities *in memory* through their methods (`transfer(from, to, amount)`) | Calling payment, mail, other services → use case via ports |
| Domain-level strategies and their selection rule | Input format checks → [validation](../07-quality-and-maintainability/validation.md) |
| | Creating complex objects → [factories](./factories.md) |
| | Mapping to DTOs, HTTP concerns → controller |

**Entity, domain service or application service?**

| Question | Entity / value object | Domain service | Application service / use case |
| --- | --- | --- | --- |
| Needs data from | Itself only | Several domain objects | Repositories, external systems |
| Contains | Invariants, state transitions | Business rule or policy | Sequence of steps |
| I/O | None | None | Yes |
| Example | `order.cancel(now)` | `RefundPolicy.refundableAmount(order, payments, now)` | `RefundOrder.execute(orderId)` loads, calls the policy, calls the gateway, saves |

**Dependencies**

| May depend on | Must not depend on |
| --- | --- |
| Entities, value objects, domain errors | Controllers, DTOs, HTTP types |
| Other domain services | Application services / use cases |
| Narrow read-only domain contracts, when unavoidable | ORM, database, repository implementations |
| Immutable policy configuration | External SDKs, message broker, clock/environment read directly |

**What may depend on a domain service:** use cases, other domain services, entities (as a method argument) and tests.

## 5. Implementation Guidelines

### 5.1 Naming

- A noun for the policy or the doer of the calculation: `ShippingCostCalculator`, `PricingPolicy`, `RefundPolicy`, `StockAllocator`, `TaxCalculator`, `OrderEligibilityPolicy`.
- Methods are what the business asks: `calculate(order, destination)`, `refundableAmount(order, payments, now)`, `allocate(lines, stockLevels)`.
- Not `OrderDomainService`, `OrderManager`, `OrderHelper`, `BusinessLogicService`, `OrderRules` holding ten unrelated rules.
- No `Service` suffix is needed; when the project uses one, keep it consistent (`PricingService`) and keep application services distinguishable by folder.

### 5.2 Folder location

| Project structure | Location |
| --- | --- |
| Layer-based (if it has a domain layer at all) | `src/domain/shipping-cost-calculator.ts` |
| Feature-based | `src/orders/refund-policy.ts`, beside the entities |
| Modular, layered module | `modules/orders/domain/refund-policy.ts` |

Never in `application/`, `services/` (if that folder holds application services) or `infrastructure/`.

### 5.3 How a use case uses one

```text
use case:  load order, payments          ← I/O
           amount = refundPolicy.refundableAmount(order, payments, clock.now())   ← pure rule
           order.recordRefund(amount)    ← entity changes itself
           gateway.refund(...)           ← I/O
           save(order)                   ← I/O
```

The rule sits between the I/O steps and can be unit-tested with three plain objects.

### 5.4 Promote and demote

- A private function in a use case becomes a domain service when a second use case needs the same rule or the business starts referring to it by name.
- A domain service whose arguments shrink to one entity should be folded back into that entity.

## 6. Decision Criteria

Essentials (the full tree is [Should I create a domain service?](../01-architecture/architectural-decisions.md#should-i-create-a-domain-service)):

```text
Where does this piece of domain logic go?
├─ Needs only one entity's or value object's own data?
│  └─ yes → method on that entity / value object. Stop.
├─ Needs I/O (load, save, call out) to do its job?
│  └─ yes → the I/O is the use case's job; pass the loaded data to the rule.
├─ Is it a rule or calculation over several domain objects, or a named policy?
│  ├─ used once, short, no business name → private function in the use case. Stop.
│  └─ reused, or has a business name, or has variants → domain service.
└─ Does the project have no domain layer (small CRUD)? → no domain services; keep the rule in the one service that needs it.
```

A domain service is justified when: the logic spans aggregates; putting it on either entity would make that entity depend on the other's internals; and the business has a name for it.

## 7. Recommended Examples

```ts
// Correct: domain/refund-policy.ts — spans Order and its Payments, pure, named by the business
export class RefundPolicy {
  constructor(private readonly refundWindowDays: number) {}      // immutable policy parameter

  refundableAmount(order: Order, payments: readonly Payment[], now: Date): Money {
    if (order.status === "cancelled") {
      return this.capturedMinusRefunded(payments, order.currency);         // full refund of what was taken
    }
    if (!order.deliveredAt || daysBetween(order.deliveredAt, now) > this.refundWindowDays) {
      throw new RefundWindowExpiredError(order.id);
    }
    return this.capturedMinusRefunded(payments, order.currency).subtract(order.shippingCost);
  }

  private capturedMinusRefunded(payments: readonly Payment[], currency: string): Money {
    return payments.reduce((sum, p) => sum.add(p.captured).subtract(p.refunded), Money.zero(currency));
  }
}

// application/refund-order.ts — the use case does the I/O around it
export class RefundOrder {
  constructor(
    private readonly orders: OrderRepository,
    private readonly payments: PaymentRepository,
    private readonly gateway: PaymentGateway,
    private readonly refundPolicy: RefundPolicy,
    private readonly clock: Clock,
  ) {}

  async execute(orderId: OrderId): Promise<void> {
    const order = await this.orders.getById(orderId);
    const payments = await this.payments.findByOrder(orderId);
    const amount = this.refundPolicy.refundableAmount(order, payments, this.clock.now());
    await this.gateway.refund(payments[0].id, amount);
    order.recordRefund(amount);                                   // the entity changes itself (DSVC-05)
    await this.orders.save(order);
  }
}
```

`RefundPolicy` needs an order *and* its payments, so it fits neither entity. It has no I/O and gets the time as an argument, so its tests are three lines of setup.

```ts
// Correct: no domain service needed — the rule concerns one entity
export class Order {
  canBeCancelled(): boolean {
    return this._status === "pending" || this._status === "paid";
  }
}
```

## 8. Anti-Patterns

```ts
// Incorrect: entity behaviour pulled into a "domain service" (DSVC-03, DSVC-05)
export class OrderDomainService {
  cancel(order: Order) {
    if (order.status === "shipped") throw new Error("cannot cancel");
    order.status = "cancelled";                   // public setter; the entity protects nothing
  }
  calculateTotal(order: Order): number {
    return order.lines.reduce((s, l) => s + l.price * l.quantity, 0);
  }
  addLine(order: Order, line: OrderLine) { order.lines.push(line); }
}
```

Every method needs only the order's own data. `Order` is now an anaemic bag, and any code that sets `order.status` directly skips the rule. These are methods of `Order`.

```ts
// Incorrect: application service in disguise (DSVC-04)
export class PricingDomainService {
  constructor(private readonly db: Database, private readonly http: HttpClient, private readonly mailer: Mailer) {}

  async priceOrder(orderId: string): Promise<void> {
    const order = await this.db.order.findUnique({ where: { id: orderId } });
    const rates = await this.http.get("https://rates.example.com/latest");
    order.total = order.subtotal * rates.data.eur;
    await this.db.$transaction([this.db.order.update({ where: { id: orderId }, data: order })]);
    await this.mailer.send(order.customerEmail, "Your price changed");
  }
}
```

It loads, calls out, opens a transaction and sends mail. The pricing rule inside (one multiplication) cannot be tested without all of it. Split: a `PricingPolicy.price(order, exchangeRate)` and a use case around it.

```ts
// Incorrect: stateful domain service (DSVC-01)
export class StockAllocator {
  private remaining = new Map<string, number>();       // survives between calls and requests
  allocate(line: OrderLine) { /* mutates this.remaining */ }
}
```

Other shapes to avoid: one `BusinessRules` class holding every rule of the module; a domain service that returns DTOs or throws HTTP errors; a domain service per entity created "for symmetry" with empty or pass-through methods; an interface `IRefundPolicy` with one implementation and no variants.

## 9. Exceptions

- **Small projects without a domain layer**: no domain services. A rule lives in the application service that needs it; extract a pure function when it is reused.
- **Framework DI**: registering a domain service in the container is fine; keep framework annotations to the minimum the technology file allows, or wire it in the composition root, where domain independence is required.
- **Narrow lookups** under the SHOULD in section 3: a domain service may use a read-only domain contract when loading everything up front is impossible. State the reason next to the dependency.
- **Legacy `XxxDomainService` classes** full of entity logic: do not add to them; when a task touches a method and allows it, move that method onto the entity.

When deviating, name the DSVC rule and the reason; record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] I first asked whether the logic belongs on a single entity or value object; it needs more than one object's data.
- [ ] The service is named for a business policy or calculation, not `<Entity>DomainService`.
- [ ] It is stateless; time, configuration and data arrive as arguments or immutable constructor values.
- [ ] It performs no I/O, opens no transaction and imports no ORM, HTTP, DTO or framework type.
- [ ] It changes entities only through their methods.
- [ ] The use case loads the inputs and persists the result.
- [ ] It has unit tests that use plain domain objects and no mocks of infrastructure.
- [ ] I did not add an interface for it without a second variant or other criterion from interfaces-and-abstractions.
- [ ] In a small project without a domain layer, I did not introduce a domain service at all.
