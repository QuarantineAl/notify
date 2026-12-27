# Completion Checklist

> Scope: the final gate an agent passes before it reports any code change as done: tests, lint, type check, architecture checks, diff review, dependency and boundary checks, and an honest summary; the workflow leading up to it is in implementation-workflow.
> Rule ID prefix: `DONE`
> Related: [implementation-workflow](./implementation-workflow.md), [code-review-workflow](./code-review-workflow.md), [ci-cd](../11-devops-and-delivery/ci-cd.md), [dependency-management](../01-architecture/dependency-management.md), [architectural-boundaries](../01-architecture/architectural-boundaries.md), [testing-strategy](../09-testing/testing-strategy.md), [dependency-security](../08-security/dependency-security.md)

## At a glance

- **DONE-01, DONE-02, DONE-03** After the final edit run the tests covering the change (full suite if reasonably fast), the linter and formatter check, and the whole-project type check or compile. Read the results.
- **DONE-04, DONE-07** Run the project's architecture checks, or check boundaries by hand and say none exist. Added imports never cross layer or module boundaries.
- **DONE-05, DONE-06** Read your complete diff for out-of-scope changes, debug output, commented-out code, temp files, secrets, placeholders and `TODO`s. Every added or upgraded dependency is needed and correctly placed.
- **DONE-08, DONE-14** The summary states truthfully what changed and why, decisions, each check run with its result, checks not run and why, what is unverified, and known issues. List a check skipped at the user's request under "not run, at the user's request".
- **DONE-09** When a check fails, determine whether your change caused it (check the base revision). Fix what you caused; report pre-existing failures separately.
- **DONE-10, DONE-11** Never claim a check passed that was not run after the last edit, or not read. Never weaken a check to pass: no skipped tests, loosened assertions, suppressions, lowered thresholds or excluded files.
- **DONE-12** Never report done while a check you broke fails or requested work is missing. Report it as incomplete.
- **DONE-13** Never commit, push, open a PR, deploy or run migrations against shared environments to "finish" unless requested.

## 1. Purpose

"Done" is a claim. This file defines the evidence the agent must have before making it, and the form in which the agent reports what it has and has not verified. It is the After-implementation phase of [implementation-workflow](./implementation-workflow.md) in executable detail. It applies to every task that changes files in a project, scaled to the change: a one-line fix runs the same gate, just faster.

## 2. Core Principles

- **Evidence before claims.** A check counts only if it was run after the last edit, in this session, and its output was read.
- **The checks exist to find problems, not to be passed.** Making a check pass by weakening it defeats the reason it exists.
- **Your own diff deserves a reviewer.** Most defects an agent ships are visible in its own diff to anyone who reads it once from top to bottom.
- **An honest "not verified" is worth more than an optimistic "done".** The human can act on a known gap. They cannot act on one that was hidden.
- **Use what the project has.** The gate runs the project's own checks. It does not install new tooling to have something to run.

## 3. Mandatory Rules

**MUST**

- **DONE-01** The agent MUST run the automated tests that cover the changed code, and the full suite when it completes in reasonable time, after the final edit, and read the result. Tests that were run before the last change say nothing about the code as it now stands.
- **DONE-02** The agent MUST run the project's linter and formatter check on the changed files (or the whole project where that is the project's command) and fix what they report in the files it changed, because CI will reject the change otherwise and style noise hides real findings.
- **DONE-03** In a typed or compiled codebase, the agent MUST run the type check or compile step for the whole affected project, not only the edited files, because a signature change breaks callers in files that were never opened.
- **DONE-04** Where the project has architecture checks (import or dependency rules in the linter, architecture tests, module-boundary tools), the agent MUST run them. Where it has none, the agent MUST check the boundaries by hand (DONE-07) and say that no automated check exists, because a boundary violation compiles and passes tests, so nothing else will catch it.
- **DONE-05** The agent MUST read its complete diff, including new and deleted files, before reporting, checking for: changes outside the task's purpose, leftover debug output, commented-out code, temporary files, hard-coded secrets or credentials, placeholder values, and unfinished `TODO`s. These are the defects no test catches.
- **DONE-06** The agent MUST inspect the dependency manifest and lockfile diff and confirm that every added or upgraded dependency is needed for the task, was a deliberate choice ([dependency-management](../01-architecture/dependency-management.md)), and is placed correctly (runtime versus development). Dependencies arrive easily and stay for years, each one a security and upgrade cost.
- **DONE-07** The agent MUST confirm that the imports and calls it added respect the project's layer and module boundaries ([architectural-boundaries](../01-architecture/architectural-boundaries.md)): no inner layer importing an outer one, no module reaching into another's internals, no controller talking to the database where the project routes that through services. A boundary crossed once becomes the precedent for the next ten.
- **DONE-08** The final summary MUST state, truthfully: what changed and why; the decisions made; each check run with its actual result; each check not run and the reason; anything not verified (behaviour not exercised, environments not tested, assumptions made); and known remaining issues. The reader decides what to trust from this summary and has nothing else to go on.
- **DONE-09** When a check fails, the agent MUST determine whether the failure was caused by its change or existed before (run the check on the base revision or the untouched state), fix the ones it caused, and report the pre-existing ones separately. Blaming or absorbing failures without checking either hides a regression or expands the task.

