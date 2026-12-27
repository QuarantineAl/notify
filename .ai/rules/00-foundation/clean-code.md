# Clean Code

> Scope: what readable code means at the level of functions, expressions, comments and local structure, in any language; naming rules are in naming-conventions.md, formatting and linting in coding-standards.md, file layout in file-organization.md.
> Rule ID prefix: `CLEAN`
> Related: [engineering-principles](./engineering-principles.md), [complexity-management](./complexity-management.md), [naming-conventions](../02-code-organization/naming-conventions.md), [coding-standards](../07-quality-and-maintainability/coding-standards.md), [documentation](../07-quality-and-maintainability/documentation.md)

## At a glance

- **CLEAN-01, CLEAN-07** Same as NAME-03 for CLEAN-01: a function's name says everything a caller cares about, side effects included. Never modify an argument unless that is the function's stated purpose and its name says so.
- **CLEAN-02** A comment on a non-obvious decision (workaround, business rule origin, rejected obvious approach) states the reason, not what the code does.
- **CLEAN-03, CLEAN-04** Delete code your change makes unreachable or unused in the same change. Never leave commented-out code.
- **CLEAN-05** No boolean "mode" parameter that selects between two operations when callers pass a literal (`saveOrder(order, true)`). Write two functions.
- **CLEAN-06** No inline business numbers or strings (`order.total > 500`, `status === 3`): name them as a constant, enum or config value. Plain values like `0`, `1` or an index are exempt.

## 1. Purpose

"Write clean code" is not an instruction. This file turns it into checks you can apply to a function you just wrote: how much it does, how it reads, what its comments say, how it handles its inputs. It applies to all code in every project, including tests and scripts. It prevents code that works today but that the next reader must run in their head to understand.

## 2. Core Principles

- **The reader is someone with no context.** They did not see the ticket, the conversation or the failed first attempt. The code and its names are all they get.
- **Readability beats cleverness.** A clever line saves the writer ten seconds once and costs each reader a minute forever. Prefer the form a tired colleague would read correctly.
- **A function tells one story at one level.** Mixing "charge the customer" with byte-level string slicing forces the reader to switch altitude mid-sentence.
- **Code says what and how; comments say why.** A comment that repeats the code goes stale. A comment that records a reason the code cannot express is worth keeping.
- **Small is not the goal; obvious is.** A 40-line function that reads top to bottom is cleaner than eight 5-line functions the reader must jump between. Depth of nesting and number of things to hold in mind matter more than line count.

## 3. Mandatory Rules

**MUST**

