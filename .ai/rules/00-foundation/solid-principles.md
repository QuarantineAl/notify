# SOLID Principles

> Scope: the five SOLID principles, what each asks for in practice, and where each stops applying; whether to add a specific interface or abstraction is decided in architectural-decisions.md, and injection mechanics are in dependency-injection.md.
> Rule ID prefix: `SOLID`
> Related: [engineering-principles](./engineering-principles.md), [dry-kiss-yagni](./dry-kiss-yagni.md), [interfaces-and-abstractions](../03-components-and-responsibilities/interfaces-and-abstractions.md), [dependency-injection](../03-components-and-responsibilities/dependency-injection.md), [architectural-decisions](../01-architecture/architectural-decisions.md)

## At a glance

- **SOLID-01** When you modify a class edited for two unrelated reasons that has grown hard to change safely, split it along those reasons. If the split is larger than the task, flag it instead.
- **SOLID-02, SOLID-05** A subtype works wherever its base type does, with no caller type checks: same or wider inputs, same or narrower outputs, no new exceptions. Never override to throw "not supported", do nothing or change meaning.
- **SOLID-03** Where the architecture declares the core independent of infrastructure, core code depends on an abstraction the core owns and infrastructure implements it.
- **SOLID-04** No interface with one implementation in the same module and layer, unless it marks an architectural boundary, hides I/O tests must replace that the language cannot fake, or a second implementation ships in the same change.
- **SOLID-06** No DI container, service locator or plugin mechanism to satisfy dependency inversion when the framework's injection or plain constructor arguments suffice.

## 1. Purpose

SOLID is five heuristics for arranging classes and modules so that a change in one place does not force changes elsewhere. This file states what each one requires, shows it on real code, and marks the point where applying it further makes code worse. It applies to object-oriented and module-based code in every language. The most common failure this file prevents is not ignoring SOLID but over-applying it: an interface per class, a class per function, an extension point per `if`.

## 2. Core Principles

- **SOLID manages change, so apply it where change happens.** Code that has been stable for years and has one caller gains nothing from extension points. Code that is edited every sprint for a different reason each time is where these principles pay.
- **SOLID is about dependencies between pieces, not about the number of pieces.** Splitting a class into five does not make it "more SOLID" if the five must still change together.
- **An abstraction follows a need; it does not precede it.** The second implementation, the boundary the architecture defines, or the test that cannot be written otherwise is the need. A guess about the future is not.
- **SOLID does not mean an interface for every class.** It never did. Most classes in a healthy codebase are concrete and depended on directly.
- **Dependency inversion is a rule about which way source-code dependencies point, not a rule to use a DI framework.** Passing a function or an object as an argument satisfies it.

## 3. Mandatory Rules

**MUST**

- **SOLID-01** A class or module that is edited for two unrelated reasons (different stakeholders, different rates of change) and has grown hard to change safely MUST be split along those reasons when you are already modifying it for one of them, because each edit risks breaking the unrelated behaviour. If the split is larger than the task, flag it instead ([technical-debt](../07-quality-and-maintainability/technical-debt.md)).
- **SOLID-02** A subtype MUST be usable wherever its base type is expected without the caller checking which subtype it has: same accepted inputs or wider, same guaranteed outputs or narrower, no new exceptions for supported operations. Violating this makes every caller of the base type wrong in a way the compiler cannot see; this is a correctness rule.
- **SOLID-03** Where the project's architecture declares the domain or application core independent of infrastructure (Clean Architecture, Hexagonal, a DDD module), core code MUST depend on an abstraction the core owns, and the infrastructure MUST implement it, because otherwise the business rules cannot be tested or kept when the database, queue or provider changes. See [clean-architecture](../01-architecture/clean-architecture.md).

**MUST NOT**

