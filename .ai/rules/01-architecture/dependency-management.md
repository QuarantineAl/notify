# Dependency Management

> Scope: which way dependencies may point between layers, modules and services, how to fix a dependency that points the wrong way, and the rules for adding, wrapping, upgrading and removing third-party dependencies; injection mechanics are in dependency-injection.md and vulnerability handling in dependency-security.md.
> Rule ID prefix: `DEP`
> Related: [architecture-principles](./architecture-principles.md), [architectural-boundaries](./architectural-boundaries.md), [architectural-decisions](./architectural-decisions.md), [clean-architecture](./clean-architecture.md), [modular-monolith](./modular-monolith.md), [dependency-injection](../03-components-and-responsibilities/dependency-injection.md), [dependency-security](../08-security/dependency-security.md), [adapter-pattern](../04-design-patterns/adapter-pattern.md)

## At a glance

- **DEP-01, DEP-09** Internal dependencies follow the architecture's direction (section 5): outer layers on inner, feature modules on shared code. Shared code (shared kernel, utilities, platform) never depends on feature modules.
- **DEP-02** The dependency graph between modules, packages and layers is acyclic. Break a cycle with the section 5 techniques (invert, event, move, extract, merge).
- **DEP-03, DEP-07, DEP-08** Before adding a third-party dependency, work through the section 5 checklist and state the result in the change. Never add one for what existing tools or a few lines do, or a second library for a purpose already covered.
- **DEP-04, DEP-11** Record versions in a committed lockfile and install from it. Never copy a library's source in, or install from an unpinned branch, URL or fork, without a recorded reason.
- **DEP-05, DEP-06** Declare each dependency in the package that uses it, never relying on a transitive one. Declare runtime and development dependencies separately.
- **DEP-10** Never change a dependency's version as an unrelated part of a feature or bug fix. Upgrades are their own change.

## 1. Purpose

A dependency is anything a piece of code needs in order to compile or run: another layer, another module, a library. The direction and number of dependencies decide how far a change travels and what can be tested or replaced alone. This file owns two topics: the allowed direction of dependencies inside a codebase, and the rules for third-party dependencies. It applies to every project; the internal direction rules scale with the architecture the project uses.

## 2. Core Principles

- **A depends on B means a change in B can break A.** So depend on things that change less often than you do. Business rules change for business reasons; they should not also break when a library or a table changes.
- **Dependencies form a directed graph with no cycles.** In a cycle, nothing can be understood, tested, built or moved without the rest of the cycle.
- **Direction is a design choice and can be reversed.** If A needs B but must not depend on it, A defines an interface for what it needs and B (or an adapter) implements it. The call still goes A → B at runtime; the source dependency goes B → A.
- **Every third-party dependency is code you did not write but must maintain.** You take on its bugs, its security advisories, its breaking changes, its licence and its whole transitive tree. The benefit must be worth that.
- **Depending directly is the default; wrapping is the exception.** A wrapper around a library is one more abstraction to justify. Wrap what is volatile, external or awkward; use stable foundations directly.

## 3. Mandatory Rules

**MUST**

