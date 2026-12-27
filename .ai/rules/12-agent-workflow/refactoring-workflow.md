# Refactoring Workflow

> Scope: the steps an agent takes when changing the structure of code without changing its behaviour. The rules the steps carry out (tests first, behaviour fixed, separate commits, agreed scope) and when a refactoring is worth it are in refactoring.
> Rule ID prefix: `RFWF`
> Related: [refactoring](../07-quality-and-maintainability/refactoring.md), [implementation-workflow](./implementation-workflow.md), [completion-checklist](./completion-checklist.md), [architectural-decision-workflow](./architectural-decision-workflow.md), [technical-debt](../07-quality-and-maintainability/technical-debt.md), [testing-strategy](../09-testing/testing-strategy.md), [deployment](../11-devops-and-delivery/deployment.md)

## At a glance

- **RFWF-04** State the goal and boundary (what is restructured, why, what is not touched) before starting, and stop when the goal is reached.
- **Default:** Green baseline, then a loop: one small step, run the checks, commit. On red, undo the step and take a smaller one. The rules are REFAC-01 to REFAC-09 in refactoring.

## 1. Purpose

Refactoring changes how code is organised while what it does stays exactly the same. This file is the step list that keeps that promise: a safety net first, small steps, proof after each. Read [refactoring](../07-quality-and-maintainability/refactoring.md) with it: that file holds the rules and decides which code deserves refactoring, and toward what shape.

## 2. Core Principles

- **Always green.** Each step is small enough that a failure points at one change, and the code works between every step, so the work can stop anywhere.
- **A refactoring needs a reason and an end.** "Make it nicer" has no finish line. "Extract the tax calculation so the new VAT rule has one place to go" does.
- **Unrequested refactoring is a proposal, not an action.** The owner of the code decides whether structure work is worth doing now.

## 3. Mandatory Rules

The rules for a refactoring are owned by [refactoring](../07-quality-and-maintainability/refactoring.md), REFAC-01 to REFAC-09. The one below is about running it.

**MUST**

- **RFWF-04** The agent MUST state the goal and the boundary of the refactoring before starting (what will be restructured, to what end, and what will not be touched), and stop when the goal is reached, because refactoring without a boundary spreads through the codebase.

**SHOULD**

- Each step SHOULD be committable on its own, with a message that names the refactoring ("Extract TaxCalculator from InvoiceService").
- Moves and renames SHOULD be separate steps from content changes, so the diff shows a move as a move.
- A large refactoring SHOULD be planned in stages that each leave the system releasable.
- The result SHOULD be simpler by a measure you can name: fewer branches, one place for a rule instead of three, a shorter dependency list.

**MAY**

- While implementing a task, the agent MAY make a tiny refactoring inside the function it is already changing (a rename, an extracted variable) when that makes the task's change clearer, as a separate commit or clearly separated in the summary (the exception to WFLOW-07).

## 4. Responsibilities

| This file | Elsewhere |
| --- | --- |
| The safe sequence of steps | Why, when and toward what to refactor; code smells → [refactoring](../07-quality-and-maintainability/refactoring.md) |
| Running the checks that prove behaviour is unchanged | Recording debt that is not fixed now → [technical-debt](../07-quality-and-maintainability/technical-debt.md) |
| Scope and stopping | Choosing a target structure → [architectural-decisions](../01-architecture/architectural-decisions.md) |
| Staging large refactorings | Contract and schema changes → [deployment](../11-devops-and-delivery/deployment.md) |

## 5. Implementation Guidelines

Run the Before phase of [implementation-workflow](./implementation-workflow.md), then:

**Step 1. Write down the goal and boundary.**

```text
Goal:     move tax calculation out of InvoiceService into its own class, so the
          reduced-rate rule (next task) has one place to live.
In scope: invoices/application/invoice-service.ts, new invoices/domain/tax-calculator.ts.
Out:      OrderService's own tax code (same smell; report it), public API, schema.
Done when: InvoiceService delegates all tax arithmetic; tests unchanged and green.
```

**Step 2. Establish the safety net.** Run the covering tests and report any that already fail (REFAC-01). Check they really cover the code: does breaking the code on purpose make a test fail? If not, write characterisation tests (REFAC-01):

1. Call the code with representative and edge inputs.
2. Assert on what it actually returns today, even where that looks wrong (note the oddity for the report).
3. Cover each branch you are about to move.

Commit the tests before touching the code.

**Step 3. Take one small step.** Examples of one step: rename a symbol; extract a function; move a function to another file; inline a needless wrapper; replace a conditional with a lookup; introduce a parameter. Not one step: "restructure the module".

**Step 4. Run the tests, type checker and linter (REFAC-02).** Green: commit, go to step 3. Red: undo the step (do not debug forward), take a smaller one.

```bash
# The loop, with the project's own commands
npm test -- invoices && git commit -am "Extract calculateLineTax from InvoiceService.buildInvoice"
```

**Step 5. Stop at the goal.** When the "done when" line is true, stop. Note further opportunities in the summary.

**Step 6. Verify and hand over.** Run [completion-checklist](./completion-checklist.md) with the full suite. The summary states: the goal; the steps taken; that test expectations are unchanged (or exactly which mechanical test edits were made); any behaviour oddities and bugs found and left as they were; follow-up opportunities.

**Large refactorings** (bringing a module or project up to the standard, changing a data-access approach, splitting a module):

