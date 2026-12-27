# Technical Debt

> Scope: how to recognise technical debt, record it (marker comments and a register), decide whether to take it on deliberately, and pay it down; the mechanics of safe restructuring are in refactoring.md.
> Rule ID prefix: `DEBT`
> Related: [refactoring](./refactoring.md), [code-reviews](./code-reviews.md), [documentation](./documentation.md), [coding-standards](./coding-standards.md), [anti-patterns](../04-design-patterns/anti-patterns.md), [complexity-management](../00-foundation/complexity-management.md), [dependency-security](../08-security/dependency-security.md), [project profile template](../../templates/project-profile.md)

## At a glance

- **DEBT-01, DEBT-02** Mark deliberate debt where it lives as `<TYPE>(<reference>): what is wrong. What removes it.`, and the reference points to a register or tracker entry that exists at merge.
- **DEBT-03** When you take a shortcut (skipped edge case, hard-coded value, missing test, copied code, workaround), tell the user in your summary and mark it.
- **DEBT-04, DEBT-05** A temporary workaround states its removal condition (version, date, ticket, event). When an item is resolved, remove the marker and close the entry in the same change.
- **DEBT-06** Never take on debt in security controls, data integrity, or correctness of money and personal data without the user's explicit, recorded decision.
- **DEBT-07** Never pay down debt outside the task's scope without agreement. Record what you find instead.
- **DEBT-08** Never silence a check to hide debt (skipped or deleted test, suppressed lint or type error, ignored error) without a marker and a register entry saying why.

## 1. Purpose

Technical debt is anything in the codebase that makes future changes slower or riskier than they need to be, where fixing it has been put off. Some debt is a sensible trade; debt nobody knows about is not. This file makes debt visible and managed: recognised when it is created or found, written down where it will be seen, and paid when it costs more than it saves. It applies to every project with a life longer than a prototype.

## 2. Core Principles

- **Debt is a trade, and trades are made on purpose.** Shipping a simpler, rougher solution now can be the right call. It is only right when someone chose it knowing the cost.
- **Invisible debt is the dangerous kind.** A shortcut that is written down can be planned for. One that lives in a developer's memory is found again during an incident.
- **Debt has interest, and interest varies.** Rough code in a module nobody touches costs nothing. The same roughness in the module changed every week costs every week. Pay down where the interest is highest.
- **Not everything imperfect is debt.** Code that is simple, works, and is not in the way is finished, even if a more elaborate design exists. Calling it debt invites overengineering.
- **Pay as you pass.** The cheapest moment to fix debt is when you are already changing, testing and reviewing that code.

## 3. Mandatory Rules

**MUST**

- **DEBT-01** Debt left in code deliberately MUST be marked at the place it lives with a marker comment in the format of section 5: a type, a reference to a tracked item, what is wrong and what removes it. A bare `TODO` tells the next reader nothing about whether it matters, who knows about it, or when it can go.
- **DEBT-02** Every marker comment MUST reference an entry in the project's debt register or issue tracker, and that entry MUST exist when the change is merged, because comments are only seen by whoever opens that file, and planning happens from the tracker.
- **DEBT-03** When an agent takes a shortcut to complete a task (skipped edge case, hard-coded value, missing test, copied code, a workaround for a tool or library bug), it MUST tell the user in its summary and mark it under DEBT-01, because debt created silently by an agent is debt nobody chose.
- **DEBT-04** A temporary workaround MUST state its removal condition (a library version, a date, a ticket, an event such as "after all clients are on v2"), because "temporary" code with no exit condition is permanent.
- **DEBT-05** When a marked item is resolved, the marker comment and the register entry MUST be removed or closed in the same change, because stale markers train everyone to ignore markers.

**MUST NOT**

- **DEBT-06** Deliberate debt MUST NOT be taken on in security controls, data integrity or correctness of money and personal data (skipping authorisation "for now", disabling validation, ignoring a failed payment state, leaving a known injection) without the user's explicit, recorded decision. These are not maintainability trades; the interest is paid by users, as breaches and corrupted data.
- **DEBT-07** An agent MUST NOT pay down debt outside the scope of its task without agreement (see [refactoring](./refactoring.md), REFAC-04), because unrequested clean-up widens the change and its risk. Record what you find; do not fix it uninvited.
- **DEBT-08** Checks MUST NOT be silenced to hide debt: skipping or deleting a failing test, suppressing a linter or type error, or catching and ignoring an error, without a marker and a register entry stating why. A suppressed check hides this problem and the next one.

