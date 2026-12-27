# Engineering standards (`.ai/`)

This folder holds the engineering rules a coding agent follows in this project: how to structure code, where each kind of code belongs, how to name things, how to handle data, errors, security and tests, and how to decide when a pattern is worth adding. The rules are written to keep a project as simple as its complexity allows.

The folder is a copy of a release of the central `engineering-standards` repository. `VERSION` says which release.

## What is in here

```text
.ai/
├── instructions.md    entry point for the agent: what to read, rule priority, conflicts
├── core.md            the rules agents most often break, in about 60 lines; read on every task
├── README.md          this file
├── VERSION            the standards release this copy came from (installed copies only)
├── rules/             the rules, in 14 numbered sections
├── templates/         documents to copy and fill in
└── project/           this project's own decisions (installed copies only)
    ├── profile.md     stack, size, architecture, commands, kept conventions, agreed deviations
    ├── decisions/     architecture decision records (ADRs), NNNN-short-title.md
    └── technical-debt.md   the debt register, when the project has no other place for it
```

The central repository ships no `VERSION` inside `.ai/` and no `project/` folder. Both are created when the standards are installed into a project.

### Rule sections

| Section | What it covers |
| --- | --- |
| [`rules/00-foundation`](./rules/00-foundation/) | The principles everything else follows from: SOLID, DRY, KISS, YAGNI, separation of concerns, clean code, managing complexity. |
| [`rules/01-architecture`](./rules/01-architecture/) | Architectural styles (layered and MVC, Clean and Hexagonal, modular monolith, microservices, DDD), boundaries, dependency direction, and the decision trees for "should I add a …?". |
| [`rules/02-code-organization`](./rules/02-code-organization/) | Project and folder structure, file layout, naming, modules, shared code. |
| [`rules/03-components-and-responsibilities`](./rules/03-components-and-responsibilities/) | What belongs in a controller, service, repository, entity, DTO, middleware, domain service, factory; dependency injection. |
| [`rules/04-design-patterns`](./rules/04-design-patterns/) | When to use and when not to use each pattern: strategy, adapter, decorator, events, specification, CQRS; common anti-patterns. |
| [`rules/05-data-and-persistence`](./rules/05-data-and-persistence/) | Database design, choosing a data-access approach, ORM use, queries, transactions and the unit of work, migrations, pagination, caching. |
| [`rules/06-api-and-integration`](./rules/06-api-and-integration/) | API design, REST conventions, contracts, versioning, external integrations, messaging and event-driven architecture, webhooks, idempotency. |
| [`rules/07-quality-and-maintainability`](./rules/07-quality-and-maintainability/) | Coding standards, error handling, logging, validation layers, documentation, refactoring, code reviews, technical debt. |
| [`rules/08-security`](./rules/08-security/) | Security principles, authentication, authorization, input validation, secrets, data protection, secure communication, dependency security. |
| [`rules/09-testing`](./rules/09-testing/) | Testing strategy, unit, integration and end-to-end tests, test doubles, test data, test organization. |
| [`rules/10-performance-and-reliability`](./rules/10-performance-and-reliability/) | Performance, scalability, concurrency, retries and timeouts, background processing, resource management. |
| [`rules/11-devops-and-delivery`](./rules/11-devops-and-delivery/) | Environments and configuration, CI/CD, deployment, containers, observability. |
| [`rules/12-agent-workflow`](./rules/12-agent-workflow/) | The steps an agent takes: implementing, deciding on architecture, fixing bugs, building features, refactoring, reviewing, and the completion checklist. |
| [`rules/13-technology-specific`](./rules/13-technology-specific/README.md) | Rules per stack. Backend: Node.js (TypeScript, Express, NestJS), PHP (Laravel), .NET (C#, ASP.NET Core), Python (FastAPI), Java (Spring Boot). Frontend: JavaScript and TypeScript, React, Next.js, Expo (React Native), Vue, Angular. An installed copy holds only the folders for the project's stack. |

Sections 00 to 12 are universal: they apply to every project and use TypeScript only as a neutral language for examples. Section 13 extends them for one technology and says so wherever it adapts a universal rule.

### Retired rule IDs

Files that covered the same topic were merged. A rule ID is never reused, so an old ID in a profile, an ADR or a code comment still has one meaning: the rule it points to here.

| Merged file | Now in | Old ID → rule that replaces it |
| --- | --- | --- |
| factory-pattern | [factories](./rules/03-components-and-responsibilities/factories.md) | FACTP-01 → FCT-01, FACTP-02 → FCT-06, FACTP-03 → FCT-02, FACTP-04 → FCT-07, FACTP-05 → FCT-04, FACTP-06 → FCT-03, FACTP-07 → FCT-05 |
| repository-pattern | [repositories](./rules/03-components-and-responsibilities/repositories.md) | REPOP-01 → REPO-01 and DACC-07, REPOP-02 → REPO-02, REPOP-03 → REPO-01, REPOP-04 → REPO-10, REPOP-05 → REPO-04, REPOP-06 → REPO-07, REPOP-07 → REPO-06, REPOP-08 → REPO-11, REPOP-09 → REPO-12 |
| unit-of-work | [transactions](./rules/05-data-and-persistence/transactions.md) | UOW-01 → TXN-01, UOW-02 → ORM-02, UOW-03 → TXN-13, UOW-04 → TXN-14, UOW-05 → TXN-15, UOW-06 → REPO-07, UOW-07 → TXN-09 |
| validators | [validation](./rules/07-quality-and-maintainability/validation.md) | VLDR-01 → VALID-01, VLDR-02 → VALID-06, VLDR-03 → VALID-11, VLDR-04 → VALID-02, VLDR-05 → VALID-05, VLDR-06 → VALID-08, VLDR-07 → VALID-03, VLDR-08 → VALID-12 |
| module-organization | [modular-monolith](./rules/01-architecture/modular-monolith.md) | MODORG-01 → MODMON-01, MODORG-02 → MODMON-01, MODORG-03 → MODMON-02 and MODMON-06, MODORG-04 → MODMON-09, MODORG-05 → MODMON-03, MODORG-06 → MODMON-04 |
| refactoring-workflow (rules only) | [refactoring](./rules/07-quality-and-maintainability/refactoring.md) | RFWF-01 → REFAC-01, RFWF-02 → REFAC-01, RFWF-03 → REFAC-02, RFWF-05 → REFAC-05, RFWF-06 → REFAC-06, RFWF-07 → REFAC-03, RFWF-08 → REFAC-07, RFWF-09 → REFAC-06, RFWF-10 → REFAC-04 |

### Templates

| Template | Use |
| --- | --- |
| [`rule-template.md`](./templates/rule-template.md) | The shape every rule file follows. Needed only when writing or generating rules. |
| [`project-profile.md`](./templates/project-profile.md) | Copied to `project/profile.md` when the standards are installed. |
| [`architecture-decision-record.md`](./templates/architecture-decision-record.md) | Copied to `project/decisions/NNNN-short-title.md` for each significant architectural decision. |
| [`feature-implementation-checklist.md`](./templates/feature-implementation-checklist.md) | Ticked through while building a feature. |
| [`code-review-checklist.md`](./templates/code-review-checklist.md) | Ticked through while reviewing a change. |

## How a rule file reads

Every rule file opens with an *At a glance* list, one short line per group of MUST rules that names every MUST and MUST NOT in the file, so an agent can read just the top of a file. Then come the same ten sections: Purpose, Core Principles, Mandatory Rules, Responsibilities, Implementation Guidelines, Decision Criteria, Recommended Examples, Anti-Patterns, Exceptions, Verification Checklist.

- **MUST / MUST NOT** — a reviewer would block the change. Each has a stable ID such as `CTRL-03` and a reason.
- **SHOULD / SHOULD NOT** — the default; skip it only for a stated reason. No ID.
- **MAY** — allowed when the stated condition holds.

Rule IDs are how deviations, gap reports and reviews point at a rule. They are never renumbered or reused.

## How an agent uses this folder

1. Start at [`instructions.md`](./instructions.md) on every task. It gives the short always-read list (which includes [`core.md`](./core.md)), a table from task to rule files, the priority order and what to do on a conflict.
2. Read `project/profile.md`. It says what this project is and where it has agreed to differ from the general rules.
3. Read only the rule files the task needs, plus the technology file for the code being touched. Do not load the whole tree. For most files the header and *At a glance* list are enough; read the whole file for the one or two at the centre of the change.
4. Follow the workflow in [`rules/12-agent-workflow/implementation-workflow.md`](./rules/12-agent-workflow/implementation-workflow.md).
5. When you cannot follow a MUST, say so and cite its ID. Never skip one silently.

## How a human uses this folder

- **To see what the agent was told:** read `instructions.md`, then `project/profile.md`.
- **To settle a question in review:** find the rule file for the topic, quote the rule ID.
- **To change how this project works:** edit `project/profile.md` (a kept convention or an agreed deviation, with a reason and date) or add an ADR under `project/decisions/`. That is the only place project-specific decisions go. A project that already kept ADRs or a debt list somewhere else before the install keeps them there, and the profile names the location.
- **To change a rule for everyone:** change it in the central `engineering-standards` repository and release a new version. Then update this copy.

## What `VERSION` means

`VERSION` holds the semantic version of the standards release this copy came from, for example `0.1.0`. It answers "which rules is this project on?" and lets an update compare the installed copy with a newer release.

- Patch (`0.1.0` → `0.1.1`): wording and example fixes; no rule changes meaning.
- Minor (`0.1.0` → `0.2.0`): rules or files added; existing MUST rules unchanged or loosened.
- Major (`1.0.0` → `2.0.0`): a MUST rule was added, tightened or removed in a way that can make compliant code non-compliant.

Before `1.0.0`, a minor release may also tighten rules; read the changelog.

## Never edit installed rule files

Do not change anything under `rules/` or `templates/`, or `instructions.md`, `core.md` and `README.md`, inside a project. An update replaces those files wholesale, so local edits would be lost, and until then the project would be following rules nobody else can see.

Everything specific to the project goes in `project/`, which an update never touches.

To update, re-run the scenario prompt that installed the standards. It compares versions and shows a diff before changing anything.

One exception: a rule set generated for a client from their questionnaire answers belongs to that client. It is updated by re-running the generation, not by copying a release over it. `project/profile.md` says when a copy is a generated client set.
