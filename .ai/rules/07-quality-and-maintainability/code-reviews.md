# Code Reviews

> Scope: what a code review looks for, in which order of priority, and how findings are classified and written; the steps an agent takes when it performs a review are in code-review-workflow.md.
> Rule ID prefix: `REVIEW`
> Related: [code-review-workflow](../12-agent-workflow/code-review-workflow.md), [code review checklist](../../templates/code-review-checklist.md), [completion-checklist](../12-agent-workflow/completion-checklist.md), [refactoring](./refactoring.md), [technical-debt](./technical-debt.md), [coding-standards](./coding-standards.md), [security-principles](../08-security/security-principles.md), [testing-strategy](../09-testing/testing-strategy.md)

## At a glance

- **REVIEW-01** First establish what the change should do (task, issue, description), then check it does that, completely and nothing else.
- **REVIEW-02** Review the section 4 areas in priority order. Never approve while a correctness, security or data-integrity finding is open.
- **REVIEW-03, REVIEW-04** Classify every finding as blocking, should-fix or suggestion, and give its location, problem and consequence. A blocking finding cites the rule ID, requirement or concrete failure.
- **REVIEW-05** Check the change is verified: tests for new behaviour and the fixed bug, with meaningful assertions, and the project's tests, lint and type checks pass.
- **REVIEW-06, REVIEW-07** Say which parts you did not review. Never approve unread code because tests pass, the author is senior, or it is "just a refactor".
- **REVIEW-08, REVIEW-09** Never block on personal style or preference no rule supports. Never demand out-of-scope work unless the change worsens or depends on it: record it as debt.
- **REVIEW-10** Never report a finding you have not checked against the actual code (caller, type, test, configuration).

## 1. Purpose

A review is the last cheap moment to catch a defect, a security hole or a design mistake before others build on it. This file defines what a reviewer, human or agent, looks for and what matters most, so reviews spend their attention on correctness and risk instead of taste. It applies to reviewing someone else's change and to an agent reviewing its own work before handing it over.

## 2. Core Principles

- **Review in order of damage.** A security hole or data-loss bug matters more than a design flaw, which matters more than a naming choice. Look for the expensive problems first, and do not let twenty style comments bury one real bug.
- **The standard is "better and safe", not "perfect".** A change that improves the codebase and introduces no defect should go through, even if the reviewer would have written it differently. Holding out for perfection stalls work and teaches authors to send bigger, rarer changes.
- **Judge against written rules, not preference.** A blocking finding points to a rule, a requirement or a demonstrable defect. "I would do it another way" is a suggestion at most.
- **Review what the change does, not only what it says.** Read the diff in the context of the code around it; the bug is often in what was not changed.
- **Automate what can be automated.** Formatting, lint rules, type errors and test failures belong to tools. A reviewer who spends attention there has less for what only a reader can see.
- **Comment on the code, to help the author.** A finding says what is wrong, why it matters and what would fix it.

## 3. Mandatory Rules

**MUST**

- **REVIEW-01** A review MUST first establish what the change is supposed to do (task, issue, description) and check that it does that, completely and nothing else, because code that is clean but solves the wrong problem, or half of it, is the most expensive thing to approve.
- **REVIEW-02** A review MUST examine the areas in section 4 in priority order and MUST NOT approve while a finding in the top three (correctness, security, data integrity) is open, because those defects reach users and data, and are the hardest to undo.
- **REVIEW-03** Every finding MUST be classified as blocking, should-fix or suggestion (section 5), and a blocking finding MUST cite the rule ID, the requirement or the concrete failure it causes, because an author cannot prioritise unlabelled comments and cannot argue with an unstated standard.
- **REVIEW-04** A finding MUST state the location, the problem and its consequence, because "this looks wrong" costs the author a round trip to learn what the reviewer already knows.
- **REVIEW-05** The reviewer MUST check that the change is verified: tests exist for new behaviour and for the bug being fixed, they assert something meaningful, and the project's checks (tests, lint, types) pass. An untested behaviour change is an unverified claim.
- **REVIEW-06** A reviewer who did not review part of a change (too large, generated, outside their knowledge) MUST say which part, because a silent partial review is read as full approval.

**MUST NOT**

