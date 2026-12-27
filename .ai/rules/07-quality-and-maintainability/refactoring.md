# Refactoring

> Scope: the rules of refactoring: what it is, when to do it, when not to, and the conditions that keep it safe. The step-by-step procedure an agent follows is in refactoring-workflow.
> Rule ID prefix: `REFAC`
> Related: [refactoring-workflow](../12-agent-workflow/refactoring-workflow.md), [technical-debt](./technical-debt.md), [code-reviews](./code-reviews.md), [coding-standards](./coding-standards.md), [testing-strategy](../09-testing/testing-strategy.md), [dry-kiss-yagni](../00-foundation/dry-kiss-yagni.md), [anti-patterns](../04-design-patterns/anti-patterns.md), [api-versioning](../06-api-and-integration/api-versioning.md)

## At a glance

- **REFAC-01, REFAC-02** Before restructuring, cover current behaviour with passing tests (characterisation tests if missing) and report failures that were already there. Work in small steps; tests, type checker and linter pass after each and at the end.
- **REFAC-03** Commit refactoring separately from features, bug fixes, dependency upgrades and formatting of untouched files, labelled as refactoring: its own commits, its own pull request when large.
- **REFAC-04** Agree a refactoring beyond the files the task needs with the user first, stating scope, reason and expected size.
- **REFAC-05** A bug or quirk found while refactoring is reported and fixed in a separate change. The characterisation test keeps current behaviour until then.
- **REFAC-06** Never change observable behaviour: public signatures and semantics, HTTP contracts, schema and stored formats, events, job payloads, side effects, ordering, errors callers rely on, alerted log fields, timing guarantees, performance by an order of magnitude.
- **REFAC-07** Never weaken, delete or rewrite tests or change expected values to make a refactoring pass; only mechanical edits (imports, renames). A test tied only to internal structure is rewritten against behaviour first, in its own commit.
- **REFAC-08, REFAC-09** No rewrite from scratch unless the user explicitly decided on one. No new abstraction, layer, pattern or dependency the current requirements do not need.

## 1. Purpose

Refactoring is changing the structure of code without changing what it does, so that the next change is easier and safer. This file sets the conditions under which that is safe and worth doing, and the conditions under which it is not. It prevents the two usual failures: "refactors" that quietly change behaviour, and clean-ups nobody asked for that swell a small task into a risky one.

## 2. Core Principles

- **Behaviour stays the same.** If inputs, outputs, side effects, errors or timing that anyone relies on change, it is not a refactoring; it is a behaviour change and must be treated, tested and reviewed as one.
- **Tests are the safety net, and they come first.** Without a test that would fail if behaviour changed, you are not refactoring, you are editing and hoping.
- **Small steps, each one working.** A sequence of small transformations, each leaving the tests green, can be stopped, reviewed or reverted at any point. A big-bang rewrite cannot.
- **Refactoring serves a purpose.** It is done to make a specific upcoming or current change easier, or to remove a specific, named cost. "It could be cleaner" is not a purpose.
- **Structure and behaviour change separately.** A reviewer can verify "nothing changed" or "this changed", but not both mixed in one diff.

## 3. Mandatory Rules

**MUST**

- **REFAC-01** Before code is restructured, its current behaviour MUST be covered by automated tests that pass. If they do not exist, write characterisation tests first (tests that pin down what the code does now, including its quirks), because without them a behaviour change made by accident is indistinguishable from a successful refactoring. Run the covering tests before the first change and report any that already fail, because a suite that was already red cannot show whether the refactoring broke something.
- **REFAC-02** Refactoring MUST proceed in small steps, and the full relevant test suite, the type checker and the linter MUST pass after each step, before the next begins, and before the work is declared done, because a failure after one small step has one possible cause, and the same checks passing before and after are the only evidence that behaviour is preserved.
- **REFAC-03** Refactoring MUST be committed separately from behaviour changes (features, bug fixes), dependency upgrades and formatting of untouched files: its own commits at least, its own pull request when it is large. Label refactoring commits as such. A reviewer cannot verify behaviour preservation in a diff that also changes behaviour, and a mixed commit cannot be reverted without losing the other half.
- **REFAC-04** A refactoring that goes beyond the files the task needs to touch MUST be agreed with the user before it starts, with its scope, reason and expected size stated; until then it is reported, not done, because the user asked for a specific outcome and an unrequested wide diff carries risk and review cost they did not accept.
- **REFAC-05** A bug or surprising behaviour found during a refactoring MUST be reported and fixed in a separate change, with the characterisation test keeping the current behaviour until then, because other code or users may depend on the quirk and a silent fix inside a "no behaviour change" commit removes the chance to check.

