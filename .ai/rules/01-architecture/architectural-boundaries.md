# Architectural Boundaries

> Scope: what an architectural boundary is, how to define one (public API, private internals), how to enforce it (language visibility, import rules, architecture tests) and how to cross it properly (contracts, data, errors, transactions); which way dependencies point is in dependency-management.md, and the specific boundaries of each style are in that style's file.
> Rule ID prefix: `BOUND`
> Related: [architecture-principles](./architecture-principles.md), [dependency-management](./dependency-management.md), [modular-monolith](./modular-monolith.md), [clean-architecture](./clean-architecture.md), [microservices](./microservices.md), [dto-and-data-transfer](../03-components-and-responsibilities/dto-and-data-transfer.md), [testing-strategy](../09-testing/testing-strategy.md)

## At a glance

- **BOUND-01, BOUND-02** Every module boundary has an explicit public surface (one entry file or exported package). Use other modules, layers and services only through it: never import internal files, query their tables or call private endpoints.
- **BOUND-03, BOUND-07** Enforce boundaries automatically where the stack has tooling, checked in CI. Never suppress, weaken or bypass a check to pass without raising it and recording the exception. Small projects without modules may rely on review.
- **BOUND-04, BOUND-08** Data crossing module or service boundaries uses contract types (DTOs, IDs, shared-kernel values, events). A public surface never exposes ORM entities, query builders, transaction handles or HTTP objects.
- **BOUND-05** Validate data from outside the trust boundary (clients, third parties, other organisations' services, files) at that boundary before use.
- **BOUND-06** A change to a consumed public surface is compatible or coordinated: update all in-repo consumers in the same change, and version it across deployables.
- **BOUND-09** Errors crossing a boundary are translated into the contract's error types. Never leak SQL errors, vendor codes or stack traces.

## 1. Purpose

A boundary is a line in the code that says "what is on the other side may only be used through this agreed surface". Boundaries are what make an architecture real: without them, layers and modules are folder names. This file explains the kinds of boundary, how to define one, how to make a machine enforce it, and what may cross it. It applies to any project that has more than one layer or module, and most strongly to modular monoliths, Clean Architecture modules and multi-service systems. It also says when a boundary is not worth having.

## 2. Core Principles

- **A boundary separates things that should be able to change independently.** If two sides always change together, the boundary between them is cost without benefit.
- **A boundary has two parts: a public surface and a private inside.** The public surface is a promise and should be small. The inside is free to change. This is information hiding (Parnas) applied to modules and layers.
- **Unenforced boundaries erode.** Under deadline, the direct import always looks reasonable. Only a failing build keeps a boundary in place over years.
- **Crossing a boundary has a price.** Data is translated, errors are translated, a call may become asynchronous. Each boundary must protect something worth that price. Few strong boundaries beat many weak ones.
- **Both sides own something.** The provider owns the contract and its stability. The consumer owns translating the contract into its own terms. Neither reaches past the contract.

## 3. Mandatory Rules

These rules apply wherever the project's architecture defines a boundary (between layers, between modules, between services).

**MUST**

- **BOUND-01** Every module boundary MUST have an explicit public surface: one entry file or exported package surface listing what other code may use. Everything else is private. Without a stated surface, every file is public by accident and nothing can be changed safely.
- **BOUND-02** Code MUST use another module, layer or service only through its public surface, never by importing internal files, querying its tables or calling its private endpoints, because a consumer of internals breaks on any internal change and removes the provider's freedom to refactor.
- **BOUND-03** Boundaries the project relies on MUST be enforced automatically where tooling exists for the stack (language visibility, import-restriction lint rules, architecture tests, build-level module dependencies), and the check MUST run in CI, because review alone does not catch every import and one accepted violation becomes the pattern others copy. In a small project with two or three layers and no modules, convention and review are enough.
- **BOUND-04** Data crossing a module or service boundary MUST be in types the contract defines (DTOs, IDs, shared-kernel values, events), not internal entities, ORM models or framework objects, because internal types carry behaviour and structure the other side must not depend on. See [dto-and-data-transfer](../03-components-and-responsibilities/dto-and-data-transfer.md).
- **BOUND-05** Data entering from outside the system's trust boundary (clients, third parties, other organisations' services, files) MUST be validated at that boundary before use, because everything inside assumes it holds. See [validation](../07-quality-and-maintainability/validation.md) and [input-validation](../08-security/input-validation.md).
- **BOUND-06** A change to a public surface that other code or other deployables consume MUST be compatible or coordinated: inside one repository, update all consumers in the same change; across deployables, version it ([api-versioning](../06-api-and-integration/api-versioning.md)). An incompatible change breaks consumers the author did not look at.

