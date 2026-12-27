# Bug Fixing

> Scope: the steps an agent takes to fix a defect: reproduce, write a failing test, find the root cause, make the smallest fix, keep a regression test; error-handling design and test technique are owned by their own files.
> Rule ID prefix: `BUGFIX`
> Related: [implementation-workflow](./implementation-workflow.md), [completion-checklist](./completion-checklist.md), [refactoring-workflow](./refactoring-workflow.md), [error-handling](../07-quality-and-maintainability/error-handling.md), [logging](../07-quality-and-maintainability/logging.md), [testing-strategy](../09-testing/testing-strategy.md), [unit-testing](../09-testing/unit-testing.md)

## At a glance

- **BUGFIX-01** Reproduce the bug, or establish from evidence the exact input and state that trigger it, before changing code.
- **BUGFIX-02, BUGFIX-05** Write an automated test that fails before the fix for the reported reason. Keep it as a regression test; it and the full suite pass after the fix.
- **BUGFIX-03, BUGFIX-04** State the root cause in one or two sentences, and fix it at that cause with the smallest change that corrects it.
- **BUGFIX-06** When the bug may have written wrong data, say so in the summary and describe the affected records. Never modify production data on your own initiative.
- **BUGFIX-07** Never suppress the symptom: no ignoring catch, skipping null check, retry, wider timeout, special case for the reported ID, or loosened or deleted test.
- **BUGFIX-08** Never combine a bug fix with refactoring, reformatting, dependency upgrades or new behaviour. Needed refactoring goes in a separate preceding change.
- **BUGFIX-09** Never report a bug as fixed when you could not reproduce it or verify the fix. Say what changed, why it should help, and what is unverified.

## 1. Purpose

A bug is behaviour that differs from what was intended. This file is the step list for fixing one so that it stays fixed. It prevents the usual bad fixes: a change that hides the symptom while the cause remains, a fix for a bug that was never actually reproduced, and a "fix" bundled with a rewrite. It applies to every defect, from a typo in a calculation to a production incident.

## 2. Core Principles

- **You cannot fix what you cannot see fail.** Without a reproduction, there is no way to know the change fixed anything.
- **The symptom is where the bug shows; the cause is where it is.** An error in the invoice PDF may come from a rounding mistake in order totals. Fixing the PDF leaves every other reader of the total wrong.
- **A failing test is the reproduction made permanent.** It proves the bug exists, proves the fix works, and stops the bug from coming back.
- **The smallest fix is the safest.** Every extra line changed in a bug fix is a line that can introduce the next bug.
- **Do not guess.** A change made on a hunch that happens to make the symptom go away has taught you nothing about why.

## 3. Mandatory Rules

**MUST**

- **BUGFIX-01** Before changing code, the agent MUST reproduce the bug, or establish from evidence (logs, a stack trace, data) exactly which input and state trigger it, because a fix for an unreproduced bug is a guess that cannot be verified.
- **BUGFIX-02** The agent MUST capture the bug in an automated test that fails before the fix and fails for the reason the bug describes, because a test that passes before the fix, or fails for another reason, proves nothing. Run it and see it fail.
- **BUGFIX-03** The agent MUST identify the root cause and be able to state it in one or two sentences ("the order total rounds each line before summing, so totals are off by a cent when a discount gives fractional cents"), because without that statement there is no way to tell a fix from a mask.
- **BUGFIX-04** The fix MUST be made at the root cause and MUST be the smallest change that corrects it, because larger changes add risk and make the fix hard to review and to back-port.
- **BUGFIX-05** The failing test MUST stay in the suite as a regression test, passing after the fix, and the rest of the suite MUST still pass, because the fix must not trade one bug for another.
- **BUGFIX-06** When the bug may have written wrong data (wrong totals stored, duplicate records, missing rows), the agent MUST say so in the summary and describe which records could be affected, because fixing the code does not repair the data. The agent does not modify production data on its own initiative.

**MUST NOT**

- **BUGFIX-07** The agent MUST NOT "fix" a bug by suppressing its symptom: wrapping the failure in a catch that ignores it, adding a null check that skips the broken path, retrying until it passes, widening a timeout, special-casing the reported ID, or loosening or deleting the test that fails. The cause stays, and now nothing reports it. See [error-handling](../07-quality-and-maintainability/error-handling.md).
- **BUGFIX-08** A bug fix MUST NOT be combined with refactoring, reformatting, dependency upgrades or new behaviour in the same change, because the reviewer cannot see which lines fix the bug and a revert removes everything. If the fix needs a refactoring first, do it as a separate preceding change ([refactoring-workflow](./refactoring-workflow.md)).
- **BUGFIX-09** The agent MUST NOT report a bug as fixed when it could not reproduce it or could not verify the fix, because the ticket is then closed on a guess and the bug returns with its history lost. Say what was changed, why it is believed to help, and what remains unverified.

