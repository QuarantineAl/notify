# Project Structure

> Scope: how to choose the top-level organisation of a codebase (layer-based, feature-based, modular, plus the shared and infrastructure areas); folder naming and depth are in folder-conventions, the inside of a module is in modular-monolith.
> Rule ID prefix: `PROJ`
> Related: [folder-conventions](./folder-conventions.md), [modular-monolith](../01-architecture/modular-monolith.md), [shared-code](./shared-code.md), [file-organization](./file-organization.md), [architecture-principles](../01-architecture/architecture-principles.md), [layered-architecture](../01-architecture/layered-architecture.md)

## At a glance

- **PROJ-01, PROJ-05** Before creating or moving folders, read the existing tree and `.ai/project/profile.md` and follow the organisation in use. Never restructure as a side effect of another task; propose it separately.
- **PROJ-02** Use one primary organisation strategy (layer-based, feature-based or modular) for application code. Never mix them at the same level.
- **PROJ-03** When the framework prescribes or generates a layout, keep it as the outer structure and organise inside it.
- **PROJ-04** Start-up and wiring (entry point, composition root, route registration, config loading) live in one clearly named place at the top of the source tree.
- **PROJ-06** Never start a new project with structure sized for a larger one (modules, per-module layers, a `shared-kernel`) unless today's requirements show that size. Use the section 6 table.

## 1. Purpose

The top-level folders are the first thing a reader sees, and they decide how far apart related code lives. This file defines the organisation strategies, says when each one fits, and shows a realistic tree for each. It applies to backend, frontend and full-stack projects in any language. It does not prescribe one tree: the framework's own layout and the project's existing layout come first.

## 2. Core Principles

- **Structure follows how the code changes.** Code that changes together should sit together, because a feature that touches eight distant folders is slow to change and easy to break.
- **The framework's layout is the default.** Laravel, ASP.NET Core, Spring Boot, NestJS, Next.js and Angular each have a documented layout that tools, generators and new team members expect. Fighting it costs more than it gives.
- **An existing project already has a structure.** Consistency with it is worth more than a better structure applied to one corner.
- **Structure is sized to the project.** A small CRUD service with five entities does not need modules, bounded contexts or four layers. Add structure when the current one starts to hurt, not before.
- **The tree should say what the system does.** A reader should learn "this is a shop with orders, payments and shipments" from the folder names, at least one level down.

## 3. Mandatory Rules

**MUST**

- **PROJ-01** Before creating or moving folders, the agent MUST read the existing tree and the project profile (`.ai/project/profile.md`, if present) and follow the organisation already in use, because a second structure inside one codebase forces every reader to learn both and makes "where does this go?" unanswerable.
- **PROJ-02** A project MUST use one primary organisation strategy for its application code (layer-based, feature-based or modular), because mixing them at the same level (`controllers/` next to `orders/`) leaves two valid homes for every new file.
- **PROJ-03** When the framework prescribes or generates a layout, the project MUST keep that layout as the outer structure and organise inside it, because framework tooling, auto-discovery and documentation depend on it. The technology files under [13-technology-specific](../13-technology-specific/README.md) show each layout.
- **PROJ-04** Application start-up and wiring (entry point, composition root, route registration, configuration loading) MUST live in one clearly named place at the top of the source tree, because a reader has to be able to find where the application is assembled. See [dependency-injection](../03-components-and-responsibilities/dependency-injection.md).

**MUST NOT**

- **PROJ-05** The agent MUST NOT restructure an existing project as a side effect of another task, because a mass move hides the real change in review, breaks open branches and destroys file history for no requested benefit. Propose it separately; see [refactoring-workflow](../12-agent-workflow/refactoring-workflow.md).
- **PROJ-06** A new project MUST NOT start with a structure sized for a larger project than the one being built (modules, per-module layers, a `shared-kernel`) unless the requirements in hand already show that size, because empty layers and one-file folders are cost with no return. Start from the row of the table in section 6 that matches today.

**SHOULD**

- A project that has grown past roughly 10 to 15 files in each layer folder SHOULD move to feature-based or modular organisation, because at that size finding the files of one feature means scanning every layer folder.
- Tests SHOULD follow the placement the language community uses (next to the source in TypeScript and Go, a mirrored `tests/` tree in PHP, .NET, Java and Python). See [test-organization](../09-testing/test-organization.md).
- The top level of the repository SHOULD hold only: source, tests (if not colocated), scripts, docs, deployment files and tool configuration.

**SHOULD NOT**

- A project SHOULD NOT copy a structure from a tutorial or another codebase without checking it against the size table below.
- A project SHOULD NOT nest application code more than four folders below the source root. Deeper trees usually mean a folder per file.

