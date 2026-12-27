# Interfaces and Abstractions

> Scope: when an interface, abstract class, port or other indirection earns its place and when it is noise; how to shape and place the ones that are justified. The decision tree "should I introduce an interface?" is owned by architectural-decisions; dependency direction is in dependency-management.
> Rule ID prefix: `IFACE`
> Related: [architectural-decisions](../01-architecture/architectural-decisions.md), [dependency-injection](./dependency-injection.md), [repositories](./repositories.md), [solid-principles](../00-foundation/solid-principles.md), [dry-kiss-yagni](../00-foundation/dry-kiss-yagni.md), [dependency-management](../01-architecture/dependency-management.md), [adapter-pattern](../04-design-patterns/adapter-pattern.md), [mocking-and-test-doubles](../09-testing/mocking-and-test-doubles.md)

## At a glance

- **IFACE-01** Before adding an interface, abstract class or similar indirection, name which section 6 criterion applies, in concrete terms ("`PaymentGateway`: external system, Stripe today, test fake needed").
- **IFACE-02** A port crossing an architectural boundary is defined on the consumer's side, in the consumer's terms, and never mentions provider types (`Stripe.Charge`, an ORM `QueryBuilder`).
- **IFACE-03** Every implementation honours the full contract: same meaning, same error behaviour, no "not supported" methods. If one cannot, split the interface.
- **IFACE-04** No interface for a class with one implementation in its callers' module that is neither an external system nor a boundary, for "might need another", "best practice" or "easier to mock". Use the concrete class.
- **IFACE-05** No abstraction that only renames or forwards to another (`LoggerWrapper`, a facade over `OrderRepository`, a `BaseService` with no shared behaviour).

## 1. Purpose

An interface (or abstract class, protocol, port, function type) separates *what a caller needs* from *who provides it*. Used where a real separation exists, it lets the payment provider change without touching order logic and lets a use case be tested without a network. Used everywhere, it doubles the file count, makes "go to definition" land on a signature instead of code, and makes every change happen twice, while separating nothing.

This file exists because the most common form of overengineering in generated code is the reflexive `IOrderService` / `OrderService` pair. SOLID does not require an interface for every class, and dependency inversion does not mean "inject interfaces everywhere". An abstraction is a cost that must be paid for by a concrete benefit.

## 2. Core Principles

