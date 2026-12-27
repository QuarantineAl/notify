# Engineering Principles

> Scope: the universal principles every other rule follows from, and the full treatment of the ones no other file owns (composition over inheritance, cohesion and coupling, explicit dependencies, encapsulation, immutability, fail-fast, defensive programming, backward compatibility, reuse); SOLID, DRY/KISS/YAGNI, separation of concerns, clean code and complexity each have their own file.
> Rule ID prefix: `ENG`
> Related: [solid-principles](./solid-principles.md), [dry-kiss-yagni](./dry-kiss-yagni.md), [separation-of-concerns](./separation-of-concerns.md), [clean-code](./clean-code.md), [complexity-management](./complexity-management.md), [architectural-decisions](../01-architecture/architectural-decisions.md)

## At a glance

- **ENG-01** Before adding a layer, interface, wrapper, base class or pattern, state the concrete problem it solves here today (an existing second implementation, a defined boundary, an unwritable test). If you cannot, do not add it.
- **ENG-02, ENG-09** Business logic receives its collaborators (database, clock, HTTP clients, services, config) through constructor or function parameters. Never global mutable state or a static service locator (ENG-09 is the same as DI-06).
- **ENG-03** Validate data from outside the process (requests, messages, files, env vars, third-party responses) where it enters, and reject it immediately when invalid.
- **ENG-04** A change to a published contract (public API, event schema, database object another deployable reads, exported library function) is backward compatible or versioned.
- **ENG-05** In an existing codebase, follow the established way of doing something unless it breaks a higher-priority rule.
- **ENG-06** An object that protects an invariant never exposes state that lets callers break it (public setters, returned mutable collections).
- **ENG-07** Never catch an error and continue with a default, empty result or `null` unless that fallback is a stated business decision.
- **ENG-08** Never use inheritance only to share code between classes that are not substitutable for one another.

## 1. Purpose

This file is the starting point of the rule set. It lists every engineering principle the set relies on, says which file owns each, and gives the rules, examples and exceptions for the principles that have no file of their own. It applies to every project, in every language and at every size. It exists because principles applied without judgement produce the two failures this rule set is written to prevent: code that is a tangle, and code that is buried under layers nobody needed.

## 2. Core Principles

- **Code is read and changed far more often than it is written.** Every principle here is a way of making the next change cheap and safe. When a principle makes the next change harder, it is being misapplied.
- **The simplest maintainable solution wins.** A principle is a tool for solving a problem you have. If you cannot name the problem, do not use the tool.
- **Principles pull against each other.** DRY pulls towards shared code, low coupling pulls away from it. Encapsulation hides data, testability wants to see it. The rules below say which one wins in which situation; where they do not, prefer the option that is easier to undo.
- **Every abstraction has a price.** An interface, a base class, a wrapper or a layer adds a file to read, a name to learn and a hop to follow. It pays for itself only when it hides real complexity or absorbs a change that is actually happening.
- **Consistency beats local preference.** One way of doing something across a codebase is worth more than two ways that are each slightly better in their own corner.

## 3. Mandatory Rules

**MUST**

- **ENG-01** Before adding a layer, interface, wrapper, base class or design pattern, you MUST be able to state the concrete problem it solves in this codebase today (a second implementation that exists, a boundary the architecture defines, a test that cannot be written without it). If you cannot, do not add it, because every unneeded abstraction is permanent reading cost for everyone after you.
- **ENG-02** Code that contains business logic MUST receive its collaborators (database access, clock, HTTP clients, other services, configuration) through its constructor or function parameters, because hidden dependencies cannot be seen by a reader or replaced in a test. Mechanics are in [dependency-injection](../03-components-and-responsibilities/dependency-injection.md).
- **ENG-03** Data arriving from outside the process (HTTP requests, messages, files, environment variables, third-party responses) MUST be validated where it enters and rejected immediately when invalid, because a bad value that travels inward fails later, far from its cause, and may be saved first. See [validation](../07-quality-and-maintainability/validation.md).
- **ENG-04** A change to a published contract (a public API, an event or message schema, a database object read by another deployable, an exported library function) MUST be backward compatible or go through the versioning process in [api-versioning](../06-api-and-integration/api-versioning.md), because consumers you cannot see or redeploy will break otherwise.
- **ENG-05** In an existing codebase you MUST follow the established way of doing something when it does not break a higher-priority rule, because a second convention costs more than either convention alone. The priority order is in [instructions](../../instructions.md).