**SHOULD**

- Debt found while working, but not created by the current change, SHOULD be recorded in the register (and reported to the user) even when it is not fixed.
- Small debt in code you are already changing SHOULD be paid in the same piece of work, as a separate commit, when it is covered by tests and stays within the files the task touches.
- The register SHOULD be reviewed when planning work, and items SHOULD be prioritised by interest (section 6), not by age or by how much they offend.
- Deliberate debt with architectural weight (skipping a module boundary, sharing a database between services, deferring a migration) SHOULD be recorded as an ADR or in the project profile as well.
- Dependencies SHOULD be kept within supported versions as routine work, so upgrades never become a project. See [dependency-security](../08-security/dependency-security.md).

**SHOULD NOT**

- Simple code SHOULD NOT be recorded as debt only because a more sophisticated design is possible.
- Markers SHOULD NOT be used as a to-do list for the task in progress; finish the task or cut its scope.
- A project SHOULD NOT schedule a "rewrite everything" release to clear debt. Pay it incrementally (REFAC-08).

**MAY**

- A project MAY use its issue tracker with a `tech-debt` label as its register instead of a file. A small project needs nothing more than that, or the single file named in section 5.
- A prototype MAY carry unmarked debt, provided it is declared a prototype in its README and is not promoted to production as is.

## 4. Responsibilities

### Kinds of debt

| | **Deliberate** | **Accidental** |
| --- | --- | --- |
| **How it arises** | A conscious shortcut to meet a deadline, validate an idea or defer a decision | Nobody chose it: missing knowledge, changed requirements, growth, neglect, outdated dependencies |
| **Prudent form** | "We ship with a manual refund process and automate it once volume justifies it" | "Now that we understand returns, the Order model should have been split" |
| **Reckless form** | "No time for tests or validation" | Copy-paste and layers bypassed because the team did not know the conventions |
| **Duty** | Mark and register when created (DEBT-01, 02, 03) | Register when found; mark when touched |

### How to recognise it

| Signal | Example |
| --- | --- |
| A change that should be local requires edits in many places | Adding a payment method touches nine files in four modules |
| The same bug keeps returning in one area | Order totals wrong again after each pricing change |
| Code nobody dares touch; no tests around it | The 900-line `OrderService.process` |
| Workarounds stacked on workarounds | A flag to bypass the flag that bypasses the validation |
| Duplicated rules that have drifted apart | VAT computed three ways |
| Boundaries violated | Controllers querying tables of another module |
| Outdated or unsupported dependencies, runtime or framework | Two major versions behind, no security patches |
| Slow or flaky tests and builds | People skip the suite to get work done |
| Missing automation and documentation | Deployment by a manual checklist only one person knows |
| Skipped tests, suppressed warnings | `skip`, `ignore`, `disable` with no reason |

### What is not debt

- A feature not built yet (that is backlog).
- A bug (that is a defect; fix or track it as one).
- Simple code that works and is easy to change.
- A design you would have done differently, at equal cost.
- Missing abstractions for requirements that do not exist.

### Who does what

| The agent or developer making a change | The user / team |
| --- | --- |
| Avoids creating accidental debt by following these rules | Decides whether a deliberate shortcut is acceptable |
| Declares every shortcut, marks it and registers it | Prioritises the register |
| Records debt it finds | Allocates time to pay it down |
| Pays small in-scope debt; proposes larger work | Decides on large restructurings |

## 5. Implementation Guidelines

### Marker comment format

```text
<TYPE>(<reference>): <what is wrong or missing>. <What removes it / when>.
```

| Type | Meaning |
| --- | --- |
| `TODO` | Known missing or deferred work that is acceptable for now |
| `FIXME` | Known incorrect or fragile behaviour that needs fixing |
| `HACK` | A workaround for something outside this code (library bug, provider quirk); name the cause and the removal condition |
| `DEPRECATED` | Still works but must not gain new callers; name the replacement and the removal date |