**MUST NOT**

- **REFAC-06** A refactoring MUST NOT change observable behaviour: public API signatures and semantics, HTTP contracts, database schema and stored data formats, published events, job payloads, exported library interfaces, side effects, ordering, error codes and messages that callers depend on, log fields that alerts depend on, timing guarantees, or performance by an order of magnitude. Callers and operators rely on them. A change to any of these needs explicit agreement as a behaviour change of its own and follows [api-versioning](../06-api-and-integration/api-versioning.md) and [migrations](../05-data-and-persistence/migrations.md), not this file.
- **REFAC-07** Tests MUST NOT be weakened, deleted or rewritten, and their assertions and expected values MUST NOT be changed, to make a refactoring pass. Mechanical edits that follow the structure (import paths, renamed symbols, a moved constructor argument) are allowed. The one exception is where a test is coupled to the internal structure being changed and asserts no behaviour; such a test is rewritten against behaviour before the refactoring, in its own commit. Changing the net while jumping removes the net.
- **REFAC-08** Code MUST NOT be rewritten from scratch as a substitute for incremental refactoring, unless the user has explicitly decided on a rewrite, because a rewrite discards the bug fixes and edge cases embedded in the old code and delivers nothing until it is entirely finished.
- **REFAC-09** A refactoring MUST NOT introduce a new abstraction, layer, pattern or dependency that the current requirements do not need, because "cleaner" structure built for imagined future needs is the main source of overengineering. See [dry-kiss-yagni](../00-foundation/dry-kiss-yagni.md).

**SHOULD**

- Refactor immediately before a change when the current structure makes that change hard ("make the change easy, then make the easy change"), as separate commits.
- Small, local improvements in code you are already changing (a clearer name, an extracted function, a removed dead branch) SHOULD be made as you go, in a separate commit, when they are low-risk and covered by tests.
- A large restructuring SHOULD be broken into steps that can each be merged and released, using parallel change (add the new, migrate callers, remove the old) so the system works throughout.
- Use the IDE's or language server's automated refactorings (rename, extract, move, inline) where available; they are less error-prone than editing by hand.
- A refactoring SHOULD leave the code following the conventions of its surroundings, not a new style introduced for the occasion.

**SHOULD NOT**

- Code that works, is not being changed and is not causing a named cost SHOULD NOT be refactored.
- Do not refactor shortly before a release, during an incident, or in code another person is actively changing, unless the refactoring is the fix.
- Do not keep refactoring past the point where the intended change has become easy.

**MAY**

- A commit MAY combine several mechanical refactorings of the same kind (one rename applied across the codebase).
- Characterisation tests MAY be coarse (end-to-end or snapshot) when finer tests are impossible before the structure improves; replace them with focused tests afterwards.

## 4. Responsibilities

| Refactoring is | Refactoring is not (and what it is instead) |
| --- | --- |
| Rename, extract, inline, move, split, merge functions/classes/modules | Changing what a function returns or which errors it raises → behaviour change |
| Removing duplication, dead code, needless indirection | Fixing a bug → bug fix ([bug-fixing](../12-agent-workflow/bug-fixing.md)) |
| Introducing a boundary or pattern the current code already needs | Adding a feature or option → feature |
| Replacing a conditional with polymorphism, a loop with a pipeline | Changing a database schema or stored format → migration |
| Tightening types without changing accepted values | Changing an API contract → versioning |
| Simplifying structure so a planned change fits | Performance optimisation that changes observable behaviour → its own change with measurements |
| | Upgrading a framework or library → dependency change |
| | Reformatting → formatter commit |

The person or agent refactoring is responsible for: stating the purpose, establishing the safety net, keeping every step green, keeping the diff reviewable, and stopping when the purpose is met. Recording work that was found but not done belongs to [technical-debt](./technical-debt.md).

## 5. Implementation Guidelines

The exact sequence of steps for an agent is in [refactoring-workflow](../12-agent-workflow/refactoring-workflow.md). The principles behind it:

**Know the purpose.** Write one sentence: "I am restructuring X so that Y becomes possible/cheaper." If you cannot, do not start.

**Establish the net.** Run the existing tests and note what they cover. Add characterisation tests where the code to be changed is not covered. If the code is untestable as it stands, make the smallest structural change that makes it testable (extract the logic from the framework or I/O), check it by careful reading and manual verification, then add tests before going further.

**Take one kind of step at a time.** Rename, then move, then extract; not all three in one edit. Run the tests after each. If a step fails, revert that step; do not debug forward.

**Keep the system working across large changes.** Parallel change: introduce the new structure beside the old, switch callers over in groups, delete the old once nothing uses it. For risky replacements, route a share of traffic or compare old and new results before switching.

**Signals that refactoring is warranted** (when you must change the code anyway):

| Signal | Typical response |
| --- | --- |
| The same change must be made in several places | Remove the duplication the change exposes |
| A function or class you must edit is too long to hold in your head | Extract the part you need to change |
| Adding a case means editing a growing conditional in many places | Introduce the variation point (strategy, map) once the third case arrives |
| Business logic sits in a controller or view and the new feature needs it elsewhere | Move it to a service or the domain |
| The code cannot be tested without a database or network | Separate decisions from effects |
| Names mislead about what the code does | Rename |
| A module reaches into another's internals | Go through the public interface |

The catalogue of structural problems is in [anti-patterns](../04-design-patterns/anti-patterns.md).

**Stop.** When the intended change is easy and the tests are green, stop. Record remaining problems as debt instead of fixing them all.

## 6. Decision Criteria

```text
Should I refactor this code now?
Am I changing this code for the current task?
├─ no  → Is it causing a named, current cost (bugs, blocked work, incidents)?
│        ├─ no  → leave it. Record debt if it is worth recording. Stop.
│        └─ yes → propose it to the user as its own task (REFAC-04). Stop.
└─ yes → Does the current structure make my change hard or risky?
         ├─ no  → make the change. Optional tiny clean-ups in a separate commit.
         └─ yes → Is the behaviour covered by tests?
                  ├─ no  → write characterisation tests first (REFAC-01).
                  └─ yes → Is the refactoring confined to files the task touches?
                           ├─ yes → refactor in separate commits, then make the change.
                           └─ no  → agree scope with the user first (REFAC-04).
```

**When not to refactor:**

- The code works, is stable, and nobody needs to change it.
- There are no tests and no way to add them within the task; record the debt and make the minimal change.
- The code is about to be deleted or replaced.
- A deadline, release freeze or incident makes any avoidable risk unacceptable.
- The "improvement" is a matter of taste, or replaces one acceptable style with another.
- The only motive is to apply a pattern or architecture that the project's size does not call for.
- It would change a published contract (then it is not refactoring).

**Refactor or rewrite?** Rewrite only a component small enough to replace in one reviewable change, with tests that define its behaviour, or when the user has decided so knowingly. Otherwise refactor step by step.

## 7. Recommended Examples

A controller holds pricing logic that the new "reorder" feature also needs. The work is split so each commit is verifiable.

```text
Correct: commit history
1. test: characterise order total calculation in PlaceOrderController   (tests only, pass on old code)
2. refactor: extract OrderPricing from PlaceOrderController              (no behaviour change, tests unchanged and green)
3. feat: reorder a previous order using OrderPricing                     (behaviour change, new tests)
```

```ts
// Step 1. Characterisation test pins current behaviour, including the quirk
// that discounts are applied before tax.
test('order total applies the percentage discount before 20% tax', async () => {
  const response = await placeOrder({
    lines: [{ productId: MUG, quantity: 2 }],      // 2 × 10.00
    couponCode: 'TENPERCENT',
  });
  expect(response.body.total).toEqual({ amountMinor: 2160, currency: 'EUR' });  // (20.00 − 2.00) × 1.20
});
```

