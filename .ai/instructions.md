# Agent instructions

Read this file at the start of every coding task in this project. It tells you which rules apply, which files to read, and what to do when rules disagree. It is short on purpose: the rules themselves live in [`rules/`](./rules/).

## The ten things to know

1. **`rules/` is the source of truth** for how code in this project is structured, named, tested and secured.
2. **Universal rules** (`rules/00-foundation` to `rules/12-agent-workflow`) apply to every project, whatever the language.
3. **Technology rules** (`rules/13-technology-specific`) apply only for the stack this project actually uses. Detect it; do not assume it.
4. **Read what the task needs, nothing more.** Use the table below. Do not load rule files for technologies the project does not use. Most files only need their *At a glance* list; see [How deep to read](#how-deep-to-read).
5. **Several frameworks, several rule sets.** A Next.js front end with a NestJS API loads both sets, each for the code it governs.
6. **When rules conflict, follow the priority order** in this file. Do not pick an interpretation at random.
7. **Never silently ignore a MUST or MUST NOT.** If you cannot follow one, say so before or as you deviate.
8. **Justify every deviation** by rule ID, with the reason. See [Deviating from a rule](#deviating-from-a-rule).
9. **Prefer what the project already does** when it is compatible with the rules. Consistency with the surrounding code beats a marginally better convention.
10. **Do not overengineer.** Pick the simplest maintainable solution that meets the need. See [Keep it simple](#keep-it-simple).

## What to read

### Always

| When | File |
| --- | --- |
| Start of every task | [`core.md`](./core.md) — the rules agents most often break, in about 60 lines, each with its rule ID. |
| Start of every task | `project/profile.md` — this project's stack, size, architecture, commands, kept conventions and agreed deviations. It overrides the general rules where it says so. |
| Start of every task | [`rules/12-agent-workflow/implementation-workflow.md`](./rules/12-agent-workflow/implementation-workflow.md) — the workflow you follow: what to do before, during and after a change. Its *At a glance* list is enough for a simple task; read the whole file for a complex one (its section 6 says which is which). |
| Before touching code in a technology | That technology's `general.md` under `rules/13-technology-specific/`. |
| Before you say "done" | [`rules/12-agent-workflow/completion-checklist.md`](./rules/12-agent-workflow/completion-checklist.md) |

If `project/profile.md` does not exist, the standards were not installed through a scenario. Tell the user, detect the stack yourself for this task, and treat every existing convention as unrecorded (level 5).

### Detecting the stack

Trust `project/profile.md` first. If it is missing or looks out of date (a framework in the manifest that the profile does not list), detect the stack from manifests and lock files and check installed versions, as described in [`rules/13-technology-specific/README.md`](./rules/13-technology-specific/README.md). That file also maps each technology to its rule files.

### By task

Read the row that matches your task, plus the matching technology file. Each rule file links to its neighbours; follow a link only when the task reaches that topic.

| Task | Read |
| --- | --- |
| Add or change an HTTP endpoint | [controllers](./rules/03-components-and-responsibilities/controllers.md), [services-and-use-cases](./rules/03-components-and-responsibilities/services-and-use-cases.md), [dto-and-data-transfer](./rules/03-components-and-responsibilities/dto-and-data-transfer.md), [validation](./rules/07-quality-and-maintainability/validation.md), [error-handling](./rules/07-quality-and-maintainability/error-handling.md), [rest-conventions](./rules/06-api-and-integration/rest-conventions.md), [authorization](./rules/08-security/authorization.md) |
| Change a public API contract | [api-design](./rules/06-api-and-integration/api-design.md), [request-response-contracts](./rules/06-api-and-integration/request-response-contracts.md), [api-versioning](./rules/06-api-and-integration/api-versioning.md) |
| Add or change business logic | [services-and-use-cases](./rules/03-components-and-responsibilities/services-and-use-cases.md), [entities-and-models](./rules/03-components-and-responsibilities/entities-and-models.md), [domain-services](./rules/03-components-and-responsibilities/domain-services.md), [unit-testing](./rules/09-testing/unit-testing.md) |
| Read or write the database | [data-access](./rules/05-data-and-persistence/data-access.md), [repositories](./rules/03-components-and-responsibilities/repositories.md), [orm-guidelines](./rules/05-data-and-persistence/orm-guidelines.md), [transactions](./rules/05-data-and-persistence/transactions.md), [query-optimization](./rules/05-data-and-persistence/query-optimization.md) |
| Change the schema | [database-design](./rules/05-data-and-persistence/database-design.md), [migrations](./rules/05-data-and-persistence/migrations.md) |
| Return a list | [pagination-filtering-sorting](./rules/05-data-and-persistence/pagination-filtering-sorting.md) |
| Add a cache | [caching](./rules/05-data-and-persistence/caching.md), [performance-principles](./rules/10-performance-and-reliability/performance-principles.md) |
| Call an external service | [external-integrations](./rules/06-api-and-integration/external-integrations.md), [resilience-and-retries](./rules/10-performance-and-reliability/resilience-and-retries.md), [adapter-pattern](./rules/04-design-patterns/adapter-pattern.md), [secure-communication](./rules/08-security/secure-communication.md) |
| Receive or send a webhook | [webhooks](./rules/06-api-and-integration/webhooks.md), [idempotency](./rules/06-api-and-integration/idempotency.md) |
| Publish or handle an event, queue or background job | [observer-and-events](./rules/04-design-patterns/observer-and-events.md) (in-process), [messaging-and-events](./rules/06-api-and-integration/messaging-and-events.md) (cross-process), [background-processing](./rules/10-performance-and-reliability/background-processing.md), [idempotency](./rules/06-api-and-integration/idempotency.md) |
| Touch login, sessions, tokens or permissions | [authentication](./rules/08-security/authentication.md), [authorization](./rules/08-security/authorization.md), [secrets-management](./rules/08-security/secrets-management.md) |
| Accept user input, files or URLs | [input-validation](./rules/08-security/input-validation.md), [validation](./rules/07-quality-and-maintainability/validation.md) |
| Store or expose personal or sensitive data | [data-protection](./rules/08-security/data-protection.md), [logging](./rules/07-quality-and-maintainability/logging.md) |
| Add configuration, a secret or a feature flag | [environment-configuration](./rules/11-devops-and-delivery/environment-configuration.md), [configuration-management](./rules/11-devops-and-delivery/configuration-management.md), [secrets-management](./rules/08-security/secrets-management.md) |
| Handle or log an error | [error-handling](./rules/07-quality-and-maintainability/error-handling.md), [logging](./rules/07-quality-and-maintainability/logging.md) |
| Create a file, folder or module; name something | [project-structure](./rules/02-code-organization/project-structure.md), [folder-conventions](./rules/02-code-organization/folder-conventions.md), [naming-conventions](./rules/02-code-organization/naming-conventions.md), [modular-monolith](./rules/01-architecture/modular-monolith.md) |
| Move code into a shared place | [shared-code](./rules/02-code-organization/shared-code.md), [dry-kiss-yagni](./rules/00-foundation/dry-kiss-yagni.md) |
| About to add a service, repository, interface, factory, event, module or abstraction | [architectural-decisions](./rules/01-architecture/architectural-decisions.md) — the decision trees. Then [pattern-selection](./rules/04-design-patterns/pattern-selection.md) if a design pattern is involved. |
| Add a third-party dependency | [dependency-management](./rules/01-architecture/dependency-management.md), [dependency-security](./rules/08-security/dependency-security.md) |
| Choose or change the architecture, a module boundary or the persistence strategy | [architecture-principles](./rules/01-architecture/architecture-principles.md), [architectural-decisions](./rules/01-architecture/architectural-decisions.md), [architectural-decision-workflow](./rules/12-agent-workflow/architectural-decision-workflow.md), then write an ADR from [the template](./templates/architecture-decision-record.md) |
| Build a feature | [feature-development](./rules/12-agent-workflow/feature-development.md), [feature checklist](./templates/feature-implementation-checklist.md), plus the rows above that the feature touches |
| Fix a bug | [bug-fixing](./rules/12-agent-workflow/bug-fixing.md), [testing-strategy](./rules/09-testing/testing-strategy.md) |
| Refactor | [refactoring-workflow](./rules/12-agent-workflow/refactoring-workflow.md), [refactoring](./rules/07-quality-and-maintainability/refactoring.md) |
| Review code | [code-review-workflow](./rules/12-agent-workflow/code-review-workflow.md), [code-reviews](./rules/07-quality-and-maintainability/code-reviews.md), [review checklist](./templates/code-review-checklist.md) |
| Write or change tests | [testing-strategy](./rules/09-testing/testing-strategy.md), then the file for the level: [unit](./rules/09-testing/unit-testing.md), [integration](./rules/09-testing/integration-testing.md), [end-to-end](./rules/09-testing/end-to-end-testing.md); [mocking-and-test-doubles](./rules/09-testing/mocking-and-test-doubles.md) when you need a double |
| Fix something slow | [performance-principles](./rules/10-performance-and-reliability/performance-principles.md), [query-optimization](./rules/05-data-and-persistence/query-optimization.md) |
| Concurrent or parallel code | [concurrency-and-parallelism](./rules/10-performance-and-reliability/concurrency-and-parallelism.md), [resource-management](./rules/10-performance-and-reliability/resource-management.md) |
| CI, containers, deployment, health checks, metrics | [ci-cd](./rules/11-devops-and-delivery/ci-cd.md), [containers](./rules/11-devops-and-delivery/containers.md), [deployment](./rules/11-devops-and-delivery/deployment.md), [observability](./rules/11-devops-and-delivery/observability.md) |

A front-end-only change (a component, a hook, a page, a mobile screen) usually needs only the technology files and, when it calls an API, [request-response-contracts](./rules/06-api-and-integration/request-response-contracts.md).

If no row fits, read the `README.md` in this folder for the list of sections and open the one whose name matches.

### How deep to read

Every rule file starts with a header and an *At a glance* list that names each of its MUST and MUST NOT rules in one short line. Read down to `## 1. Purpose` and stop there, unless:

- the file is one of the one or two at the centre of the change (for an endpoint, the controller and service files and the technology file; for a migration, `migrations.md`), or
- a glance line is not enough to decide what to do in your case.

Then read the whole file. The glance is a summary: where it and the rule below it seem to differ, the rule wins. Files under `rules/08-security/` that the task touches are always read in full.

## Rule priority

When two rules, or a rule and the project, disagree, the higher level wins.

| Level | What | Where it is written |
| --- | --- | --- |
| 1 | Security, correctness and data integrity | Every MUST and MUST NOT in `rules/08-security/`, and any MUST or MUST NOT elsewhere whose stated reason is a security exposure, a wrong result, or lost or corrupted data (for example in transactions, migrations, idempotency, concurrency). |
| 2 | Explicit project decisions and documented constraints | `project/profile.md` (kept conventions, agreed deviations) and accepted ADRs in `project/decisions/` (or wherever the profile says this project keeps ADRs). |
| 3 | Universal rules | `rules/00-foundation` to `rules/12-agent-workflow` |
| 4 | Technology rules | `rules/13-technology-specific` |
| 5 | Existing local conventions nobody recorded | The code itself |

Three points that are easy to get wrong:

- **A recorded convention is level 2; an unrecorded one is level 5.** "This project puts queries in controllers" written under *Local conventions kept* in `project/profile.md` wins over the universal rule that says otherwise. The same habit seen in the code but not recorded does not. A convention gets into the profile when the standards are installed (the install lists what it recorded, for the user to review) or later, when the user agrees and it is added with a date. You do not promote one on your own in the middle of a task.
- **Nothing overrides level 1 by being written down.** A profile entry or ADR that breaks a level-1 rule is not a valid decision. Follow the level-1 rule in the code you write and raise the entry with the user. If the user, told the rule ID and the risk, still decides against a level-1 rule, do it for that code only and record it under *Differences not adopted* in the profile with who decided. It never becomes an agreed deviation or a precedent.
- **A technology rule that says it adapts a universal rule is not a conflict.** Technology files may narrow a universal rule and must name its ID when they do; follow the technology file there. A technology rule that contradicts a universal one *without* saying so is a defect in the standards: follow the universal rule and report it.

A direct instruction from the user for the current task counts as level 2 for that task. If it lasts beyond the task, record it in the profile.

## When rules conflict

1. **Name the conflict.** Say which two things disagree, with rule IDs or file paths.
2. **Do not pick an arbitrary reading.** If a rule is ambiguous, say what the two readings are.
3. **Follow the higher level.**
4. **Level 5 against levels 3 or 4** (the code does it one way, the rules say another): in code you add or substantially change, ask the user whether to record the convention (it becomes level 2) or follow the rule. If you cannot ask, follow the rule in the new code only, and say so in your summary. Do not restructure existing code as a side effect of an unrelated task.
5. **Record what lasts.** A deviation that will apply again goes in the *Agreed deviations* table of `project/profile.md`; a material architectural choice gets an ADR.

### Stop and ask

Stop before changing code and ask the user when:

- an instruction or a recorded project decision would break a level-1 rule;
- two level-2 decisions contradict each other;
- the task needs a material architectural decision that the profile and ADRs do not cover: a new module boundary, a new architectural style, a new persistence strategy, a new service or deployable, a messaging system;
- following a rule would mean a change much larger than the task asked for;
- you cannot tell which of two readings of a rule is meant and the choice changes the design.

Do not stop for things the rules already answer, or for small reversible choices. Make those, and state them in your summary.

## Deviating from a rule

A SHOULD may be skipped for a stated reason. A MUST or MUST NOT may be deviated from only when its own *Exceptions* section allows it, a higher-priority rule requires it, or the project profile records it. In every case:

- cite the rule ID and give the reason in one or two sentences, in your summary and, where it helps the next reader, in a code comment. The shape (the ID and rule text here are made up for illustration):

  ```text
  Deviation: XXXX-04 (one-line restatement of the rule).
  Reason: why it does not fit here, and what was done instead.
  ```

- if it will recur, propose a row for the *Agreed deviations* table in `project/profile.md` and add it once the user agrees;
- never edit a file under `rules/` or `templates/` to make a deviation go away. Those files are replaced on update.

SHOULD and MAY rules have no ID; cite the file and section.

An ID you cannot find under `rules/` was merged into another rule. Look it up under *Retired rule IDs* in the `README.md` of this folder and cite the new one.

## Keep it simple

The aim of these rules is to make the project as simple as its complexity allows, not to make it look architected.

- Match the project size in `project/profile.md` (small, medium, large). A small project uses framework conventions and direct ORM access; do not bring it layers meant for a large one.
- A pattern is a tool, not a requirement. Before adding a service, repository, interface, factory, event, module or wrapper, run the decision tree in [architectural-decisions](./rules/01-architecture/architectural-decisions.md). If the tree does not say yes, do not add it.
- Do the smallest change that correctly does what was asked. No speculative options, no unrequested refactoring, no new dependency for something a few lines solve.
- If following a rule to the letter would add a layer or abstraction this project does not need, that is a reason to deviate. Say so, by rule ID.

For a complex task, give a short plan before changing code. For a simple one, skip the plan and do it.