**MUST NOT**

- **BOUND-07** You MUST NOT suppress, weaken or bypass a boundary check (disable the lint rule on a line, add an exclusion, widen visibility, export an internal "just for this") to make a change pass, without the change being raised and the exception recorded, because the check is the only thing keeping the boundary. If the boundary is wrong, change the boundary deliberately.
- **BOUND-08** A public surface MUST NOT expose the provider's persistence or framework details (query builders, ORM entities, transaction handles, HTTP response objects), because consumers then couple to the technology behind the boundary.
- **BOUND-09** Errors crossing a boundary MUST NOT leak the other side's internals (a SQL error surfacing from a module API, a vendor error code from a gateway, a stack trace in an HTTP response); they are translated into the contract's error types, because leaked errors couple callers to the implementation and can expose sensitive detail. See [error-handling](../07-quality-and-maintainability/error-handling.md).

**SHOULD**

- A public surface SHOULD expose operations in terms of intent (`cancelOrder`), not generic data access (`updateOrder(fields)`).
- A public surface SHOULD be small. Export what a consumer has asked for, not what might be useful.
- Consumers of a foreign or unstable contract SHOULD translate it into their own types in one adapter.
- Boundary tests SHOULD be written at the public surface, so internals can be refactored without rewriting tests.
- Each boundary the architecture relies on SHOULD be listed in the project profile with what enforces it.

**SHOULD NOT**

- You SHOULD NOT introduce a boundary between things that always change together.
- You SHOULD NOT map between two types at a boundary when the two are, and will stay, the same thing within one module and layer.
- You SHOULD NOT add enforcement tooling to a small single-module project.

**MAY**

- Tests MAY import a module's internals to unit-test them, from within that module's own test folder.
- A composition root MAY import concrete implementations from any module in order to wire them.

## 4. Responsibilities

Kinds of boundary, from weakest to strongest:

| Boundary | Separates | Public surface | Typical enforcement | Cost to cross |
| --- | --- | --- | --- | --- |
| **Layer** (within a module) | Kinds of concern: presentation, application, domain, infrastructure | The layer's classes and interfaces | Import rules by folder | Low: function call, sometimes mapping |
| **Module** (within a deployable) | Business capabilities | The module's entry file or exported API | Import rules, package visibility, build modules, architecture tests | Medium: DTO mapping, events |
| **Shared kernel** | Code deliberately shared by modules | Its exports; changed only by agreement | Import rules (it imports no module) | Low, but every change affects all |
| **Service / process** | Independently deployed parts | Network API, event schemas | Physical separation, contract tests | High: network, serialisation, failure handling |
| **Trust boundary** | Your system and anything you do not control | Public API, webhooks, file inputs | Validation, authentication, authorisation | High: everything is validated |
| **Third-party** | Your code and an external service or volatile library | Your own port/gateway interface | Import rule: SDK imported only in the adapter | Medium: adapter and translation |

| The provider of a boundary is responsible for | The consumer is responsible for |
| --- | --- |
| Defining and documenting the public surface | Using only that surface |
| Keeping it stable and compatible | Translating into its own model where the models differ |
| Enforcing its own invariants for every call | Handling the contract's documented errors |
| Translating its internal errors into contract errors | Not depending on undocumented behaviour |

