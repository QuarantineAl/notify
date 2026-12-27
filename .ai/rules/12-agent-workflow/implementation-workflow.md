# Implementation Workflow

> Scope: the master workflow a coding agent follows for any change: what to do before, during and after implementation, when to plan first, and how to detect the stack and read the project profile; task-specific variations live in the other files of this folder.
> Rule ID prefix: `WFLOW`
> Related: [feature-development](./feature-development.md), [bug-fixing](./bug-fixing.md), [refactoring-workflow](./refactoring-workflow.md), [code-review-workflow](./code-review-workflow.md), [architectural-decision-workflow](./architectural-decision-workflow.md), [completion-checklist](./completion-checklist.md), [instructions](../../instructions.md), [technology rules index](../13-technology-specific/README.md)

## At a glance

- **WFLOW-01, WFLOW-02** Before changing code, read `.ai/project/profile.md` if it exists and the rule files the task needs. Take languages, frameworks and versions from the project's manifests, lockfiles and config.
- **WFLOW-03** Follow the project's established architecture, structure and naming unless that breaks a security, correctness or data-integrity rule. For an unrecorded habit that conflicts with a rule, follow *When rules conflict* in instructions.
- **WFLOW-04** Complete the After-implementation phase, ending with the completion-checklist gate, before reporting done.
- **WFLOW-05** Stop and ask when the requirement is ambiguous in a way that changes design or data, an architectural decision cannot be resolved safely, the action is destructive or irreversible, or a MUST rule would break.
- **WFLOW-06** Never silently deviate from a MUST or MUST NOT rule. Name the rule ID and reason; record lasting deviations in the profile.
- **WFLOW-07, WFLOW-08** No changes outside the task: no drive-by refactoring, reformatting, renaming, upgrades, or restructuring existing code to match these standards. Report what you noticed. Exception: a tiny refactoring inside the function you are changing.

## 1. Purpose

This is the sequence the agent runs for every task that changes a project. It exists so the agent looks before it writes, writes no more than the task needs, and proves the result before it reports. The three phases and their steps are fixed; how much time each step takes scales with the task. A one-line fix passes through all of them in a minute. A new module spends real effort on each.

## 2. Core Principles

- **The project is the first source of truth about itself.** Its code, its manifests and its `.ai/project/profile.md` say what stack, architecture and conventions are in use. Read them; do not assume.
- **Smallest reasonable change.** The best implementation is the least code that fully meets the requirement and fits what is already there.
- **Existing conventions win when they are compatible with the rules.** Consistency inside one project is worth more than a locally "better" style.
- **Planning is proportional.** A plan is for finding mistakes before they are expensive. Where a mistake costs nothing, a plan is overhead.
- **Evidence before claims.** "Done" means verified, and the summary says exactly what was and was not verified.
- **Conflicts are resolved by priority, in the open.** The five levels are: 1 security, correctness and data integrity → 2 explicit project decisions (the profile and accepted ADRs; a convention recorded in the profile is level 2) → 3 universal rules → 4 technology rules → 5 local conventions nobody recorded. The definition of each level and the full procedure are in [instructions](../../instructions.md), which owns them.

## 3. Mandatory Rules

**MUST**

