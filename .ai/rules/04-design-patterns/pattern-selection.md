# Pattern Selection

> Scope: how to decide whether a design pattern is needed at all and which one fits the problem; the mechanics of each pattern live in its own file in this folder, and the "should I create a service / repository / interface / factory / event" decision trees live in architectural-decisions.
> Rule ID prefix: `PATSEL`
> Related: [architectural-decisions](../01-architecture/architectural-decisions.md), [anti-patterns](./anti-patterns.md), [dry-kiss-yagni](../00-foundation/dry-kiss-yagni.md), [complexity-management](../00-foundation/complexity-management.md), [interfaces-and-abstractions](../03-components-and-responsibilities/interfaces-and-abstractions.md)

## At a glance

- **PATSEL-01, PATSEL-02** Before adding a pattern, state in one sentence the concrete problem it solves in today's code. Try the no-pattern solution first (function, conditional, lookup table, plain object, module) and use it if it reads well.
- **PATSEL-03** Follow the pattern the project already uses for the same kind of problem, unless `.ai/project/profile.md` records a move away from it.
- **PATSEL-04** Name a pattern's parts by their business role (`ShippingCostPolicy`), not the pattern (`OrderStrategyFactoryImpl`). A suffix is fine when it is the clearest word.
- **PATSEL-05, PATSEL-06** No pattern for variation not required by the current task or a written, scheduled requirement. No stacked patterns unless each layer solves its own stated problem.
- **PATSEL-07** Never hand-build a pattern the language, framework or ORM already provides (singleton beside a DI container, unit of work over an ORM session, own event bus).

## 1. Purpose

A design pattern is a named solution to a recurring problem. It is a tool, not a requirement. This file tells you how to get from "the code has this problem" to "this is the smallest thing that solves it", which is very often a function, a conditional or a plain object and not a pattern at all. It applies to every project and every language. It exists because agents and developers tend to reach for patterns they know rather than for the problem in front of them, and each unnecessary pattern costs files, names and indirection for the life of the project.

## 2. Core Principles

- **A pattern is a tool, not a requirement.** No pattern in this folder is mandatory for any project. Code without a named pattern is not unfinished code.
- **Start from the problem, not from the catalogue.** A pattern only pays off when the problem it solves is present in the code today. If you cannot say what breaks or hurts without it, you do not need it.
- **The first option is always "no pattern".** Modern languages have first-class functions, closures, union types, modules and generics. Many classic patterns were workarounds for languages that lacked them. A map of functions is a Strategy. A function that returns an object is a Factory. A function that wraps another is a Decorator.
- **Every pattern has a price.** At least one more type, one more file, one more name to learn and one more hop when reading. The price is paid by every reader; the benefit must be bigger.
- **Wait for the second or third case.** One implementation behind an abstraction is a guess about the future. Two real cases show the shape of the variation; three confirm it. Extracting a pattern from working code is cheap and safe. Removing a wrong one is expensive.
- **The framework has usually done it already.** Dependency injection containers, ORM change tracking, middleware pipelines and event dispatchers are patterns you already have. Building your own beside them doubles the concepts.
- **Consistency beats local preference.** If the project already solves this problem one way, a second way costs more than whatever the second way is better at.

## 3. Mandatory Rules

**MUST**

- **PATSEL-01** Before introducing a pattern, you MUST be able to state in one sentence the concrete problem it solves in the code as it is today (for example "shipping cost is computed differently for four carriers and a fifth is in this task"), because a pattern without a present problem is pure cost and hides the code's intent.
- **PATSEL-02** You MUST consider the no-pattern solution first (a function, a conditional, a lookup table, a plain object, a module) and use it whenever it solves the problem readably, because the simplest working code is the cheapest to read, test and change.
- **PATSEL-03** When the project already uses a pattern for the same kind of problem, you MUST follow that existing approach, unless `.ai/project/profile.md` records a decision to move away from it, because two solutions to one problem force every reader to learn both and to guess which to use.
- **PATSEL-04** When you do introduce a pattern, you MUST name its parts by their role in the business (`ShippingCostPolicy`, `CardPaymentGateway`), because a name like `OrderStrategyFactoryImpl` tells the reader which pattern was used and nothing about what the code does. A pattern suffix is fine when it is the clearest word (`OrderRepository`, `PaymentGatewayAdapter`).

**MUST NOT**

