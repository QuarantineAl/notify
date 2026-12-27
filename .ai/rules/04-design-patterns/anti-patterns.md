# Design Anti-Patterns

> Scope: a catalogue of structural design mistakes (too much design and too little), how to recognise each one in code and how to fix it. Anti-patterns specific to one component or pattern are in that component's or pattern's own file; refactoring technique is in refactoring.
> Rule ID prefix: `ANTI`
> Related: [pattern-selection](./pattern-selection.md), [refactoring](../07-quality-and-maintainability/refactoring.md), [refactoring-workflow](../12-agent-workflow/refactoring-workflow.md), [complexity-management](../00-foundation/complexity-management.md), [dry-kiss-yagni](../00-foundation/dry-kiss-yagni.md), [technical-debt](../07-quality-and-maintainability/technical-debt.md), [code-reviews](../07-quality-and-maintainability/code-reviews.md)

## At a glance

- **ANTI-01** When the task changes code inside an anti-pattern, never make it worse silently: fix the part you touch within scope, or state in your summary that the change extends a known problem and why.
- **ANTI-02** Before labelling existing code an anti-pattern in a review or summary, name the concrete harm observed in this codebase.
- **ANTI-03** New code never introduces the section 5.1 structures: speculative abstraction, pass-through layer, pattern stacking, generic repository over an ORM, interface per class.
- **ANTI-04** Never refactor an anti-pattern outside the current task's scope without the user's agreement. Report it instead.
- **ANTI-05** Never fix an anti-pattern with its opposite (a god class split into twenty one-method classes behind interfaces). Split along cohesive responsibilities and stop.

## 1. Purpose

This file names the recurring ways a design goes wrong, so an agent can recognise them when writing new code (and not produce them) and when reading existing code (and report them accurately). Each entry gives signs you can check for, the harm, and the smallest fix. The catalogue has two halves on purpose: mistakes of **too much** structure and mistakes of **too little**. An agent that only knows the second half will fix a god class by building a lasagna.

## 2. Core Principles

- **An anti-pattern is defined by harm, not by shape.** A 600-line class that is cohesive and rarely changes may be fine. A pass-through layer required by a documented architectural boundary may be fine. Check for the harm described before calling something an anti-pattern.
- **Over-engineering and under-engineering are equally wrong.** Both make the next change slower. The first hides the logic behind indirection; the second hides it in a tangle.
- **Fix in the direction of less.** Most fixes here remove something: a layer, an interface, a parameter, a copy. When a fix adds a type, it must remove more confusion than the type costs.
- **Recognising is not a licence to rewrite.** Finding an anti-pattern in code you are passing through does not put it in scope.

## 3. Mandatory Rules

**MUST**

- **ANTI-02** Before labelling existing code as an anti-pattern in a review or summary, you MUST name the concrete harm observed in this codebase (the two places that had to change together, the test that needed twelve mocks), because a label without evidence starts refactoring that solves nothing.

**MUST NOT**

- **ANTI-01** When a task requires changing code that is inside an anti-pattern (adding a method to a god class, a fifth copy of a duplicated rule), you MUST NOT make it worse without saying so: either fix the part you touch within the task's scope, or state in your summary that the change extends a known problem and why you left it, because silent growth is how these structures become unfixable.
- **ANTI-03** New code you write MUST NOT introduce any of the over-engineering structures in section 5.1 (speculative abstraction, pass-through layer, pattern stacking, generic repository over an ORM, interface per class), because each adds permanent reading and maintenance cost with no present benefit. The individual pattern files state the legitimate exceptions.
- **ANTI-04** You MUST NOT refactor an anti-pattern that is outside the scope of the current task without the user's agreement, because large unrequested changes are hard to review, risk regressions in code nobody asked to change, and hide the requested change in the diff. Report it instead, following [refactoring-workflow](../12-agent-workflow/refactoring-workflow.md).
- **ANTI-05** You MUST NOT fix an anti-pattern by introducing its opposite (splitting a god class into twenty one-method classes behind interfaces), because the logic is then as hard to follow as before, only spread over more files. Split along cohesive responsibilities and stop when each part has one reason to change.

**SHOULD**

- When you find an anti-pattern you are not fixing, you SHOULD report it once, with file, evidence and a suggested smallest fix, as a candidate for [technical-debt](../07-quality-and-maintainability/technical-debt.md).
- Fixes SHOULD be made in small, behaviour-preserving steps with tests passing between steps; see [refactoring](../07-quality-and-maintainability/refactoring.md).

**SHOULD NOT**