**MUST NOT**

- **ENG-06** An object that protects an invariant MUST NOT expose state that lets a caller break it (public setters, a returned mutable collection), because then the invariant is only as strong as the least careful caller. This is a correctness rule.
- **ENG-07** You MUST NOT catch an error and continue with a default value, an empty result or `null` unless that fallback is a stated business decision, because it turns a visible failure into silent wrong data. See [error-handling](../07-quality-and-maintainability/error-handling.md).
- **ENG-08** You MUST NOT use inheritance only to share code between classes that are not substitutable for one another, because the subclass inherits every future change to the parent whether it makes sense for it or not.
- **ENG-09** Same rule as DI-06 in [dependency-injection](../03-components-and-responsibilities/dependency-injection.md): business logic MUST NOT read global mutable state or a static service locator to find its collaborators.

**SHOULD**

- Values SHOULD be immutable by default (`const`, `readonly`, value objects that return new instances) and mutable only where mutation is the point (an entity changing state, a builder, a hot loop).
- A module SHOULD keep things that change together in one place and things that change for different reasons apart.
- A function SHOULD check its preconditions first and return or throw early, so the main path is not nested inside the checks.
- New code SHOULD be written so its core logic can run in a unit test without a database, network or clock.

**SHOULD NOT**

- You SHOULD NOT add null checks, try/catch blocks or type guards for conditions the type system or an earlier boundary already rules out.
- You SHOULD NOT design a component for reuse before a second real caller exists.
- You SHOULD NOT keep a backward-compatibility shim for code that has no external consumer; change all callers in the same commit.

**MAY**

- You MAY break any SHOULD above when following it would make the code harder to read, as long as the reason is visible in the code or the review.

## 4. Responsibilities

Each principle has one owner. Other files link here or to the owner and do not restate it.

| Principle | Owner |
| --- | --- |
| SOLID, Single Responsibility, Dependency Inversion | [solid-principles](./solid-principles.md) |
| DRY, KISS, YAGNI, premature generalization | [dry-kiss-yagni](./dry-kiss-yagni.md) |
| Separation of concerns | [separation-of-concerns](./separation-of-concerns.md) |
| Readability over cleverness, function and comment rules | [clean-code](./clean-code.md) |
| Simplicity over abstraction, premature optimization, how much structure a project needs | [complexity-management](./complexity-management.md) |
| Composition over inheritance, cohesion and coupling, explicit dependencies, encapsulation, immutability, fail-fast, defensive programming, backward compatibility, reuse, maintainability and testability | this file, section 5 |
| Whether to add a specific service, interface, module, dependency … | [architectural-decisions](../01-architecture/architectural-decisions.md) |

## 5. Implementation Guidelines

### 5.1 Composition over inheritance

Build behaviour by giving an object the collaborators it needs, not by extending a class that happens to have them. Inheritance is the tightest coupling a language offers: the child depends on the parent's fields, call order and every future edit.