**MAY**

- A project MAY mix strategies at different levels: modules at the top, layers inside each module. This is the normal shape of a modular monolith.
- A small project MAY stay layer-based forever if it stays small.

## 4. Responsibilities

The five areas a structure is built from:

| Area | What it holds | What it does not hold |
| --- | --- | --- |
| **Layer-based** folders (`controllers/`, `services/`, `repositories/`, `models/`) | All code of one technical role, for every feature | Nothing feature-specific at folder level; the feature is only visible in file names |
| **Feature-based** folders (`orders/`, `payments/`) | Everything one feature needs, whatever its technical role | Code used by several features (goes to shared, under the rules in [shared-code](./shared-code.md)) |
| **Modular** folders (`modules/orders/`) | A feature area with a declared public API and private internals; often its own layers and its own tables | Reach-ins from other modules (see [architectural-boundaries](../01-architecture/architectural-boundaries.md)) |
| **Shared / common** | Small, stable, domain-neutral code used by three or more features | Business rules, feature code, "might be reused" code |
| **Infrastructure** | Technical adapters: database connection, ORM setup, HTTP clients for external systems, message broker, mail, file storage, logging setup | Business rules, use cases, HTTP controllers |

## 5. Implementation Guidelines

### 5.1 Layer-based

Group by technical role. This is what most frameworks generate.

```text
src/
├── main.ts                    # entry point and wiring
├── config/                    # typed configuration
├── controllers/
│   ├── orders.controller.ts
│   └── customers.controller.ts
├── services/
│   ├── order.service.ts
│   └── customer.service.ts
├── models/                    # ORM models
│   ├── order.model.ts
│   └── customer.model.ts
├── middleware/
└── infrastructure/            # mail client, payment client
```

Fits: **small** projects, mostly CRUD, one team. Strength: nothing to learn, matches the framework. Weakness: one feature is spread over every folder, and nothing stops any service from calling any other.

### 5.2 Feature-based

Group by feature first, technical role second (as file suffix or a thin subfolder).

```text
src/
├── main.ts
├── config/
├── orders/
│   ├── orders.controller.ts
│   ├── place-order.ts         # use case
│   ├── cancel-order.ts
│   ├── order.ts               # entity
│   ├── order.repository.ts
│   ├── order.dto.ts
│   └── place-order.test.ts
├── customers/
├── products/
├── payments/
├── shared/                    # see shared-code.md
└── infrastructure/
    ├── database/
    └── stripe/
```

Fits: **small to medium** projects once layer folders get crowded, and most frontends. Strength: a change to orders touches one folder; deleting a feature is deleting a folder. Weakness: without rules, features import each other's internals freely.

### 5.3 Modular

Feature-based plus enforced boundaries: each module exposes a small public API and hides the rest. Inside, a module uses whatever layering its complexity needs.

```text
src/
├── main.ts
├── bootstrap/                 # composition root, module registration
├── modules/
│   ├── orders/
│   │   ├── index.ts           # the module's public API, nothing else is importable
│   │   ├── api/               # controllers, request/response DTOs
│   │   ├── application/       # use cases
│   │   ├── domain/            # entities, value objects, domain services
│   │   └── infrastructure/    # repositories, ORM mappings for this module
│   ├── payments/
│   │   ├── index.ts
│   │   ├── payments.controller.ts   # a simple module stays flat
│   │   ├── capture-payment.ts
│   │   └── stripe-payment-gateway.ts
│   └── catalog/
├── shared/
└── infrastructure/            # cross-module technical setup only
```

Fits: **medium and large** projects, several feature areas with real business rules, more than one team, or a codebase expected to live for years. Strength: boundaries hold, modules can be reasoned about and later extracted. Weakness: more ceremony, and the boundaries have to be designed. Full treatment in [modular-monolith](../01-architecture/modular-monolith.md).

Note that `orders` has four layers and `payments` is flat. Modules are not required to look alike; each is as layered as its own rules need.

### 5.4 Shared / common

One folder, kept small, for domain-neutral code with three or more users. It is an area inside any of the strategies above, not a strategy of its own. Rules in [shared-code](./shared-code.md).

### 5.5 Infrastructure

Technical plumbing that is not business logic. In a small project, one top-level `infrastructure/` folder. In a modular project, split it: module-specific adapters (the orders repository, the Stripe gateway used only by payments) live inside the module; only setup used by everyone (database connection, logger, message bus client) stays at the top.

### 5.6 Frontends

Frontends follow the same choice. Small: by type (`components/`, `pages/`, `hooks/`, `api/`). Medium and up: by feature (`features/orders/` holding its components, hooks, API calls and state), with a `shared/ui` for the design system. The framework files (React, Next.js, Vue, Angular) give the exact trees.