- You SHOULD NOT treat size limits (lines per class, parameters per function) as proof of an anti-pattern. They are prompts to look.

**MAY**

- You MAY leave a recognised anti-pattern in place when the code is stable, rarely changed and tested; note it and move on.

## 4. Responsibilities

| This file | Elsewhere |
| --- | --- |
| Names, signs, harm and fix for cross-cutting design anti-patterns | Anti-patterns of one component (fat controllers, service dumping grounds): that component's file in `03-components-and-responsibilities` |
| The rule not to add them and not to "fix" out of scope | How to refactor safely: [refactoring](../07-quality-and-maintainability/refactoring.md), [refactoring-workflow](../12-agent-workflow/refactoring-workflow.md) |
| | Choosing the right pattern in the first place: [pattern-selection](./pattern-selection.md) |
| | Architecture-level mistakes (distributed monolith, boundary violations): [microservices](../01-architecture/microservices.md), [architectural-boundaries](../01-architecture/architectural-boundaries.md) |

## 5. Implementation Guidelines: the Catalogue

### 5.1 Too much design

| Anti-pattern | How to recognise it | Why it hurts | Fix |
| --- | --- | --- | --- |
| **Premature / speculative abstraction** | An interface, base class, generic type parameter or configuration option with exactly one use. Justified with "in case" or "later". | Every reader pays for flexibility nobody uses; the guessed shape rarely fits the real second case. | Inline it. Re-extract when the second real case arrives. |
| **Interface per class** | `IOrderService` / `OrderServiceImpl` pairs throughout; no second implementation, no boundary. | Doubles the files; navigation lands on the interface, not the code. | Delete interfaces that are not on an external boundary, a module boundary or a needed test seam. See [interfaces-and-abstractions](../03-components-and-responsibilities/interfaces-and-abstractions.md). |
| **Pass-through layer (lasagna)** | A class whose methods each call the same-named method one layer down with the same arguments. Controller → service → manager → repository → DAO, with logic in one of them at most. | A change to one field touches every layer; stack traces and reading time grow; nothing is protected. | Remove the layers that add nothing. A layer must translate, decide, coordinate or protect a boundary. |
| **Pattern stacking** | Factory → strategy → decorator → facade for one feature; class names made of pattern names. | The work is done in one small method that takes six hops to find. | Keep the one pattern that solves a stated problem; replace the others with direct code. PATSEL-06 in [pattern-selection](./pattern-selection.md). |
| **Generic repository over an ORM** | `Repository<T>` with `getAll/find/add/update/delete`, wrapping an ORM that has the same operations. | Hides the ORM's features, exposes invalid operations on every entity, adds no abstraction. | Use the ORM directly, or specific repositories. REPO-11 in [repositories](../03-components-and-responsibilities/repositories.md). |
| **Wrapper mania** | Own wrappers around the logger, the HTTP client, the date library and the framework, each forwarding calls. | Features of the wrapped library are lost; newcomers must learn a private API. | Wrap external systems with their own model ([adapter-pattern](./adapter-pattern.md)), not neutral libraries. |
| **Speculative generality in data** | `metadata` JSON columns, `type` + `value` pairs, an entity-attribute-value schema for fields that are known. | No constraints, no indexes that help, logic full of string keys. | Real columns for known fields. See [database-design](../05-data-and-persistence/database-design.md). |
| **Configuration over code** | Behaviour driven by flags and tables that are only ever set one way. | The real behaviour cannot be read from the code. | Hard-code the one behaviour; add the option when a second value is required. |
| **CQRS / events / microservices by default** | Commands, handlers, buses, read models or services for CRUD. | Operational and cognitive cost with no problem solved. | [cqrs](./cqrs.md) CQRS-07; [observer-and-events](./observer-and-events.md); [microservices](../01-architecture/microservices.md). |
| **Dead flexibility** | Extension points, plugin registries, hooks with zero or one registrant. | Maintained and tested forever, used never. | Remove. |

### 5.2 Too little design