- **An abstraction must separate something.** If both sides always change together, are deployed together and have one implementation, there is nothing to separate.
- **Abstractions are discovered, not predicted.** With one implementation you are guessing the interface's shape. With two you can see what is common. Extracting an interface later is a cheap, mechanical refactoring; removing a wrong one from fifty call sites is not.
- **The consumer owns the interface.** It describes what the caller needs in the caller's vocabulary (`PaymentGateway.capture`), not what a provider happens to offer (`StripeClient.paymentIntents.create`).
- **Depend on things more stable than yourself.** Business logic should not depend on volatile details (vendor SDKs, transports). It may depend freely on stable concrete things (the standard library, its own module's classes).
- **A concrete class is already an abstraction.** Its public methods are a contract. Not every contract needs a second declaration.

## 3. Mandatory Rules

**MUST**

- **IFACE-01** Before introducing an interface, abstract class or similar indirection, the agent MUST be able to name which of the justifications in section 6 applies, in concrete terms ("`PaymentGateway`: external system, Stripe today, test fake needed"), because an abstraction without a nameable reason is speculation, and its cost (extra files, indirection, double edits) is paid on every later change.
- **IFACE-02** An interface that crosses an architectural boundary (a port) MUST be defined on the consumer's side, in the consumer's terms, and MUST NOT mention the provider's types, because a "port" that returns `Stripe.Charge` or takes an ORM `QueryBuilder` leaves the caller coupled to the provider and inverts nothing. See [dependency-management](../01-architecture/dependency-management.md).
- **IFACE-03** Every implementation of an interface MUST honour the interface's full contract: same meaning for each method, same error behaviour, no method that throws "not supported", because callers written against the interface break when given such an implementation (Liskov substitution; see [solid-principles](../00-foundation/solid-principles.md)). If an implementation cannot support a method, the interface is too wide: split it.

**MUST NOT**

- **IFACE-04** An interface MUST NOT be created for a class that has one implementation, lives in the same module as its callers, and is not an external system or architectural boundary, on the grounds of "we might need another implementation", "best practice" or "easier to mock", because that is the speculative case: the second implementation rarely arrives, and when it does it rarely fits the guessed shape. Use the concrete class; extract the interface when the second implementation is real.
- **IFACE-05** An abstraction MUST NOT be added whose only effect is to rename or forward to another abstraction (a `LoggerWrapper` over the logging interface, an `IOrderRepositoryFacade` over `OrderRepository`, a `BaseService` that every service extends without shared behaviour), because each layer of forwarding hides the real behaviour and adds places a change must be made.

**SHOULD**

- Interfaces SHOULD be small and role-shaped: `PaymentGateway` (capture, refund), `EmailSender` (send), `Clock` (now). An interface with fifteen methods has several clients with different needs; split by client.
- Use cases, application services, controllers, entities, value objects and DTOs SHOULD be concrete classes without interfaces, unless the framework requires otherwise.
- External systems (payment, mail, SMS, object storage, other companies' APIs, the system clock, random IDs) SHOULD be reached through a port owned by the application once any business logic depends on them, because they are slow, flaky and impossible to run in unit tests, and they are the dependencies most likely to change.
- When an abstraction is justified, prefer the lightest form the language offers: a function type for a single operation, an interface for a role, an abstract class only when implementations share real code.
- An interface with exactly one production implementation and one test fake SHOULD exist only when the real implementation cannot run in tests (it calls a network, charges money, sends mail, depends on time). If the real class is fast and deterministic, test with the real class.

**SHOULD NOT**

- Interface names SHOULD NOT be the class name with an `I` prefix or `Interface` suffix where the language does not use that convention, and implementations SHOULD NOT be named `Impl`. If the only name you can find for the implementation is `OrderServiceImpl`, that is evidence there is one implementation and no interface is needed. Name ports by role and adapters by technology: `PaymentGateway` / `StripePaymentGateway`.
- Abstract base classes SHOULD NOT be used to share convenience code among unrelated classes. Use composition or plain functions.
- A generic interface (`CrudService<T>`, `Handler<TIn, TOut>`, `Repository<T>`) SHOULD NOT be introduced to make classes "look uniform" when nothing consumes them polymorphically.
- Do not abstract over a framework or ORM "in case we switch". Such switches are rare, and a thin wrapper does not make them cheap; it only removes access to the framework's features meanwhile.

**MAY**

- A project MAY keep interfaces for all injectable services when its framework or established convention demands it; record it in the profile and follow the convention rather than mixing styles.
- An interface MAY be introduced for a single implementation when it is the public API of a module and the module's internals must stay hidden behind it.
- In structurally typed languages (TypeScript, Go), a test MAY supply an object with the right shape without any declared interface; prefer that to declaring one for tests only.

## 4. Responsibilities

| An interface is responsible for | Not for (and where it goes instead) |
| --- | --- |
| Stating the operations a consumer needs, in its vocabulary | Listing everything the provider can do |
| Stating the contract: inputs, outputs, errors, guarantees (idempotent? may be slow?) | Implementation hints, vendor types, transport details → the adapter |
| Marking a boundary the dependency rule relies on | Sharing code between implementations → composition or a helper |
| Being the seam for substitution (second implementation, fake) | Making the class diagram symmetrical |

**Where interfaces earn their place, and where they are noise**

| Earns its place | Noise |
| --- | --- |
| **A real second implementation exists now** or is scheduled work: card and bank-transfer payment, two shipping carriers, SQL and in-memory stores both used in production paths | One implementation, and the second is hypothetical ("we might switch providers one day") |
| **An architectural boundary** the project has chosen: application → infrastructure in a Clean Architecture module; a module's public API | Two classes in the same module and layer that always change together |
| **An external system**: payment provider, mail, storage, another service, clock, randomness | A pure in-process calculator or mapper with no I/O |
| **A test seam that cannot be had otherwise**: the real thing is slow, non-deterministic, costs money or has side effects | "So we can mock it" for a fast, deterministic class that could be used directly in the test |
| **Polymorphism the code actually uses**: a list of `ShippingRateStrategy` chosen at runtime | A generic `IService<T>` nobody consumes generically |
| **A plug-in point** offered to other teams or packages | An interface per class because a style guide once said so |

**Dependencies**

| An interface may depend on | Must not depend on |
| --- | --- |
| Domain types and DTOs of the consumer's layer | Types from the provider's side (SDK, ORM, HTTP client) |
| Other interfaces of the same or a more stable layer | Its own implementations |

**What may depend on an interface:** its consumers (use cases, domain services), its implementations (adapters) and the composition root that binds them.

## 5. Implementation Guidelines

### 5.1 Naming

- Name the role, from the consumer's point of view: `PaymentGateway`, `OrderRepository`, `EmailSender`, `ShippingCarrier`, `Clock`, `IdGenerator`.
- Implementations say what makes them different: `StripePaymentGateway`, `SqlOrderRepository`, `SmtpEmailSender`, `SystemClock`, `FixedClock` (test).
- C# uses the `I` prefix by ecosystem convention (`IPaymentGateway`); follow the language (see [naming-conventions](../02-code-organization/naming-conventions.md)).

### 5.2 Folder location

| Kind | Interface lives | Implementation lives |
| --- | --- | --- |
| Port to an external system | With the consumer: `modules/orders/application/payment-gateway.ts` (or `ports/` when there are several) | `modules/orders/infrastructure/stripe-payment-gateway.ts` |
| Repository contract | Application or domain layer of the module | Infrastructure of the module |
| Strategy family | With the code that chooses among them (`shipping/shipping-rate-strategy.ts`) | Beside it |
| Shared technical contract (`Clock`, `Logger`) | `shared/time/clock.ts` | Same folder or infrastructure |
| Flat feature folder / small project | Same folder as its user | Same folder |

Do not create a top-level `interfaces/` folder holding every interface of the project: it separates each contract from the code that gives it meaning.

### 5.3 Shaping a port

1. Write the use case first, calling the operations it wishes it had.
2. The calls you wrote are the interface. Nothing more.
3. Express inputs and outputs in your own types (`Money`, `PaymentResult`), and define the failures the caller must handle (`PaymentDeclinedError`).
4. Implement the adapter to translate to and from the vendor.

### 5.4 Extracting later

When the second implementation becomes real: extract the interface from the concrete class's used methods (most IDEs do this in one step), rename the class to say what kind it is, and bind the choice in the composition root. This is why waiting is safe.

## 6. Decision Criteria

Essentials (the full tree with examples is [Should I introduce an interface?](../01-architecture/architectural-decisions.md#should-i-introduce-an-interface)). Introduce an interface when at least one is true:

1. There are two or more real implementations now, or the second is committed work.
2. The dependency is an external system or a non-deterministic source (network, clock, randomness) used by business logic, and either the project treats that integration as a boundary (the default from medium size up; [complexity-management](../00-foundation/complexity-management.md), section 5) or tests cannot substitute the concrete class. In a small project in a structurally typed language, a concrete adapter class is enough.
3. It marks an architectural boundary the project has adopted, where the dependency rule forbids the direct import.
4. The code selects among implementations at runtime.
5. A test needs a substitute and the real implementation cannot be used in tests.

```text
None of the five is true → use the concrete class. Stop.
One implementation, same module, added "just in case" → noise (IFACE-04). Stop.
At least one is true → define a small, consumer-owned interface, named by role.
```

## 7. Recommended Examples

```ts
// Correct: a port for an external system, owned by the application (criteria 2 and 5)
// application/payment-gateway.ts
export interface PaymentGateway {
  /** Captures the amount. Idempotent per idempotencyKey. Throws PaymentDeclinedError. */
  capture(input: { orderId: OrderId; amount: Money; paymentMethodToken: string; idempotencyKey: string }): Promise<PaymentResult>;
  refund(paymentId: PaymentId, amount: Money): Promise<void>;
}

export interface PaymentResult { paymentId: PaymentId; capturedAt: Date }

// infrastructure/stripe-payment-gateway.ts
export class StripePaymentGateway implements PaymentGateway {
  constructor(private readonly stripe: StripeClient) {}

  async capture(input: Parameters<PaymentGateway["capture"]>[0]): Promise<PaymentResult> {
    try {
      const intent = await this.stripe.paymentIntents.create(
        { amount: input.amount.amountMinor, currency: input.amount.currency, payment_method: input.paymentMethodToken, confirm: true },
        { idempotencyKey: input.idempotencyKey },
      );
      return { paymentId: intent.id as PaymentId, capturedAt: new Date(intent.created * 1000) };
    } catch (e) {
      if (isCardDeclined(e)) throw new PaymentDeclinedError(input.orderId, declineReason(e));
      throw e;
    }
  }
  // refund …
}
```

The interface is two methods in the shop's vocabulary. No Stripe type crosses it, so `CapturePayment` can be tested with a fake and Stripe can be replaced by editing one file.

```ts
// Correct: no interface, because none of the criteria holds
export class ShippingCostCalculator {
  calculate(weightGrams: number, destination: Address): Money { /* pure arithmetic */ }
}

export class PlaceOrder {
  constructor(private readonly shippingCost: ShippingCostCalculator /* concrete */, /* … */) {}
}
```

It is fast, deterministic and has one implementation. Tests use the real calculator.

## 8. Anti-Patterns

```ts
// Incorrect: the reflexive pair (IFACE-04)
export interface IOrderService {
  placeOrder(input: PlaceOrderInput): Promise<Order>;
  cancelOrder(id: string): Promise<void>;
}
export class OrderServiceImpl implements IOrderService { /* the only implementation, ever */ }
```

Every new method is written twice, navigation lands on the interface, and nothing is decoupled: the controller in the same module is the only caller.

```ts
// Incorrect: a leaky "port" (IFACE-02)
export interface PaymentGateway {
  createPaymentIntent(params: Stripe.PaymentIntentCreateParams): Promise<Stripe.PaymentIntent>;
}
```

The use case still builds Stripe parameters and reads Stripe responses. The interface inverts nothing; replacing Stripe means rewriting every caller.

```ts
// Incorrect: implementation that breaks the contract (IFACE-03)
export class BankTransferGateway implements PaymentGateway {
  capture() { /* … */ }
  refund(): Promise<void> { throw new Error("Refunds not supported for bank transfer"); }
}
```

`RefundPayment` works with one gateway and crashes with the other. Split the interface (`PaymentCapturer`, `PaymentRefunder`) or model "refund is manual" as a real outcome.

```ts
// Incorrect: wrapper over an abstraction (IFACE-05) and "in case we switch" abstraction
export interface IDatabaseAdapter { find(table: string, where: object): Promise<unknown[]>; /* … */ }
export class PrismaDatabaseAdapter implements IDatabaseAdapter { /* forwards to Prisma, loses types */ }
```

The ORM is already the abstraction over the database. This removes its type safety and features and will not make a switch cheap.

Other shapes to avoid: a fat interface that mirrors a 20-method class; an `interfaces/` folder with one interface per class in the project; an abstract `BaseUseCase<TIn, TOut>` whose only content is an abstract `execute`.

## 9. Exceptions

- **Framework mechanics**: some DI containers, proxies (transactional or AOP), and remoting tools need or work best with interfaces or injection tokens. Follow the technology file; do not extend the habit to classes the framework does not require it for.
- **Languages where mocking a concrete class is impractical** and the real class truly cannot be used: an interface for testability is legitimate (criterion 5). First check whether the real class or an in-memory fake of a lower dependency would do.
- **Published libraries and SDKs**: public extension points are designed up front, because consumers cannot refactor your code.
- **Existing codebases with interface-per-class convention**: follow the convention inside existing features for consistency; do not apply it to new modules unless the profile says so, and do not strip existing interfaces as a side effect of another task.

When deviating, name the IFACE rule and the reason; record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] For every interface or abstract class I added, I can state which of the five criteria in section 6 applies.
- [ ] No interface I added has a single implementation in the same module that is neither an external system, a boundary nor needed as a test seam.
- [ ] Ports are defined on the consumer's side and mention no vendor, ORM or transport types.
- [ ] Each interface is small and named for its role; no `I`-prefix (outside C#) and no `Impl`.
- [ ] Every implementation supports every method with the same meaning; none throws "not supported".
- [ ] I added no wrapper whose methods only forward to another abstraction.
- [ ] Use cases, controllers, entities and DTOs are concrete unless the framework requires otherwise.
- [ ] Where I chose not to add an interface, the class is still injected through the constructor, so extracting one later is a local change.