`<reference>` is the register ID or issue key (`TD-42`, `SHOP-1387`). No names of people, no dates of writing (version control has both). One or two lines; detail goes in the register entry. If the project already has a marker convention, follow it and make sure it carries the same information.

### The register

One list. If the project already tracks debt somewhere (an issue tracker label, a `docs/tech-debt.md`), keep that place and record it in `.ai/project/profile.md`. Otherwise use `.ai/project/technical-debt.md`, next to the profile and the decisions. Each entry has:

| Field | Content |
| --- | --- |
| ID / title | Short and specific: "Order totals computed in three places" |
| Type | Deliberate or accidental |
| Location | Module, files |
| Description | What is wrong, and how it came about if known |
| Impact (the interest) | What it costs today: slower changes, recurring bugs, risk, blocked work. Concrete examples |
| Proposed fix and rough size | Hours, days or weeks |
| Trigger | When it must be paid: a date, an event, a threshold ("before adding a second warehouse") |
| Created | Date and the change that introduced or found it |

### Taking on deliberate debt

1. State the shortcut and the proper solution side by side, with the cost of each, to the user.
2. Check it is not in the forbidden categories of DEBT-06.
3. Get the decision. Without one, do the proper thing or reduce scope.
4. Contain it: keep the shortcut behind one function or module so replacing it later is local.
5. Mark it (DEBT-01), register it (DEBT-02) with a trigger, and mention it in the change description.

### Paying it down

- **As you pass (default).** When a task touches indebted code and the fix is small, tested and in scope: fix it in a separate commit ([refactoring](./refactoring.md), REFAC-03).
- **Before a feature.** When debt makes the coming feature hard, pay that part first, as part of the feature's estimate.
- **Dedicated work.** For debt too large to pay in passing, a planned task with its own scope, agreed with the user, done incrementally.
- **Never.** Debt in code that is stable, rarely changed or due to be retired can be closed as "accepted" in the register with the reason.

## 6. Decision Criteria

```text
I found something that looks like debt. What do I do?
├─ Is it actually a bug, security hole or data risk?         → report now; it is a defect, not debt.
├─ Is it just simple code that could be fancier?             → not debt. Leave it.
├─ Did my current change create it?
│   ├─ yes → can I do it properly within the task?           → do it properly.
│   │        otherwise → ask the user, then mark + register (DEBT-01..03).
│   └─ no  → Is it in the files I am changing, small, and covered by tests?
│            ├─ yes → fix in a separate commit.
│            └─ no  → add a register entry, tell the user, move on (DEBT-07).
```

**Which debt to pay first.** Rank by interest, not by ugliness:

| | Changed often | Changed rarely |
| --- | --- | --- |
| **High impact** (bugs, risk, blocks work) | Pay first | Pay when next touched, or when risk demands |
| **Low impact** | Pay as you pass | Accept; do not spend time here |

Security-relevant debt (unsupported dependencies, missing controls) is ranked by risk, whatever the change frequency.

**Is a shortcut acceptable?** Yes, when the cost is known, it is contained, it is reversible, it is recorded, and it is not in the DEBT-06 categories. No, when it would be invisible, spreads through the codebase, or trades away security or data correctness.

## 7. Recommended Examples

```ts
// Correct: markers that say what, why, and when they go.

// TODO(TD-42): Refunds are issued manually by support. Automate via PaymentGateway.refund
// once monthly refunds exceed ~50 (see register for the trigger).
export function requestRefund(order: Order): RefundRequest {
  return RefundRequest.forManualProcessing(order.id, order.total);
}

// HACK(SHOP-1387): The shipping provider returns HTTP 200 with an error body for unknown
// postcodes. Remove this check when they ship API v3 (announced for Q3).
if (response.status === 200 && response.body.errorCode) {
  throw new InfrastructureError('shipping_provider.rejected', 'Shipping provider rejected the request.',
    { providerCode: response.body.errorCode });
}

// FIXME(TD-57): Rounds per line, then sums; can differ by 1 cent from the invoice total,
// which rounds once. Must be unified in OrderPricing before multi-currency launches.
const total = lines.reduce((sum, line) => sum.add(line.total.round()), Money.zero('EUR'));

/** @deprecated DEPRECATED(TD-61): use OrderPricing.priceFor. Remove after 2026-09-30. */
export function calculateOrderTotal(order: Order): Money { /* … */ }
```

