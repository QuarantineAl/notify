# Code Review Workflow

> Scope: the steps an agent takes when reviewing a change (someone else's or its own) and when acting on review feedback; what a good review looks for is owned by the code-reviews file in section 07.
> Rule ID prefix: `CRWF`
> Related: [code-reviews](../07-quality-and-maintainability/code-reviews.md), [code review checklist template](../../templates/code-review-checklist.md), [implementation-workflow](./implementation-workflow.md), [completion-checklist](./completion-checklist.md), [instructions](../../instructions.md), [security-principles](../08-security/security-principles.md), [testing-strategy](../09-testing/testing-strategy.md)

## At a glance

- **CRWF-01, CRWF-02** Establish the change's intent before judging (say so if unclear), then read the complete diff and enough surrounding code (whole function, callers, tests).
- **CRWF-03, CRWF-04** Each finding states location, what is wrong, consequence and rule ID, and gets a severity. Security, correctness and data-integrity findings are always blocking.
- **CRWF-05** Verify a suspected defect before calling it one (trace the path, check callers, run a test). Otherwise report it as a question or "possible".
- **CRWF-06, CRWF-10** The report says what was and was not checked, and which tests ran with what result. Never approve on a partial read, the description or CI alone; label it "partial review".
- **CRWF-07** When receiving feedback, evaluate each point against code and rules, implement the ones that hold, and answer the rest with the technical reason.
- **CRWF-08** Never block on personal preference or an unadopted convention. The project's recorded convention is the measure unless a level-1 rule is at stake.
- **CRWF-09** Never modify the change under review unless asked. Report findings; a suggested patch in the report is fine.
- **CRWF-11** Never turn the review into a redesign of untouched pre-existing code. Note such problems as non-blocking observations.

## 1. Purpose

This file is the procedure for a review: in what order to read, how to check a suspicion before reporting it, how to classify and word findings, and what to do with feedback received. It makes an agent's review something a developer can act on: specific, verified, ranked, and honest about what was not checked. The criteria themselves (what counts as a problem) are in [code-reviews](../07-quality-and-maintainability/code-reviews.md) and the rule files it points to.

## 2. Core Principles

- **A review answers one question: is it safe and right to merge this?** Everything in the report serves that.
- **Understand the intent first.** A change can only be judged against what it was meant to do.
- **Most important first.** Correctness, security and data integrity before design, design before style. A review that lists twelve naming remarks and misses the missing authorisation check has failed.
- **A finding is a claim; claims need evidence.** Check before you assert. An unverified suspicion is a question, and is worded as one.
- **Rules, not taste.** A blocking finding rests on a rule, a defect or a concrete risk. Preference is offered as preference.
- **The reviewer reports; the author changes.** Rewriting someone's change inside a review removes their chance to agree or disagree.

## 3. Mandatory Rules

**MUST**

- **CRWF-01** The reviewer MUST establish what the change is meant to do (task, ticket, description, commit messages) before judging it, and say so when the intent cannot be determined, because "correct" is only defined relative to intent.
- **CRWF-02** The reviewer MUST read the complete diff and enough of the surrounding code to understand each change in context (the whole function, its callers, the test file), because defects live in how changed lines interact with unchanged ones.
- **CRWF-03** Every finding MUST state: the location (file and line), what is wrong, the consequence, and the rule ID when one applies. A finding without a consequence cannot be prioritised, and one without a location cannot be acted on.
- **CRWF-04** Every finding MUST be classified by severity (section 5), and a finding about security, correctness or data integrity MUST be blocking, because those are level 1 in the rule hierarchy and are not traded against delivery speed. The five levels are defined under *Rule priority* in [instructions](../../instructions.md).
- **CRWF-05** The reviewer MUST verify a suspected defect before reporting it as a defect: trace the code path, check the caller, run the test or a small reproduction. What cannot be verified is reported as a question or as "possible", with what would confirm it. False findings cost the author time and teach them to ignore reviews.
- **CRWF-06** The review report MUST say what was and was not checked: whether the code was run, which tests were executed with what result, and which areas were not examined, because an approval is read as "this was checked" unless it says otherwise.
- **CRWF-07** When acting on review feedback, the agent MUST evaluate each point against the code and the rules before changing anything, implement the ones that hold, and answer the ones that do not with the technical reason. Applying feedback blindly spreads the reviewer's mistakes; ignoring it silently wastes the review.

**MUST NOT**

- **CRWF-08** The reviewer MUST NOT block a change on personal preference, or on a convention the project has not adopted. Where the project's recorded convention (in `.ai/project/profile.md`) differs from the standard, the project's convention is the measure unless a level-1 rule is at stake. A review that blocks on taste, or on a rule the project knowingly set aside, teaches authors to argue with reviews instead of acting on them.
- **CRWF-09** The reviewer MUST NOT modify the change under review (push fixes, rewrite files) unless asked to. Report findings; offer a suggested patch in the report where it helps. A reviewer who edits the change has reviewed their own code, and the author no longer knows what they are responsible for.
- **CRWF-10** The reviewer MUST NOT approve, or report "looks good", on the basis of a partial read, the description alone, or passing CI alone. If only part was reviewed, the verdict says "partial review" and names the part, because an approval is read as "all of it was checked".
- **CRWF-11** The reviewer MUST NOT raise the scope of the review into a redesign request for pre-existing code the change did not touch. Pre-existing problems are noted separately as non-blocking observations, because the author cannot fix the whole codebase in one change and a review that asks for it stalls the change it was meant to check.

**SHOULD**

- The reviewer SHOULD check out the change and run the tests and static checks when the environment allows.
- The reviewer SHOULD look for what is missing as hard as for what is wrong: the test that is not there, the unhandled failure, the absent authorisation check, the migration without a rollout plan.
- Findings SHOULD be grouped by severity, most severe first, and SHOULD propose a concrete fix or direction.
- The reviewer SHOULD say what is good when it is specific and useful ("the ownership check in the query itself closes the enumeration hole").
- A change too large to review properly SHOULD be reported as such, with a suggested split.
- The reviewer SHOULD check that the change matches its description: nothing extra, nothing missing.

**SHOULD NOT**

- The reviewer SHOULD NOT report what a linter or formatter already enforces; say once that the tool should run.
- The reviewer SHOULD NOT pad the report. No findings is a valid result.

**MAY**

- The reviewer MAY use [the code review checklist template](../../templates/code-review-checklist.md) as the structure of the report.

## 4. Responsibilities

| This file | Elsewhere |
| --- | --- |
| Order of reading and checking | The criteria: what a good review looks for → [code-reviews](../07-quality-and-maintainability/code-reviews.md) |
| Verifying findings before reporting | The rules being checked → the rule file for each topic |
| Severity classes and report format | Self-check before handing work over → [completion-checklist](./completion-checklist.md) |
| Handling feedback received | Conflict procedure → [instructions](../../instructions.md) |

## 5. Implementation Guidelines

**Step 1. Get the context.** Read the task or description. Read `.ai/project/profile.md` for the project's architecture, conventions and recorded deviations, so you do not flag what the project decided on purpose.

**Step 2. See the whole change.**

```bash
git fetch origin && git diff --stat origin/main...HEAD      # size and shape
git log --oneline origin/main..HEAD                          # how it was built
git diff origin/main...HEAD                                  # the full diff
```

Note the file list first: are there files that do not belong to the stated purpose? Are expected files missing (tests, migration, example config)?

**Step 3. Run it, where possible.** Check out the branch; run the tests for the changed area and the static checks ([completion-checklist](./completion-checklist.md) lists commands). Record results for the report.

**Step 4. Read in passes, in this order.** One concern at a time finds more than reading everything once.

| Pass | Question | Typical findings |
| --- | --- | --- |
| 1. Correctness | Does it do what it is meant to, for every input and state? | Wrong condition, missed edge case, race, unhandled failure, off-by-one, broken existing caller |
| 2. Security and data | Can it be abused, or lose or corrupt data? | Missing authorisation or ownership check, unvalidated input, injection, secret in code or logs, destructive migration, missing transaction |
| 3. Tests | Would the tests fail if the behaviour broke? | Missing tests, tests of mocks, happy path only, weakened assertions |
| 4. Architecture and design | Is it in the right place, at the right size? | Boundary violation, logic in the wrong layer, unneeded abstraction or dependency, duplication of an existing helper |
| 5. Operability | Will it run and deploy safely? | No timeout, unbounded query, N+1, missing config validation, incompatible schema change |
| 6. Readability | Can the next person understand it? | Misleading names, dead code, comments that restate code |

Stop a pass early only when the change does not touch its concern.

**Step 5. Verify each suspicion.** For each candidate finding: read the called code, find the callers (`git grep`), check whether a guard exists elsewhere (middleware, base class, database constraint), and if practical run a quick test. Then classify.

**Severity classes**

The three classes of finding, **Blocking**, **Should fix** and **Suggestion**, are defined with their criteria and examples in section 5 of [code-reviews](../07-quality-and-maintainability/code-reviews.md), which owns them (REVIEW-03). In short: blocking must be fixed before merge, should fix is fixed now unless there is a stated reason, a suggestion is the author's call. An agent's report uses two more labels for things that are not findings:

| Label | Meaning | Example |
| --- | --- | --- |
| **Question** | Reviewer could not determine | "Is `customerId` guaranteed non-null here? If not, line 42 throws." |
| **Observation** | Pre-existing, outside the change | "Unrelated: `OrderService.list` has no pagination." |

**Step 6. Write the report.**

```text
Verdict: changes requested | approved | approved with comments | partial review
Intent as understood: …
Checked: read full diff (9 files); ran orders tests (31 passed); lint and type check clean.
Not checked: the refund job against the real gateway sandbox; front-end changes.

Blocking
1. orders/http/orders.controller.ts:48 — the order is loaded by ID without the
   customer filter, so any signed-in customer can cancel any order.
   Rule: FEAT-03. Fix: use findByIdForCustomer(orderId, customerId) as PlaceOrder does.

Should fix
2. orders/application/cancel-order.ts:31 — stock release and status save are not in one
   transaction; a failure between them leaves a cancelled order holding stock.

Suggestions
3. cancel-order.test.ts — test names describe implementation ("calls repository");
   naming them after the behaviour would read better.

Questions
4. Is partial cancellation out of scope? The description does not say.
```

**Reviewing your own work.** Before handing over any change, do passes 1 to 5 on your own diff as if someone else wrote it. This is step 5 of the After phase in [implementation-workflow](./implementation-workflow.md); fix what you find instead of reporting it.

**Receiving feedback.** For each point: (1) understand it; ask if unclear. (2) Check it against the code: is the reviewer right? (3) If right, fix it and verify. (4) If wrong or not applicable, reply with the reason and the evidence. (5) If it is a preference, follow the project's convention; when there is none, the code owner's preference wins. Do not make changes beyond what the feedback asks without saying so. Re-run the checks after the changes.

## 6. Decision Criteria

```text
Blocking or not?
├─ Security, correctness or data integrity → blocking. Always.
├─ Violates a MUST / MUST NOT rule, with no recorded deviation → blocking, cite the ID.
├─ Violates a recorded project decision → blocking, cite the decision.
├─ Violates a SHOULD → should fix, unless the author gives a reason that holds.
├─ Would I only let it through with a comment? → should fix or suggestion.
└─ I would have written it differently → suggestion, or leave it out.

How deep should the review go?
├─ Small change, low-risk area → full read, run the nearest tests.
├─ Touches authentication, payments, permissions, migrations, money arithmetic,
│  concurrency → full read plus the callers, run it, try to break it.
└─ Too large to hold in mind (many hundreds of changed lines, several purposes)
   → say so; review what can be reviewed well; mark the verdict partial;
     suggest a split.
```

## 7. Recommended Examples

A verified finding, with consequence, rule and fix:

```text
Blocking — invoices/application/invoice-service.ts:72
`for (const order of orders) { await this.customers.findById(order.customerId) }`
runs one query per order. `orders` comes from findAllForMonth() (line 60), which is
unbounded; for the 14 000 orders of last month that is 14 001 queries per export.
Checked: findById has no caching or batching (customers.repository.ts:18).
Rule: PERF-03, PERF-04. Fix: page the orders and load customers with findByIds().
```

An unverified concern, worded honestly:

```text
Question — payments/refund-payment.job.ts:24
The gateway call has no idempotency key. If the job is retried after a timeout, could the
customer be refunded twice? I could not confirm whether the gateway deduplicates refunds
by payment ID. If it does not, this is blocking (BGJOB-01).
```

A response to feedback that does not hold:

```text
Re: "wrap OrderRepository in an interface for testability" — not applied. The profile
records that this project uses the ORM repositories directly and tests them against a
real database (integration tests in orders/tests). An interface would have one
implementation and no second in sight. Happy to revisit if that decision changes.
```

## 8. Anti-Patterns

```text
# Incorrect: a review nobody can act on.
"Overall looks good! A few thoughts: consider improving error handling. Some naming could
be better. There might be a security issue with the order lookup. Maybe add more tests.
I'd personally use a repository pattern here. LGTM."
```

No locations, no consequences, no severities, an unverified "might be" about security buried among style remarks, a preference presented as a finding, and an approval on top (CRWF-03, CRWF-04, CRWF-05, CRWF-08).

Other anti-patterns:

- **Style first.** Fifteen formatting remarks, and the missing ownership check on line 48 unnoticed.
- **Reviewing the description, not the diff** (CRWF-10).
- **"CI is green, approved."** CI checks what the tests check; a missing test passes CI.
- **The confident false positive.** "This will throw on null" when the validator two layers up rejects null (CRWF-05).
- **The rewrite.** The reviewer pushes a commit restructuring the change to their taste (CRWF-09).
- **Scope inflation.** "While you are here, refactor the whole service" (CRWF-11).
- **Flagging a recorded deviation** as a violation because the profile was not read.
- **Performative agreement.** "Great catch, fixed!" applied to feedback that was wrong, breaking working code (CRWF-07).
- **Silent partial application.** Fixing four of six points and not mentioning the other two.

## 9. Exceptions

- When the user explicitly asks the reviewer to fix what it finds, CRWF-09 does not apply; the fixes follow [implementation-workflow](./implementation-workflow.md) and are listed in the report.
- A requested narrow review ("only check the migration") is done at that scope and labelled as such in the verdict.
- When the code cannot be run in the review environment, the report says so; static reading is still a valid review if labelled.
- Generated files, lockfiles and vendored code are checked for *why* they changed, not line by line.

## 10. Verification Checklist

- [ ] The intent of the change was established, or its absence stated.
- [ ] The whole diff was read, with surrounding code where needed.
- [ ] Tests and static checks were run, or the report says they were not.
- [ ] Correctness, security and data integrity were examined before design and style.
- [ ] Every finding has location, problem, consequence, severity, and a rule ID where one applies.
- [ ] Every finding stated as fact was verified; the rest are worded as questions.
- [ ] No finding rests on personal preference alone; recorded project decisions were respected.
- [ ] The report states what was and was not checked, and gives a clear verdict.
- [ ] The change under review was not modified unless that was requested.
- [ ] For feedback received: each point was evaluated, then fixed or answered; checks were re-run.