- **REVIEW-07** A review MUST NOT approve a change it has not read in full on the grounds that tests pass, the author is senior, or the change is "just a refactor", because tests only check what someone thought to test and most serious defects sit in the unexamined part.
- **REVIEW-08** A review MUST NOT block a change on personal style or on a preference that no project rule supports, because it turns review into a contest of taste and slows every change. If the point deserves a rule, propose the rule separately.
- **REVIEW-09** A reviewer MUST NOT demand work outside the change's scope (unrelated refactoring, fixing pre-existing problems elsewhere) as a condition of approval, unless the change makes that problem worse or depends on it. Scope creep by review makes changes large and late; record the pre-existing problem as debt instead (see [technical-debt](./technical-debt.md)).
- **REVIEW-10** An agent reviewing code MUST NOT report a finding it has not checked against the actual code (the caller, the type, the test, the configuration), because a confident false finding wastes more time than a missed minor one and erodes trust in every later review.

**SHOULD**

- A finding SHOULD propose a fix, because the reviewer has usually already worked out what would be right.
- Changes SHOULD be small enough to review properly: one purpose per change, a few hundred changed lines at most. Ask for a larger change to be split when it mixes purposes (see [refactoring](./refactoring.md), REFAC-03).
- The reviewer SHOULD say what is good when something is done well, briefly, especially a pattern worth repeating.
- Findings SHOULD be grouped and ordered by severity, most severe first.
- Repeated instances of one problem SHOULD be reported once with the list of places.
- A reviewer SHOULD ask a question when the intent is unclear, before asserting a defect.
- Authors SHOULD review their own diff before requesting review, and describe what changed, why, and how it was verified.

**SHOULD NOT**

- A review SHOULD NOT comment on anything the formatter or linter enforces. If a style point keeps coming up, add it to the tooling.
- A review SHOULD NOT rewrite the author's solution in comments when the author's works and meets the rules.
- A review SHOULD NOT stay open for days. Respond within a working day where a team has agreed nothing else.

**MAY**

- A reviewer MAY approve with should-fix findings open when the author has agreed to address them and they are tracked.
- Trivial changes (typo, comment, dependency patch with passing checks) MAY receive a light review that checks only scope and risk.

## 4. Responsibilities

### What a review looks for, in priority order