1. Produce a gap list: what differs from the target, where, with risk and effort for each.
2. Order the stages by risk, lowest first, each one independently releasable and reversible.
3. Get the plan approved before changing code. Target-structure choices go through [architectural-decision-workflow](./architectural-decision-workflow.md) and usually need an ADR.
4. Prefer running old and new side by side and moving callers over gradually (a facade in front of the old code, new implementation behind it, switch one caller at a time, delete the old code last) to a single large switch.
5. Re-check the plan after each stage; stop when the remaining stages no longer pay for themselves.

## 6. Decision Criteria

```text
Was the refactoring requested, or is it required to do the current task well?
├─ no  → do not do it. Report it. Stop. (REFAC-04)
└─ yes → Do tests cover the code well enough to notice a behaviour change?
         ├─ no  → write characterisation tests first.
         │        Cannot be tested at all without restructuring? → make the
         │        smallest, most mechanical changes needed to get it under test
         │        (extract, inject a dependency), with extra care, then continue.
         └─ yes → Is it more than about a day of work, or does it cross module
                  boundaries or touch public contracts?
                  ├─ yes → staged plan, approval first.
                  └─ no  → goal and boundary, then the small-step loop.

Mid-refactoring: is the code now simpler by the measure named in the goal?
├─ yes → stop.
└─ no, and it is getting more complex → revert to the last good commit and
         reconsider the approach.
```

## 7. Recommended Examples

A refactoring as a series of green steps:

```text
0. Baseline: invoice tests 42/42 green. Mutating the tax rate makes 6 fail → covered.
1. Extract function calculateLineTax(line, rate) inside InvoiceService.      42/42 ok, commit
2. Extract function calculateInvoiceTax(lines, rate) using it.               42/42 ok, commit
3. Move both to new class TaxCalculator in invoices/domain/; InvoiceService
   creates and calls it.                                                      42/42 ok, commit
4. Inject TaxCalculator through InvoiceService's constructor; update the
   composition root and the test set-up (constructor argument only).          42/42 ok, commit
5. Move the six tax-specific tests to tax-calculator.test.ts, assertions
   unchanged.                                                                 42/42 ok, commit
Full suite 318/318. Lint and type check clean.
```

```ts
// Correct: a characterisation test that pins current behaviour before restructuring.
describe('InvoiceService.buildInvoice (characterisation)', () => {
  it('charges tax on shipping for domestic orders', () => {
    const invoice = invoiceService.buildInvoice(domesticOrderWithShipping);
    expect(invoice.taxAmount.toString()).toBe('12.60');
  });

  it('applies zero tax when the customer has no country set', () => {
    // Looks like a bug (should it reject?). Pinned as-is; reported in the summary.
    const invoice = invoiceService.buildInvoice(orderForCustomerWithoutCountry);
    expect(invoice.taxAmount.toString()).toBe('0.00');
  });
});
```

## 8. Anti-Patterns

```ts
// Incorrect: a "refactoring" that changes behaviour.
// Before
function calculateShippingCost(order: Order): Money {
  if (order.total().isGreaterThan(Money.of('50.00'))) return Money.zero();
  return Money.of('4.90');
}

// After "cleaning up"
function calculateShippingCost(order: Order): Money {
  return order.total().isGreaterThanOrEqual(FREE_SHIPPING_THRESHOLD) ? Money.zero() : STANDARD_SHIPPING;
}
```

`>` became `>=`. An order of exactly 50.00 now ships free. Violates REFAC-06; with a boundary test at 50.00 the step would have gone red.

```ts
// Incorrect: changing the expectation to get back to green.
- expect(invoice.taxAmount.toString()).toBe('12.60');
+ expect(invoice.taxAmount.toString()).toBe('12.59'); // new calculator rounds differently
```

Violates REFAC-07. The test did its job; the refactoring changed behaviour.

Other anti-patterns:

- **The big bang.** Two days of restructuring with no test run, then forty failures with no idea which change caused which (REFAC-02).
- **Refactoring in a feature commit.** A 900-line diff where 30 lines are the feature (REFAC-03).
- **The uninvited clean-up.** Asked to fix a label, the agent reorganises the folder (REFAC-04).
- **Fixing a bug on the way.** "While extracting this I corrected the null case" (REFAC-05).
- **Renaming a JSON field or a column** as part of tidying (REFAC-06).
- **Refactoring toward a pattern for its own sake**: three classes and an interface where one function was (see [refactoring](../07-quality-and-maintainability/refactoring.md)).
- **No end.** Each improvement reveals another, and the change never becomes reviewable (RFWF-04).

## 9. Exceptions

- Pure renames and moves done by an automated tool in a statically typed codebase are verified by the compiler; running the type check plus the covering tests once at the end is enough.
- Code that is being deleted needs no characterisation tests; verify nothing references it (search, type check, full suite).
- When behaviour that is clearly unintended blocks the refactoring (the pinned oddity makes the new structure impossible), stop and ask; the answer is usually "fix it first as a bug, then refactor".
- Generated code and vendored code are not refactored; change the generator or the upstream.

## 10. Verification Checklist

- [ ] The goal and boundary were stated before starting, and the work stopped at the goal.
- [ ] Covering tests were green before the first change; missing coverage was added first, as its own step.
- [ ] Tests were run after each step.
- [ ] No assertion or expected value was changed; mechanical test edits are listed.
- [ ] The diff contains no feature, bug fix, upgrade or unrelated formatting.
- [ ] No public contract (API, event, schema, payload, exported interface) changed without agreement.
- [ ] Bugs and oddities found were preserved and reported.
- [ ] The full suite, lint and type check pass at the end.
- [ ] The result is simpler by the measure named in the goal.
- [ ] Further opportunities are listed, not done.