- **SOLID-04** You MUST NOT create an interface whose only implementation is one class in the same module and layer, unless it marks an architectural boundary (SOLID-03), the implementation performs I/O that tests must replace and the language cannot fake a concrete class, or a second implementation is being written in the same change. A 1:1 interface doubles the files to read and edit and decouples nothing.
- **SOLID-05** A subclass MUST NOT override a method to throw "not supported", do nothing, or silently change its meaning, because callers written against the base type will break at runtime (SOLID-02).
- **SOLID-06** You MUST NOT introduce a dependency-injection container, service-locator library or plugin mechanism to satisfy dependency inversion when the framework already provides injection or when plain constructor arguments are enough, because the principle needs only that the dependency is passed in.

**SHOULD**

- You SHOULD describe a class's responsibility in one sentence without "and". If you cannot, look at who asks for changes to each half.
- When the same `switch` or `if` chain over a type appears in a third place, or a third variant is added to it, you SHOULD replace it with polymorphism or a lookup table ([strategy-pattern](../04-design-patterns/strategy-pattern.md)).
- Interfaces SHOULD be defined by what the caller needs (`PaymentGateway.charge`), not by what the provider offers (`StripeClient` with 80 methods).
- An interface SHOULD live with the code that uses it, not with the code that implements it.

**SHOULD NOT**

- You SHOULD NOT split a class only because it is long, if all of it changes together for one reason.
- You SHOULD NOT add an extension point (abstract method, hook, strategy) for variation that does not exist yet.
- You SHOULD NOT split an interface into one-method fragments when every caller uses all the methods.

**MAY**

- In a small CRUD application you MAY depend on the framework's ORM and concrete services directly and apply only SOLID-02 and SOLID-05.

## 4. Responsibilities

| Principle | Asks for | Does not ask for |
| --- | --- | --- |
| **S** Single Responsibility | One reason to change per module: one actor or stakeholder whose requests cause edits. | One method per class, or a class per verb. |
| **O** Open/Closed | Adding a new variant of something that already varies should be new code, not edits scattered across existing code. | Making everything extensible in advance. |
| **L** Liskov Substitution | Subtypes keep the base type's promises. | Avoiding inheritance entirely. |
| **I** Interface Segregation | Callers do not depend on methods they do not use. | One interface per method. |
| **D** Dependency Inversion | High-level policy does not import low-level detail where independence matters; the detail implements a contract the policy owns. | An interface for every class, or a DI framework. |

## 5. Implementation Guidelines

### Single Responsibility

Ask "who would ask me to change this code?" An `InvoiceService` that calculates totals (finance rules), renders PDF layout (design) and emails the result (operations) has three actors. A change to the PDF margin can break tax calculation because they share private helpers and state.

Split by actor: `InvoiceCalculator`, `InvoicePdfRenderer`, `InvoiceMailer`, coordinated by a `SendInvoice` use case. Do not split further. `InvoiceCalculator` with `calculateSubtotal`, `calculateTax` and `calculateTotal` is one responsibility; three classes for them would separate things that change together.

Exception: small projects. A 60-line `InvoiceService` doing all three in a CRUD app is fine until one of the three starts changing on its own.

### Open/Closed

When you find yourself editing the same three files to add each new payment method, the variation has shown itself. Give it a shape: one `PaymentMethod` contract, one class per method, one registry. Adding "bank transfer" is then one new file.

Before the variation shows itself, a plain `if` is the right code. Two branches is not a pattern. The trigger is the third variant or the third place the same branching appears.

Exception: branching over a closed, stable set (order status in a state check, `asc`/`desc`) stays a `switch`. With an exhaustive type check the compiler finds every place to update, which is often better than polymorphism.

### Liskov Substitution

The test: can every caller of the base type work with this subtype without an `instanceof`? A `DigitalProduct extends Product` whose `shippingWeight()` throws fails it; every shipping calculation now needs a guard. The fix is usually to stop inheriting: model `Shippable` as a separate capability that only physical products have.

LSP also applies to interface implementations. An `InMemoryOrderRepository` used in tests that returns orders in a different sort order than the real one, or never throws on a duplicate ID, breaks the contract and makes the tests lie.

### Interface Segregation