```markdown
<!-- Correct: a register entry. -->
### TD-57: Order and invoice totals round differently

- Type: accidental (invoice module was added later with its own rounding)
- Location: `orders/order-pricing.ts`, `invoices/invoice-total.ts`
- Impact: totals differ by 1 cent on about 0.3% of orders; 6 support tickets last quarter; blocks multi-currency.
- Proposed fix: one rounding policy in `OrderPricing`, used by invoices. About 2 days including data check.
- Trigger: before multi-currency work starts.
- Created: 2026-04-08, found during SHOP-1410.
```

```text
Correct: an agent declaring a shortcut in its summary

Implemented CSV export of orders.
Shortcut taken: the export loads all matching orders into memory. Fine for the current ~20k orders;
will need streaming above roughly 200k. Marked TODO(TD-63) in export-orders.ts and added to
.ai/project/technical-debt.md with that threshold as the trigger. Say if you want streaming now instead.
```

## 8. Anti-Patterns

```ts
// Incorrect: markers that carry no information (DEBT-01, DEBT-02, DEBT-04).
// TODO: fix this
// FIXME
// temporary hack, remove later
// TODO John: refactor (2023)
```

```ts
// Incorrect: hiding debt by silencing the check (DEBT-08).
test.skip('applies coupon before tax', () => { /* started failing after pricing change */ });

// @ts-ignore
const total = order.total + shipping;
```

```ts
// Incorrect: "debt" in a forbidden category, taken silently (DEBT-06).
// TODO: add auth check before launch
export async function getInvoice(invoiceId: string) {
  return invoices.findById(invoiceId);
}
```

Other anti-patterns:

- **The silent shortcut.** An agent hard-codes a value or skips a case to get the task "done" and does not mention it (DEBT-03).
- **TODO graveyard.** Hundreds of ancient markers; nobody reads them, so new ones are ignored too.
- **Register as a dumping ground.** Every stylistic dislike logged as debt; the real items drown.
- **Gold-plating labelled debt.** "We don't have a hexagonal architecture" filed against a 2,000-line CRUD app.
- **Big-bang payoff.** A "refactoring sprint" or rewrite that stops delivery and rarely finishes.
- **Uninvited clean-up.** A bug-fix request returned with half the module restructured (DEBT-07).
- **Permanent temporary.** A workaround whose cause was fixed two years ago, still in place because nobody recorded the exit condition.
- **Debt as blame.** Entries that say who wrote it instead of what it costs.

## 9. Exceptions

- **Prototypes and throwaway spikes** are exempt from marking and registering, on the conditions under MAY. Promoting one to production is the moment its debt gets recorded or paid.
- **Third-party and generated code** is not marked; record the debt against the integration or generator configuration instead.
- **Inherited legacy systems.** When taking over a codebase full of unmarked debt, do not attempt to catalogue it all. Register items as they are met and as they hurt.
- **Existing tracker conventions.** If the project tracks debt differently (labels, a board), use that; the information in section 5 still applies.
- **User-approved debt in a DEBT-06 category** is allowed only with the user's explicit decision, made after the agent has named the rule ID and the risk. It is recorded in the register and under *Differences not adopted* in the project profile, with who decided, an owner and a date. It is never an agreed deviation and sets no precedent for other code ([instructions](../../instructions.md), *Rule priority*).

When deviating, name the rule ID and the reason in the change description.

## 10. Verification Checklist

- [ ] Every shortcut taken in this change is stated in the summary to the user.
- [ ] Every new marker comment follows `<TYPE>(<reference>): what. Removal condition.` and its reference exists in the register or tracker.
- [ ] No bare `TODO`, `FIXME` or "temporary" comment was added.
- [ ] Every workaround names its cause and its removal condition.
- [ ] No test was skipped or deleted, and no warning or error suppressed, without a marker and a register entry.
- [ ] No shortcut touches authorisation, validation, data integrity or money handling without an explicit recorded decision.
- [ ] Debt found but not fixed was added to the register and mentioned to the user.
- [ ] Debt resolved by this change had its marker removed and its entry closed.
- [ ] Clean-up stayed within the task's scope, or wider work was agreed first.
- [ ] Nothing was recorded as debt merely because a more elaborate design exists.