**SHOULD**

- After finding the cause, the agent SHOULD search for the same mistake elsewhere (same helper, copied code, sibling implementations) and report or fix those occurrences.
- The regression test SHOULD sit at the lowest level that reproduces the cause (a unit test on the calculation, not an end-to-end test through the browser).
- The agent SHOULD ask "why did the existing tests not catch this?" and close that gap if it is small.
- While diagnosing, the agent SHOULD change one thing at a time and SHOULD remove all temporary logging and debug code before finishing.
- For a regression (it used to work), the agent SHOULD find the change that introduced it (`git log`, `git bisect`) before theorising.

**SHOULD NOT**

- The agent SHOULD NOT start by reading large amounts of code hoping to spot the bug when a reproduction and a stack trace would point to it directly.
- The agent SHOULD NOT add defensive checks at every layer "to be safe" once the cause is fixed in one place.

**MAY**

- For an urgent production incident, a mitigation (rollback, feature flag off, kill switch) MAY come first, with the root-cause fix following through this workflow.

## 4. Responsibilities

| This file | Elsewhere |
| --- | --- |
| The order of work for a defect | The general three phases → [implementation-workflow](./implementation-workflow.md) |
| Proving the bug and the fix | How to write the test → section [09-testing](../09-testing/testing-strategy.md) |
| Keeping the fix minimal and separate | How errors should be handled → [error-handling](../07-quality-and-maintainability/error-handling.md) |
| Reporting data impact | Preparatory restructuring → [refactoring-workflow](./refactoring-workflow.md) |

## 5. Implementation Guidelines

Run the Before phase of [implementation-workflow](./implementation-workflow.md) (a short version is usually enough), then:

**Step 1. Understand the report.** What was expected, what happened, for which input, in which environment and version, since when. If the report lacks something you cannot get from logs or the repository, ask for it.

**Step 2. Reproduce.** In order of preference: an automated test; a script or request against a local instance; a manual sequence. Use the exact data from the report where possible. Confirm you see the same symptom, not merely *a* failure.

```bash
# Examples of getting to a reproduction quickly
git log --oneline -20 -- src/orders/                   # what changed recently here?
npm test -- order-total                                # do existing tests already fail?
git bisect start && git bisect bad && git bisect good v2026.11.2   # regression: find the commit
```

**Step 3. Locate the cause.** Work backward from the symptom. Read the stack trace bottom to top. At each step ask "is this value already wrong here?" until you find the first place where correct input produces wrong output. That place is the cause. Form one hypothesis at a time and test it; do not change code to "see if it helps".

**Step 4. Write the failing test.** At the level of the cause. Name it after the behaviour, not the ticket: `sums line amounts before rounding`, not `fixes bug 4812`. Run it. Confirm it fails with the wrong value you saw in step 2.

**Step 5. State the root cause.** One or two sentences, including why it happens and under which conditions. If you cannot write this, return to step 3.

**Step 6. Fix at the cause.** Change the least code that makes the cause go away. Check: does this fix the whole class of input, or only the reported example?

**Step 7. Verify.** The new test passes. The full suite passes. Run the original reproduction from step 2 again and see the correct behaviour.

**Step 8. Look sideways.** Search for the same pattern elsewhere. Consider data already written wrongly (BUGFIX-06).

**Step 9. Hand over.** Run [completion-checklist](./completion-checklist.md). The summary for a bug fix states: the symptom; the root cause; the fix; the regression test; other occurrences found; data possibly affected; anything not verified.

**When you cannot reproduce it.** Do not ship a speculative fix as a fix. Gather more evidence: compare environment, configuration, data and timing with the report; consider concurrency ([concurrency-and-parallelism](../10-performance-and-reliability/concurrency-and-parallelism.md)) and time zones; add targeted logging around the suspected path ([logging](../07-quality-and-maintainability/logging.md)) and say it was added for diagnosis. Report what was ruled out.

## 6. Decision Criteria

```text
Is it a bug?
├─ The code does what it was designed to do, and someone wants different behaviour
│   → that is a feature or a requirement change: feature-development.md.
└─ The code does not do what was intended → continue.

Where does the fix go?
├─ Can I name the first place where correct input gives wrong output?
│   ├─ no  → keep diagnosing. Do not change code yet.
│   └─ yes → fix there.
├─ Is the cause in a dependency or framework?
│   → check for a fixed version; otherwise a narrow, commented workaround at the
│     call site with a link to the upstream issue.
├─ Does a correct fix need the code restructured first?
│   → separate refactoring change first, then the fix. If large, ask.
└─ Does the correct fix change a public contract or stored data format?
    → stop and ask (WFLOW-05).

Is a defensive check a legitimate fix?
├─ The value can validly be absent and the code forgot that case → yes, handle it
│   explicitly (that is the cause).
└─ The value should never be absent and something upstream lost it → no. Find
    what lost it.
```