```ts
// Step 2. Before: logic inside the controller.
async function placeOrderHandler(request: PlaceOrderRequest): Promise<OrderResponse> {
  const products = await productRepository.findByIds(request.lines.map((l) => l.productId));
  let subtotal = Money.zero('EUR');
  for (const line of request.lines) {
    const product = products.find((p) => p.id === line.productId)!;
    subtotal = subtotal.add(product.price.multiply(line.quantity));
  }
  const discount = request.couponCode ? await couponService.discountFor(request.couponCode, subtotal) : Money.zero('EUR');
  const total = subtotal.subtract(discount).multiply(1 + TAX_RATE);
  // … create and save order
}

// Step 2. After: same behaviour, extracted. The test from step 1 is untouched and still passes.
class OrderPricing {
  constructor(private readonly coupons: CouponService) {}

  async priceFor(lines: PricedLine[], couponCode?: string): Promise<OrderPrice> {
    const subtotal = lines.reduce((sum, line) => sum.add(line.unitPrice.multiply(line.quantity)), Money.zero('EUR'));
    const discount = couponCode ? await this.coupons.discountFor(couponCode, subtotal) : Money.zero('EUR');
    return { subtotal, discount, total: subtotal.subtract(discount).multiply(1 + TAX_RATE) };
  }
}
```

The extraction stops there. It does not add a `PricingStrategy` interface, a rules engine or a pricing module, because one pricing rule exists (REFAC-09).

## 8. Anti-Patterns

```text
Incorrect: one commit
"refactor: clean up order module"
 - extracts OrderPricing
 - fixes rounding bug in discount                 ← behaviour change hidden in a refactor (REFAC-05)
 - changes total from number to { amount, currency } in the API response   ← contract change (REFAC-06)
 - updates 14 tests to match                      ← net changed while jumping (REFAC-07)
 - reformats 30 unrelated files                   ← unreviewable (REFAC-03)
```

Nobody can tell from this diff what changed for users. Split it into four changes, each with its own tests and review.

```ts
// Incorrect: "refactoring" that adds speculative structure (REFAC-09).
interface PricingStrategy { price(lines: PricedLine[]): Promise<OrderPrice>; }
class DefaultPricingStrategy implements PricingStrategy { /* the only implementation */ }
class PricingStrategyFactory { create(type: 'default'): PricingStrategy { return new DefaultPricingStrategy(); } }
```

Other anti-patterns:

- **Refactoring without a net.** Restructuring untested code and checking it "by eye".
- **Scope creep.** Asked to fix a validation message; delivers a renamed module and a new folder layout (REFAC-04).
- **The big rewrite.** Three weeks on a branch, nothing mergeable, behaviour differences discovered in production (REFAC-08).
- **Debugging forward.** A step breaks the tests and, instead of reverting it, more changes are piled on to fix it.
- **Endless polishing.** Continuing after the goal is met because more could be improved.
- **Rename churn.** Renaming things to personal taste across the codebase, creating conflicts for everyone.
- **Half-migrated structure.** A new pattern applied to two of twenty call sites and then abandoned, leaving two ways to do everything. Finish, or record the remainder as debt with a plan.

## 9. Exceptions

- **Untestable legacy code.** When no test can be written before a first structural change, the smallest possible seam-creating change may be made without tests, by automated refactoring tools where possible, verified manually, and followed immediately by tests. Say so in the commit.
- **Purely mechanical tool-driven changes** (automated rename, formatter run, generated code refresh) may rely on the compiler/type checker and existing suite without new tests.
- **Trivial projects and prototypes** with no test suite: keep refactoring minimal and verify by running the application; do not build a test suite as a precondition for renaming a variable.
- **User-directed rewrites or behaviour-changing clean-ups.** When the user explicitly asks for them, they are allowed, and are then treated as behaviour changes, not labelled refactoring.

When deviating, name the rule ID and the reason in the change description.

## 10. Verification Checklist

- [ ] The purpose of the refactoring is stated in one sentence in the commit or pull request.
- [ ] Tests covering the affected behaviour existed or were added before the structure changed, and passed on the old code.
- [ ] The same tests pass unchanged after the refactoring; type checker and linter pass.
- [ ] No test was deleted or loosened to make the refactoring pass.
- [ ] Refactoring commits contain no behaviour change, and behaviour commits contain no unrelated restructuring.
- [ ] No public signature, HTTP contract, schema, event, error code or stored format changed.
- [ ] Any bug or odd behaviour found was reported and left for a separate change.
- [ ] The diff stays within the agreed scope; anything wider was agreed with the user.
- [ ] No new abstraction, pattern or dependency was introduced that current requirements do not use.
- [ ] No half-migrated structure remains; leftovers are recorded as debt.
