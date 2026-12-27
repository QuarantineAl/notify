# Folder Conventions

> Scope: rules for individual folders in any project structure: what the standard folder names mean, how deep to nest, when to create or split a folder, and where tests, configuration and generated code go. Choosing the overall strategy is in project-structure.
> Rule ID prefix: `FOLDER`
> Related: [project-structure](./project-structure.md), [modular-monolith](../01-architecture/modular-monolith.md), [file-organization](./file-organization.md), [naming-conventions](./naming-conventions.md), [shared-code](./shared-code.md)

## At a glance

- **FOLDER-01** Put a new file where the project already keeps that kind of file for that feature; check two or three sibling features first.
- **FOLDER-02** Folder names follow the language's and project's casing convention, and one project uses one casing for folders.
- **FOLDER-03** Generated code (ORM clients, API clients, compiled output) lives in a folder marked as generated and excluded from manual edits and linting.
- **FOLDER-04** Secrets and environment-specific files stay out of packaged or committed source folders. Only a placeholder example (`.env.example`) is committed.
- **FOLDER-05** No two folders with the same meaning at the same level (`utils/` and `helpers/`, `common/` and `shared/`). If the names differ in meaning here, write it in the profile.
- **FOLDER-06** Never create an empty folder or a placeholder file "for later".
- **Default:** Create a folder at three files, split it past about 15 to 20 (by sub-feature first), and stay within four levels below the source root.

## 1. Purpose

Once a project has a structure, the daily question is smaller: "which folder does this file go in, and do I need a new one?" This file answers it. It prevents three recurring problems: folders whose name does not say what is in them, trees so deep that every import is a maze, and the same kind of file living in three places.

## 2. Core Principles

- **A folder name is a promise.** Everything in `repositories/` is a repository; everything in `orders/` is about orders. A folder that needs a README to explain its contents has the wrong name.
- **One kind of thing has one home.** If order DTOs live in `orders/dto/` in one feature and `dto/orders/` in another, nobody can find anything by reasoning.
- **Folders are created by need.** A folder exists because several files need grouping, not because a diagram has a box with that name.
- **Flat until it hurts.** A flat folder of twelve well-named files is easier to scan than four subfolders of three.

## 3. Mandatory Rules

**MUST**

- **FOLDER-01** A new file MUST go in the folder where the project already keeps files of that kind for that feature, because readers and tools find code by pattern; check two or three sibling features before choosing.
- **FOLDER-02** Folder names MUST follow the casing convention of the language and the project (table in [naming-conventions](./naming-conventions.md), section 5.1), and one project MUST use one casing for folders, because mixed casing breaks imports on case-sensitive file systems (Linux CI) that work on case-insensitive ones (macOS, Windows).
- **FOLDER-03** Generated code (ORM clients, API clients, compiled output) MUST live in a folder that is clearly marked as generated and excluded from manual edits and linting, because hand edits there are silently lost on the next generation.
- **FOLDER-04** Secrets and environment-specific files MUST stay outside source folders that are packaged or committed; only an example file (`.env.example`) with placeholder values belongs in the repository, because a secret in the source tree ends up in version control and build artefacts. See [secrets-management](../08-security/secrets-management.md).

**MUST NOT**

- **FOLDER-05** A project MUST NOT have two folders with the same meaning at the same level (`utils/` and `helpers/`, `common/` and `shared/`, `models/` and `entities/` holding the same kind of class), because each new file then has two valid homes and the folders drift apart by accident. Keep one; when the two names mean different things in this project, write the difference in `.ai/project/profile.md`.
- **FOLDER-06** The agent MUST NOT create an empty folder or a folder with a placeholder file "for later", because empty structure states an intent nobody has confirmed and misleads the next reader about where code is.

**SHOULD**

- A folder SHOULD be created when at least three files belong in it. One or two files stay in the parent.
- A folder SHOULD be split when it passes roughly 15 to 20 files and a natural grouping exists. Split by sub-feature first (`orders/checkout/`, `orders/fulfilment/`), by technical role second.
- Folder names SHOULD be nouns: plural for collections of a technical role (`controllers`, `repositories`, `migrations`), the feature's domain name for features (`orders`, `payments`, `catalog`).
- Depth SHOULD stay at four levels or fewer below the source root.
- Feature folders SHOULD use the business's own word for the feature. If the business says "catalog", the folder is `catalog`, not `product-management`.