- **DONE-14** A check skipped at the user's request MUST be listed in the summary under "not run, at the user's request", because a reader who sees no mention of the check assumes it ran and passed.

**MUST NOT**

- **DONE-10** The agent MUST NOT state or imply that a check passed when it was not run, was run before the last edit, was run on a subset while claiming the whole, or produced output that was not read. A false "all tests pass" is worse than no statement, because it stops anyone else from looking.
- **DONE-11** The agent MUST NOT make a check pass by weakening it: skipping or deleting a test, loosening an assertion, adding a lint or type suppression (`eslint-disable`, `@ts-ignore`, `any`, `# type: ignore`, `@SuppressWarnings`, `#pragma warning disable`), lowering a coverage or severity threshold, or excluding files from the check. If a suppression is truly correct, it is narrow, carries a comment with the reason, and is named in the summary.
- **DONE-12** The agent MUST NOT report the task as done while a check it caused to fail is still failing, or while part of the requested work is missing, because the reader acts on "done" and finds the gap later, at a worse time. Report it as incomplete, with what remains.
- **DONE-13** The agent MUST NOT commit, push, open a pull request, deploy or run migrations against shared environments as part of "finishing" unless that was requested. Completing the gate means the work is ready to hand over, not that it should be shipped.

**SHOULD**

- The agent SHOULD run the checks in the cheapest-first order (format, lint, types, targeted tests, full tests, build) and use the project's single verify command where one exists.
- The agent SHOULD exercise the changed behaviour for real once where practical (call the endpoint, run the command, load the page), in addition to the tests.
- The agent SHOULD run the build when the change touches build configuration, dependencies or anything the tests do not compile.
- The summary SHOULD be short: lead with the outcome, then evidence, then gaps.
- Things noticed but deliberately left alone SHOULD be listed as follow-ups.

**SHOULD NOT**

- The agent SHOULD NOT paste full logs into the summary. Give counts and the relevant lines.
- The agent SHOULD NOT add test, lint or architecture tooling to a project that lacks it as part of an unrelated task. Report the gap.

**MAY**

- For a documentation-only or comment-only change, the agent MAY reduce the gate to the diff review, link and format checks, and say so.
- When the user explicitly asks to skip a slow check, the agent MAY skip it (DONE-14 says how to report it).

## 4. Responsibilities

| This file | Elsewhere |
| --- | --- |
| Which checks must be run before "done" | What CI runs and in what order → [ci-cd](../11-devops-and-delivery/ci-cd.md) |
| How to review your own diff | Full review criteria → [code-reviews](../07-quality-and-maintainability/code-reviews.md) |
| Dependency and boundary confirmation | The rules being confirmed → [dependency-management](../01-architecture/dependency-management.md), [architectural-boundaries](../01-architecture/architectural-boundaries.md) |
| The shape of the final summary | Extra summary items per task type → [feature-development](./feature-development.md), [bug-fixing](./bug-fixing.md), [refactoring-workflow](./refactoring-workflow.md) |

## 5. Implementation Guidelines

**Find the project's commands first.** Look, in this order: the profile; the agent instruction files and README; the script section of the manifest (`package.json` scripts, Composer scripts, `Makefile`, `justfile`, task runner files); the CI pipeline definition, which shows exactly what will be enforced. Use those commands. The table below is the fallback when the project defines none.

| Check | Node.js / TypeScript | PHP / Laravel | .NET | Python | Java |
| --- | --- | --- | --- | --- | --- |
| 1. Tests | `npm test` (targeted: `npx vitest run orders`, `npx jest orders`) | `php artisan test` or `vendor/bin/phpunit` (`--filter Order`) | `dotnet test` (`--filter Order`) | `pytest` (`pytest tests/orders -q`) | `./mvnw test` (`-Dtest='Order*'`) or `./gradlew test` |
| 2. Lint / format | `npx eslint .` and `npx prettier --check .` | `vendor/bin/pint --test` | `dotnet format --verify-no-changes` | `ruff check .` and `ruff format --check .` | `./mvnw spotless:check` or Checkstyle task |
| 3. Type check / compile | `npx tsc --noEmit` | `vendor/bin/phpstan analyse` (or Psalm) | `dotnet build` | `mypy .` or `pyright` | `./mvnw -q compile` |
| 4. Architecture checks | ESLint import/boundary rules, dependency-cruiser | Deptrac, Pest or PHPUnit architecture tests | NetArchTest or ArchUnitNET tests | import-linter | ArchUnit tests, Spring Modulith verification |
| Build (when relevant) | `npm run build` | (asset build, if any) | `dotnet publish -c Release` | package or image build | `./mvnw package` |