## 5. Implementation Guidelines

### Defining a boundary

1. **Name what is being protected.** "The orders module's rules and tables", "the domain layer's independence from the ORM". If you cannot name it, you do not need the boundary.
2. **Write the public surface.** For a module, an entry file:

```ts
// modules/orders/index.ts — everything other modules may use
export type { OrdersApi } from './application/orders-api';
export type { PlaceOrderCommand, OrderSummary } from './application/contracts';
export type { OrderPlaced, OrderCancelled } from './domain/events';
export { createOrdersModule } from './orders.module';
```

3. **Decide the contract types.** Commands and queries in, DTOs and IDs out, events published, errors that can be returned.
4. **Decide what is allowed to depend on it** and in which direction ([dependency-management](./dependency-management.md)).
5. **Add enforcement** (below) and record the boundary in the project profile.

### Enforcing a boundary

Use the strongest mechanism the stack offers at reasonable cost. From strongest to weakest:

1. **Physical separation.** Separate build units (packages, projects, assemblies, workspaces) with declared dependencies. An undeclared import does not compile.
2. **Language visibility.** Package-private or internal classes, non-exported symbols, explicit module export lists. Make things private by default; export on demand.
3. **Import-restriction rules in the linter or a dependency checker.** Rules such as "files under `modules/*/` may import other modules only via their `index`" and "`domain/` may not import `infrastructure/` or the ORM". Most ecosystems have a tool for this; the technology files name the usual one.
4. **Architecture tests.** Tests that load the code's dependency graph and assert rules: no cycles between modules, domain depends on nothing outward, only `infrastructure` references the ORM. They run with the test suite ([testing-strategy](../09-testing/testing-strategy.md)).
5. **Database-level separation.** A schema per module, or a database role per module with rights only to its own tables, so a cross-module query fails.
6. **Convention and review.** Always present; sufficient only for small projects.

A rule set for a modular monolith with Clean Architecture modules, expressed independent of tool:

```text
1. modules/<A>/**            may import  modules/<B>/index      only (never modules/<B>/**)
2. modules/*/domain/**       may import  same module's domain, shared/ only
3. modules/*/application/**  may import  same module's domain + application, shared/, other modules' index
4. modules/*/infrastructure/** and api/**  may import  anything in the same module, shared/, platform/
5. shared/**                 may import  nothing from modules/ or platform/
6. no cycles between modules
7. ORM and vendor SDK packages may be imported only under infrastructure/ and platform/
```

When adding a check to an existing codebase with violations, record the current violations as a baseline, fail the build on new ones, and reduce the baseline over time.

### Crossing a boundary

**Calls.** The consumer calls the public surface with contract types. Inside one process this is a function call. The provider validates what its invariants require, even though the caller is trusted code: the provider cannot know which caller forgot.

**Data.** Map at the boundary. The provider maps its entities to DTOs on the way out; the consumer, if its model differs, maps the DTO to its own types on the way in. Pass IDs, not object references, across module boundaries. Do not over-map: between layers of one module, pass the domain object itself where the inner layer's type may be used by the outer layer (outer layers may know inner types; the reverse is not allowed).

**Errors.** Each boundary has its own error vocabulary. An infrastructure adapter turns a driver's unique-violation error into `DuplicateOrderNumberError`; a module API returns `OrderNotFoundError`, not the ORM's "no rows" exception; the HTTP edge turns domain and application errors into status codes.

**Transactions.** A transaction belongs to one side of a module boundary by default. Whether a call into another module joins the caller's transaction is a decision stated in the profile ([modular-monolith](./modular-monolith.md), section 5). Across services there is no shared transaction ([microservices](./microservices.md)).

**Events.** An event published across a boundary is part of the public surface. Its schema is a contract: additive changes only, or a new version.

**Time and trust.** At a trust boundary, authenticate, authorise and validate every request. Between modules in one process, trust the caller's identity context but still enforce the provider's business rules.