**SHOULD NOT**

- Folder names SHOULD NOT repeat their parent (`orders/order-services/`); the path already says it (`orders/services/`).
- Folders SHOULD NOT be named after a pattern when a domain name is available (`strategies/` is weaker than `shipping-rates/`).
- A folder SHOULD NOT be named `misc`, `stuff`, `other`, `new`, `old`, `temp`, `v2`, or after a person.

**MAY**

- A feature folder MAY stay completely flat, with the role in the file name (`order.repository.ts`), until it passes about 15 files.
- A project MAY keep tests next to source or in a mirrored tree, following the language's convention, as long as it does one of them everywhere.

## 4. Responsibilities

What the common folder names mean. Use the names the framework uses when it has its own; this table is the fallback and the glossary.

| Folder | Holds | Does not hold |
| --- | --- | --- |
| `controllers/`, `api/`, `http/`, `routes/` | Controllers, route definitions, request/response DTOs | Business rules, queries |
| `services/`, `application/`, `use-cases/` | Application services and use cases | HTTP types, SQL |
| `domain/` | Entities, value objects, domain services, domain events, domain errors | ORM setup, HTTP, framework imports (where domain independence is required) |
| `repositories/`, `persistence/` | Repository implementations, ORM mappings, query objects | Business rules |
| `infrastructure/` | Adapters to the outside: database connection, external API clients, mail, storage, message bus | Use cases, controllers, business rules |
| `models/` | Whatever the framework calls a model (often ORM models). State in the profile if the project means something else | Request DTOs |
| `dto/`, `contracts/`, `schemas/` | Data shapes that cross a boundary | Behaviour |
| `middleware/` | Cross-cutting request handlers | Feature logic |
| `config/` | Typed configuration loading and defaults | Secrets, business constants |
| `shared/` or `common/` (one of them) | Domain-neutral code with three or more users | See [shared-code](./shared-code.md) |
| `migrations/`, `seeds/` | Schema migrations, seed data | Application code |
| `tests/`, `__tests__/`, `test/` | Tests and test support (fixtures, builders) | Production code |
| `scripts/` | Developer and CI scripts | Code imported by the application |
| `docs/` | Documentation and ADRs | |

## 5. Implementation Guidelines

### 5.1 Placing a new file

1. Identify the kind of file (controller, use case, entity, DTO, test, adapter).
2. Identify the feature it belongs to. If it belongs to exactly one, it goes in that feature's folder or, in a layer-based project, the layer folder with the feature in the file name.
3. Look at how a sibling feature placed the same kind of file. Do the same (FOLDER-01).
4. If it belongs to no feature and is technical plumbing, it goes in `infrastructure/`.
5. If two features need it, leave it in the first feature and import it, or duplicate it if it is small. Only at three users consider `shared/`, under [shared-code](./shared-code.md).

### 5.2 Growing a feature folder

```text
# Stage 1: flat. Up to about 15 files.
orders/
├── orders.controller.ts
├── place-order.ts
├── cancel-order.ts
├── order.ts
├── order.repository.ts
├── order.dto.ts
└── place-order.test.ts

# Stage 2: split by role when it gets crowded.
orders/
├── api/            # controller, DTOs
├── application/    # place-order.ts, cancel-order.ts
├── domain/         # order.ts, order-line.ts, money.ts
└── infrastructure/ # order.repository.ts

# Stage 3: split by sub-feature when the feature itself is several features.
orders/
├── checkout/
├── fulfilment/
└── returns/
```

Move from one stage to the next when the current one is hard to scan, not in anticipation. Each stage is a move of files, not a redesign.

### 5.3 Depth

Count folders below the source root. `src/modules/orders/application/place-order.ts` is three levels, which is fine. `src/modules/orders/application/use-cases/commands/place-order/handlers/place-order.handler.ts` is seven: four of those levels hold one item each and add no information. Remove single-child folders.

### 5.4 Tests, fixtures and support code