- **DEP-01** Internal dependencies MUST follow the direction defined for the project's architecture in section 5: outer layers depend on inner ones, feature modules depend on shared code and never the reverse, because a reversed dependency ties stable code to volatile code and usually creates a cycle.
- **DEP-02** The dependency graph between modules, packages and layers MUST be acyclic, because code in a cycle cannot be changed, tested or extracted independently. When a change would create a cycle, resolve it with one of the techniques in section 5.
- **DEP-03** Before adding a third-party dependency you MUST work through the checklist in section 5 (need, existing alternatives, maintenance, licence, security, size, transitive dependencies) and state the result in the change description, because a dependency is far easier to add than to remove and each one is a supply-chain risk. See [dependency-security](../08-security/dependency-security.md).
- **DEP-04** Dependency versions MUST be recorded in a committed lockfile (or the ecosystem's equivalent pinning), and builds MUST install from it, because otherwise two builds of the same commit can contain different code. This is a correctness and security rule.
- **DEP-05** A dependency MUST be declared by the package or module that uses it; code MUST NOT rely on a transitive dependency being present, because the transitive one disappears or changes version when its parent is upgraded.
- **DEP-06** Runtime and development dependencies MUST be declared separately where the ecosystem supports it, because shipping test and build tools to production enlarges the attack surface and the artifact.

**MUST NOT**

- **DEP-07** You MUST NOT add a third-party dependency to do something the language, standard library, framework or an already-installed dependency does adequately, or that takes a few lines of straightforward code, because each package adds permanent maintenance and risk for a one-time saving.
- **DEP-08** You MUST NOT add a second library for a purpose the project already has a library for (a second HTTP client, date library, validation library, ORM, test runner), because two ways of doing one thing split knowledge and double upgrades. Replacing the existing one is a separate, agreed task.
- **DEP-09** Shared code (shared kernel, common utilities, platform) MUST NOT depend on feature modules, because everything depends on shared code and it would then pull every module into every other. See [shared-code](../02-code-organization/shared-code.md).
- **DEP-10** You MUST NOT upgrade a dependency across a major version, or change a dependency's version, as an unrelated part of a feature or bug-fix change, because a regression can then not be traced to either cause. Upgrades are their own change.
- **DEP-11** You MUST NOT copy a library's source into the repository to avoid declaring it, or install from an unpinned branch, URL or fork without a recorded reason, because such code receives no security updates and nobody knows its origin.

**SHOULD**

- You SHOULD prefer dependencies that are widely used, actively maintained, well documented and small in transitive footprint.
- You SHOULD isolate a third-party API behind your own interface when it is an external service, when it is likely to be replaced, or when its API would otherwise spread through business code.
- You SHOULD remove a dependency when its last use is removed.
- You SHOULD keep dependencies reasonably current through regular, small upgrade changes.
- Types from a third-party SDK SHOULD NOT appear in domain or application signatures in projects with an independent core.

**SHOULD NOT**

- You SHOULD NOT wrap the framework, the ORM, the standard library or general utility libraries "in case we switch"; see section 6.
- You SHOULD NOT add a framework-sized dependency for one function of it.
- You SHOULD NOT let two modules depend on each other "temporarily".

**MAY**

- A project MAY vendor a dependency when policy or build isolation requires it, with the source and version recorded.

## 4. Responsibilities

| This file owns | Other files own |
| --- | --- |
| Allowed dependency direction between layers, modules, services | What each layer is: [layered-architecture](./layered-architecture.md), [clean-architecture](./clean-architecture.md) |
| Breaking cycles and inverting a dependency | How boundaries are enforced with tooling: [architectural-boundaries](./architectural-boundaries.md) |
| Whether and how to add a third-party dependency | Vulnerability scanning, advisories, supply-chain controls: [dependency-security](../08-security/dependency-security.md) |
| When to wrap a library | How to write the wrapper: [adapter-pattern](../04-design-patterns/adapter-pattern.md), [external-integrations](../06-api-and-integration/external-integrations.md) |
| Upgrade and removal discipline | How objects receive dependencies at runtime: [dependency-injection](../03-components-and-responsibilities/dependency-injection.md) |

## 5. Implementation Guidelines

### Direction between layers

| Architecture | Allowed direction | Never |
| --- | --- | --- |
| Layered / MVC | presentation → application → data access | data → application; application → presentation |
| Clean / Hexagonal | presentation → application → domain; infrastructure → application and domain | domain → anything outside; application → infrastructure or presentation |
| Any | everything → language and standard library | lower or inner layers importing framework request/response types |

```text
Layered:            Clean / Hexagonal:

presentation        presentation ──▶ application ──▶ domain
     │                                   ▲              ▲
     ▼                                   │              │
application                        infrastructure ──────┘
     │
     ▼
data access
```

### Direction between modules

- Feature modules depend on `shared` and `platform`; these depend on no feature module (DEP-09).
- Between feature modules the dependency goes from the module that needs something to the module that provides it, through the provider's public API, and never both ways (DEP-02).
- Decide direction by asking which module could exist without the other. `shipping` cannot exist without orders to ship; `orders` can exist before shipping is built. So `shipping → orders`.
- Generic and supporting modules (notifications, audit) are depended on by many or react to events; they do not depend on core modules' internals.

### Direction between services

Same rule, one level up: an acyclic graph in which upstream services publish events or expose APIs and do not know their consumers. Two services calling each other synchronously is a cycle ([microservices](./microservices.md)).

### Fixing a wrong-way dependency or a cycle

Take `orders → shipping` (create shipment) and `shipping → orders` (mark order shipped):

1. **Invert with an interface.** The module that should not depend defines the interface it needs; the other implements it; the composition root wires them. Use when the caller needs a result.
2. **Replace a call with an event.** `shipping` publishes `ShipmentDispatched`; `orders` subscribes and marks the order shipped. And `orders` publishes `OrderPlaced`; `shipping` subscribes. Use when the caller does not need the result ([observer-and-events](../04-design-patterns/observer-and-events.md)).
3. **Move the responsibility.** If `orders` only needs shipping status to display it, let the API layer compose both modules' queries, and remove the dependency.
4. **Extract what both need** into a third module or the shared kernel, when it is truly shared and stable (a `Money` or `Address` type).
5. **Merge.** If the two keep needing each other for many things, they are one module.

### Adding a third-party dependency: the checklist

Work through it in order and stop at the first "no":

1. **Need.** Which requirement of the current task needs it? (Not "might be useful".)
2. **Already available?** Does the language, standard library, framework or an installed dependency do this? Search the manifest and the codebase first.
3. **Cost of writing it.** Could this be 20–30 clear lines you own? If so, write them. Exception: security-sensitive or deceptively hard problems (cryptography, password hashing, JWT handling, date/time zones, parsing of standard formats, HTML sanitising). Never hand-roll those.
4. **Health.** Recent releases, responsive maintainers, more than one maintainer for something critical, meaningful adoption, a stable major version.
5. **Security.** No unresolved advisories of concern; a plausible publisher; the exact package name checked against typosquats ([dependency-security](../08-security/dependency-security.md)).
6. **Licence.** Compatible with the project's licence policy (stated in the profile). When unknown, ask before adding copyleft or unlicensed code.
7. **Footprint.** What it pulls in transitively, install size, bundle size for front-end code, native build steps, runtime compatibility.
8. **Fit.** Works with the project's language version, module system and framework version; has types if the project is typed.
9. **Exit.** How hard is it to remove? If it would touch many files, plan to use it behind one module of your own.

Record in the change description: what it is for, why existing options are not enough, and the version added. If it shapes the architecture (an ORM, a message broker client, a state-management library, a DI container), it also needs an ADR ([architectural-decisions](./architectural-decisions.md#when-to-write-an-adr)).

### Wrap or use directly

| Kind of dependency | Default |
| --- | --- |
| Language runtime, standard library | Use directly |
| The application framework (web framework, UI framework) | Use directly and idiomatically at the edges. Keep it out of domain code in projects with an independent core. Do not write a framework abstraction layer. |
| ORM / database client | Directly in the data layer. Behind repositories or query services where [data-access](../05-data-and-persistence/data-access.md) says so. |
| General utilities (collection, date, validation libraries) | Use directly |
| External service SDKs (payment, email, storage, search) | Behind your own port or gateway interface, one adapter per provider |
| Volatile or likely-to-be-replaced library, or one with an awkward API used in many places | Behind a small module of your own |
| Clock, randomness, ID generation in business logic that needs deterministic tests | Behind a tiny interface or injected function |

### Upgrading and removing

- Patch and minor upgrades: batch them regularly, run the full test suite, in their own change.
- Major upgrades: one dependency per change; read the migration guide; fix deprecations before upgrading where possible.
- When you delete the last use of a dependency, remove it from the manifest and lockfile in the same change.
- Never edit the lockfile by hand; use the package manager.

## 6. Decision Criteria

The full tree with examples is at [Should I introduce a new third-party dependency?](./architectural-decisions.md#should-i-introduce-a-new-third-party-dependency). In short:

```text
Can the language, framework or an installed dependency do it?           → use that.
Is it a few clear lines and not security-sensitive?                      → write it.
Does the project already have a library for this purpose?               → use that one.
Does the candidate pass health, security, licence and footprint checks? → no → find another or ask.
Is it an external service or likely to be replaced?                     → add it behind your own interface.
Otherwise                                                               → add it, use it directly, pinned.
```

May module A import from module B?

```text
Is B shared/platform code?                         → yes.
Is A shared/platform code and B a feature module?  → no (DEP-09).
Does B (directly or indirectly) depend on A?       → no: that is a cycle; use section 5 techniques.
Is the import from B's public API?                 → yes. From B's internals → no.
```

## 7. Recommended Examples

Inverting a dependency to remove a cycle:

```ts
// Correct
// modules/orders/application/ports/shipment-scheduler.ts — orders owns what it needs
export interface ShipmentScheduler {
  schedule(request: { orderId: string; address: Address; lines: ShipmentLine[] }): Promise<void>;
}

// modules/shipping/index.ts — shipping depends on orders' port type and implements it
import type { ShipmentScheduler } from '../orders';
export function createShippingModule(deps: { db: Database }): { scheduler: ShipmentScheduler } { /* … */ }

// main.ts — composition root wires them
const shipping = createShippingModule({ db });
const orders = createOrdersModule({ db, shipmentScheduler: shipping.scheduler });
```

Source dependencies: `shipping → orders` only. At runtime `orders` still calls shipping.

An external SDK behind the application's own interface:

```ts
// Correct
// invoicing/application/ports/invoice-mailer.ts
export interface InvoiceMailer {
  sendInvoice(to: EmailAddress, invoice: InvoiceSummary, pdf: Uint8Array): Promise<void>;
}

// invoicing/infrastructure/ses-invoice-mailer.ts — the only file that imports the SDK
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
export class SesInvoiceMailer implements InvoiceMailer { /* … */ }
```

Writing a few lines in place of a dependency:

```ts
// Correct: no package needed
function chunk<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}
```

A change description for a justified addition:

```text
Adds `pdf-lib` 1.17.1 (MIT, no native build step, small transitive tree) to render invoice PDFs.
Nothing installed can produce PDFs. Used only in invoicing/infrastructure/pdf-invoice-renderer.ts
behind the InvoiceRenderer port.
```

## 8. Anti-Patterns

```ts
// Incorrect: inner layer depending on outer (DEP-01)
// orders/domain/order.ts
import { Injectable } from '@nestjs/common';
import { Column, Entity } from 'typeorm';
import { OrderResponseDto } from '../api/order-response.dto';
```

```ts
// Incorrect: shared code depending on a feature (DEP-09)
// shared/formatting.ts
import { Order } from '../modules/orders/domain/order';
export function formatOrderNumber(order: Order): string { /* … */ }
```

`formatOrderNumber` is orders logic; it belongs in the orders module. Now every module importing `shared/formatting` transitively depends on orders.

```jsonc
// Incorrect: dependencies added without need (DEP-07, DEP-08)
{
  "dependencies": {
    "axios": "^1.7.0",        // project already uses the built-in fetch everywhere
    "moment": "^2.30.1",      // project already uses date-fns; moment is in maintenance mode
    "is-odd": "^3.0.1",       // one line of code
    "lodash": "^4.17.21"      // imported for a single `chunk` call
  }
}
```

```ts
// Incorrect: wrapping a stable foundation "in case we switch"
export class HttpFrameworkAdapter {
  get(path: string, handler: AppHandler) { this.express.get(path, (req, res) => handler(new AppRequest(req), new AppResponse(res))); }
}
export class DateWrapper { static now(): Date { return new Date(); } static addDays(d: Date, n: number) { /* … */ } }
```

Nobody is switching web framework, and if they did the wrapper would not survive it. It hides documented APIs behind undocumented ones.

Other forms: relying on a transitive package that "is there anyway" (DEP-05); `"some-lib": "latest"` or `github:someone/fork#main` (DEP-04, DEP-11); a test library in runtime dependencies (DEP-06); a framework major upgrade folded into a feature branch (DEP-10); vendor SDK types (`Stripe.PaymentIntent`) in use-case signatures; two modules importing each other through "just types".

## 9. Exceptions

- **Type-only imports across a boundary** still count as dependencies for direction and cycles: the compile-time coupling is the same. No exception.
- **Security fixes.** An urgent patch for a vulnerable dependency MAY ship with the change that is already going out, if waiting is riskier; say so in the description (DEP-10).
- **Framework annotations in the domain** are allowed only where the profile records that trade ([clean-architecture](./clean-architecture.md), section 9).
- **Scripts and tooling** outside the shipped application (one-off data scripts, local tools) MAY use extra development dependencies freely; DEP-03 to DEP-06 still apply.
- **Small projects** have no module direction rules to follow beyond layer direction and "no cycles"; the third-party rules apply in full.
- **Client policy.** A client's approved-library list or licence policy replaces steps 4–6 of the checklist where stricter.

Record lasting deviations in `.ai/project/profile.md` with the rule ID.

## 10. Verification Checklist

- [ ] No import added by the change points from an inner or lower layer to an outer or higher one, or from shared code to a feature module (DEP-01, DEP-09).
- [ ] The project's cycle or architecture check passes; no new mutual imports between modules (DEP-02).
- [ ] The dependency manifest diff was reviewed: every added package was intended, justified in the description, and passed the checklist (DEP-03, DEP-07).
- [ ] No added package duplicates the purpose of an existing one (DEP-08).
- [ ] The lockfile is committed and changed only by the package manager; versions are pinned, none is `latest`, a branch or a URL (DEP-04, DEP-11).
- [ ] Every package imported in changed code is declared directly in the manifest (DEP-05), in the right group (DEP-06).
- [ ] No unrelated version bumps are in the diff (DEP-10).
- [ ] Packages whose last use was removed are gone from the manifest.
- [ ] New external-service SDKs are imported in one adapter file only.