### Changing a boundary

Moving a responsibility across a module boundary, splitting or merging modules, or changing which layer may call which is an architectural change: raise it, record an ADR when it is a major boundary ([architectural-decisions](./architectural-decisions.md#when-to-write-an-adr)), update the enforcement rules in the same change.

## 6. Decision Criteria

```text
Do I need a boundary here?
├─ Do the two sides change for different reasons, at different times, or by different people?
│  ├─ no  → no boundary. Keep them together. Stop.
│  └─ yes → Is there something specific to protect (invariants, data ownership,
│           independence from a technology, a trust difference)?
│           ├─ no  → a folder is enough; no contract types, no enforcement.
│           └─ yes → define the boundary: public surface + enforcement.

I need something that is behind a boundary and not on its public surface.
├─ Is it a legitimate need for a consumer?
│  ├─ yes → add a purpose-named operation to the provider's public surface
│  │        (in the same change if you own both sides; otherwise ask the owner).
│  └─ no / it is the provider's job → move the logic into the provider.
└─ Never: import the internal file, query the table, or silence the check (BOUND-02, BOUND-07).

Do I need to map types at this crossing?
├─ Trust boundary or service boundary → always: DTO + validation.
├─ Module boundary → yes: DTOs and IDs out, never entities.
├─ Layer boundary, outer using inner types → no mapping needed.
└─ Layer boundary, inner would receive outer types (request, ORM row) → map before crossing.
```

## 7. Recommended Examples

A consumer needing something new asks through the surface:

```ts
// Correct
// modules/orders/application/orders-api.ts — provider adds a purpose-named query
export interface OrdersApi {
  placeOrder(command: PlaceOrderCommand): Promise<{ orderId: string }>;
  getOrderSummary(orderId: string): Promise<OrderSummary | null>;
  listUninvoicedOrders(completedBefore: Date): Promise<InvoiceableOrder[]>;   // added for invoicing
}

// modules/invoicing/application/generate-invoices.ts — consumer uses only the surface
import type { OrdersApi } from '../../orders';

export class GenerateInvoices {
  constructor(private readonly orders: OrdersApi, private readonly invoices: InvoiceRepository) {}

  async execute(cutoff: Date): Promise<number> {
    const invoiceable = await this.orders.listUninvoicedOrders(cutoff);
    for (const order of invoiceable) {
      await this.invoices.save(Invoice.forOrder(order.orderId, order.customerId, order.lines));
    }
    return invoiceable.length;
  }
}
```

Translating errors and data at a third-party boundary:

```ts
// Correct
// payments/infrastructure/stripe-payment-gateway.ts
export class StripePaymentGateway implements PaymentGateway {
  async charge(orderId: OrderId, amount: Money, method: PaymentMethodToken): Promise<PaymentReceipt> {
    try {
      const intent = await this.stripe.paymentIntents.create(
        { amount: amount.amountMinor, currency: amount.currency.toLowerCase(), payment_method: method.value, confirm: true },
        { idempotencyKey: orderId.value },
      );
      return { paymentId: PaymentId.of(intent.id), capturedAt: new Date(intent.created * 1000) };
    } catch (error) {
      if (isCardDeclined(error)) throw new PaymentDeclinedError(orderId, declineReason(error));
      throw new PaymentProviderUnavailableError('stripe', { cause: error });
    }
  }
}
```

Nothing of Stripe's types or error codes passes the gateway interface.

An architecture test, in outline:

```ts
// Correct
describe('architecture', () => {
  it('domain code does not depend on infrastructure, api or the ORM', () => {
    expect(filesIn('src/modules/*/domain')).not.toImportFrom(['**/infrastructure/**', '**/api/**', '@prisma/client']);
  });
  it('modules import each other only through index.ts', () => {
    expect(filesIn('src/modules/*')).toImportOtherModulesOnlyVia('index.ts');
  });
  it('modules have no dependency cycles', () => {
    expect(moduleGraph('src/modules')).toBeAcyclic();
  });
});
```

The helper names stand for whatever the stack's architecture-test or dependency-check tool provides.

## 8. Anti-Patterns

```ts
// Incorrect: deep import past the public surface (BOUND-02)
import { SqlOrderRepository } from '../../orders/infrastructure/sql-order-repository';
import { Order } from '../../orders/domain/order';
```

```ts
// Incorrect: silencing the guard (BOUND-07)
// eslint-disable-next-line no-restricted-imports
import { calculateOrderTotal } from '../../orders/domain/order-totals';
```

If invoicing needs the total, orders should return it in a DTO.

```ts
// Incorrect: leaky public surface (BOUND-04, BOUND-08)
export interface OrdersApi {
  findOrders(where: Prisma.OrderWhereInput, tx?: Prisma.TransactionClient): Promise<OrderEntity[]>;
  getRepository(): OrderRepository;
}
```

The consumer now writes ORM queries against the orders schema and can save orders itself. The boundary exists in name only.

```ts
// Incorrect: internal error crossing the boundary (BOUND-09)
async getOrderSummary(orderId: string) {
  return this.db.order.findUniqueOrThrow({ where: { id: orderId } });   // throws the ORM's NotFound; returns the row
}
```

Other forms:

- **Barrel that exports everything.** `export * from './domain'; export * from './infrastructure';` in the module's index. A public surface that includes all internals is not a surface.
- **Boundary by wiki.** A diagram says invoicing must not touch orders' tables; nothing in the build checks it; a search of the code finds five joins.
- **Shared database as integration.** Two services, or two modules, "integrating" by reading each other's tables.
- **Boundary everywhere.** A DTO, a mapper and an interface between every pair of classes inside one small module; each feature needs six mappings and protects nothing.
- **Widening instead of asking.** Making a private method public or exporting an entity because one caller wanted it.
- **Trusting the far side of a trust boundary.** Using a webhook payload or client-supplied price without validation (BOUND-05).

## 9. Exceptions

- **Composition root and tests.** The wiring code imports concrete classes across boundaries by design. A module's own tests may import its internals. Exclude both from import rules explicitly, in the rule configuration, not by inline suppressions.
- **Migrations and data fixes** MAY touch several modules' tables in one script when a coordinated schema change requires it; each module's owner reviews its part.
- **Recorded, time-boxed exceptions.** When a boundary must be crossed improperly to ship an urgent fix, add the exception to the check's baseline or allow-list with a comment naming the debt item, not an unexplained inline disable ([technical-debt](../07-quality-and-maintainability/technical-debt.md)).
- **Small projects.** With one module, only layer direction and the trust boundary apply (BOUND-05, BOUND-09). No entry files, contract DTOs between internal parts or tooling are required.
- **Reporting views** published by owning modules are part of their public surface ([modular-monolith](./modular-monolith.md), section 9).

## 10. Verification Checklist

- [ ] Every import added that crosses a module boundary targets that module's public entry point (BOUND-02).
- [ ] The project's boundary checks (import lint, architecture tests, build) were run and pass, with no new suppressions or exclusions (BOUND-03, BOUND-07).
- [ ] Any new or changed module has an entry file that lists its public surface explicitly, without wildcard re-exports of internals (BOUND-01).
- [ ] Types crossing module or service boundaries in this change are contract types, not entities, ORM models or framework objects (BOUND-04, BOUND-08).
- [ ] Input arriving from outside the system is validated at the entry point (BOUND-05).
- [ ] Errors raised across the boundary are the contract's error types; no driver, ORM or vendor error escapes (BOUND-09).
- [ ] Any change to a public surface updated all in-repo consumers, or was versioned for external ones (BOUND-06).
- [ ] If a boundary was added, moved or removed, the enforcement rules and the project profile were updated in the same change.
- [ ] No boundary, DTO or mapper was introduced between things that always change together.