**Step 1. Run tests.** Targeted tests during work; then the wider suite once at the end. Read the totals: passed, failed, skipped. A newly skipped test is a finding. If tests need services (a database), start them the way the project documents; if you cannot, that is "not verified", not "passed".

**Step 2. Run linting.** Auto-fix only in files you changed, so the diff does not fill with unrelated formatting.

**Step 3. Run type checking.** Whole project. Zero new errors. If the project already has type errors, compare the count before and after (DONE-09).

**Step 4. Run architecture checks where available.** If none exist, do DONE-07 by hand in step 7 and note it.

**Step 5. Review changed files.**

```bash
git status --short                 # every file touched, including untracked ones
git diff                           # unstaged changes
git diff --staged                  # staged changes
git diff --stat                    # does the size match the task?
```

Read every hunk. For each file ask: does this file belong to the task? For each hunk: is this line needed? Then scan for leftovers:

```bash
git diff | grep -nE '^\+.*(console\.log|var_dump|dd\(|print\(|debugger|TODO|FIXME|XXX)'
git diff | grep -nEi '^\+.*(password|secret|api[_-]?key|token)\s*[:=]'
git status --short | grep '^??'    # untracked files: intended, or scratch to delete?
```

A hit is a prompt to look, not proof of a problem.

**Step 6. Verify no unnecessary dependencies were introduced.**

```bash
git diff -- package.json composer.json '*.csproj' pyproject.toml requirements*.txt pom.xml build.gradle*
git diff --stat -- package-lock.json pnpm-lock.yaml yarn.lock composer.lock uv.lock poetry.lock
```

No manifest change expected and one appears: undo it. A lockfile changed without the manifest: find out why (an accidental install or upgrade) and revert unless intended. For each intended addition, the summary names it and why the existing dependencies or standard library were not enough.

**Step 7. Verify no architectural boundaries were violated.** List the imports you added:

```bash
git diff | grep -nE '^\+\s*(import |from .* import |use |using |require\()'
```

Check each against the project's direction of dependencies and module public interfaces. Typical violations: domain code importing the ORM or HTTP types; a file in `orders/` importing from `payments/internal/…`; a controller importing a database client; a shared module importing a feature module.

**Step 8. Summarise implementation decisions and verification results.** Use this shape:

```text
Outcome: <done | partly done | blocked> — one sentence on what now works.

Changes
- <file or area>: <what and why>

Decisions
- <choice made and the reason; rule IDs for any deviation>

Verification
- Tests: <command> → <n passed, n failed, n skipped>
- Lint / format: <command> → <result>
- Type check: <command> → <result>
- Architecture checks: <command → result | none in this project; imports checked by hand>
- Dependencies: <none added | added X because …>
- Manual check: <what was exercised, or "none">

Not verified
- <what was not run or could not be checked, and why>

Follow-ups noticed (not done)
- <item>
```

"Not verified" is never omitted. If everything was verified, it says "nothing outstanding" and that statement must be true.

## 6. Decision Criteria

```text
How much of the gate does this change need?
├─ Documentation or comments only → diff review; link/format check. Say so.
├─ Code change, any size → all eight steps. Small change = targeted tests plus
│   whole-project type check; full suite if it runs in a few minutes.
└─ Touches build config, dependencies, migrations, or shared types →
    all eight steps with the full suite and a build; apply migrations to a
    local or disposable database, never a shared one.

A check fails. Now what?
├─ Caused by my change → fix it, re-run from step 1.
├─ Pre-existing (fails on the base revision too) → do not fix as part of this
│   task unless asked; report it under Verification as pre-existing.
├─ Flaky (passes on re-run with no change) → report it as flaky; do not claim
│   a clean pass.
└─ Cannot be run here (missing service, credentials, platform) → "Not verified",
    with what is needed to run it.

Can I say "done"?
├─ All requested work present, my checks green, summary complete → done.
├─ Work complete but something could not be verified → "done, with unverified
│   items" and list them first.
└─ Anything requested is missing or a check I broke is red → not done. Say what remains.
```

## 7. Recommended Examples

