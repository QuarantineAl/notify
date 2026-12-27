# Coding Standards

> Scope: language-neutral standards for the body of the code: function size and shape, parameters, nesting, null handling, magic values, immutability, formatting, dead code and comments; naming is in naming-conventions.md and the reasoning behind clean code is in clean-code.md.
> Rule ID prefix: `CSTD`
> Related: [clean-code](../00-foundation/clean-code.md), [naming-conventions](../02-code-organization/naming-conventions.md), [complexity-management](../00-foundation/complexity-management.md), [dry-kiss-yagni](../00-foundation/dry-kiss-yagni.md), [documentation](./documentation.md), [error-handling](./error-handling.md), [file-organization](../02-code-organization/file-organization.md)

## At a glance

- **CSTD-01, CSTD-07** Run the project's formatter, linter and type checker before finishing: no new warnings. Never disable checks for a whole file or project. A single-line suppression needs a comment with the reason.
- **CSTD-02, CSTD-08** A function that can return no value says so in its signature, and callers handle it. Never signal an error with `null`, `-1`, an empty string or another in-band value.
- **CSTD-03** Name any literal whose meaning is not obvious where it is used (constant, enum, configuration): no `status === 3` or `timeout: 86400000`.
- **CSTD-04** Follow the conventions already in the file and module (naming, error, async style, import order) unless they break a MUST rule.
- **CSTD-05** Leave no dead code: no commented-out code, unused functions, parameters, variables or imports, unreachable branches, or always-same flags.
- **CSTD-06** Never mutate arguments or shared/global state as a hidden side effect. Only when the name and docs say so (`order.addLine`, `sortInPlace`).
- **CSTD-09** No floating-point money. Business logic never reads the current time or time zone implicitly: take a clock or date as input.

## 1. Purpose

These are the day-to-day standards an agent applies to every function it writes or changes, in any language. They exist so that code written by many hands reads as if one careful person wrote it, and so that review time goes to behaviour instead of style. Language- and framework-specific idioms are in section 13 of the rule set and take over where they are more specific.

## 2. Core Principles

- **Code is read far more often than it is written.** Optimise for the next reader, who has no context and is in the middle of fixing something else.
- **The existing code is the first style guide.** A file that follows one consistent convention is easier to work in than a file with two good ones. Match what is there unless it breaks a MUST.
- **Tools settle style; people settle design.** Anything a formatter or linter can decide is not worth a rule in prose or a comment in review.
- **Make wrong states hard to write.** Types, immutability and explicit absence remove whole classes of bugs before a test is needed.
- **The numbers below are prompts, not laws.** "About 40 lines" means "look again", not "split mechanically". Splitting a clear 60-line function into five fragments that only make sense together makes it worse.

## 3. Mandatory Rules

**MUST**

- **CSTD-01** Code MUST pass the project's configured formatter, linter and type checker with no new warnings, and the agent MUST run them before finishing, because style debates and whole classes of defects are settled by those tools and a change that fails them blocks everyone else's pipeline.
- **CSTD-02** A function that can return "no value" MUST say so in its signature (nullable or optional return type, or a documented convention in dynamically typed code), and the caller MUST handle that case, because an unannounced `null` is the most common runtime failure there is.
- **CSTD-03** A literal number or string whose meaning is not obvious at the place it is used MUST be given a name (constant, enum, configuration value), because `if (order.status === 3)` and `timeout: 86400000` cannot be reviewed or searched for.
- **CSTD-04** New code MUST follow the conventions already used in the file and module it is added to (naming style, error style, async style, import order), unless that convention violates a MUST rule, because local consistency is what lets a reader predict the code.

**MUST NOT**