## 6. Decision Criteria

```text
Does the project already have a structure?
├─ yes → follow it (PROJ-01). Stop. Propose changes separately if it hurts.
└─ no  → Does the framework generate a layout?
         ├─ yes → keep it as the outer structure (PROJ-03), then choose below for the inside.
         └─ no  → choose below.
```

| Signal | Structure |
| --- | --- |
| Small: mostly CRUD, under about 10 entities, one team | Layer-based, or the framework default |
| Layer folders past 10 to 15 files each, or the team keeps asking "which files belong to orders?" | Feature-based |
| Medium: several feature areas with real rules, features starting to tangle | Modular (feature folders plus a public API per module) |
| Large or complex domain: many invariants, several teams | Modular, with [Clean Architecture](../01-architecture/clean-architecture.md) layers inside the complex modules only |
| Separate deployables with a written justification | One repository or folder per service, each chosen from this table on its own size. See [microservices](../01-architecture/microservices.md) |

Moving up a row is a decision with a cost. For medium and larger moves, record it with [architecture-decision-record](../../templates/architecture-decision-record.md).

## 7. Recommended Examples

A small shop API that outgrew its layer folders, moved to feature folders without adding any new layer:

```text
# Before (layer-based, 40+ files per folder)
src/controllers/orders.controller.ts
src/services/order.service.ts
src/models/order.model.ts

# After (feature-based, same files, same classes)
src/orders/orders.controller.ts
src/orders/order.service.ts
src/orders/order.model.ts
```

Correct because the move changed only locations. It did not introduce repositories, interfaces or a domain layer that the code did not need.

```ts
// Correct: src/main.ts is the one place the application is assembled (PROJ-04)
import { createDatabase } from "./infrastructure/database/connection";
import { loadConfig } from "./config/config";
import { registerOrderRoutes } from "./orders/orders.routes";
import { registerCustomerRoutes } from "./customers/customers.routes";
import { createHttpServer } from "./infrastructure/http/server";

const config = loadConfig(process.env);
const db = createDatabase(config.database);
const server = createHttpServer(config.http);

registerOrderRoutes(server, { db });
registerCustomerRoutes(server, { db });

server.listen(config.http.port);
```

## 8. Anti-Patterns

```text
# Incorrect: two strategies at one level (PROJ-02)
src/
├── controllers/
├── services/
├── orders/          # some order code here …
├── payments/
└── models/          # … and some here
```

A new order validator has three plausible homes. Pick one strategy and finish the move, or leave it layer-based.

```text
# Incorrect: enterprise skeleton for a five-entity CRUD API (PROJ-06)
src/modules/orders/domain/entities/order.entity.ts
src/modules/orders/domain/repositories/order.repository.interface.ts
src/modules/orders/application/use-cases/get-order/get-order.use-case.ts
src/modules/orders/application/use-cases/get-order/get-order.query.ts
src/modules/orders/infrastructure/persistence/order.repository.impl.ts
src/modules/orders/infrastructure/persistence/order.mapper.ts
src/modules/orders/presentation/http/orders.controller.ts
```

Seven files and six folders to read one row. For a small project this is `orders.controller.ts` and the ORM model.

Other structures to avoid:

- **Folder per file**: `place-order/place-order.ts` and nothing else in it. Flatten.
- **`core/`, `common/`, `lib/`, `base/` all present**, with no stated difference between them. Keep one shared area.
- **Structure by developer or by ticket** (`sprint-12/`, `johns-module/`). Structure by what the code is.
- **A top-level `infrastructure/` that holds business rules** because "it talks to the database".

## 9. Exceptions

- **Framework requirements.** File-system routers (Next.js `app/`, Nuxt `pages/`) fix part of the tree. Keep routing files thin and put feature code in feature folders beside them.
- **Legacy codebases.** A mixed structure may be the existing state. Follow the dominant strategy for new code and do not half-migrate; record the target in `.ai/project/profile.md`.
- **Monorepos.** Each application and package chooses from the table independently.

When deviating from a PROJ rule, name the rule ID and the reason in the change description, and record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] I read the existing tree and profile before adding or moving folders.
- [ ] New files sit where the project's existing strategy says they go.
- [ ] No second organisation strategy was introduced at the same level.
- [ ] The framework's own layout is intact.
- [ ] No folder was created to hold a single file, and no empty layer folders were added.
- [ ] The structure matches the project's size row in section 6, not a larger one.
- [ ] Entry point and wiring are in one findable place.
- [ ] Any restructuring was requested or proposed, not slipped into another change.