## 7. Recommended Examples

Report: "Invoice total for order 1042 is 59.98 but the order page shows 59.97."

```ts
// Step 4. The failing test, at the level of the cause.
it('sums line amounts before rounding, so fractional cents are not lost per line', () => {
  const order = Order.withLines([
    { unitPrice: Money.of('19.994'), quantity: 1 },   // discounted prices with fractional cents
    { unitPrice: Money.of('19.994'), quantity: 1 },
    { unitPrice: Money.of('19.994'), quantity: 1 },
  ]);

  expect(order.total().toString()).toBe('59.98');   // exact sum 59.982; fails before the fix: received '59.97'
});
```

```ts
// Before: each line is rounded, then summed.
total(): Money {
  return this.lines
    .map((line) => line.unitPrice.times(line.quantity).roundToCents())
    .reduce((sum, amount) => sum.plus(amount), Money.zero());
}

// Correct: the fix at the cause. Sum exact amounts, round once.
total(): Money {
  return this.lines
    .map((line) => line.unitPrice.times(line.quantity))
    .reduce((sum, amount) => sum.plus(amount), Money.zero())
    .roundToCents();
}
```

```text
Summary
Symptom:   order page and invoice showed totals one cent apart for some discounted orders.
Cause:     Order.total() rounded each line to cents before summing; the invoice sums first.
           Differences appear when discounts produce fractional cents on two or more lines.
Fix:       Order.total() now sums exact line amounts and rounds once (orders/domain/order.ts, 4 lines).
Test:      "sums line amounts before rounding…" failed before (received 59.97), passes now.
           Full suite: 318 passed.
Also:      CartSummary.total() had the same per-line rounding; fixed the same way with its own test.
Data:      orders.total is stored at placement. Orders placed with fractional-cent discounts may
           hold a total one cent off. Not changed. A query to find them is in the change description.
Not verified: the PDF rendering itself (no PDF test exists); the invoice calculation was not changed.
```

## 8. Anti-Patterns

```ts
// Incorrect: masking the symptom where it shows.
function renderInvoiceTotal(invoice: Invoice, order: Order): string {
  // totals sometimes differ by a cent; use the order's so they match
  return order.total().toString();
}
```

Violates BUGFIX-04 and BUGFIX-07. The invoice now shows the wrong number too, and every other reader of `Order.total()` is still wrong.

```ts
// Incorrect: swallowing the failure.
try {
  await shipmentService.createLabel(order);
} catch {
  // label creation fails for some orders, ignore so checkout completes
}
```

Violates BUGFIX-07. Orders now complete with no shipping label and no error anywhere.

```ts
// Incorrect: special-casing the reported example.
if (order.id === '1042') {
  return Money.of('59.98');
}
```

Other anti-patterns:

- **Fixing without reproducing**: "this line looks suspicious, changed it, should be fine" (BUGFIX-01, BUGFIX-09).
- **A test written after the fix that never failed**: it may not test the bug at all (BUGFIX-02).
- **Editing the failing test's expectation** to match the buggy output.
- **Adding a retry** around an operation that fails because of a race, instead of fixing the race.
- **The fix-and-refactor bundle**: 4 lines of fix in a 600-line diff (BUGFIX-08).
- **Null checks everywhere** after a null-reference bug, hiding where the null came from.
- **Leaving diagnostic `console.log` calls** in the fix.

## 9. Exceptions

- **No test harness can reach the cause** (a build script, an infrastructure setting, a visual glitch with no visual testing): BUGFIX-02 is replaced by a documented manual reproduction, run before and after, and described in the summary. Do not build a test framework unasked.
- **Emergency mitigation**: rollback or a flag change may come first (section 3, MAY). The workflow still runs for the real fix.
- **A genuinely trivial defect** (a typo in a label, a wrong constant with an obvious correct value) needs no root-cause essay, but a test is still expected where the code is testable.
- **A workaround for an upstream bug** is a narrow symptom-level change by necessity; it carries a comment with the upstream reference and the condition for removing it.

## 10. Verification Checklist

- [ ] The bug was reproduced, or the triggering input and state were established from evidence.
- [ ] A test exists that failed before the fix for the reported reason and passes after it.
- [ ] The root cause is stated in the summary in one or two sentences.
- [ ] The fix is at the cause, and the diff contains only the fix and its test.
- [ ] No error is newly swallowed, no check loosened, no test deleted or weakened.
- [ ] The full suite passes.
- [ ] The original reproduction now shows correct behaviour.
- [ ] Similar occurrences were searched for and reported.
- [ ] Possible data impact is stated.
- [ ] Temporary diagnostics were removed.
- [ ] Anything unverified is named in the summary.