- **CSTD-05** A change MUST NOT leave dead code behind: commented-out code, unused functions, parameters, variables, imports, unreachable branches, or flags that are always one value. Version control keeps history; dead code misleads readers into thinking it matters and gets "fixed" along with live code.
- **CSTD-06** A function MUST NOT modify its arguments or shared/global state as a hidden side effect, unless its name and documentation say that is its job (`order.addLine`, `sortInPlace`), because callers reason from the signature and a hidden mutation breaks code far from the cause.
- **CSTD-07** Linter, type-checker or compiler checks MUST NOT be disabled for a whole file or project to get a change through. A single-line suppression is allowed with a comment that gives the reason, because blanket suppression also hides the next real defect.
- **CSTD-08** Code MUST NOT use `null`, `-1`, an empty string or another in-band value to signal an error, because the caller cannot tell "none" from "failed". Errors follow [error-handling](./error-handling.md).
- **CSTD-09** Floating-point types MUST NOT be used for money, and time zones or current time MUST NOT be read implicitly inside business logic (take a clock or a date as input), because rounding errors and untestable time-dependent code are correctness defects.

**SHOULD**

- A function SHOULD do one thing at one level of abstraction. A function that needs comments to separate its phases SHOULD be split at those comments.
- A function SHOULD fit on one screen. Look again at about 40 lines; treat more than about 80 as needing a stated reason.
- A function SHOULD take at most three or four parameters. Beyond that, group related ones into a named object or type.
- Nesting SHOULD stay at three levels or fewer. Use guard clauses and early returns to handle the unusual cases first and keep the main path unindented.
- Variables SHOULD be immutable by default (`const`, `final`, `readonly`, `val`) and declared at first use, in the narrowest scope that works.
- Value-like data (money, addresses, DTOs, events, configuration) SHOULD be immutable; produce a changed copy instead of mutating.
- Functions that compute SHOULD be separate from functions that cause effects (database, network, clock), so the computing part is testable without doubles.
- Conditions SHOULD be positive and named when they have more than two terms: `const isEligibleForFreeShipping = …`.
- Files SHOULD hold one main concept. Look again at about 300 lines.
- Public functions and types SHOULD have explicit types in languages that support them. Avoid escape hatches (`any`, `dynamic`, `object`, unchecked casts) except at a validated boundary.
- Collections SHOULD be returned empty rather than null.

**SHOULD NOT**

- A function SHOULD NOT take a boolean parameter that switches it between two behaviours (`createOrder(cart, true)`). Write two functions or pass a named option.
- Code SHOULD NOT be clever where plain code works: nested ternaries, dense one-liners, operator tricks and metaprogramming cost every reader time.
- Code SHOULD NOT wrap a standard library or framework call in a function that adds nothing but a new name.
- A function SHOULD NOT return different types depending on its input.
- Abbreviations SHOULD NOT be used unless they are universal in the domain (`id`, `url`, `sku`, `vat`).

**MAY**

- A long function MAY stay long when it is a flat sequence with no branching (a mapping, a table, a migration, a declarative configuration).
- Test code MAY repeat literals and setup where that makes each test readable on its own.

## 4. Responsibilities

| Decided by | What |
| --- | --- |
| Formatter (automatic, never argued about) | Indentation, line length, quotes, semicolons, brace style, trailing commas, import sorting |
| Linter and type checker (automatic) | Unused code, unsafe constructs, complexity thresholds the project has configured, banned APIs |
| This file | Function shape, parameters, nesting, absence, literals, immutability, dead code, comments |
| [naming-conventions](../02-code-organization/naming-conventions.md) | What things are called |
| Technology files | Language idioms that refine the above |
| Reviewer judgement | Whether the code is clear |

If the project has no formatter or linter configured, do not hand-format to a personal taste and do not add tooling as a side effect of an unrelated task. Follow the surrounding code and propose the tooling separately.

## 5. Implementation Guidelines

**Function shape.** Order a function as: guard clauses (reject bad input and unusual cases, return or throw early), the main path, the result. Keep the "happy path" at the lowest indentation.

**Parameters.** Required inputs first. Related values travel together (`Money`, not `amount` and `currency`). When adding a fifth parameter, introduce a parameter object; do not add an optional positional argument that callers must count commas to reach.