Shape interfaces around a caller. The checkout needs `charge` and `refund`; the reconciliation job needs `listSettlements`. One `PaymentGateway` with both groups forces the checkout's test fake to implement settlement listing. Two small interfaces, possibly implemented by the same adapter class, fix that.

Exception: do not segregate preemptively. If one class uses the interface, one interface is right. Split when a second caller appears that needs only part of it.

### Dependency Inversion

Normal dependency: `PlaceOrder` imports `StripeClient`. Inverted: `PlaceOrder` imports `PaymentGateway`, an interface defined beside `PlaceOrder`; `StripePaymentGateway` in the infrastructure folder implements it. The source-code arrow now points from infrastructure to application.

Invert when at least one is true:

- The architecture draws a boundary there (domain or application must not import infrastructure).
- The detail is volatile: a third-party provider that may be swapped, or two providers already exist.
- The detail is slow or non-deterministic (network, clock, randomness) and the logic depending on it needs fast unit tests.

Do not invert dependencies on stable things: the language's standard library, the framework you have committed to, a pure utility, or another concrete class in the same module. In a small application using the framework's ORM directly from a service is a legitimate choice ([data-access](../05-data-and-persistence/data-access.md)).

How to pass the dependency in: a constructor argument. In functional code, a function parameter. A container is a convenience for wiring many objects, not part of the principle.

## 6. Decision Criteria

```text
Am I about to add an interface?
└─ go to "Should I introduce an interface?" in architectural-decisions.md.

Am I about to split a class?
├─ Do its parts change for different reasons or different stakeholders?
│  ├─ no  → keep it together, even if long. Extract private functions for readability.
│  └─ yes → split along those reasons. Stop at that; do not split further.

Am I about to add an extension point (strategy, hook, abstract method)?
├─ Are there three variants now, or the same branching in three places?
│  ├─ no  → write the if/switch. Stop.
│  └─ yes → introduce the abstraction over the variants that exist.

Am I about to inherit?
├─ Can the subtype replace the base everywhere with no caller noticing?
│  ├─ no  → compose instead.
│  └─ yes → inherit, one level deep.
```

