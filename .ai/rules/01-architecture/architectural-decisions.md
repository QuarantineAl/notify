# Architectural Decisions

> Scope: the single home of the thirteen "Should I …?" decisions (service, repository, interface, domain service, factory, CQRS, event, shared utility, module, microservice, inheritance or composition, third-party dependency, abstracting duplication), each with a decision tree and a yes and a no example, plus when to write an ADR; how to build each thing once you have decided is in the file linked from its section.
> Rule ID prefix: `ADEC`
> Related: [architecture-principles](./architecture-principles.md), [complexity-management](../00-foundation/complexity-management.md), [dry-kiss-yagni](../00-foundation/dry-kiss-yagni.md), [pattern-selection](../04-design-patterns/pattern-selection.md), [architectural-decision-workflow](../12-agent-workflow/architectural-decision-workflow.md), [ADR template](../../templates/architecture-decision-record.md)

## At a glance

- **ADEC-01** Before creating any of the thirteen elements (service, repository, interface, factory, event, module, dependency ...) that the task or architecture does not require, walk its decision tree and be able to name the branch that gave the yes.
- **ADEC-02** When the project profile or established code settles a question, follow it even where the tree differs. If it seems harmful, raise it; do not diverge silently.
- **ADEC-03** Decisions in the "When to write an ADR" table are confirmed with the user before implementation and recorded as an ADR.
- **ADEC-04** Never create an element "to complete the pattern" or for symmetry with a neighbour when its tree says no, unless the profile makes it a uniform convention.
- **ADEC-05** Never answer yes on a predicted future need that is not a confirmed, scheduled requirement.
- **Default:** Every tree starts at no. If you reach the end without a clear yes, the answer is no; build the smallest form when it is yes.

## 1. Purpose

Most overengineering and most tangled code come from the same small set of decisions made by habit: add a service, add an interface, extract a helper, publish an event. This file turns each of those decisions into a tree that ends in a concrete answer. Other rule files link here and do not repeat the trees. It applies to every project and every task. Use it at the moment you are about to create a new class, file, module, dependency or deployable that the task did not explicitly ask for.

## 2. Core Principles

- **A pattern is a tool, not a requirement.** Nothing in this rule set is built because it has a name. It is built because the code in front of you has the problem the tool solves.
- **The default answer is no.** Each tree starts from the simplest thing that works and asks for evidence before adding anything. If you reach the end of a tree without a clear yes, the answer is no.
- **Evidence is present-tense.** "There are two payment providers" is evidence. "We might add a second provider" is not, unless it is a confirmed, scheduled requirement.
- **The project's own decisions come first.** If the project profile or the existing code already answers the question (every write goes through a use case; all persistence is behind repositories), follow that and skip the tree. The trees are for what the project has not decided.
- **A no is cheap to reverse; a yes is not.** Adding a service, interface or module later is an easy refactoring once the need is visible. Removing one that everything depends on rarely happens.

## 3. Mandatory Rules

**MUST**