| # | Area | Questions | Typical severity |
| --- | --- | --- | --- |
| 1 | **Correctness** | Does it do what was asked? Edge cases: empty, null, zero, negative, very large, duplicate, concurrent? Error paths? Off-by-one, wrong operator, wrong unit, time zones? Does it break existing callers? | Blocking |
| 2 | **Security** | Is every new entry point authenticated and authorised, including ownership of the object (can customer A read customer B's order)? Is input validated? Injection, secrets in code or logs, sensitive data exposed in responses? New dependency trustworthy? | Blocking |
| 3 | **Data integrity** | Transactions around multi-step writes? Races and lost updates? Migration safe on existing data and reversible? Idempotent where retried? Money and dates handled correctly? | Blocking |
| 4 | **Architecture and boundaries** | Is the code in the right layer and module? Dependency direction respected? Does it reach into another module's internals? Does it add an abstraction, layer or dependency the task does not need? | Blocking if it violates a MUST; otherwise should-fix |
| 5 | **Error handling and observability** | Errors neither swallowed nor leaked? One log per failure, right level, nothing sensitive? Timeouts on external calls? | Blocking for swallowed errors and leaked data; otherwise should-fix |
| 6 | **Tests** | Is new behaviour tested? Do tests assert behaviour, not implementation? Would they fail if the code were wrong? Bug fixes have a regression test? | Should-fix; blocking for untested critical logic |
| 7 | **Performance and resources** | Queries in loops (N+1), unbounded result sets, missing pagination, missing index for a new query, work done per request that could be done once, leaks? | Blocking when it will fail at realistic volume; otherwise should-fix |
| 8 | **Contracts and compatibility** | Does it change an API, event, schema or config in a breaking way? Versioned and documented? | Blocking when breaking and unannounced |
| 9 | **Readability and maintainability** | Clear names, function size, duplication, dead code, magic values, comments that explain why | Should-fix or suggestion |
| 10 | **Documentation** | README, env list, API docs, ADR updated where the change made them false? | Should-fix |
| 11 | **Style** | Only what tools do not enforce and a project rule covers | Suggestion |

The matching detailed rules live in their own files: [error-handling](./error-handling.md), [logging](./logging.md), [validation](./validation.md), [coding-standards](./coding-standards.md), [authorization](../08-security/authorization.md), [transactions](../05-data-and-persistence/transactions.md), [query-optimization](../05-data-and-persistence/query-optimization.md), [architectural-boundaries](../01-architecture/architectural-boundaries.md), [api-versioning](../06-api-and-integration/api-versioning.md). A ready-to-fill list is in the [code review checklist](../../templates/code-review-checklist.md).

### Who is responsible for what

| Author | Reviewer |
| --- | --- |
| A change with one purpose, a description, and passing checks | Reading all of it, in context |
| Self-review before asking | Finding defects and risks, in priority order |
| Explaining non-obvious decisions | Classifying and explaining findings |
| Responding to every finding (fix, or reason not to) | Re-checking fixes; approving when no blocking finding remains |
| The correctness of the change. Review does not transfer ownership | Saying what was not reviewed |

## 5. Implementation Guidelines

**Severity classes.**

| Class | Meaning | Examples | Effect |
| --- | --- | --- | --- |
| **Blocking** | A defect, a security or data risk, a violated MUST rule, or a missed requirement | Missing ownership check; lost update; swallowed error; domain importing infrastructure; breaking API change | Must be fixed before merge |
| **Should-fix** | Makes the code meaningfully harder to maintain or likely to cause a defect later; violates a SHOULD without a reason | Missing test for a branch; duplicated rule; N+1 on a small table; misleading name | Fix now, or agree and track |
| **Suggestion** | An optional improvement or alternative | Simpler expression; a clearer name among acceptable ones | Author decides |
| **Question** | The reviewer needs information | "Is the `shipped` check deliberate here?" | Author answers |

**Writing a finding.** `[class] file:line — what is wrong — why it matters — suggested fix (rule ID)`. Be specific and neutral; write about the code ("this query runs once per line"), not the author.

**Reading order.** Description and linked task → tests (they show intended behaviour) → entry points → core logic → persistence and integration → the rest. For each changed function, look at its callers.

**Overengineering is a finding.** Flag an interface with one implementation and no boundary reason, a new layer that only forwards calls, a pattern without the problem it solves, configuration for a single case, or a new dependency for a few lines of code. Cite [dry-kiss-yagni](../00-foundation/dry-kiss-yagni.md) or [architectural-decisions](../01-architecture/architectural-decisions.md). Likewise, do not ask an author to add such structure "for the future".

**Review summary.** End with a verdict (approve, approve with should-fix items, request changes), the count of findings per class, and what was not reviewed.

**Disagreement.** Facts and written rules decide. Where the rules are silent and both solutions work, the author's choice stands. If a rule looks wrong, apply it now and propose changing it separately.

The procedure an agent follows, including how it gathers context and verifies findings, is in [code-review-workflow](../12-agent-workflow/code-review-workflow.md).

## 6. Decision Criteria

```text
Is this finding blocking?
├─ Does it produce wrong results, lose or corrupt data, or expose data or access?   → blocking.
├─ Does it violate a MUST / MUST NOT rule with no recorded exception?               → blocking; cite the ID.
├─ Does the change not do what the task asked?                                      → blocking.
├─ Does it violate a SHOULD without a stated reason, or leave new behaviour untested? → should-fix.
├─ Is it something I would have done differently, with no rule behind it?           → suggestion, or say nothing.
└─ Is it enforced by formatter or linter?                                           → say nothing.
```

How deep to review:

| Change | Depth |
| --- | --- |
| Authentication, authorisation, payments, personal data, migrations, concurrency, public contracts | Full, line by line; trace data flow; consider a second reviewer |
| Ordinary feature or fix | Full read; focus on areas 1 to 6 |
| Refactoring labelled behaviour-preserving | Confirm tests are unchanged and pass; read for accidental behaviour change |
| Generated code, lock files, formatting-only | Check how it was produced, not each line; say so (REVIEW-06) |
| Typos, comments, documentation | Light |

## 7. Recommended Examples

```text
Correct: findings that are classified, located, explained and actionable

[blocking] orders/get-order.handler.ts:18 — The order is loaded by ID without checking it belongs to
the authenticated customer, so any logged-in customer can read any order by guessing IDs.
Fix: load with `findByIdForCustomer(orderId, session.customerId)` and return 404 when absent.
(authorization rules; correctness)

[blocking] orders/cancel-order.ts:31-37 — Refund is issued, then the order is saved. If the save
fails, the customer is refunded and the order stays "paid". Fix: save the cancellation first in a
transaction and issue the refund through the outbox, or add a compensation path. (ERR section 5)

[should-fix] orders/order-pricing.ts:52 — No test covers a coupon larger than the subtotal; the
total would go negative. Add a test and clamp at zero in `OrderPricing`.

[suggestion] orders/order-pricing.ts:12 — `calc` could be `calculateSubtotal`.

[question] shipments/dispatch.ts:40 — Is skipping the stock check for pre-orders deliberate?

Summary: request changes. 2 blocking, 1 should-fix, 1 suggestion, 1 question.
Not reviewed: generated API client under clients/generated/.
```

```ts
// The first finding above, in code.
// Incorrect: any authenticated customer can read any order.
const order = await orders.findById(request.params.orderId);
return toOrderResponse(order);

// Correct: ownership is part of the lookup.
const order = await orders.findByIdForCustomer(request.params.orderId, session.customerId);
if (!order) throw new NotFoundError('order.not_found', 'Order does not exist.');
return toOrderResponse(order);
```

## 8. Anti-Patterns

```text
Incorrect: findings that cannot be acted on or should not have been raised

"This is wrong."                                      ← no location, problem or consequence (REVIEW-04)
"I'd use a strategy pattern here."                    ← preference presented as a defect (REVIEW-08)
"Please also clean up the old ShippingService while you're here."   ← outside scope (REVIEW-09)
"Possible null pointer in line 40."                   ← not checked: the type is non-nullable (REVIEW-10)
"Missing semicolon."                                  ← formatter's job
"LGTM"  (on an 1,800-line change, after four minutes) ← not a review (REVIEW-07)
```

Other anti-patterns:

- **Style first, substance never.** Thirty comments on naming and spacing, none on the missing transaction.
- **Rubber stamp.** Approving because checks are green or the author is trusted.
- **Gatekeeping.** Blocking until the code matches how the reviewer would have written it.
- **Asking for more architecture.** Requesting interfaces, layers or patterns the task does not need.
- **Diff-only reading.** Never opening the callers or the surrounding function, so missing that a changed return value breaks three call sites.
- **Unlabelled comment pile.** The author cannot tell the one blocker from nineteen musings.
- **Review as the only quality gate.** Using human attention for what tests, types and linters should catch.
- **The mega-change.** A feature, a refactor and a dependency upgrade in one request; nobody can review it properly. Ask for a split.
- **Silent partial review.** Skipping the hard file and approving the whole.

## 9. Exceptions

- **Emergency fixes** during an incident may merge with a minimal review focused on areas 1 to 3, followed by a full review within the next working day.
- **Solo projects** with no second person: the author (or the agent) performs the self-review against this file; the standard is the same even though no one else signs off.
- **Prototypes and spikes** that will not ship may skip areas 6 to 11. Security and data rules still apply if real data or credentials are involved.
- **Project-specific severity.** A project may promote items (for example, all should-fix findings block) in its profile; follow the project's setting.

When deviating, name the rule ID and the reason in the review summary.

## 10. Verification Checklist

- [ ] I know what the change is meant to do, and it does that, fully, without unrelated changes.
- [ ] I read every changed file, or I listed what I did not review.
- [ ] I looked at callers and surrounding code for each non-trivial change, not only the diff.
- [ ] Areas 1 to 3 (correctness, security, data integrity) were checked explicitly, including authorisation of each new entry point and behaviour under failure and concurrency.
- [ ] Architecture boundaries and dependency direction hold, and no unneeded abstraction, layer or dependency was added.
- [ ] New behaviour and fixed bugs have tests that would fail if the code were wrong; the project's checks pass.
- [ ] Every finding has a class, a location, a reason and, where possible, a fix; blocking findings cite a rule, requirement or concrete failure.
- [ ] Every finding was verified against the actual code before being reported.
- [ ] No finding is about tool-enforced style or personal preference presented as a defect.
- [ ] The summary states the verdict and the counts per class.