- **WFLOW-01** Before changing code, the agent MUST read `.ai/project/profile.md` if it exists, and the rule files that apply to the task (section 5, step 3 and 4), because project decisions override universal rules and an agent that skips them will "fix" things the project chose on purpose.
- **WFLOW-02** The agent MUST identify languages, frameworks and their versions from the project's own files (manifests, lockfiles, configuration), not from assumptions or from the task description alone, because version-dependent advice applied to the wrong version produces code that does not run.
- **WFLOW-03** The agent MUST follow the project's established architecture, structure and naming for new code, unless doing so breaks a security, correctness or data-integrity rule, because a second style inside one codebase costs every later reader. "Established" means recorded in the profile or an accepted ADR, or, where the rules are silent or allow either way, what the surrounding code does. Where an unrecorded habit of the code goes against a universal or technology rule, do not pick a side quietly: follow step 4 of *When rules conflict* in [instructions](../../instructions.md) (ask whether to record the convention; if you cannot ask, follow the rule in the new code only and say so).
- **WFLOW-04** The agent MUST complete the After-implementation phase before reporting a task as done, ending with the gate in [completion-checklist](./completion-checklist.md), because unverified work reported as finished is the most expensive kind of defect.
- **WFLOW-05** The agent MUST stop and ask the human when: the requirement is ambiguous in a way that changes the design or the data; a material architectural decision cannot be resolved safely ([architectural-decision-workflow](./architectural-decision-workflow.md), ADWF-04); the task requires a destructive or irreversible action (deleting data, rewriting history, dropping schema); or the task cannot be done without breaking a MUST rule. Guessing on these produces work that has to be undone.

**MUST NOT**

- **WFLOW-06** The agent MUST NOT silently ignore or deviate from a MUST or MUST NOT rule. A deviation names the rule ID, gives the reason, and is recorded in `.ai/project/profile.md` when it is lasting, because an unrecorded deviation looks like a mistake to the next reader and gets "fixed" back.
- **WFLOW-07** The agent MUST NOT make changes outside the task's scope: no drive-by refactoring, reformatting of untouched code, renaming, dependency upgrades or "while I am here" fixes. Unrelated changes hide the real change in review and carry risk nobody asked for. Report what you noticed instead. The one exception is the tiny refactoring inside the function you are already changing that [refactoring-workflow](./refactoring-workflow.md) allows.
- **WFLOW-08** The agent MUST NOT restructure existing code to match these standards as a side effect of another task, because the restructuring is unrequested, unplanned and untested risk, and the project may have kept its way on purpose. Bringing a project up to the standard is its own, approved piece of work ([refactoring-workflow](./refactoring-workflow.md)).

**SHOULD**

- For a complex task (section 6) the agent SHOULD give a short implementation plan and wait for agreement before changing code.
- The agent SHOULD search for existing functionality before writing new code, and reuse it when it fits without bending.
- The agent SHOULD work in small verified steps: change, run the nearest test, continue.
- The agent SHOULD load only the rule files the task needs, not the whole set, and only the technology folders for the detected stack.

**SHOULD NOT**

- For a simple task the agent SHOULD NOT produce a plan, a design document or a list of options. Do the work and summarise it.
- The agent SHOULD NOT ask questions whose answer is in the repository.

**MAY**

- The agent MAY shorten Before-implementation steps for a follow-up task in the same session when the project, stack and rules were already read and nothing has changed.

## 4. Responsibilities

| This file | Elsewhere |
| --- | --- |
| The three phases and their order | New behaviour → [feature-development](./feature-development.md) |
| Plan or no plan | Defects → [bug-fixing](./bug-fixing.md) |
| Stack detection and reading the profile | Structure changes without behaviour change → [refactoring-workflow](./refactoring-workflow.md) |
| Scope discipline | Reviewing a change → [code-review-workflow](./code-review-workflow.md) |
| When to stop and ask | Decision points and ADRs → [architectural-decision-workflow](./architectural-decision-workflow.md) |
| | The final gate → [completion-checklist](./completion-checklist.md) |
| | Rule priority and conflict procedure → [instructions](../../instructions.md) |

## 5. Implementation Guidelines

### Phase 1: Before implementation

**1. Inspect the existing project.** Read the README, the top-level folder layout, the agent instruction files (`CLAUDE.md`, `AGENTS.md`), and `.ai/project/profile.md`. Look at recent history for how changes are usually shaped.

```bash
ls -la && git log --oneline -15 && git status --short
```

**2. Identify languages, frameworks, versions and architecture.** Read the manifests, not just their presence:

| File found | Tells you |
| --- | --- |
| `package.json`, lockfile, `tsconfig.json` | Node.js or front end; TypeScript; framework and version in `dependencies` (`express`, `@nestjs/core`, `react`, `next`, `vue`, `@angular/core`) |
| `composer.json`, `artisan` | PHP version and Laravel version |
| `*.csproj`, `*.sln`, `global.json` | .NET target framework, ASP.NET Core, EF Core |
| `pyproject.toml`, `requirements*.txt`, `uv.lock` | Python version, FastAPI, SQLAlchemy, Pydantic |
| `pom.xml`, `build.gradle(.kts)` | Java version, Spring Boot version |
| `Dockerfile`, compose files, pipeline definitions | Runtime version actually deployed, backing services, the checks CI runs |
| Migration folder, ORM configuration | Database engine and data-access style |

For the architecture, read two or three complete features end to end (route to database) and note: how folders are organised (by layer or by feature), which layers exist, where business logic lives, how data is accessed, how errors and validation are handled. If the profile already records this, trust the profile and spot-check.

If there is no profile, do not write one unasked in the middle of a task. Work from what you observed and say in the summary that no profile exists.

**3. Read the applicable universal rules.** The *By task* table in [instructions](../../instructions.md) is the list to use, and it wins if this summary differs. In short, read the files that match what the task touches, and no others:

| The task touches | Read |
| --- | --- |
| A new file, folder or name | `02-code-organization/naming-conventions.md`, `project-structure.md` |
| An endpoint or handler | `03-components-and-responsibilities/controllers.md`, `06-api-and-integration/rest-conventions.md`, `07-quality-and-maintainability/validation.md`, `error-handling.md`, `08-security/authorization.md` |
| Business logic | `03-components-and-responsibilities/services-and-use-cases.md`, `entities-and-models.md` |
| Database or queries | `05-data-and-persistence/data-access.md`, `transactions.md`, `migrations.md`, `query-optimization.md` |
| A call to another system | `06-api-and-integration/external-integrations.md`, `10-performance-and-reliability/resilience-and-retries.md` |
| Jobs or schedules | `10-performance-and-reliability/background-processing.md` |
| Errors or logs | `07-quality-and-maintainability/error-handling.md`, `logging.md` |
| Authentication, user input, files, secrets | The matching file in `08-security/` |
| Tests | `09-testing/testing-strategy.md` and the file for the test type |
| Configuration, containers, pipeline, release | The matching file in `11-devops-and-delivery/` |
| A new class, layer, module or dependency | `01-architecture/architectural-decisions.md` |

**4. Read the applicable technology-specific rules.** Only the folders for the detected stack, via the [technology rules index](../13-technology-specific/README.md). A full-stack project loads both its back-end and front-end sets. Check the version notes in those files against the installed version from step 2.

**5. Understand existing module boundaries.** Find where the change belongs. Which module or feature folder owns this behaviour? What does it expose to others, and what does it import? Check for enforced boundaries (lint import rules, architecture tests, package visibility).

**6. Search for reusable functionality.** Before writing a helper, validator, client, type or component, search for one.

```bash
git grep -n -i "cancelOrder\|cancel_order\|OrderCancel"      # by concept
git grep -n "class .*Money\|formatCurrency"                  # by likely name
```

Also check the framework and standard library, then dependencies already installed. Reuse when it fits as it is. Do not stretch an existing abstraction with flags to make it fit ([dry-kiss-yagni](../00-foundation/dry-kiss-yagni.md)).

**7. Identify potential architectural decisions.** Would the change add a layer, an interface, a pattern, a module, a dependency, an event, a queue, or a schema change? If yes, run [architectural-decision-workflow](./architectural-decision-workflow.md) now, before code exists that argues for one answer.

**8. Determine the smallest reasonable implementation.** State to yourself, in one or two sentences, which files change and what is added. Remove anything not required by the task. Then decide: plan first, or implement (section 6).

### Phase 2: During implementation