**Absence.** Decide per function: it returns a value always, or it may return none. `find…` may return none; `get…` throws when there is none. Do not accept null for a parameter that is required. Convert nulls from outside (database, API, user input) into explicit types at the boundary, so inner code is not full of null checks.

**Magic values.** A constant belongs next to the concept it describes (`MAX_ORDER_LINES` in the order module), not in a global `constants` file. Values that differ between environments are configuration (see [configuration-management](../11-devops-and-delivery/configuration-management.md)). `0`, `1`, `''` and the like in obvious uses (`i + 1`, `length === 0`) need no name.

**Immutability.** Default to immutable; make mutation visible. Entities change through named methods that protect invariants (`order.cancel()`), not through public setters. Local mutation inside a function, for example building an array in a loop, is fine.

**Comments.** Write a comment to say why: a business reason, a constraint, a workaround with a link, a warning about a non-obvious consequence. Do not write comments that restate the code, separate sections of a long function (split it), or record history (that is the commit log). Marker comments (`TODO`, `FIXME`) follow the format in [technical-debt](./technical-debt.md). Documentation comments on public APIs are covered in [documentation](./documentation.md).

**Duplication.** Two similar blocks are not yet a reason to abstract. See [dry-kiss-yagni](../00-foundation/dry-kiss-yagni.md) for when repetition should be removed.

**Scope of clean-up.** Apply these standards to the code you write and the lines you touch. Do not reformat or restyle untouched code in the same change; it hides the real diff. See [refactoring](./refactoring.md), REFAC-03.

## 6. Decision Criteria

```text
Should I split this function?
├─ Does it mix levels (HTTP parsing + pricing rules + SQL)?            → yes, split by level.
├─ Do I need a comment to label its sections?                          → yes, split at the labels.
├─ Can I give the extracted part a name that says more than its body?  → yes, extract.
├─ Would the pieces only be understood by reading all of them in order,
│  sharing many variables?                                             → no. Leave it flat.
└─ Is it long but a flat list (mapping, table, config)?                → no. Leave it.
```

```text
Should this literal get a name?
├─ Is its meaning obvious where it stands (index + 1, empty check)?    → no.
├─ Is it used in more than one place, or is it a business value
│  (tax rate, limit, status, timeout)?                                 → yes, name it next to its concept.
└─ Does it vary by environment or customer?                            → configuration, not a constant.
```

## 7. Recommended Examples

```ts
// Correct: guard clauses, named values, flat main path, explicit absence, no hidden mutation.
const FREE_SHIPPING_THRESHOLD = Money.of('50.00', 'EUR'); // decimal string, never a float (CSTD-09)
const STANDARD_SHIPPING_FEE = Money.of('4.90', 'EUR');

function calculateShippingFee(order: Order, customer: Customer): Money {
  if (order.lines.length === 0) {
    throw new DomainError('order.empty', 'Cannot price shipping for an empty order.');
  }
  if (order.containsOnlyDigitalProducts()) return Money.zero('EUR');
  if (customer.hasFreeShippingPlan) return Money.zero('EUR');

  const qualifiesByValue = order.subtotal.isGreaterThanOrEqual(FREE_SHIPPING_THRESHOLD);
  return qualifiesByValue ? Money.zero('EUR') : STANDARD_SHIPPING_FEE;
}
```

```ts
// Correct: parameter object instead of a long positional list and a boolean switch.
interface FindOrdersCriteria {
  customerId: CustomerId;
  status?: OrderStatus;
  placedAfter?: Date;
  includeCancelled: boolean;
}

function findOrders(criteria: FindOrdersCriteria, page: PageRequest): Promise<Page<OrderSummary>> { /* … */ }
```