| Anti-pattern | How to recognise it | Why it hurts | Fix |
| --- | --- | --- | --- |
| **God object / god class** | One class (`OrderManager`, `Utils`, `AppService`) that most features import; methods on unrelated topics; constructor with many dependencies; changes for unrelated reasons. | Every change risks unrelated behaviour; merge conflicts; cannot be tested in parts. | Group methods by the data and reason they share; move each group to its own class or module, one group at a time. Stop when each part is cohesive (ANTI-05). |
| **Anemic domain model where a rich one is needed** | Entities with only getters and setters, in a domain that has real invariants; the rules live in services as `if (order.status === …) order.status = …`, repeated. | Invariants can be bypassed by any code that sets a field; rules are duplicated across services. | Move each rule into a method on the entity it protects (`order.cancel()`); make setters private. See [entities-and-models](../03-components-and-responsibilities/entities-and-models.md). **Not an anti-pattern** in CRUD modules with no invariants: plain data records are right there. |
| **Service locator** | `container.get(PaymentGateway)` or a global registry called inside business methods. | Dependencies are hidden; tests need a configured container; failures appear at run time. | Constructor injection. Owned by [dependency-injection](../03-components-and-responsibilities/dependency-injection.md). |
| **Shotgun surgery** | One business change (a new order status, a new tax rate) requires edits in many files; the same `switch` on the same field in several places. | Changes are slow and one site is always missed. | Bring the scattered knowledge together: one function, one table, a method on the entity, or a strategy if the variants are substantial. |
| **Divergent change** | One file changes for many unrelated reasons (the mirror image of shotgun surgery). | Same harm as a god class at smaller scale. | Split by reason to change. |
| **Primitive obsession** | Money as `number`, email as `string`, IDs of different entities interchangeable; the same validation repeated at each use; parameters `(string, string, number, number)`. | Units and currencies get mixed; a customer ID is passed as an order ID and it compiles. | Small value types for concepts with rules or units (`Money`, `Email`, `OrderId`). Do not wrap every string: a value type needs a rule, a unit or a risk of mix-up. |
| **Feature envy** | A method that mostly reads and computes from another object's fields. | The rule is far from its data and gets duplicated. | Move the method to the object whose data it uses. |
| **Data clumps / long parameter lists** | The same three or four values travel together through many signatures (`street, city, postalCode, country`). | Easy to pass in the wrong order; adding a field touches every signature. | One object (`Address`). |
| **Boolean / flag arguments** | `createOrder(cmd, true, false)`; a function with two behaviours selected by a flag. | Call sites are unreadable; the function has two jobs. | Two named functions, or an options object with named fields if they truly combine. |
| **Copy-paste of a business rule** | The same rule (not merely similar-looking code) in several places. | Copies drift. | One definition. Check first that it is the same rule and not coincidence; see [dry-kiss-yagni](../00-foundation/dry-kiss-yagni.md). |
| **Wrong abstraction** | A shared function with flags and special cases for each caller, created to remove duplication. | Every caller is coupled to every other caller's needs. | Inline it back into the callers, then re-extract only what is truly common. |
| **Temporal coupling** | Methods that must be called in a certain order (`init()` then `load()` then `run()`), enforced by nothing. | Misuse compiles and fails at run time. | One method that does the sequence, or make the invalid order impossible (construct only when ready). |
| **Mutable shared / global state** | Module-level variables, static fields or singletons holding request or business data. | Hidden coupling; races between requests; tests affect each other. | Pass state explicitly; scope it per request. See [concurrency-and-parallelism](../10-performance-and-reliability/concurrency-and-parallelism.md). |
| **Leaky abstraction** | An interface whose callers must know the implementation: ORM types in a repository's signature, vendor types in a gateway's. | The abstraction costs a layer and decouples nothing. | Make the interface speak the caller's language, or remove it. |
| **Circular dependency** | Module A imports B and B imports A; two services injected into each other. | Neither can be understood, tested or changed alone. | Move the shared part to a third place, or invert one direction with an event or interface. See [dependency-management](../01-architecture/dependency-management.md). |
| **Magic values** | Unnamed literals with business meaning (`if (status === 3)`, `* 0.2`). | Meaning is lost; a changed value is missed somewhere. | Named constants, enums or configuration. |
| **Inheritance for reuse** | A base class used to share helper code; subclasses override to disable behaviour; deep hierarchies. | Subclasses are coupled to base internals; changes ripple. | Composition: pass the helper in. See [solid-principles](../00-foundation/solid-principles.md). |
| **Big ball of mud** | No discernible structure; any file imports any other. | Everything above at once. | Do not rewrite. Establish one boundary at a time around the area being changed; see [refactoring](../07-quality-and-maintainability/refactoring.md). |

## 6. Decision Criteria

When you notice one of these:

```text
Did I just write it (new code in this task)?
├─ yes → fix it now, before finishing.                                (ANTI-03)
└─ no  → Does my task have to change code inside it?
         ├─ no  → leave it. Mention it once if the harm is real. Stop. (ANTI-04)
         └─ yes → Can I fix the part I touch in a small, safe step
                  that stays within the task (tests exist or are cheap to add)?
                  ├─ yes → fix that part first, as a separate step, then make the change.
                  └─ no  → make the change in the existing style, do not extend the
                           problem more than needed, and report it.     (ANTI-01)
```