- **PATSEL-05** You MUST NOT introduce a pattern to prepare for variation that is not required by the current task or by a written, scheduled requirement, because predicted variation is usually wrong in shape and the abstraction then blocks the real change.
- **PATSEL-06** You MUST NOT stack patterns (a factory that builds a strategy that is wrapped in a decorator behind a facade) unless each layer solves its own stated problem, because stacked indirection multiplies the hops needed to find the code that does the work.
- **PATSEL-07** You MUST NOT hand-build a pattern the language, framework or ORM already provides (a singleton next to a DI container, a unit of work on top of an ORM session, an event bus next to the framework's dispatcher), because the duplicate has to be kept consistent with the original and usually is not.

**SHOULD**

- You SHOULD extract a pattern by refactoring working code once the second or third real case appears, rather than designing it up front.
- You SHOULD prefer the function form of a pattern (a function type, a closure, a higher-order function) over the class form when the variation is a single operation with no state.
- You SHOULD say in the change summary which pattern you introduced and the problem from PATSEL-01, so the reviewer can check the reasoning.

**SHOULD NOT**

- You SHOULD NOT introduce a pattern in a small project (one team, one deployable, mostly CRUD, few business rules) beyond what its framework already supplies, unless the trigger in section 6 is met.
- You SHOULD NOT create an interface with a single implementation only because a pattern diagram shows one. See [interfaces-and-abstractions](../03-components-and-responsibilities/interfaces-and-abstractions.md).

**MAY**

- You MAY remove a pattern that no longer earns its place (one strategy left, a factory that only calls `new`) as part of a task that touches it, following [refactoring](../07-quality-and-maintainability/refactoring.md).

## 4. Responsibilities

| This file decides | Decided elsewhere |
| --- | --- |
| Whether any pattern is needed for a problem | Whether a service, repository, interface, factory, event or module should exist: [architectural-decisions](../01-architecture/architectural-decisions.md) |
| Which pattern matches which problem | How each pattern is built: the pattern's own file in this folder |
| The signals that a pattern is premature | The catalogue of bad structures and their fixes: [anti-patterns](./anti-patterns.md) |
| | Direct ORM vs repository vs query service vs read model: [data-access](../05-data-and-persistence/data-access.md) |

## 5. Implementation Guidelines

### Problem to pattern

Read the table left to right and stop at the first column that solves the problem. The "no pattern" column is listed first on purpose.

| Problem present in the code | 1. No pattern (try this first) | 2. Pattern, if column 1 stops working | Details |
| --- | --- | --- | --- |
| Behaviour differs by a type or option (shipping cost per carrier) | `if` / `switch`, or a lookup table of functions keyed by the option | Strategy | [strategy-pattern](./strategy-pattern.md) |
| Creating an object takes several steps or a choice of concrete type | A constructor, or one named function / static method (`Order.place(...)`) | Factory | [factories](../03-components-and-responsibilities/factories.md) |
| A third-party SDK or API has a shape your code should not depend on | Call the SDK from one function in one file | Adapter | [adapter-pattern](./adapter-pattern.md) |
| The same extra behaviour (caching, timing, retry) is needed around a component | Write it inside the function, or use the framework's middleware / interceptor | Decorator | [decorator-pattern](./decorator-pattern.md) |
| Something else has to happen after a business action | Call it directly from the use case, in order | In-process domain event | [observer-and-events](./observer-and-events.md) |
| Something in another process has to be told | A direct API call | Message / integration event | [messaging-and-events](../06-api-and-integration/messaging-and-events.md) |
| Business logic is tangled with query code | Use the ORM directly in the service; move long queries into named functions | Repository or query service | [data-access](../05-data-and-persistence/data-access.md), [repositories](../03-components-and-responsibilities/repositories.md) |
| Several writes must succeed or fail together | The ORM's or driver's transaction function around the use case | Explicit Unit of Work | [transactions](../05-data-and-persistence/transactions.md) |
| One business rule is used to both check an object and select rows, in several places | A named predicate function plus a named query method | Specification | [specification-pattern](./specification-pattern.md) |
| Reads need a very different shape from writes | A query function that selects exactly what the screen needs | CQRS (light first) | [cqrs](./cqrs.md) |
| An object behaves differently depending on its status | A status field with guard clauses, or a transition table (`{ paid: ['shipped', 'refunded'] }`) | State objects | Only when each state has substantial behaviour of its own |
| A sequence of steps is fixed and one step varies | A function that takes the varying step as a parameter | Template method | Prefer the function parameter; inheritance couples the steps |
| A caller needs a simpler entry to several collaborators | One function or use case that calls them | Facade | A use case already is one |
| Exactly one instance must exist | Register it with singleton lifetime in the DI container, or export one module-level instance | Hand-written Singleton: do not | [dependency-injection](../03-components-and-responsibilities/dependency-injection.md) |
| A test needs objects with many fields | A function returning an object with defaults and overrides | Builder | [test-data-management](../09-testing/test-data-management.md) |

### Signals that a pattern is being applied too early

Stop and go back to column 1 if any of these is true:

- There is exactly one implementation of the new interface and no second one in this task.
- The pattern class has one method whose body is a single delegating call.
- You chose the pattern before you wrote or read the code it applies to.
- The justification uses "in case", "later", "might", "flexible", "extensible" or "enterprise".
- The variation it supports has changed zero times in the project's history.
- The feature now takes more files than it has business rules.
- A new teammate would need the pattern's name explained before they could find where a discount is calculated.
- Tests mock the pattern's parts rather than checking a business result.
- You are adding it because another feature has one, and this feature does not have that feature's problem.

### Signals that a pattern is overdue

- The same `switch` on the same field appears in three or more places and a new case means editing all of them.
- A use case cannot be tested without a network call or a real payment provider.
- A change to one vendor's SDK forces edits in many feature files.
- A constructor call with the same six steps of preparation is copied across callers.

## 6. Decision Criteria

```text
Can you name the problem in today's code in one sentence?            (PATSEL-01)
├─ no  → no pattern. Write the direct code. Stop.
└─ yes → Does a function, conditional, lookup table or plain object solve it readably?
         ├─ yes → use that. Stop.                                    (PATSEL-02)
         └─ no  → Does the language, framework or ORM already provide the pattern?
                  ├─ yes → use what is provided. Stop.               (PATSEL-07)
                  └─ no  → Does the project already solve this kind of problem some way?
                           ├─ yes → follow it. Stop.                 (PATSEL-03)
                           └─ no  → Are there at least two real cases now
                                    (or one plus a boundary: external system, test seam)?
                                    ├─ no  → write the direct code; leave it easy to extract. Stop.
                                    └─ yes → introduce the one pattern from the table that
                                             matches, in its smallest form.
```

Size guidance:

- **Small project**: framework conventions only. Expect adapters around external systems when there is more than a trivial integration, and little else.
- **Medium project**: adapters for external systems, strategies or lookup tables where rules vary, repositories or query services where they earn their place, domain events only for real side-effect fan-out.
- **Large / complex domain**: the same tools, applied in the modules that are complex. A large project still has simple CRUD modules, and those stay simple.

## 7. Recommended Examples

A shop gives a discount by customer tier. There are three tiers and each rule is one line.

```ts
// Correct: the variation is data, so a lookup table is the whole solution.
type CustomerTier = 'standard' | 'silver' | 'gold';

const TIER_DISCOUNT_PERCENT: Record<CustomerTier, number> = {
  standard: 0,
  silver: 5,
  gold: 10,
};

export function discountCents(subtotalCents: number, tier: CustomerTier): number {
  return Math.round((subtotalCents * TIER_DISCOUNT_PERCENT[tier]) / 100);
}
```

No interface, no classes, fully testable, and adding a tier is one line that the compiler forces you to add.

Later, shipping cost needs real per-carrier logic (weight bands, remote-area surcharges, a live rate API for one carrier). Now the variation is behaviour with its own dependencies, there are four cases, and a Strategy is justified. See [strategy-pattern](./strategy-pattern.md) for that version.

## 8. Anti-Patterns

```ts
// Incorrect: three one-line rules turned into five types and a factory.
interface DiscountStrategy {
  calculate(subtotalCents: number): number;
}
class StandardDiscountStrategy implements DiscountStrategy {
  calculate(): number { return 0; }
}
class SilverDiscountStrategy implements DiscountStrategy {
  calculate(subtotalCents: number): number { return Math.round(subtotalCents * 0.05); }
}
class GoldDiscountStrategy implements DiscountStrategy {
  calculate(subtotalCents: number): number { return Math.round(subtotalCents * 0.1); }
}
class DiscountStrategyFactory {
  create(tier: CustomerTier): DiscountStrategy {
    switch (tier) {
      case 'silver': return new SilverDiscountStrategy();
      case 'gold': return new GoldDiscountStrategy();
      default: return new StandardDiscountStrategy();
    }
  }
}
```

The `switch` the pattern was meant to remove is still there, inside the factory. The reader opens five types to learn three numbers. Breaks PATSEL-02 and PATSEL-06. The `default` branch also turns an unknown tier silently into the standard discount, which breaks FCT-02 in [factories](../03-components-and-responsibilities/factories.md) and STRAT-03 in [strategy-pattern](./strategy-pattern.md).

Other forms of the same mistake:

- **Pattern by resume**: a pattern added because it is well known, with a justification written afterwards.
- **Symmetry**: "orders have a repository, so countries need one too", when countries are a static list.
- **Pattern as architecture**: treating "we use CQRS and the Specification pattern" as a project goal. Goals are business capabilities and quality attributes; patterns follow from them.
- **Second system**: adding an event bus, a mediator and a plugin system to a rewrite because the first version "was not flexible".

## 9. Exceptions

- **A boundary counts as a second case.** An external system (payment provider, carrier API, email service) justifies an adapter with one implementation, because the second implementation is the test double and the boundary protects the business code from a vendor's shape. This is the common, legitimate "one implementation" case.
- **A written architectural decision.** If `.ai/project/profile.md` or an ADR says the project uses a pattern throughout (for example repositories for every aggregate), follow it. Project decisions rank above these universal rules; see `.ai/instructions.md`.
- **Framework convention.** If the framework's documented way of doing something is a pattern (controllers, middleware, providers), that is not "introducing a pattern". Follow the framework.

When you deviate from a MUST in this file, name the rule ID and the reason in your change summary, and record a lasting deviation in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] For each pattern added in this change, I can state the present problem in one sentence.
- [ ] I tried, or can explain why I rejected, the function / conditional / lookup-table version.
- [ ] No new interface has exactly one implementation, unless it sits on an external boundary or a required test seam.
- [ ] No new class only forwards calls to another class.
- [ ] The framework, language or ORM does not already provide what I built.
- [ ] The project did not already have a different solution to the same kind of problem.
- [ ] New types are named for what they do in the shop, not only for the pattern.
- [ ] The number of new files is in proportion to the number of business rules added.