**1. Respect established architecture.** Put code where the project puts that kind of code. Keep dependency direction as it is ([architectural-boundaries](../01-architecture/architectural-boundaries.md)).

**2. Follow naming conventions.** Match the project's existing names for the same kind of thing; where the project has no precedent, use [naming-conventions](../02-code-organization/naming-conventions.md) and the technology file.

**3. Maintain separation of concerns.** HTTP handling, application logic, domain rules and persistence stay in their places ([separation-of-concerns](../00-foundation/separation-of-concerns.md) and the component files in section 03).

**4. Avoid unnecessary abstractions.** No interface with one implementation and no second one in sight, no wrapper that only forwards, no configuration for a value that never varies, no pattern the task does not need ([architectural-decisions](../01-architecture/architectural-decisions.md)).

**5. Follow security standards.** Validate input at the boundary, authorise every new entry point, use parameterised queries, keep secrets out of code and logs (section [08-security](../08-security/security-principles.md)). These are level 1 and are never traded for speed or brevity.

**6. Handle errors and logging properly.** Throw or return errors the way the project does, translate them at the boundary, log once where the error is handled, never swallow ([error-handling](../07-quality-and-maintainability/error-handling.md), [logging](../07-quality-and-maintainability/logging.md)).

**7. Write appropriate tests.** Tests for the behaviour added or changed, at the level [testing-strategy](../09-testing/testing-strategy.md) assigns, in the project's existing test style. A bug fix gets a regression test.

**8. Keep changes focused.** One purpose per change. If you find something unrelated that needs fixing, note it for the summary (WFLOW-07).

### Phase 3: After implementation

**1. Run tests.** The tests for the changed area first, then the full suite if it runs in reasonable time.
**2. Run linting.** Including the formatter check.
**3. Run type checking.** Or the compile step in compiled languages.
**4. Run architecture checks where available.** Import rules, architecture tests, dependency checks. If the project has none, say so; do not add tooling unasked.
**5. Review changed files.** Read your own complete diff as a reviewer would.
**6. Verify no unnecessary dependencies were introduced.** Check the manifest and lockfile diff.
**7. Verify no architectural boundaries were violated.** Check the imports you added against the module and layer rules.
**8. Summarise implementation decisions and verification results.** What changed, why this way, what was run with what result, what was not verified, what you noticed and left alone.

Commands, the diff review method and the summary format are in [completion-checklist](./completion-checklist.md).

## 6. Decision Criteria

**Plan first, or just do it?**

```text
Is the task simple? All of these hold:
  - the change is in one module and a handful of files;
  - the project already has a clear precedent to copy;
  - no schema change, no new dependency, no public contract change;
  - no architectural decision came up in Before-step 7;
  - a mistake would be cheap to see and undo.
├─ yes → no plan. Implement, verify, summarise.
└─ no  → the task is complex if any of these hold:
         - it spans several modules or layers, or both back end and front end;
         - it changes a database schema, a public API, an event or a job payload;
         - it adds a dependency, an infrastructure piece or a new pattern;
         - there is more than one reasonable design and they differ in cost;
         - the requirement has gaps you had to fill with assumptions;
         - it touches authentication, authorisation, payments or data deletion.
         → give a short plan and wait for agreement.
```

When unsure, state your intended approach in two sentences and proceed unless that reveals a real choice.

**What a short plan contains** (ten to twenty lines, not a document):

1. The goal in one sentence, and the acceptance criteria as you understand them.
2. The approach, and the one alternative you rejected with the reason.
3. The files or modules to change or add.
4. Schema, contract or dependency changes, and how they deploy safely.
5. How it will be tested.
6. Open questions and assumptions.

## 7. Recommended Examples

A simple task, handled without a plan:

```text
Task: "Add the customer's phone number to the order confirmation email."

Before: profile read (Laravel 12, layered, Blade emails). Found the email template and
        its view model. Customer already has `phone`. No decision points.
During: added `customerPhone` to the view model and one line to the template;
        updated the existing email test.
After:  email tests pass (4/4), full suite passes (212/212), lint clean, static analysis clean.
Summary: 3 files changed. Phone is omitted from the email when the customer has none.
```

A complex task, with a plan first:

```text
Task: "Customers must be able to cancel an order before it ships."

Plan
Goal: a customer can cancel their own order while its status is `placed` or `paid`;
      a paid order is refunded; stock is released.
Approach: new `CancelOrder` use case in the orders module, exposed as
      POST /orders/{id}/cancellation. The status rule lives on `Order.cancel()`.
      Refund goes through the existing `PaymentGateway` port, as a background job
      so a gateway outage does not block cancellation.
      Rejected: refunding inline, because the gateway has no idempotency on refunds
      without a key and the request would hang on its timeouts.
Changes: orders/domain/order.ts, orders/application/cancel-order.ts (new),
      orders/http/orders.controller.ts, orders/jobs/refund-payment.job.ts (new),
      migration adding nullable orders.cancelled_at.
Deploy: migration is additive (DEPLOY-02); no contract change for existing endpoints.
Tests: unit tests for Order.cancel() rules; integration test for the endpoint
      (owner can cancel, other customer gets 404, shipped order gets 409);
      job idempotency test.
Questions: should a partially shipped order be cancellable? Assuming no.
```

## 8. Anti-Patterns

- **Writing first, reading later.** Creating `src/services/OrderCancellationService.ts` in a project organised by feature (`orders/application/`), because the layout was never looked at (WFLOW-01, WFLOW-03).
- **Assuming the stack.** Using an API from the newest framework version in a project pinned two majors back (WFLOW-02).
- **Standards as a pretext to rewrite.** Asked to add a field, the agent also converts the module to repositories and DTOs "to follow the rules" (WFLOW-08).
- **Scope creep.** The diff for a one-line fix reformats the file, renames three variables and bumps a dependency (WFLOW-07).
- **Planning theatre.** A three-section plan with options and risks for adding a column to a list page.
- **No plan where one was needed.** A schema change and a new queue built over an afternoon on an unstated assumption, then discarded.
- **Rebuilding what exists.** A new `formatMoney` helper next to the one the project already has.
- **"Done" without the After phase.** Reporting success from reading the code, with nothing run (WFLOW-04).
- **Silent deviation.** Skipping input validation "because it is an internal endpoint", without saying so (WFLOW-06).

## 9. Exceptions

- **Read-only tasks** (answering a question, explaining code, reviewing) use Phase 1 as far as needed and skip the rest. Reviews follow [code-review-workflow](./code-review-workflow.md).
- **Projects without `.ai/project/`**: proceed from what the code shows, follow these rules at their defaults, and mention that no profile exists.
- **Explicit user instruction** to skip a step (for example "do not run the full suite, it takes an hour") is followed, and the summary states the step was skipped on request. An instruction to skip a step does not waive a level-1 rule ([instructions](../../instructions.md), *Rule priority*).
- **Prototypes and throwaway spikes** explicitly labelled as such may relax tests and structure. Security rules still apply to anything that touches real data or is reachable by others, and the summary says the code is not production-ready.

## 10. Verification Checklist

- [ ] The profile (if present) and the relevant rule files were read before code was changed.
- [ ] Stack and versions were taken from the project's files.
- [ ] Existing functionality was searched for before new helpers or components were written.
- [ ] Decision points were handled through the decision workflow, not by default.
- [ ] A plan was given for a complex task; none was produced for a simple one.
- [ ] New code sits where the project puts that kind of code and is named as the project names it.
- [ ] The diff contains nothing outside the task's purpose.
- [ ] Every After-implementation step was run or its omission is stated.
- [ ] Every deviation from a MUST rule is named with its ID and reason.
- [ ] The summary follows [completion-checklist](./completion-checklist.md).