Choosing between two fixes: prefer the one that deletes code or types. Prefer moving code to adding indirection.

## 7. Recommended Examples

Fixing an anemic model and shotgun surgery together: the cancel rule was copied into three services.

```ts
// Before (in three services)
if (order.status === 'shipped' || order.status === 'delivered') {
  throw new Error('Cannot cancel');
}
order.status = 'cancelled';
order.cancelledAt = new Date();
```

```ts
// Correct: the rule lives once, on the object it protects.
export class Order {
  private status: OrderStatus;
  private cancelledAt: Date | null = null;

  cancel(now: Date): void {
    if (this.status === 'shipped' || this.status === 'delivered') {
      throw new OrderAlreadyShippedError(this.id);
    }
    this.status = 'cancelled';
    this.cancelledAt = now;
  }
}
```

No new layer, interface or pattern was added. Three copies became one method, and the field can no longer be set from outside.

Fixing primitive obsession where it pays:

```ts
// Correct: Money has a unit and rules, so it earns a type.
export class Money {
  private constructor(readonly cents: number, readonly currency: Currency) {}

  static of(cents: number, currency: Currency): Money {
    if (!Number.isInteger(cents)) throw new InvalidMoneyAmountError(cents);
    return new Money(cents, currency);
  }

  add(other: Money): Money {
    if (other.currency !== this.currency) throw new CurrencyMismatchError(this.currency, other.currency);
    return new Money(this.cents + other.cents, this.currency);
  }
}
```

A product's `description` stays a `string`: it has no rule, no unit and nothing to be confused with.

## 8. Anti-Patterns

The mistakes made while fixing anti-patterns:

```ts
// Incorrect: a god class "fixed" by the opposite extreme.
interface IOrderStatusChecker { canCancel(order: Order): boolean; }
class OrderStatusChecker implements IOrderStatusChecker { /* one line */ }
interface IOrderStatusUpdater { setCancelled(order: Order): void; }
class OrderStatusUpdater implements IOrderStatusUpdater { /* one line */ }
interface IOrderCancellationTimestamper { stamp(order: Order): void; }
class OrderCancellationTimestamper implements IOrderCancellationTimestamper { /* one line */ }
class OrderCancellationOrchestrator {
  constructor(
    private readonly checker: IOrderStatusChecker,
    private readonly updater: IOrderStatusUpdater,
    private readonly timestamper: IOrderCancellationTimestamper,
  ) {}
}
```

One six-line rule is now seven types. Breaks ANTI-05 and ANTI-03 (interface per class, pattern stacking). The correct fix is the `order.cancel()` method above.

Also wrong:

- **Drive-by rewrite.** Asked to add a field to the order export, the agent restructures `OrderManager` into eight classes. Breaks ANTI-04. Add the field; report the god class.
- **Label without evidence.** "This service is anemic and violates SRP" with no example of a duplicated rule or painful change. Breaks ANTI-02.
- **Value types for everything.** `ProductDescription`, `CustomerFirstName`, `OrderNote` classes that wrap a string with no rule. That is premature abstraction answering primitive obsession.
- **Deduplicating coincidence.** Merging two similar-looking validation functions that belong to different rules, then adding flags when they diverge: the wrong abstraction.

## 9. Exceptions

- **Mandated boundaries.** A pass-through at a documented architectural boundary (a module's public API that today only forwards) is allowed when the boundary itself is a recorded decision. It should be the only such layer.
- **Framework shapes.** Framework-generated or framework-required structures (controllers that are thin by design, generated repository interfaces) are not anti-patterns for being thin.
- **Legacy under a freeze.** Stable legacy code that is tested and rarely changed may stay as it is indefinitely (see MAY in section 3).
- **Small scripts and prototypes** explicitly marked as throwaway are outside this catalogue; security and data-integrity rules still apply.

Name the rule ID and the reason when deviating; record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] No new interface, base class or generic parameter in my change has only one use without a boundary or test-seam reason.
- [ ] No new class only forwards calls.
- [ ] No business rule I added exists in more than one place.
- [ ] I did not add a method to an unrelated grab-bag class when a cohesive home exists.
- [ ] New code receives its dependencies through constructors or parameters, not a locator or global.
- [ ] Values with units or rules that I introduced use a value type; plain text stayed plain.
- [ ] I did not refactor outside the task's scope; problems I found are reported with evidence.
- [ ] Any fix I made reduced the number of things a reader must hold in mind, and did not replace one extreme with the other.