Follow [test-organization](../09-testing/test-organization.md). Whichever placement the project uses, test support code (builders, fakes, fixtures) lives in a test-only folder and is never imported by production code.

### 5.5 Configuration and infrastructure files

Tool configuration (`tsconfig.json`, `composer.json`, `pyproject.toml`, linters) stays at the repository root where the tools expect it. Deployment files go in one top-level folder (`deploy/`, `infra/`, `.github/`), not scattered among source folders. See [environment-configuration](../11-devops-and-delivery/environment-configuration.md).

## 6. Decision Criteria

```text
Do I need a new folder?
├─ Is there an existing folder for this kind of file in this feature?
│  └─ yes → use it. Stop.
├─ Will the new folder hold at least three files now?
│  ├─ no  → put the file in the parent folder. Stop.
│  └─ yes → Does a folder with the same meaning exist under another name?
│           ├─ yes → use that one (FOLDER-05). Stop.
│           └─ no  → create it, named as sibling features name theirs.
```

```text
Should I split this folder?
├─ Fewer than about 15 files, easy to scan → no.
└─ More → Is there a grouping a newcomer would guess?
          ├─ by sub-feature → split by sub-feature.
          ├─ by role        → split by role.
          └─ neither        → leave it; rename files so they sort well.
```

## 7. Recommended Examples

```text
# Correct: role in the file name, flat folder, tests beside source
src/payments/
├── payments.controller.ts
├── capture-payment.ts
├── refund-payment.ts
├── payment.ts
├── payment.repository.ts
├── payment-gateway.ts            # the port the use cases call
├── stripe-payment-gateway.ts     # the adapter
├── capture-payment.test.ts
└── refund-payment.test.ts
```

Nine files, no subfolders, and every name says what the file is. A reader finds "how do we refund?" by reading the listing.

```text
# Correct: generated code fenced off (FOLDER-03)
src/
├── generated/
│   └── shop-api-client/     # generated from openapi.yaml, do not edit
└── orders/
```

## 8. Anti-Patterns

```text
# Incorrect: one folder per file, seven levels deep
src/modules/orders/application/use-cases/commands/place-order/
└── place-order.command.handler.ts
```

Four of the levels hold a single child. It should be `src/modules/orders/application/place-order.ts`.

```text
# Incorrect: duplicate homes (FOLDER-05) and a junk drawer
src/
├── utils/
│   ├── format-money.ts
│   └── order-total.ts        # a business rule hiding in utils
├── helpers/
│   └── format-date.ts
├── common/
└── shared/
```

Four folders that mean "other". `order-total.ts` is order logic and belongs in `orders/`; the two formatters belong in one shared folder under a specific name (`shared/formatting/`).

```text
# Incorrect: speculative empty structure (FOLDER-06)
src/orders/
├── events/.gitkeep
├── specifications/.gitkeep
└── factories/.gitkeep
```

Nothing uses these yet. They tell the next agent that orders "should" have events, specifications and factories, and it will invent some.

## 9. Exceptions

- **Framework-mandated folders** keep the framework's name and casing even when they break the project's own convention (`app/`, `pages/`, `Http/Controllers/`, `__tests__/`).
- **Language packaging rules** win: Java packages are lowercase without separators, PHP folders mirror PSR-4 namespaces in PascalCase, Python packages are `snake_case`.
- **A folder with one file** is acceptable when the framework or a module convention requires the folder (`migrations/` with the first migration; a module's `domain/` with one entity where every sibling module has the same four folders).
- **Legacy duplicates** (`utils/` and `helpers/` both present) may stay until a requested clean-up; add new files to the one the profile names.

When deviating, name the FOLDER rule and the reason; record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] Each new file is in the folder where sibling features keep the same kind of file.
- [ ] No new folder holds fewer than three files, unless a framework or module convention requires it.
- [ ] No folder was added that duplicates the meaning of an existing one.
- [ ] No empty or placeholder folders were created.
- [ ] Folder names use the project's casing and the business's words.
- [ ] No path is more than four levels below the source root without a reason, and no folder has a single child folder as its only content.
- [ ] Generated code is in its marked folder and was not edited by hand.
- [ ] No secrets or real environment files were added to source folders.
