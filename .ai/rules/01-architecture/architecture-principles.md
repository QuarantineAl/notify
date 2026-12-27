# Architecture Principles

> Scope: the principles common to every architectural style in this rule set, how to choose a style for a project, and how to work inside an existing architecture; each style has its own file, and individual "should I add X?" questions are in architectural-decisions.md.
> Rule ID prefix: `ARCH`
> Related: [architectural-decisions](./architectural-decisions.md), [layered-architecture](./layered-architecture.md), [modular-monolith](./modular-monolith.md), [clean-architecture](./clean-architecture.md), [microservices](./microservices.md), [domain-driven-design](./domain-driven-design.md), [complexity-management](../00-foundation/complexity-management.md)

## At a glance

- **ARCH-01** Before writing code in an existing project, identify its style and module structure from `.ai/project/profile.md`, the folder layout and dependency directions, and follow them.
- **ARCH-02, ARCH-03** For a new project, choose the style with section 6 and record it in the profile. Confirm significant decisions (the list is ADEC-03's) with the user and record them as an ADR.
- **ARCH-04** Dependencies between layers and modules follow the direction defined for the project's style in dependency-management.md.
- **ARCH-05** Never change the style, add a layer to every flow, or restructure module boundaries as a side effect of a feature or bug fix. Propose it.
- **ARCH-06** Never mix two styles for the same kind of code within one module. Different modules may differ when the profile says so.
- **ARCH-07** Never start a new project with microservices, event-driven architecture, full CQRS or event sourcing without a written, concrete justification tied to a requirement.
- **Default:** A new business application starts as a modular monolith, or layered/MVC when clearly small. When unsure between two options, take the simpler one.

## 1. Purpose

Architecture is the set of decisions that are expensive to change later: how the system is divided, which part may depend on which, and where each kind of code goes. This file gives the principles that hold whatever style a project uses, a map of the styles this rule set covers, and the procedure for choosing one for a new project or recognising one in an existing project. It prevents two failures: no architecture (every file may call every other), and too much (a style chosen for its reputation, not the project's needs).

## 2. Core Principles

- **Architecture serves the project's actual complexity.** The right style for a three-screen admin tool and for an order-management platform are different. Choosing the heavier one "to be safe" is a cost with no return.
- **Divide by what changes together.** Things that change for the same business reason live together (a module, a feature folder). Things that change for different reasons are separated by a boundary.
- **Dependencies point towards stability and towards the business rules.** Volatile details (UI, frameworks, databases, third-party APIs) depend on the stable core, not the other way round. How strictly this is enforced varies by style; the direction never reverses.
- **Boundaries are few, explicit and enforced.** A boundary that exists only in a diagram will be crossed within a month. A boundary costs something at every crossing (mapping, indirection), so draw only the ones that protect something.
- **Defer what you can, decide what you must.** Keep options open cheaply (a module boundary keeps the microservice option open). Do not pay now for options you may never use.
- **Architecture evolves.** Start with the simplest style that fits, and move to the next when the code shows the need. A modular monolith can grow Clean Architecture inside one module, or have one module extracted, without rewriting the rest.
- **Consistency within a project outranks the ideal.** An existing project's architecture is followed, even if this rule set would have chosen differently for a new one.

## 3. Mandatory Rules

**MUST**

- **ARCH-01** Before writing code in an existing project, you MUST identify its architectural style and module structure from `.ai/project/profile.md`, the folder layout and the existing dependency directions, and follow them, because code written against the grain of a codebase creates a second architecture inside the first.
- **ARCH-02** For a new project, the architectural style MUST be chosen with the procedure in section 6 from the project's size and domain complexity, and the choice MUST be recorded in the project profile, because every later decision in these rules depends on it.
- **ARCH-03** A significant architectural decision MUST be confirmed with the user before implementation and recorded as an ADR using [the ADR template](../../templates/architecture-decision-record.md), because the reason and the rejected alternatives are otherwise lost, and the next person re-argues or unknowingly reverses the decision. Which decisions count as significant is listed by ADEC-03 in [architectural-decisions](./architectural-decisions.md#when-to-write-an-adr) (for example the architectural style, monolith versus services, the persistence strategy).
- **ARCH-04** Dependencies between layers and modules MUST follow the direction defined for the project's style in [dependency-management](./dependency-management.md), because a single reversed dependency makes the "independent" part impossible to test or move on its own.

**MUST NOT**

- **ARCH-05** You MUST NOT change a project's architectural style, add a new layer to every flow, or restructure module boundaries as a side effect of a feature or bug-fix task, because such a change affects everyone working in the codebase and needs its own decision. Propose it; do not slip it in.
- **ARCH-06** You MUST NOT mix two architectural styles for the same kind of code within one module (half the use cases behind ports, half calling the ORM from controllers), because readers can no longer predict where anything is. Different modules MAY use different styles when their complexity differs and the profile says so.
- **ARCH-07** You MUST NOT select microservices, event-driven architecture, full CQRS (separate read models; see [cqrs](../04-design-patterns/cqrs.md)) or event sourcing as a starting point for a new project without a written, concrete justification tied to a requirement, because each multiplies operational and reasoning cost. Their files state what counts as justification.

**SHOULD**

- A new business application SHOULD start as a modular monolith unless it is clearly small (then layered/MVC) or has a requirement only separate services can meet.
- The top level of a medium or large codebase SHOULD show the business (orders, payments, shipping), not the technology (controllers, models, utils).
- Frameworks SHOULD be used the way their documentation intends at the edges; the business rules of a complex module SHOULD NOT need the framework to run.
- When the architecture is making a class of change repeatedly painful, you SHOULD report it with a concrete proposal.

**SHOULD NOT**

- You SHOULD NOT introduce an architectural layer that most flows would pass through without it doing anything.
- You SHOULD NOT choose a style because it is popular, new, or used by much larger organisations.

**MAY**

- A module with a complex domain MAY use Clean Architecture and DDD tactical patterns while simple modules in the same system use plain layers.

## 4. Responsibilities

Which file covers which architectural approach:

| Approach | In one line | Default for | File |
| --- | --- | --- | --- |
| MVC | Split UI flow into model, view, controller | Small web apps on an MVC framework | [layered-architecture](./layered-architecture.md) |
| Layered | Horizontal layers: presentation → application → data | Small projects; the inside of simple modules | [layered-architecture](./layered-architecture.md) |
| Modular monolith | One deployable split into business modules with enforced APIs | Most new business applications (medium) | [modular-monolith](./modular-monolith.md) |
| Clean Architecture | Business rules at the centre, all dependencies point inward | Complex business modules (large / complex domain) | [clean-architecture](./clean-architecture.md) |
| Hexagonal / Ports and Adapters | Core talks to the world through ports; adapters plug in | Same cases as Clean Architecture | [clean-architecture](./clean-architecture.md) |
| Domain-Driven Design | Model the business language; bounded contexts and aggregates | Rich, rule-heavy domains | [domain-driven-design](./domain-driven-design.md) |
| Microservices | Independently deployed services owning their data | Only with written justification | [microservices](./microservices.md) |
| CQRS | Separate models for writing and reading | A measured read/write mismatch | [cqrs](../04-design-patterns/cqrs.md) |
| Event-driven | Components react to published events | Real decoupling or asynchronous needs | [messaging-and-events](../06-api-and-integration/messaging-and-events.md), [observer-and-events](../04-design-patterns/observer-and-events.md) |

These are not exclusive. A typical large system is a modular monolith (how it is divided) whose complex modules use Clean Architecture (how a module is layered) guided by DDD (how the model is found), with CQRS in one module and events between modules.

Supporting files: [architectural-boundaries](./architectural-boundaries.md) (defining, enforcing and crossing boundaries), [dependency-management](./dependency-management.md) (dependency direction; third-party dependencies), [architectural-decisions](./architectural-decisions.md) (decision trees).

## 5. Implementation Guidelines

### Recognising the architecture of an existing project

1. Read `.ai/project/profile.md` if present. It is authoritative.
2. Look at the top two levels of the source tree. Business names at the top (`orders/`, `billing/`) suggest a modular or feature-based structure. Technical names (`controllers/`, `services/`, `models/`) suggest layered or MVC. `domain/ application/ infrastructure/` suggests Clean or Hexagonal.
3. Open two or three complete flows (one read, one write) and follow the calls. Note which layers exist and what each does.
4. Check imports: does the domain import the ORM? Do modules import each other's internals? This tells you which boundaries are real.
5. Look for enforcement: lint rules on imports, architecture tests, package visibility.
6. Write down what you found in one paragraph before changing anything. If the code contradicts itself, follow the majority pattern in the module you are changing and mention the inconsistency.

### Starting a new project

Use section 6 to pick the style, record it in the profile (template: [project-profile](../../templates/project-profile.md)), and write one ADR for the choice. Create only the folders the first feature needs; do not scaffold empty layers. See [project-structure](../02-code-organization/project-structure.md).

### Growing an architecture

Typical path, each step taken only on evidence ([complexity-management](../00-foundation/complexity-management.md), section 5):

```text
MVC / layered, one module
   │  several feature areas appear; changes in one break another
   ▼
Modular monolith, layered inside each module
   │  one module's rules become complex and hard to test through the database
   ▼
Clean Architecture inside that module (others unchanged)
   │  a module needs independent scaling, deployment or isolation that the monolith cannot give
   ▼
Extract that one module as a service (others stay in the monolith)
```

Each step is a refactoring of part of the system, not a rewrite.

### What every style must answer

Whatever the style, a reader must be able to answer from the code and profile: Where does a new endpoint go? Where does a business rule go? Where does a query go? Which folders may import which? How do two feature areas talk? If any answer is "it depends on who wrote it", the architecture is not defined; fix the profile before adding more code.

## 6. Decision Criteria

Choosing a style for a new project or a new module:

```text
Is this an existing project?
├─ yes → follow its architecture (ARCH-01). Stop.
└─ no ↓

Is it small: one team, mostly CRUD, few business rules, a handful of features?
├─ yes → Layered / MVC using the framework's conventions. Stop.
└─ no ↓

Does it have several feature areas with real business rules?
├─ yes → Modular monolith. Then, per module:
│        Is this module's domain complex (many invariants, rules that interact,
│        long-lived, hard to test through the database)?
│        ├─ no  → layered inside the module.
│        └─ yes → Clean Architecture inside the module; DDD tactical patterns
│                 where the model is rich.
└─ ↓

Is there a concrete, written requirement that one deployable cannot meet
(independent scaling of one part, team autonomy across many teams, hard isolation,
different technology that is truly required)?
├─ no  → stay a modular monolith. Stop.
└─ yes → extract only the parts that need it as services (see microservices.md),
         with an ADR.
```

When unsure between two adjacent options, take the simpler one and keep module boundaries clean so the next step stays cheap.

## 7. Recommended Examples

The same shop at three sizes.

Small (back-office tool, mostly CRUD):

```text
src/
├─ routes/            # one file per resource: parse, validate, call ORM, respond
├─ models/            # ORM models
├─ services/          # only the few operations with real rules (place-order.ts)
├─ middleware/        # auth, error handler, request logging
└─ config/
```

Medium (shop with orders, payments, shipping, invoicing):

```text
src/
├─ modules/
│  ├─ orders/         # api/, application/, data/, index.ts (public API)
│  ├─ payments/
│  ├─ shipping/
│  └─ invoicing/
├─ shared/            # small, stable, domain-free helpers
└─ platform/          # http server, db connection, config, logging
```

Large (same, where pricing and orders have grown complex):

```text
src/modules/
├─ orders/            # domain/, application/, infrastructure/, api/   (Clean Architecture)
├─ pricing/           # domain/, application/, infrastructure/, api/   (Clean Architecture)
├─ shipping/          # api/, application/, data/                      (layered)
└─ invoicing/         # api/, application/, data/                      (layered)
```

In the large layout, two modules pay for domain isolation because their rules need it. The other two do not.

## 8. Anti-Patterns

- **Resume-driven architecture.** Microservices, event sourcing and a message broker for an application with one team and a few hundred users. Every feature now needs distributed-systems reasoning the problem never required (ARCH-07).
- **Architecture by scaffolding.** Generating `domain/ application/ infrastructure/ presentation/` with `interfaces/ dtos/ mappers/ handlers/` under each before the first feature exists. Most folders stay near-empty; the ones that fill are pass-throughs.
- **Big ball of mud.** No stated rule for what may import what; any file calls any other; a change anywhere can break anything. The fix is not a rewrite: define modules, give each a public API, enforce it for new code ([architectural-boundaries](./architectural-boundaries.md)).
- **Two architectures in one module.** A new feature written "properly" with ports and adapters beside twenty that call the ORM from controllers (ARCH-06). Follow the module's style, or migrate the module as its own piece of work.
- **Layer-first top level in a large system.** `controllers/` with 120 files. Every feature is spread across the tree, and nothing shows what the system does.
- **Framework as architecture.** Business rules written inside framework callbacks, decorators and lifecycle hooks so they cannot run or be tested without booting the framework. Acceptable in a small CRUD app; a liability in a complex module.
- **Silent restructuring.** A bug-fix pull request that also moves a module to a new layering (ARCH-05).

```ts
// Incorrect: dependency pointing the wrong way (ARCH-04)
// orders/domain/order.ts
import { OrderModel } from '../infrastructure/orm/order.model';
import { Request } from 'express';

export class Order {
  static fromRequest(req: Request): Order { /* … */ }
  async save(): Promise<void> { await OrderModel.upsert(this); }
}
```

The business object now cannot exist without the web framework and the ORM. In a project that declares an independent domain, the controller maps the request and a repository saves the order.

## 9. Exceptions

- **Prototypes and spikes** that will be thrown away need no architecture beyond what the framework gives. Say in the profile or README that it is a prototype; if it is kept, ARCH-02 applies from that point.
- **Framework-prescribed structure.** Where a framework dictates layout (file-based routing, a conventional app directory), follow it at the edge and apply the chosen style behind it. The technology file under [13-technology-specific](../13-technology-specific/README.md) says how.
- **Client standards.** A client's own documented architecture replaces the defaults in this file (level 2 in [instructions](../../instructions.md)); security, correctness and data-integrity rules still apply.
- **Migration in progress.** During a planned move from one style to another, both exist for a time. The profile states which is the target and which is legacy, and new code follows the target.

## 10. Verification Checklist

- [ ] The project's style and module structure were identified before coding, from the profile or the code (ARCH-01).
- [ ] New files are in the locations the project's architecture assigns to their kind of code.
- [ ] No import added by this change runs against the project's dependency direction (ARCH-04).
- [ ] The change did not introduce a new layer, style or module restructuring without that being the agreed task (ARCH-05, ARCH-06).
- [ ] For a new project: the style was chosen with section 6, recorded in the profile, and has an ADR (ARCH-02, ARCH-03).
- [ ] Any significant architectural decision made in this task has an ADR, and no ADR was written for a minor one (ARCH-03).
- [ ] No microservice, broker, full CQRS or event-sourcing was introduced without a written requirement behind it (ARCH-07).
- [ ] Project architecture checks (import lint, architecture tests) pass, where the project has them.
