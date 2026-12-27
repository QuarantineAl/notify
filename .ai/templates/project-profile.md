# Project profile: _project name_

> How to use this template: copy it to `.ai/project/profile.md`, replace every _italic placeholder_, delete example rows, and delete this note. Write "None" in a section that has nothing; do not delete sections. Fill it from what the code and the user actually say, never from guesses: put anything you could not confirm under **Open questions**.
>
> This file is the project's own layer on top of the engineering standards. What is recorded here is a project decision: it ranks above the universal and technology rules (see *Rule priority* in `.ai/instructions.md`), except that nothing here can override a security, correctness or data-integrity rule. An agent reads this file at the start of every task.

## 1. Standards

| | |
| --- | --- |
| Standards version installed | _0.1.0_ (same as `.ai/VERSION`) |
| Installed on | _YYYY-MM-DD_ |
| Installed by scenario | _follow-existing / refactor-existing / new-project / new-client_ |
| Rule set | _standard_ or _generated for client (name)_ |
| Last updated | _YYYY-MM-DD, from version x to y_ or _never_ |

## 2. Stack and versions

Versions come from manifests and lock files, not from memory.

| Part | Technology | Version | Where it lives |
| --- | --- | --- | --- |
| _Backend_ | _NestJS on Node.js_ | _NestJS 11, Node 24_ | _`apps/api`_ |
| _Frontend_ | _Next.js (App Router), React_ | _Next.js 16, React 19_ | _`apps/web`_ |
| _Database_ | _PostgreSQL_ | _17_ | |
| _ORM / data layer_ | _Prisma_ | _6_ | |
| _Test tools_ | _Jest, Playwright_ | | |
| _Package manager_ | _pnpm_ | _10_ | |
| _Other_ (queue, cache, search, auth provider) | | | |

## 3. Size and architecture

Size words are defined in the standards: **small** (one team, one deployable, mostly CRUD, few business rules), **medium** (real business rules, several feature areas, several integrations), **large** (many rules and invariants, several teams, long life).

- **Size:** _small / medium / large_ — _one sentence saying why_
- **Architecture:** _for example: layered MVC using framework conventions / modular monolith / modular monolith with Clean Architecture in `orders` and `payments`_
- **Modules or feature areas:** _`catalog`, `customers`, `orders`, `payments`, …_
- **Data access approach:** _direct ORM in services / repositories / query services for reads_ (see [data-access](../rules/05-data-and-persistence/data-access.md))
- **How a request flows:** _for example: route → controller → service → ORM model; controllers never touch the ORM_
- **Decisions (ADRs):** kept in _`.ai/project/decisions/`_ (the default; if the project already kept ADRs elsewhere, for example `docs/adr/`, name that location here and leave them there)
  - _`0001-modular-monolith.md` — Accepted_
- **Technical-debt register:** _`.ai/project/technical-debt.md`_ (the default; the file is created when the first item is recorded) or _the issue tracker label or file the project already uses_ (see [technical-debt](../rules/07-quality-and-maintainability/technical-debt.md))

## 4. Folder layout in use

The layout as it is, with a note per entry. New code goes where this says.

```text
src/
├── modules/
│   └── orders/          one folder per business area
│       ├── api/         controllers, request and response DTOs
│       ├── application/ use cases
│       ├── domain/      entities, domain errors
│       └── infra/       ORM models, repository implementations
├── shared/              code used by three or more modules
└── main.ts
tests/                   end-to-end tests; unit tests sit next to the code
```

## 5. Commands

The exact commands, run from the repository root unless noted. An agent runs these before saying a task is done. Write "none" where the project has no such check.

| Check | Command |
| --- | --- |
| Install dependencies | _`pnpm install`_ |
| Run tests | _`pnpm test`_ |
| Run one test file | _`pnpm test -- path/to/file`_ |
| Lint | _`pnpm lint`_ |
| Type check | _`pnpm typecheck`_ |
| Build | _`pnpm build`_ |
| Architecture checks | _`pnpm depcruise`_ or _none_ |
| Run locally | _`pnpm dev`_ |
| Create / run a migration | _`pnpm prisma migrate dev`_ |