- **ADEC-01** Before creating any of the thirteen things below without the task or the project's architecture requiring it, you MUST apply its decision tree and be able to state which branch gave the yes, because unexamined additions are how accidental complexity accumulates ([complexity-management](../00-foundation/complexity-management.md)).
- **ADEC-02** When the project profile or established code already settles a question, you MUST follow that answer even where the tree here would differ, because consistency within a project outranks the generic default (priority order in [instructions](../../instructions.md)). If the established answer seems harmful, raise it; do not diverge silently.
- **ADEC-03** Decisions listed under [When to write an ADR](#when-to-write-an-adr) MUST be confirmed with the user before implementation and recorded as an ADR, because they change how all later work is done and their reasons are otherwise lost.

**MUST NOT**

- **ADEC-04** You MUST NOT create an element "to complete the pattern" or for symmetry with a neighbouring feature when its tree says no (an empty service beside a controller because other controllers have one, an interface because sibling classes have one), unless the profile makes it a uniform convention, because symmetry is not a requirement and each such file is permanent reading cost.
- **ADEC-05** You MUST NOT answer yes on the basis of a predicted future need that is not a confirmed, scheduled requirement, because predicted needs usually arrive in a different shape, if at all ([dry-kiss-yagni](../00-foundation/dry-kiss-yagni.md), DKY-04).

**SHOULD**

- When a tree gives a yes, you SHOULD build the smallest form of the thing (a function before a class, one interface method before five).
- When evidence is borderline, you SHOULD choose no and mention in your summary what would change the answer.
- You SHOULD re-run the relevant tree when deleting code: if the reason for an abstraction is gone (the second implementation was removed), remove the abstraction too.

**SHOULD NOT**

- You SHOULD NOT write an ADR for a decision that affects one feature and is easy to reverse.

**MAY**

- A project MAY override any tree in its profile ("all modules use repositories"). The profile then is the answer.

## 4. Responsibilities

| Question | Jump to | Built according to |
| --- | --- | --- |
| Service / use case | [Should I create a service?](#should-i-create-a-service) | [services-and-use-cases](../03-components-and-responsibilities/services-and-use-cases.md) |
| Repository | [Should I create a repository?](#should-i-create-a-repository) | [repositories](../03-components-and-responsibilities/repositories.md), [data-access](../05-data-and-persistence/data-access.md) |
| Interface | [Should I introduce an interface?](#should-i-introduce-an-interface) | [interfaces-and-abstractions](../03-components-and-responsibilities/interfaces-and-abstractions.md) |
| Domain service | [Should I create a domain service?](#should-i-create-a-domain-service) | [domain-services](../03-components-and-responsibilities/domain-services.md) |
| Factory | [Should I create a factory?](#should-i-create-a-factory) | [factories](../03-components-and-responsibilities/factories.md) |
| CQRS | [Should I use CQRS?](#should-i-use-cqrs) | [cqrs](../04-design-patterns/cqrs.md) |
| Event | [Should I introduce an event?](#should-i-introduce-an-event) | [observer-and-events](../04-design-patterns/observer-and-events.md), [messaging-and-events](../06-api-and-integration/messaging-and-events.md) |
| Shared utility | [Should I create a shared utility?](#should-i-create-a-shared-utility) | [shared-code](../02-code-organization/shared-code.md) |
| New module | [Should I create a new module?](#should-i-create-a-new-module) | [modular-monolith](./modular-monolith.md) |
| Microservice | [Should I create a separate microservice?](#should-i-create-a-separate-microservice) | [microservices](./microservices.md) |
| Inheritance or composition | [Should I use inheritance or composition?](#should-i-use-inheritance-or-composition) | [engineering-principles](../00-foundation/engineering-principles.md), [solid-principles](../00-foundation/solid-principles.md) |
| Third-party dependency | [Should I introduce a new third-party dependency?](#should-i-introduce-a-new-third-party-dependency) | [dependency-management](./dependency-management.md) |
| Abstract duplication | [Should I abstract duplicated code?](#should-i-abstract-duplicated-code) | [dry-kiss-yagni](../00-foundation/dry-kiss-yagni.md) |

Choosing between design patterns in general (strategy, decorator, adapter …) is owned by [pattern-selection](../04-design-patterns/pattern-selection.md).

## 5. Implementation Guidelines

How to use the trees:

1. **Check the project first.** Read the profile and look at how two or three existing features of the same kind are built. If they answer the question, do the same (ADEC-02).
2. **Find the tree** in section 6 and walk it with the code you have, not the code you imagine.
3. **Stop at the first concrete answer.** Do not continue down a tree looking for a reason to say yes.
4. **Build the smallest form** and link to the "built according to" file for the details.
5. **Say what you decided** in the task summary when the decision was not obvious, in one line: "No repository: the two queries are used once each and the project uses the ORM directly."
6. **Escalate when the tree ends in "raise it".** Those are decisions for the user and usually for an ADR.

Size words (small, medium, large) are defined in [complexity-management](../00-foundation/complexity-management.md), section 5.

## 6. Decision Criteria

### Should I create a service?

A service (or use case) should exist when it represents meaningful application behaviour or orchestration.

```text
Does the project route every operation through a service/use case by convention?
├─ yes → create one, in the project's style. Stop.
└─ no ↓
Does the operation apply a business rule, or perform more than one write,
or call an external system, or need a transaction?
├─ yes → create a service function / use case for this operation.
└─ no ↓
Is the same operation needed from a second entry point (another endpoint, a job, a CLI, an event handler)?
├─ yes → create it, so both entry points share one implementation.
└─ no  → no service. The handler validates and calls the data layer directly
         (relaxed layering; layered-architecture.md section 5).
         (Clean Architecture modules: writes always go through a use case; plain reads use a query service.)
```

- **Yes:** "Place order" checks stock, calculates the total, creates the order and lines, reserves stock and requests payment. That is a `PlaceOrder` use case.
- **No:** `GET /products/:id` returns one row mapped to a response. A `ProductService.getById()` that calls `productRepository.getById()` adds nothing; the handler queries directly.

Also no: a service per table (`OrderLineService`), or adding the 40th method to `OrderService`. Prefer one use case per operation or a service per cohesive capability.

### Should I create a repository?

A repository should exist when it provides useful persistence abstraction. The wider comparison (direct ORM, repository, data mapper, query service, read model) is in [data-access](../05-data-and-persistence/data-access.md).

```text
Does the project already put persistence behind repositories?
├─ yes → add or extend the repository for this aggregate. Stop.
└─ no ↓
Does the module keep its domain independent of the ORM (Clean Architecture / tactical DDD)?
├─ yes → repository per aggregate root: interface in the core, implementation in infrastructure.
└─ no ↓
Is non-trivial query or mapping logic for the same data repeated in several places,
or must an aggregate with invariants always be loaded and saved whole,
or does business logic need unit tests that cannot reasonably run against a real or in-memory database?
├─ yes → introduce a repository (or a query module) for that data, with intent-named methods.
└─ no  → no repository. Use the ORM directly from the service or handler.
```

- **Yes:** the `Order` aggregate has lines and invariants, must be loaded and saved whole, and `PlaceOrder`/`CancelOrder` are unit-tested with an in-memory `OrderRepository`.
- **No:** a small admin app updates a product's name. The ORM already is a repository; `ProductRepository.update(id, data)` wrapping `db.product.update` is a pass-through.

Also no: a generic `BaseRepository<T>` re-exposing `findAll/findById/save/delete`; a repository per table inside one aggregate; a repository for a read-only report (use a query service).

### Should I introduce an interface?

An interface should exist when it provides meaningful decoupling, substitutability, testing benefit or an architectural boundary.

```text
Are there two or more real implementations now (or a second being written in this change)?
├─ yes → interface.
└─ no ↓
Does it mark an architectural boundary the project defines
(core → infrastructure port, a module's public API, a plugin point for external code)?
├─ yes → interface, owned by the consumer side.
└─ no ↓
Does the implementation do I/O or is it slow/non-deterministic (network, clock, randomness),
AND tests need a substitute, AND the language cannot substitute a concrete class easily?
├─ yes → interface, shaped to what the caller uses.
└─ no  → no interface. Depend on the concrete class or function.
```

- **Yes:** `PaymentGateway` in the application layer, implemented by `StripePaymentGateway` and by a fake in tests; a second provider is plausible and it is an architectural boundary.
- **No:** `IOrderTotalCalculator` for the one pure `OrderTotalCalculator` in the same module. Tests use the real class. Delete the interface.

In structurally typed languages a test can pass any object of the right shape, so the third branch rarely yields yes on its own. See [solid-principles](../00-foundation/solid-principles.md), SOLID-04.

### Should I create a domain service?

Only relevant where the module has a domain model with behaviour.

```text
Is the logic a business rule (not orchestration, not I/O)?
├─ no  → it belongs in a use case (orchestration) or an adapter (I/O). Stop.
└─ yes ↓
Does it concern the state of one entity or value object?
├─ yes → make it a method on that entity/value object. Stop.
└─ no ↓
Does it need several aggregates, or a policy/calculation that belongs to none of them?
├─ yes → domain service: stateless, named in business language, taking the objects as parameters.
└─ no  → keep it where it is.
```

- **Yes:** deciding whether an order can be placed on credit needs the `Order` total and the `Customer`'s credit terms and open balance. Neither entity owns the rule: `CreditPolicy.canPlaceOnCredit(order, customerCredit)`.
- **No:** "an order can be cancelled only while placed or paid" concerns the order's own state: `order.cancel()`. An `OrderCancellationService` holding that check leaves the entity anemic.

Also no: a "domain service" that loads from repositories, sends email and saves. That is a use case.

### Should I create a factory?

A factory should exist when object creation has meaningful complexity.

```text
Can the object be created correctly with its constructor or one static creation method
(new Order(...), Order.place(...), Money.of(...))?
├─ yes → no factory. Stop.
└─ no ↓
Does creation need one of these?
  - choosing among several concrete types at runtime from data or configuration
  - collaborators the caller should not know about (ID generator, clock, price lookup)
  - assembling several objects that must be consistent with each other
  - the same multi-step construction repeated in several callers
├─ yes → factory (function or class), placed with the thing it creates.
└─ no  → no factory.
```

- **Yes:** creating a `Shipment` selects the carrier-specific label format, computes parcels from order lines and product dimensions, and assigns a tracking reference from a generator. `ShipmentFactory.forOrder(order, products)` keeps that out of three use cases.
- **No:** `OrderLineFactory.create(productId, quantity, price)` that returns `new OrderLine(productId, quantity, price)`.

A static creation method on the class (`Order.place(customerId, lines)`) is the first step up from a constructor and is usually enough. Dependency-injection wiring is not a factory decision; see [dependency-injection](../03-components-and-responsibilities/dependency-injection.md).

### Should I use CQRS?

CQRS should be introduced only when read/write separation offers real benefit. It comes in two forms, light and full, defined in [cqrs](../04-design-patterns/cqrs.md) (other texts call them level 1 and level 2); take the lighter one unless it leaves a problem.

```text
Do reads and writes work acceptably through the same model?
├─ yes → no CQRS. Stop.
└─ no ↓
Is the problem that read screens need shapes (joins, aggregates, projections) that are awkward
or slow to produce by loading domain objects?
├─ yes → Light CQRS: separate query functions/services returning read DTOs straight from the
│        database, beside the write-side use cases. Same database, no new infrastructure. Stop
│        unless a problem remains.
└─ ↓
Is there a measured read-performance or scaling problem that light-CQRS queries and indexes
cannot solve, or do read and write loads need to scale separately?
├─ yes → Full CQRS: dedicated read model (denormalised tables / separate store) updated from
│        write-side events. Accept eventual consistency. Raise it; ADR required.
└─ no  → stay at light CQRS.
```

- **Yes (light CQRS):** the order list screen shows customer name, item count, payment and shipment status for 50 orders per page. Loading 50 `Order` aggregates plus related modules is slow and clumsy; an `OrderListQuery` with one SQL projection is right.
- **No:** a product admin CRUD module. One model reads and writes it. Splitting into `CreateProductCommandHandler` and `GetProductQueryHandler` with a mediator doubles the files for no gain.

A command/query bus or mediator library is not required in either form. Event sourcing is a separate, much larger decision that always needs an ADR.

### Should I introduce an event?

```text
Does the caller need the result of the reaction to continue or to answer the user?
├─ yes → direct call. No event. Stop.
└─ no ↓
Is there exactly one reaction, in the same module, that always belongs to this operation?
├─ yes → direct call. No event. Stop.
└─ no ↓
Is at least one of these true?
  - several unrelated reactions to the same occurrence
  - the reacting code lives in another module that the source must not depend on
  - the reaction may fail or be slow without failing the original operation
├─ no  → direct call.
└─ yes → publish an event, named as a past-tense business fact.
         Must the reaction survive a crash, be retried, or cross a process boundary?
         ├─ no  → in-process domain event (observer-and-events.md).
         └─ yes → durable message via outbox/broker (messaging-and-events.md).
                  First broker in the project? Raise it; ADR required.
```

- **Yes:** when an order is placed, shipping creates a shipment, invoicing drafts an invoice and notifications emails the customer. Orders should know none of them: publish `OrderPlaced`.
- **No:** placing an order must reserve stock, and the order must fail if stock is short. That is a direct call whose result is needed. An event would hide a required step and its failure.

Also no: an event with no subscriber "for future use"; events used as a hidden function call where the publisher waits for a reply.

### Should I create a shared utility?

```text
Does the language, standard library, framework or an installed dependency already do this?
├─ yes → use that. Stop.
└─ no ↓
Is the code about a business concept (orders, prices, customers)?
├─ yes → it is not a utility. Put it in the module that owns the concept and let others
│        call that module's API. Stop.
└─ no (generic, domain-free) ↓
Is it used in one place?
├─ yes → keep it as a private function next to its caller. Stop.
└─ no ↓
Is it used in several places within one module only?
├─ yes → a helper file inside that module.
└─ no ↓
Does it have three real callers in different modules or features, same meaning in each?
├─ no (two) → leave it in the first one and import it from there, or duplicate it if small.
└─ yes → shared utility: small, pure, named for what it does, with tests.
         See shared-code.md (SHARED-01).
```

- **Yes:** `chunk(items, size)` and `retryWithBackoff(operation, options)` are used by the invoicing export, the shipping sync and the catalogue import, and mean the same in all three.
- **No:** `formatOrderNumber(order)` used by orders and invoicing. It encodes an orders rule; it lives in the orders module and is exposed in its DTOs.

Also no: `utils.ts`, `helpers.ts` or `common.ts` as a destination. A shared file is named for its content (`chunk.ts`, `retry.ts`, `money-format.ts`).

### Should I create a new module?

Applies in modular codebases. In a small layered project, add a feature folder and stop.

```text
Does the new code belong to a business capability an existing module already owns?
├─ yes → put it in that module. Stop.
└─ no ↓
Is it a distinct business capability: its own vocabulary, its own data, its own rules,
describable in one sentence without naming another module?
├─ no  → it is part of an existing module, or a technical concern (platform/shared). Stop.
└─ yes ↓
Would it need the internals or tables of an existing module for most of its work,
or would most features touch both?
├─ yes → not separate enough: keep it inside that module (a sub-folder is fine).
└─ no  → new module with a public API and its own tables.
         Does this add or move a major module boundary? → confirm with the user; ADR.
```

- **Yes:** returns and refunds arrive as a feature area with their own lifecycle (requested, approved, received, refunded), their own data and rules, using orders and payments only through their APIs. New `returns` module.
- **No:** "order notes" (staff can attach notes to an order). Same vocabulary, same lifecycle, same data owner as orders. A folder inside `orders`.

Also no: a module per entity, a module per layer, a `core` module for "important things". See [modular-monolith](./modular-monolith.md), MODMON-07.

### Should I create a separate microservice?

The default answer is no. Full criteria and costs are in [microservices](./microservices.md).

```text
Can the capability live as a module in the existing deployable?
├─ yes, and no requirement below applies → module. Stop.
└─ ↓
Is there a concrete, written requirement that a module cannot meet?
  - independent scaling, with numbers
  - several teams blocked by a shared release train, after modularising
  - hard isolation (regulatory, security scope, fault isolation)
  - a technology the capability truly requires
  - a different availability or release cadence the business requires
├─ no  → module. Stop.
└─ yes ↓
Is the boundary already clean as a module (public API only, own tables, no cross-module
transactions), and does the team have automated delivery, central logging and tracing?
├─ no  → fix those first, as a module. Re-evaluate afterwards.
└─ yes → raise it with the user with the costs stated; ADR required; extract this one service.
```

- **Yes:** product image processing needs GPU instances, bursts to hundreds of jobs per minute during catalogue imports, and runs on a different runtime from the main application. Requirement stated with numbers; boundary is an asynchronous job queue already.
- **No:** "invoicing is getting big and we want cleaner boundaries." That is a module-boundary problem; a network between the parts will not clean it.

A separately deployed worker or scheduler running the same codebase is not a microservice and does not need this tree.

### Should I use inheritance or composition?

```text
Does the framework require extending a base class here (controller, entity, exception, component)?
├─ yes → extend it, as documented; keep your own logic out of deep hierarchies. Stop.
└─ no ↓
Is the goal only to reuse some code from another class?
├─ yes → composition: inject the collaborator or call a function. Stop.
└─ no ↓
Is the new type truly a kind of the base type: usable everywhere the base is, honouring all its
behaviour, with no method to disable or stub out?
├─ no  → composition (and an interface if several types must be handled uniformly).
└─ yes ↓
Is the base type stable, designed for extension, and the hierarchy at most one or two levels?
├─ yes → inheritance is acceptable.
└─ no  → composition.
```

- **Inheritance:** `OrderNotCancellableError extends DomainError`. A true is-a relationship, one level, and the base exists to be extended.
- **Composition:** `ExpressShippingCalculator` and `StandardShippingCalculator` both need zone lookup and weight rounding. Give each a `ZoneTable` and call a shared `roundWeight()` function; do not create `BaseShippingCalculator` with protected helpers.

For behaviour that varies along more than one axis (carrier and speed and region), inheritance produces a class explosion; compose strategies instead ([strategy-pattern](../04-design-patterns/strategy-pattern.md)). Interface implementation is not inheritance in this sense and is always available.

### Should I introduce a new third-party dependency?

The rules and the full evaluation checklist are in [dependency-management](./dependency-management.md) (DEP-03, DEP-07, DEP-08).

```text
Does a requirement of the current task need this capability?
├─ no  → do not add it. Stop.
└─ yes ↓
Does the language, standard library, framework or an installed dependency provide it?
├─ yes → use that. Stop.
└─ no ↓
Is it security-sensitive or deceptively hard (crypto, password hashing, tokens, time zones,
parsing standard formats, sanitising HTML)?
├─ yes → use a well-established library; never hand-roll. Continue to the checks below.
└─ no  → Could you write it in a few clear lines you would be happy to own?
         ├─ yes → write it. Stop.
         └─ no ↓
Does the candidate pass the checks: maintained, widely used, no concerning advisories,
compatible licence, acceptable transitive and bundle footprint, fits the project's versions?
├─ no  → look for another candidate, or ask the user.
└─ yes ↓
Does it shape the architecture (ORM, broker client, state management, DI container, UI framework)?
├─ yes → raise it with the user; ADR required.
└─ no  → add it, pinned, and say why in the change description.
         External service SDK or likely to be replaced? → use it behind your own interface.
```

- **Yes:** invoices must be produced as PDF. Nothing installed renders PDFs and writing a PDF generator is not a few lines. Add a maintained PDF library, used in one renderer adapter.
- **No:** a utility package for `chunk` and `uniq`, or a second HTTP client when the project already has one.

### Should I abstract duplicated code?

Principles and the reasoning are in [dry-kiss-yagni](../00-foundation/dry-kiss-yagni.md).

```text
Do the copies express the same business rule or contract, so that a change to one must
always be made to all?
├─ yes → single source now, even at two copies. Put it in the module that owns the rule. Stop.
└─ no / not sure ↓
Are there at least three occurrences?
├─ no  → leave the duplication. Stop.
└─ yes ↓
Would the shared version need flags, mode parameters or type checks to serve its callers?
├─ yes → the occurrences are less alike than they look. Extract only the identical core,
│        or nothing. Stop.
└─ no ↓
Are all occurrences in the same module?
├─ yes → extract a function in that module.
└─ no  → Is it generic and domain-free?
         ├─ yes → shared utility (see "Should I create a shared utility?").
         └─ no  → leave it duplicated; module independence is worth more than the saved lines.
```

- **Yes:** VAT calculation appears in the order total and in the invoice generator. It is one rule; a difference between them is a bug. One `calculateVat(net, country, customerType)` owned by the module responsible for tax, used by both.
- **No:** the `Customer` form and the `Product` form both validate "name: required, max 100 characters". Two rules that happen to match today. Leave both.

Also no: a base class or generic helper extracted from two controllers because they "look the same". Similar shape is consistency, not duplicated knowledge.

### When to write an ADR

Write an ADR, using the [ADR template](../../templates/architecture-decision-record.md), when a decision is **hard to reverse, affects more than one module or the whole team, and has real alternatives**. Confirm the decision with the user first (ADEC-03).

| Write an ADR for | Do not write an ADR for |
| --- | --- |
| Choosing or changing the architectural style of the system or a module | Adding a service, repository, interface, factory or domain service by the trees above |
| Monolith versus services; extracting or merging a service | Adding a feature folder or a helper |
| Choosing the persistence strategy, database, or ORM | Adding an index, a column, a query |
| Introducing full CQRS (a separate read model), or event sourcing | Light CQRS (query services on the same database) |
| Introducing a message broker or event-driven communication between modules or services | One in-process event in a project that already uses them |
| Adding, splitting, merging or moving a major module boundary | Moving a file within a module |
| Adopting an architecture-shaping dependency (framework, DI container, state management) | Adding a small, well-justified library |
| A lasting deviation from a MUST in these rules | A one-off exception explained in the change description |

Test: "Would a new team member, six months from now, ask why it is like this, and would the answer be lost?" If yes, write it. Lasting project conventions that are not decisions between alternatives (naming, folder layout) go in `.ai/project/profile.md` instead. The steps an agent follows are in [architectural-decision-workflow](../12-agent-workflow/architectural-decision-workflow.md).

## 7. Recommended Examples

One feature, walked through the trees. Task: "Customers can cancel an order; refund the payment; email a confirmation." Project: medium modular monolith; `orders` uses use cases and an `OrderRepository`; in-process events already exist.

| Question | Answer | Why |
| --- | --- | --- |
| Service? | Yes: `CancelOrder` use case | Rule, several writes, external call; project convention |
| Repository? | Use the existing `OrderRepository` | Project already decided; no new one |
| Interface? | No new one | `PaymentsApi` already exists as the payments module's public API |
| Domain service? | No | "Can be cancelled" concerns one order: `order.cancel()` |
| Factory? | No | Nothing complex is constructed |
| CQRS? | No | No read-side problem |
| Event? | Yes: `OrderCancelled` | Email is a reaction in another module that may fail without failing the cancellation; the refund is a direct call because the result is needed |
| Shared utility / module / microservice / dependency? | No | Nothing in the task needs one |
| ADR? | No | Nothing hard to reverse |

```ts
// Correct: the whole change
// orders/domain/order.ts
cancel(requestedBy: CustomerId, now: Date): void {
  if (!this.customerId.equals(requestedBy)) throw new NotOrderOwnerError(this.id);
  if (this.status !== 'placed' && this.status !== 'paid') throw new OrderNotCancellableError(this.id, this.status);
  this.status = 'cancelled';
  this.events.push({ type: 'OrderCancelled', orderId: this.id.value, cancelledAt: now });
}

// orders/application/cancel-order.ts
export class CancelOrder {
  constructor(
    private readonly orders: OrderRepository,
    private readonly payments: PaymentsApi,
    private readonly events: EventPublisher,
    private readonly clock: Clock,
  ) {}

  async execute(command: { orderId: string; requestedBy: string }): Promise<void> {
    const order = await this.orders.getById(OrderId.of(command.orderId));
    order.cancel(CustomerId.of(command.requestedBy), this.clock.now());
    if (order.paymentId) await this.payments.refund(order.paymentId.value, order.total);
    await this.orders.save(order);
    await this.events.publishAll(order.pullEvents());
  }
}
// + one route in orders/api, one handler in notifications subscribing to OrderCancelled, tests.
```

The same task in a small layered project: one route handler, an `assertCancellable(order, customerId)` function, a direct refund call through the existing payment client, a direct call to the mailer. No use-case class, repository or event, because none of their trees gives a yes there.

## 8. Anti-Patterns

```text
// Incorrect: the same cancel feature, every question answered yes by habit
orders/application/interfaces/i-cancel-order.use-case.ts        interface, one implementation
orders/application/cancel-order.use-case.ts
orders/domain/services/order-cancellation.domain-service.ts     the rule that belongs in Order
orders/domain/factories/order-cancelled-event.factory.ts        wraps one object literal
orders/application/commands/cancel-order.command.ts
orders/application/commands/cancel-order.command-handler.ts     calls the use case
orders/infrastructure/repositories/order-cancellation.repository.ts   second repository for the same aggregate
shared/utils/order-status.utils.ts                              orders rule in shared code
payments/…/refund-requested.event.ts                            event used as a call whose result is awaited
```

Nine files where three were needed, an anemic entity, and a required step (the refund) hidden behind an event (ADEC-01, ADEC-04).

Other forms:

- **Habit answers.** "Controllers always get a service", "services always get an interface", "entities always get a repository and a factory". Each is a tree skipped.
- **Future-proofing.** "We may switch database / add providers / go to microservices later" used as the yes (ADEC-05).
- **Tree shopping.** Walking past a clear no to find a branch that permits the thing you wanted to build.
- **Never reconsidering.** Keeping the interface after its second implementation was deleted, or the event after its last subscriber was removed.
- **Under-building by the same habit.** Answering no without walking the tree: a 200-line handler with rules, three writes and no transaction, because "services are overengineering". The trees give yes answers too.
- **ADR for everything, or for nothing.** A record per helper function buries the real decisions; no record for "we split out a payments service" loses the one that mattered.

## 9. Exceptions

- **Project conventions override trees** (ADEC-02). If the profile says every endpoint has a use case, create it even for a trivial read, and do not argue the point inside a feature task.
- **Framework conventions.** Where the framework's standard approach creates an element by default (a form-request class, a generated repository interface, a module per feature), follow the framework; its technology file under [13-technology-specific](../13-technology-specific/README.md) says which elements are free and which are still decisions.
- **Explicit instruction.** When the user asks for a specific structure, build it. If a tree gives a clear no, say so once, briefly, and proceed as asked.
- **Confirmed roadmap.** A requirement that is written down and scheduled counts as present evidence (ADEC-05). Name where it is recorded.
- **Prototypes** may answer no to everything, including trees that would say yes; state that the code is a prototype.

## 10. Verification Checklist

- [ ] For every new service, repository, interface, domain service, factory, event, shared utility, module, deployable or dependency in the change, I can name the tree branch that justified it (ADEC-01).
- [ ] Where the project already had an answer, the change follows it (ADEC-02).
- [ ] No element exists only for symmetry or "to complete the pattern" (ADEC-04).
- [ ] No yes rests on an unconfirmed future need (ADEC-05).
- [ ] Each thing built is in its smallest useful form: no unused methods, parameters or extension points.
- [ ] Operations with rules, several writes or external calls were not left inline in a handler.
- [ ] Decisions in the ADR table were confirmed with the user and have an ADR; no ADR was written for a minor decision (ADEC-03).
- [ ] Non-obvious yes or no decisions are stated in one line each in the task summary.
- [ ] Abstractions whose reason disappeared in this change were removed.