- **CLEAN-01** Same rule as NAME-03 in [naming-conventions](../02-code-organization/naming-conventions.md): a function's name MUST say everything it does that a caller would care about, including side effects.
- **CLEAN-02** A comment that explains a non-obvious decision (a workaround, a business rule's origin, why the obvious approach was not taken) MUST state the reason, not restate the code, because the reason is the only part a reader cannot recover from the code.
- **CLEAN-03** Code you make unreachable or unused by your change MUST be deleted in the same change, because version control keeps history and dead code misleads every later search and refactor.

**MUST NOT**

- **CLEAN-04** You MUST NOT leave commented-out code in a change, because nobody later knows whether it is safe to delete, so it stays forever.
- **CLEAN-05** A function MUST NOT change behaviour based on a boolean "mode" parameter that selects between two different operations (`saveOrder(order, true /* alsoSendEmail */)`), when the callers always pass a literal. Write two functions, because the call site is unreadable and each path drags the other's dependencies along.
- **CLEAN-06** You MUST NOT use a bare number or string with business meaning inline (`if (order.total > 500)`, `status === 3`). Name it as a constant, enum or configuration value, because the meaning and the other places that share it are otherwise invisible. Values whose meaning is plain in context (`0`, `1`, `100` in a percentage, an index) are exempt.
- **CLEAN-07** A function MUST NOT modify its arguments unless that is its stated purpose and its name says so, because callers do not expect their data to change under them. This is a correctness rule.

**SHOULD**

- A function SHOULD do one thing at one level of abstraction. If you need a comment to separate its phases, split it at those comments.
- A function SHOULD have at most three or four parameters. Beyond that, group the ones that belong together into an object with a name.
- Conditions SHOULD be guard clauses that exit early, leaving the main path unindented. Nesting deeper than three levels SHOULD be flattened or extracted.
- A complex boolean expression SHOULD be given a name (`const isEligibleForFreeShipping = …`).
- Related lines SHOULD be next to each other; a variable SHOULD be declared close to its first use.
- Functions SHOULD either return a value or cause an effect, not both, where the language and API make that natural.

**SHOULD NOT**

- You SHOULD NOT write nested ternaries, chained one-liners with side effects, or bit tricks where a plain statement works.
- You SHOULD NOT abbreviate names beyond what the domain itself abbreviates (`qty` on an invoice is fine if the business says it; `ordMgrSvc` is not).
- You SHOULD NOT extract a function that is called once and whose name says no more than its one-line body.
- You SHOULD NOT add comments that restate the code, section banners, or change-log comments (`// added by … on …`).

**MAY**

- A function MAY be long when it is a flat sequence of similar steps (a mapping, a table of routes, a migration) with no branching.
- You MAY use a terse idiom that is standard in the language (a list comprehension, optional chaining, destructuring) even if a newcomer to the language must look it up.

## 4. Responsibilities

| Belongs to clean code (this file) | Belongs elsewhere |
| --- | --- |
| How a function is shaped, sized and named for what it does | What a class or layer is responsible for: [separation-of-concerns](./separation-of-concerns.md), [solid-principles](./solid-principles.md) |
| Comments inside code | API docs, READMEs, ADRs: [documentation](../07-quality-and-maintainability/documentation.md) |
| Local readability: nesting, conditions, magic values | Formatting, linters, style tooling: [coding-standards](../07-quality-and-maintainability/coding-standards.md) |
| Dead and commented-out code | Naming patterns for classes, files, tables, endpoints: [naming-conventions](../02-code-organization/naming-conventions.md) |
| Not swallowing meaning in clever code | Error propagation and translation: [error-handling](../07-quality-and-maintainability/error-handling.md) |

## 5. Implementation Guidelines

**Shape a function in this order.** Guard clauses for invalid input and edge cases first. Then the main path, top to bottom, in the order things happen. Then the return. A reader who stops after the guards already knows what the function refuses.

**Decide when to extract.** Extract a block into its own function when one of these is true:

- It is used in two or more places and represents the same idea in each ([dry-kiss-yagni](./dry-kiss-yagni.md)).
- It operates at a lower level than the code around it (parsing inside orchestration).
- Giving it a name removes the need for a comment.
- It can be tested on its own and is worth testing on its own.

Do not extract when the block reads fine in place, shares many local variables with its surroundings (the extracted function would take six parameters), or would get a name like `processData` or `handleStep2`.

**Write comments for these cases only.** A business rule whose origin is outside the code ("VAT is not charged on B2B orders within the EU with a valid VAT ID"). A workaround with a link to the issue. A warning about a non-obvious consequence ("order matters: the payment must be captured before stock is released"). A public API's contract where the type signature does not say enough. Everything else should be made clear by renaming or restructuring.

**Keep one level of abstraction.** Read the function aloud. If one sentence says "reserve the stock" and the next says "split the SKU on the hyphen and parse the second part as base 36", the second belongs in a function named for what it achieves.

**Prefer explicit data to positional or implicit data.** Named-field objects over long positional parameter lists; a returned object with named fields over a tuple of three numbers; an enum over a string compared in five places.

**Tests are code.** The same rules hold, with one difference: tests may repeat setup so each test can be read alone ([unit-testing](../09-testing/unit-testing.md)).

## 6. Decision Criteria

```text
Is this function hard to follow?
├─ Because it is deeply nested?
│  └─ invert conditions into guard clauses; extract the innermost block if still deep.
├─ Because it mixes levels (business steps and low-level detail)?
│  └─ extract the low-level detail under a name that says what it achieves.
├─ Because a condition is long?
│  └─ assign it to a well-named constant or predicate function.
├─ Because it is long but flat and uniform?
│  └─ leave it. Length alone is not a defect.
└─ Because the names are vague?
   └─ rename. Do not add a comment to explain a bad name.

Should I add a comment here?
├─ Could a better name or a small extraction say the same thing? → do that instead.
├─ Does it record WHY (rule origin, workaround, constraint)? → write it.
└─ Does it restate WHAT the next line does? → do not write it.
```

## 7. Recommended Examples

Guard clauses, one level of abstraction, named values:

```ts
// Correct
const FREE_SHIPPING_THRESHOLD = Money.of(50, 'EUR');

function shippingCostFor(order: Order, customer: Customer): Money {
  if (order.isDigitalOnly()) return Money.zero('EUR');
  if (customer.hasActiveMembership()) return Money.zero('EUR');
  if (order.total.isAtLeast(FREE_SHIPPING_THRESHOLD)) return Money.zero('EUR');

  return standardRateFor(order.shippingAddress.country, order.totalWeight());
}
```

Each line is one business statement. The exceptions come first, the normal case last, and the threshold has a name.

A comment that earns its place:

```ts
// Correct
// The payment provider rejects captures more than 7 days after authorisation,
// so orders that waited longer for stock must be re-authorised first. See ADR 0012.
if (order.authorisedAt.isBefore(sevenDaysAgo)) {
  await this.payments.reauthorise(order.paymentId);
}
```

Two functions in place of a flag:

```ts
// Correct
async function saveOrder(order: Order): Promise<void> { /* … */ }
async function saveOrderAndNotifyCustomer(order: Order): Promise<void> {
  await saveOrder(order);
  await notifier.orderConfirmed(order);
}
```

## 8. Anti-Patterns

```ts
// Incorrect: nesting, magic values, mixed levels, hidden side effect
async function getShipping(o: any, c: any, flag: boolean) {
  let r = 0;
  if (o) {
    if (o.items.filter((i: any) => i.type !== 2).length > 0) {
      if (!(c.m && c.mExp > Date.now())) {
        if (o.total < 50) {
          const z = o.addr.zip.substring(0, 2);
          r = z === '10' || z === '11' ? 4.9 : 7.9;
          if (flag) { o.shippingCost = r; await db.save(o); }
        }
      }
    }
  }
  return r;
}
```

What is wrong: four levels of nesting hide three simple rules; `2`, `50`, `'10'`, `4.9` have no names; `getShipping` saves the order when `flag` is true (CLEAN-01, CLEAN-05, CLEAN-07); single-letter names and `any` remove all meaning. The correct example above is the same logic.

```ts
// Incorrect: clever
const total = lines.reduce((a, { q, p, d = 0 }) => a + q * p * (1 - d) | 0, 0);
```

The bitwise `| 0` truncates to an integer as a trick, and binds differently from how most readers expect. Write the loop or a named `subtotal(line)` and round explicitly with the money type.

```ts
// Incorrect: comments that restate, and commented-out code (CLEAN-04)
// increment retry count
retryCount++;
// await this.mailer.send(order.customerEmail, template);
```

```ts
// Incorrect: extraction that hides more than it reveals
function placeOrder(command: PlaceOrderCommand) {
  const order = step1(command);
  const checked = step2(order);
  return step3(checked);
}
```

The reader learns nothing from the names and must open three functions. Either name them for what they do (`buildOrder`, `reserveStock`, `capturePayment`) or inline them.

Also wrong: a 300-line function with phases marked by banner comments; a `utils.ts` of unrelated one-liners each used once; `data`, `info`, `manager`, `helper`, `temp` as names; a function returning `null`, `false` or `-1` to mean three different failures.

## 9. Exceptions

- **Generated code** (ORM clients, API clients, migrations produced by a tool) is not edited to meet these rules. Keep it in its own folder and exclude it from linting.
- **Performance-critical sections** may use a less readable form when a measurement shows the need ([performance-principles](../10-performance-and-reliability/performance-principles.md)). Add a comment saying what was measured and keep the readable version's intent in the function name.
- **Framework-required signatures** (a middleware with four positional parameters, a lifecycle method with a fixed name) are followed as the framework defines them.
- **Existing code**: do not reformat or rename across a file you are making an unrelated change in. Clean what you touch; a wider clean-up is a separate change ([refactoring-workflow](../12-agent-workflow/refactoring-workflow.md)).
- **Temporarily disabled code** behind a feature flag is not commented-out code; it follows [configuration-management](../11-devops-and-delivery/configuration-management.md).

## 10. Verification Checklist

- [ ] Every new or changed function name describes all its caller-visible effects (CLEAN-01).
- [ ] No commented-out code and no code made unreachable by this change remains (CLEAN-03, CLEAN-04).
- [ ] No boolean parameter selects between two different operations (CLEAN-05).
- [ ] No unexplained business number or string literal in conditions or calculations (CLEAN-06).
- [ ] No function mutates an argument without its name saying so (CLEAN-07).
- [ ] No block is nested more than three levels deep without a reason.
- [ ] Every comment added explains why, and none restates the code (CLEAN-02).
- [ ] No one-line wrapper function was added that has a single caller and a name no clearer than its body.
- [ ] Reading each changed function top to bottom, every line is at the same level of detail.