Use inheritance when the child truly is a kind of the parent, can stand in for it everywhere (Liskov, see [solid-principles](./solid-principles.md)), and the hierarchy is shallow (one level, rarely two). Use it too where the framework requires it (a base controller, an exception base class). In all other cases compose. The decision tree is at [Should I use inheritance or composition?](../01-architecture/architectural-decisions.md#should-i-use-inheritance-or-composition).

### 5.2 High cohesion, low coupling

Cohesion: everything in a module is about one thing. Coupling: how much one module must know about another. Test both with one question: "when this business rule changes, how many files do I open, and are they next to each other?" One folder is the goal.

- Put the order-total calculation, its tax rule and its tests in the orders module, not in `utils/`, `helpers/` and `services/`.
- Let modules talk through a small set of functions and plain data, not through each other's tables and internal classes. See [architectural-boundaries](../01-architecture/architectural-boundaries.md).
- Exception: do not chase zero coupling. Two modules that always change together are one module; merging them is the fix.

### 5.3 Explicit dependencies

Everything a piece of logic needs appears in its constructor or parameter list. This includes the clock and random IDs when the logic depends on them.

Exception: stable, pure, side-effect-free library functions (string, date-math, collection helpers) and the logger in codebases with an established ambient logger are imported directly. Injecting `lodash` is noise. A dependency-injection container is not required to meet ENG-02; passing arguments is enough.

### 5.4 Encapsulation and information hiding

A module hides the decisions that are likely to change (storage format, algorithm, third-party library) behind an interface that does not mention them. This is Parnas's criterion: split by what you want to be able to change without telling anyone. Callers ask an object to do something (`order.cancel()`); they do not fetch its fields and do it themselves.

Exception: plain data carriers (DTOs, query results, configuration objects) have no invariant to protect. Give them public read-only fields, not getters and setters.

### 5.5 Immutability where it helps

Immutable values cannot change under a reader, are safe to share between threads and requests, and make "what was the value at this point?" answerable. Make value objects (`Money`, `Address`), DTOs, configuration, events and function inputs immutable.

Exception: entities exist to change state over time; give them methods that mutate under the invariant. Large collections in a measured hot path may be mutated locally inside one function. Do not copy a 100,000-item array per iteration to stay pure.

### 5.6 Fail fast

Detect a problem at the earliest point that can know about it, and stop there with an error that names it. Validate configuration at startup, input at the boundary, invariants in the constructor.

Exception: batch and stream processing where one bad record must not stop the other 9,999. Fail the record fast, record it (dead-letter, error row) and continue. User-facing forms collect all validation errors rather than stopping at the first.

### 5.7 Defensive programming where justified

Be defensive at trust boundaries: public APIs, message consumers, file parsers, anything third parties call, and anything touching money or permissions. Inside a boundary, trust your own types. A private function called from two places in the same module does not need to re-validate what its caller already validated.

Asking "who could pass me a bad value here, and has someone already checked?" gives the answer. If the only possible caller is typed code ten lines away, the check is noise that hides the real logic.

### 5.8 Backward compatibility

Applies to anything with a consumer you cannot change in the same commit. Add fields, do not rename or remove them; make new parameters optional; deprecate first, remove later; change database schemas in expand-then-contract steps ([migrations](../05-data-and-persistence/migrations.md)).

Exception: internal code. An internal function with five callers in the same repository is not a contract. Change it and its callers together and delete the old shape. Keeping both "just in case" is how dead code accumulates.

### 5.9 Reuse without overengineering

Reuse is a result of good design, not a goal to design for. Write the code for the caller you have. When a second caller appears, see whether the same code fits unchanged. When a third appears, extract what the three share ([dry-kiss-yagni](./dry-kiss-yagni.md)). A reusable component that takes six flags to cover its callers is harder to use than three specific ones.

### 5.10 Maintainability and testability

Testability is a design signal: logic that is hard to test is usually doing too much or hiding a dependency. Keep decisions (pure logic) separate from effects (I/O) so the decisions can be tested with plain values. Do not, however, reshape production code only for tests: no public method, interface or flag that exists solely so a test can reach in. See [testing-strategy](../09-testing/testing-strategy.md).

## 6. Decision Criteria

When two principles disagree:

```text
Does one option risk security, correctness or data integrity?
├─ yes → take the safe option. Stop.
└─ no  → Does the project already do it one way consistently?
         ├─ yes → follow it (ENG-05). Stop.
         └─ no  → Which option has less code and fewer concepts today?
                  ├─ clear winner → take it (KISS, YAGNI).
                  └─ about equal  → take the one that is easier to reverse later.
```

Common conflicts and the usual winner:

| Conflict | Usual winner |
| --- | --- |
| DRY vs low coupling (sharing code across modules) | Low coupling. Duplicate small things across module boundaries. |
| Encapsulation vs testability | Test through the public behaviour; do not open the object up. |
| Immutability vs performance | Immutability, until a profile shows the copy is the bottleneck. |
| Fail fast vs availability | Fail fast on programmer and data errors; degrade on optional features (recommendations down, checkout still works). |
| Backward compatibility vs simplicity | Compatibility for published contracts, simplicity for internal code. |

## 7. Recommended Examples

Encapsulation, fail-fast and immutability together:

```ts
// Correct
class Order {
  private readonly lines: OrderLine[] = [];
  private status: OrderStatus = 'draft';

  constructor(readonly id: OrderId, readonly customerId: CustomerId) {}

  addLine(productId: ProductId, quantity: number, unitPrice: Money): void {
    if (this.status !== 'draft') throw new OrderAlreadyPlacedError(this.id);
    if (quantity <= 0) throw new InvalidQuantityError(quantity);
    this.lines.push(new OrderLine(productId, quantity, unitPrice));
  }

  get total(): Money {
    return this.lines.reduce((sum, line) => sum.add(line.subtotal), Money.zero('EUR'));
  }

  getLines(): readonly OrderLine[] {
    return [...this.lines];
  }
}
```

The rule "no lines after placing" lives in one place, callers cannot bypass it, and `Money` operations return new values.

Composition and explicit dependencies:

```ts
// Correct
class PlaceOrder {
  constructor(
    private readonly orders: OrderRepository,
    private readonly payments: PaymentGateway,
    private readonly clock: Clock,
  ) {}

  async execute(command: PlaceOrderCommand): Promise<OrderId> { /* … */ }
}
```

Everything `PlaceOrder` needs is in the constructor; a test passes in-memory versions.

## 8. Anti-Patterns

```ts
// Incorrect: inheritance for code reuse (ENG-08)
class BaseService {
  protected db = Database.getInstance();
  protected log(message: string) { /* … */ }
  protected sendEmail(to: string, body: string) { /* … */ }
}
class OrderService extends BaseService {}
class InvoiceService extends BaseService {}
```

`OrderService` is not a kind of `BaseService`; it only wants three helpers. Every service now carries email sending and a hidden database singleton. Inject a logger, a mailer and a repository into the classes that need them.

```ts
// Incorrect: swallowing and defaulting (ENG-07), hidden dependency (ENG-09)
async function getOrderTotal(orderId: string): Promise<number> {
  try {
    const order = await Container.get('orders').find(orderId);
    return order.total;
  } catch {
    return 0;
  }
}
```

A database outage now reports every order as free. Let the error propagate and take the repository as a parameter.

```ts
// Incorrect: defensive noise inside a trusted boundary
private subtotal(line: OrderLine): Money {
  if (!line) throw new Error('line is required');
  if (line.quantity === undefined || line.quantity === null) throw new Error('quantity is required');
  return line.unitPrice.multiply(line.quantity);
}
```

`OrderLine` is typed and built by the `Order` itself. The checks cannot fail and bury the one line that matters.

Other forms to watch for: an "anemic" object with a setter per field and all rules in a service; a `v2` copy of an internal function kept beside `v1` with no external consumer; a `ReusableGenericTable<T, F, S>` built for one screen.

## 9. Exceptions

- **Framework requirements.** When a framework mandates a base class, property injection or a static facade, use it as the framework documents, and keep your own business logic out of the inherited or static part. The technology file under [13-technology-specific](../13-technology-specific/README.md) says where.
- **Scripts and throwaway code.** One-off migration scripts, spikes and prototypes that will be deleted may skip ENG-02 and the SHOULDs. ENG-03, ENG-06 and ENG-07 still hold if the script writes real data.
- **Legacy code.** When touching code that breaks these rules, follow [refactoring](../07-quality-and-maintainability/refactoring.md): fix what your change needs, do not rewrite the file.

For any other deviation from a MUST, name the rule ID and the reason in the change description, and record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] Every new interface, base class, wrapper or layer in the change has a one-sentence present-tense justification (ENG-01).
- [ ] New business logic takes its collaborators as constructor or function parameters; no `getInstance()`, static locator or global lookup (ENG-02, ENG-09).
- [ ] External input is validated at the entry point, not deep inside (ENG-03).
- [ ] No published contract lost or renamed a field, route, column or export without a versioning step (ENG-04).
- [ ] The change follows the codebase's existing way of doing the same thing (ENG-05).
- [ ] No new public setter or exposed mutable collection on an object with invariants (ENG-06).
- [ ] No `catch` that returns a default, empty value or `null` without a stated business reason (ENG-07).
- [ ] Any new `extends` is a real is-a relationship or a framework requirement (ENG-08).
- [ ] No null checks or try/catch added for cases the types or an earlier boundary already exclude.