The interface question is answered in full at [Should I introduce an interface?](../01-architecture/architectural-decisions.md#should-i-introduce-an-interface).

## 7. Recommended Examples

Dependency inversion at a real boundary, with a caller-shaped interface:

```ts
// Correct
// application/ports/payment-gateway.ts — owned by the application layer
export interface PaymentGateway {
  charge(orderId: OrderId, amount: Money, method: PaymentMethodToken): Promise<PaymentReceipt>;
  refund(paymentId: PaymentId, amount: Money): Promise<void>;
}

// application/place-order.ts
export class PlaceOrder {
  constructor(
    private readonly orders: OrderRepository,
    private readonly payments: PaymentGateway,
  ) {}

  async execute(command: PlaceOrderCommand): Promise<OrderId> {
    const order = Order.place(command.customerId, command.lines);
    const receipt = await this.payments.charge(order.id, order.total, command.paymentMethod);
    order.markPaid(receipt.paymentId);
    await this.orders.save(order);
    return order.id;
  }
}

// infrastructure/stripe-payment-gateway.ts
export class StripePaymentGateway implements PaymentGateway { /* calls Stripe */ }
```

The interface earns its place three ways: it is an architectural boundary, the provider is replaceable, and tests need a fake. It has two methods because the caller needs two.

Open/closed once variation is real:

```ts
// Correct: three shipping carriers exist
interface ShippingRateCalculator {
  readonly carrier: Carrier;
  rateFor(shipment: Shipment): Money;
}

const calculators: Record<Carrier, ShippingRateCalculator> = {
  dhl: new DhlRateCalculator(),
  ups: new UpsRateCalculator(),
  post: new PostRateCalculator(),
};

function shippingRate(shipment: Shipment): Money {
  return calculators[shipment.carrier].rateFor(shipment);
}
```

Direct dependency where inversion would add nothing:

```ts
// Correct: small CRUD app, no architectural boundary declared
class ProductService {
  constructor(private readonly db: Database) {}

  async rename(productId: string, name: string): Promise<void> {
    await this.db.products.update({ where: { id: productId }, data: { name } });
  }
}
```

## 8. Anti-Patterns

```ts
// Incorrect: interface per class (SOLID-04)
interface IOrderTotalCalculator { calculate(order: Order): Money; }
class OrderTotalCalculator implements IOrderTotalCalculator { /* pure arithmetic */ }

interface IOrderService { place(command: PlaceOrderCommand): Promise<OrderId>; }
class OrderService implements IOrderService { /* … */ }
```

Neither interface has a second implementation, crosses a boundary or hides I/O. `OrderTotalCalculator` is pure and can be used directly in tests. Delete both interfaces and depend on the classes.

```ts
// Incorrect: Liskov violation (SOLID-05)
class Product {
  shippingWeight(): Grams { return this.weight; }
}
class DigitalProduct extends Product {
  shippingWeight(): Grams { throw new Error('Digital products are not shipped'); }
}
```

Every loop over `Product[]` that sums weight now crashes on a download. Model `PhysicalProduct` and `DigitalProduct` as separate types sharing a small `CatalogItem` interface without `shippingWeight`.

```ts
// Incorrect: SRP taken to one-method classes
class OrderSubtotalCalculator { calculate(lines: OrderLine[]): Money { /* 2 lines */ } }
class OrderTaxCalculator { calculate(subtotal: Money): Money { /* 2 lines */ } }
class OrderTotalAggregator {
  constructor(private s: OrderSubtotalCalculator, private t: OrderTaxCalculator) {}
  calculate(lines: OrderLine[]): Money { /* adds them */ }
}
```

Three classes, three files and wiring for six lines of arithmetic that always change together. One `Order.total` getter is the cohesive unit.

```ts
// Incorrect: open/closed in advance
abstract class AbstractDiscountPolicy { abstract apply(order: Order): Money; }
class DefaultDiscountPolicy extends AbstractDiscountPolicy { apply() { return Money.zero('EUR'); } }
```

There is one discount rule (none). The hierarchy is a guess about a future feature. Write nothing until a discount exists, then write that discount.

Also wrong: a fat `OrderRepository` interface with 30 query methods that every use case must fake; a "god" interface mirroring a vendor SDK; installing a container library in a 500-line script to "follow DIP" (SOLID-06).

## 9. Exceptions

- **Framework conventions that require interfaces or base classes** (for example a framework that proxies by interface) take precedence; the technology file says so.
- **Published libraries and plugin APIs** may define interfaces with one in-repo implementation, because the other implementations are written by consumers.
- **Languages with structural typing or easy test doubles** (TypeScript, Python, Ruby) need fewer declared interfaces than nominally typed ones. Read SOLID-04 with the language in mind: if a test can pass an object literal with the right shape, an explicit interface is needed only at architectural boundaries.
- **Legacy code**: do not retrofit SOLID across a file you are only fixing a bug in. Apply SOLID-01 only to the part you are changing.

Record a lasting deviation from a MUST in `.ai/project/profile.md` with the rule ID and reason.

## 10. Verification Checklist

- [ ] Every interface added in this change has a second implementation, marks an architectural boundary, or hides I/O that tests replace (SOLID-04).
- [ ] No new subclass throws, no-ops or changes the meaning of an inherited method (SOLID-02, SOLID-05).
- [ ] Test fakes behave like the real implementation for ordering, errors and uniqueness (SOLID-02).
- [ ] In projects with an independent core, no domain or application file imports from infrastructure, the ORM or an HTTP client (SOLID-03).
- [ ] No class was split into pieces that are always edited together.
- [ ] No strategy, hook or abstract class was added for a variant that does not exist.
- [ ] No DI container or locator library was added where constructor arguments or the framework's injection suffice (SOLID-06).
- [ ] Each class touched can be described in one sentence without "and".