```text
Outcome: done — customers can cancel their own unshipped orders; paid orders are refunded by a job.

Changes
- orders/domain/order.ts: Order.cancel() with the status rule.
- orders/application/cancel-order.ts (new): use case; releases stock in the same transaction.
- orders/http/orders.controller.ts: POST /orders/{id}/cancellation, 204 / 404 / 409.
- orders/jobs/refund-payment.job.ts (new): idempotent refund with the order ID as key.
- migrations/2026_12_09_add_cancelled_at_to_orders: nullable column, additive.

Decisions
- Refund runs as a background job, not inline, so a gateway outage does not block cancelling
  (agreed in the plan; ADR 0007 written, status proposed).
- A foreign order returns 404, not 403, to avoid confirming that the ID exists.

Verification
- Tests: `npm test` → 331 passed, 0 failed, 2 skipped (both skipped before this change).
- Lint / format: `npm run lint` → clean.
- Type check: `npx tsc --noEmit` → clean.
- Architecture checks: `npm run lint` includes the import-boundary rules → clean.
- Dependencies: none added.
- Manual check: cancelled a seeded paid order through the local API; status, stock and
  the queued refund job were as expected.

Not verified
- The refund against the real gateway sandbox: no sandbox credentials in this environment.
  The job was tested with the fake gateway only.
- Migration timing on production-size `orders` (additive nullable column; expected to be instant).

Follow-ups noticed (not done)
- OrderService.list has no pagination (PERF-03).
```

## 8. Anti-Patterns

```text
# Incorrect
"Implemented order cancellation. All tests pass and everything works as expected."
```

No command, no numbers, no statement of what was not checked. If the tests were last run before the final edit, it is also false (DONE-08, DONE-10).

```ts
// Incorrect: getting to green by weakening the checks.
it.skip('rejects cancelling a shipped order', () => { /* … */ });   // was failing

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const order = (await orders.findById(id)) as any;                    // type error "fixed"
```

Violates DONE-11. The failing test was reporting a real defect and the type error a real mismatch.

Other anti-patterns:

- **"Should work."** Reasoning about the code in place of running it (DONE-01, DONE-10).
- **Checking only the edited file.** The type check passes for `order.ts`; twelve callers no longer compile (DONE-03).
- **Never reading the diff.** A stray `console.log(customer)` and a scratch file `test2.ts` go out with the change (DONE-05).
- **The quiet dependency.** A utility library added for one function the language already has (DONE-06).
- **The shortcut import.** `invoices/` reads `orders/internal/order.entity` directly because it was quicker than using the module's interface (DONE-07).
- **Absorbing the red.** Twelve pre-existing failures "fixed" in an unrelated task, tripling the diff; or the opposite, dismissing a new failure as "probably flaky" without checking the base (DONE-09).
- **Partial work reported as complete.** Four of five acceptance criteria done, the fifth unmentioned (DONE-12).
- **Shipping as a flourish.** Committing and pushing, or running a migration on staging, when asked only to implement (DONE-13).
- **Tooling as a side project.** Installing a linter and reformatting the repository to have a lint step to run.

## 9. Exceptions

- **No test suite exists**: DONE-01 is replaced by exercising the change manually and describing exactly what was done; the summary states that the project has no automated tests. New behaviour still gets tests where the project's set-up allows adding one without building a framework.
- **Suite too slow to run in full**: run the targeted tests and whatever broader subset is practical; list the rest as "not run" and leave it to CI.
- **Environment cannot run a check** (no database, no credentials, wrong platform): state it under "Not verified" with what is needed. Do not substitute a claim.
- **Read-only tasks** (questions, reviews, analysis) change nothing and skip this gate; a review follows [code-review-workflow](./code-review-workflow.md).
- **A narrow, justified suppression** (a false positive in a tool, a third-party type that is wrong) is allowed with a comment and a line in the summary (DONE-11).

## 10. Verification Checklist

- [ ] Tests covering the change were run after the last edit; totals are in the summary.
- [ ] Lint and format checks are clean for the changed files.
- [ ] The whole-project type check or compile is clean, or new versus pre-existing errors are separated.
- [ ] Architecture checks were run, or boundaries were checked by hand and that is stated.
- [ ] The full diff was read; no debug output, commented-out code, scratch files, secrets or stray changes remain.
- [ ] The manifest and lockfile diffs contain only intended, justified dependency changes.
- [ ] Added imports respect layer and module boundaries.
- [ ] No test was skipped, deleted or weakened, and no suppression added without a stated reason.
- [ ] Failures were classified as caused, pre-existing or flaky, and reported accordingly.
- [ ] The summary has Outcome, Changes, Decisions, Verification, Not verified and Follow-ups, and every statement in it is true.
- [ ] Nothing was committed, pushed, deployed or migrated on a shared environment unless requested.