```ts
// Correct: `find` may return nothing and says so; `get` never does.
interface OrderRepository {
  findById(id: OrderId): Promise<Order | null>;
}

async function getOrder(orders: OrderRepository, id: OrderId): Promise<Order> {
  const order = await orders.findById(id);
  if (!order) throw new NotFoundError('order.not_found', `Order ${id} does not exist.`);
  return order;
}
```

```ts
// Correct: computing kept apart from effects; time passed in (CSTD-09).
function isReturnWindowOpen(order: Order, now: Date): boolean {
  return order.deliveredAt !== null && daysBetween(order.deliveredAt, now) <= RETURN_WINDOW_DAYS;
}
```

## 8. Anti-Patterns

```ts
// Incorrect: deep nesting, magic values, boolean switch, hidden mutation, in-band error value.
function ship(order: any, flag: boolean, c: any) {
  if (order) {
    if (order.lines.length > 0) {
      if (order.status === 2) {
        if (!flag) {
          if (order.total < 50) {
            order.total = order.total + 4.9;          // mutates the argument; float money
          }
        }
        order.status = 3;
        return 1;
      } else {
        return -1;                                    // -1 means what?
      }
    }
  }
  return null;
}
```

It breaks CSTD-02, 03, 06, 08 and 09 at once. Compare with `calculateShippingFee` above: the reader must hold five conditions in their head to reach the one line that matters.

```ts
// Incorrect: dead code and blanket suppression (CSTD-05, CSTD-07).
/* eslint-disable */
// const oldTotal = calculateLegacyTotal(order);
function calculateLegacyTotal(order: Order) { /* no caller left */ }
```

```ts
// Incorrect: comments that restate the code; history in comments.
// increment retry count
retryCount++;
// 2025-03-02 John: changed from 3 to 5
const MAX_RETRIES = 5;
```

Say why it is 5 (`// Provider's rate limit window resets after 5 attempts`), or say nothing.

Other anti-patterns:

- **Wrapper for nothing.** `function getNow() { return new Date(); }` scattered about, or `StringUtils.isEmpty` that calls the standard check.
- **Flag arguments multiplying.** `send(invoice, true, false, true)`.
- **Mechanical splitting.** One-line private functions named `step1`, `doProcessInternal`, extracted only to satisfy a line count.
- **Global constants file.** Every literal in the system in one file, far from the code it explains.
- **Mixed styles in one file.** New code in a different naming or async style from its neighbours (CSTD-04).
- **Drive-by reformatting.** A two-line fix inside a 400-line whitespace diff.

## 9. Exceptions

- **Generated code** (clients from OpenAPI, ORM output, migrations produced by tools) is exempt; exclude it from linting and never edit it by hand.
- **Performance-critical sections** may use mutation, longer functions or less readable constructs when a measurement shows the need. Say so in a comment with the measurement. See [performance-principles](../10-performance-and-reliability/performance-principles.md).
- **Framework-required shapes** (a handler signature with many parameters, a mutable builder) follow the framework.
- **Legacy files** with a different consistent style keep that style for small changes (CSTD-04). Converting them is a separate refactoring change.
- **Thresholds.** A project may set its own numbers for function length, parameters and nesting in its linter configuration; the configured values replace the approximate ones here.

When deviating from a MUST, name the rule ID and the reason in the change description, and record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] Formatter, linter and type checker ran and report nothing new.
- [ ] No commented-out code, unused imports, variables, parameters or functions remain in the diff.
- [ ] No new file-wide or project-wide suppression; each line-level suppression has a reason.
- [ ] Every new literal with business meaning has a name; nothing environment-specific is hard-coded.
- [ ] Functions that may return nothing declare it, and each new call site handles it.
- [ ] No new function mutates its arguments or global state without saying so in its name.
- [ ] New functions: one job, at most about four parameters, at most three levels of nesting, no boolean behaviour switch; any that exceed this have a reason.
- [ ] Money is not floating point; business logic takes time as an input.
- [ ] New comments explain why; none restate the code or record history.
- [ ] The new code matches the conventions of the file around it, and untouched code was not restyled.