## 6. Local conventions kept

Conventions this project already follows that differ from, or go beyond, the standards, and that we keep. Each row is a project decision. A convention seen in the code but not listed here is not one.

| # | Convention | Where it applies | Differs from (rule ID or file) | Recorded |
| --- | --- | --- | --- | --- |
| _1_ | _Database tables are singular (`order`, `order_line`)_ | _all tables_ | _database naming in `05-data-and-persistence/database-design.md`_ | _YYYY-MM-DD_ |
| _2_ | _Test files end in `.test.ts` and sit next to the source file_ | _`src/`_ | _none; the standards allow either_ | _YYYY-MM-DD_ |

## 7. Agreed deviations

Places where this project knowingly does not follow a MUST or MUST NOT, agreed with the user. One row per rule. A deviation from a security, correctness or data-integrity rule (level 1) cannot be recorded here; it goes under **Differences not adopted**.

| Rule ID | What is done instead | Reason | Scope | Date | Decided by |
| --- | --- | --- | --- | --- | --- |
| _`XXXX-00`_ | _what the project does_ | _why the rule does not fit here_ | _whole project, or the module or files it covers_ | _YYYY-MM-DD_ | _name or role_ |

## 8. Differences not adopted

Places where the existing code breaks a security, correctness or data-integrity rule. The local practice is **not** kept: new and changed code follows the rule, and the existing code is listed here so it is known and can be fixed. If the user, told the rule and the risk, decided to leave one in place, say who decided and when in the *What is wrong* column; it is still not a convention and new code does not copy it.

| Rule ID | Where | What is wrong | Risk |
| --- | --- | --- | --- |
| _`XXXX-00`_ | _`path/to/file`_ | _what the code does_ | _what can go wrong_ |

## 9. Rule files loaded for this stack

The technology folders installed under `rules/13-technology-specific/`, and which code each governs. The universal rules (`00` to `12`) always apply.

| Folder | Governs |
| --- | --- |
| _`backend/nodejs/`_ (general, typescript, nestjs) | _`apps/api`_ |
| _`frontend/javascript-and-typescript/`, `frontend/react/`, `frontend/nextjs/`_ | _`apps/web`_ |

Technologies in the project with no rule file: _none_, or _list them; the universal rules and the framework's official documentation apply_.

## 10. Things an agent must never do here

Project-specific hard limits, beyond the rules.

- _for example: never edit files under `src/generated/`; they are produced by the API client generator_
- _never run migrations against the shared staging database_

## 11. Open questions

Anything that could not be determined from the code or the user. Each is a question someone can answer; remove it when answered and record the answer in the right section.

- _Is the `legacy/` folder still deployed, or can it be ignored?_

---

## Client section

Fill this in only when the rule set was generated for a client from the intake questionnaire. Delete it otherwise.

### 12. Client and intake

| | |
| --- | --- |
| Client | _name_ |
| Questionnaire answered by | _name, role_ |
| Answers received | _YYYY-MM-DD_ |
| Attachments used | _style guide, `.editorconfig`, representative repo, or none_ |
| Rule set generated on | _YYYY-MM-DD_ from standards version _x.y.z_ |

### 13. Questionnaire answers

The client's answers, by question number, as given. This is the record the rule set was generated from; regenerating reads it.

| Q | Answer | Source |
| --- | --- | --- |
| _Q1.1_ | _answer text_ | _answered / from attached style guide / from sample repo_ |

### 14. Defaults not confirmed by client

Rules where the client gave no answer, so our default applies. Confirm these with the client; until then they are followed as written.

| Rule ID | Question left unanswered | Our default, in one line |
| --- | --- | --- |
| _`XXXX-00`_ | _Q5.4_ | _what the rule says_ |

### 15. To raise with the client

Answers that conflict with a security, correctness or data-integrity rule. They were **not** adopted; the generated rules keep our default.

| Q | Their answer | Rule it conflicts with | Why it was not adopted | What we propose instead |
| --- | --- | --- | --- | --- |
| _Q10.3_ | _what they said_ | _`XXXX-00`_ | _the risk_ | _the alternative_ |
