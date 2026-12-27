# Complexity Management

> Scope: how to judge the complexity a project actually needs, how to keep accidental complexity out (unneeded abstraction, premature optimization, speculative structure), and when added structure is justified; individual "should I add X?" decisions are in architectural-decisions.md.
> Rule ID prefix: `CPLX`
> Related: [engineering-principles](./engineering-principles.md), [dry-kiss-yagni](./dry-kiss-yagni.md), [clean-code](./clean-code.md), [architecture-principles](../01-architecture/architecture-principles.md), [architectural-decisions](../01-architecture/architectural-decisions.md), [anti-patterns](../04-design-patterns/anti-patterns.md)

## At a glance

- **CPLX-01** Before implementing, determine the project's size (small, medium, large/complex) from the profile or the code, and use that size's default structure from section 5.
- **CPLX-02** Do the task at the project's current level of structure. A new architectural element (layer, first-time pattern, messaging, deployable, data store) needs a concrete task requirement and is raised with the user first.
- **CPLX-03** An optimization that hurts readability or adds a component (cache, queue, denormalized table, custom data structure) needs a measurement or stated requirement behind it.
- **CPLX-04** No class, function or layer that only forwards calls, unless the architecture mandates that layer for every flow or it marks a defined boundary.
- **CPLX-05** Never apply a larger project size's structure "so it can grow".
- **CPLX-06** Never skip an obviously correct algorithm or query in the name of avoiding premature optimization: loading a whole table to filter in memory, or a query per row, is a defect.
- **Default:** When unsure between two sizes, choose the smaller. Free defaults (pagination, indexes, no N+1, timeouts) need no measurement; caching, denormalization and batching do.

## 1. Purpose

This file is the rule set's brake. Every other file describes structure you can add; this one says how to decide whether to add it. It defines what complexity is, how to size a project, what the default level of structure is at each size, and what evidence justifies going beyond the default. It applies to every task. It prevents the most common failure of coding agents and of experienced engineers alike: building the architecture of a large system for a small one.

## 2. Core Principles

- **Complexity is anything that makes the system hard to understand or change.** (Ousterhout.) It shows as change amplification (one change, many edits), cognitive load (much to know before a safe edit) and unknown unknowns (not knowing what else must change). Measure a design by these, not by how many patterns it uses.
- **Essential complexity belongs to the problem; accidental complexity belongs to the solution.** Tax rules are essential. A four-layer pass-through around a single query is accidental. You cannot remove the first; you must not add the second.
- **Complexity is incremental.** No single interface or wrapper ruins a codebase. Hundreds of small "harmless" additions do. So each one must justify itself.
- **Deep modules beat shallow ones.** A good module offers a small interface over substantial functionality. A class whose interface is as large as its implementation (a wrapper that renames methods, a service that forwards) adds surface without hiding anything.
- **Structure should match the complexity present, and grow with it.** Start at the default for the project's size. Move up one step when the code shows the need. Refactoring towards more structure when it is needed is normal and cheap compared with carrying unneeded structure for years.
- **Measure before optimizing.** Guesses about performance are usually wrong about where the time goes. Optimizations cost readability; pay only where a measurement says it matters.

## 3. Mandatory Rules

**MUST**

- **CPLX-01** Before starting implementation in a project, you MUST determine its size (small, medium, large/complex) from the project profile or, where there is none, from the code, and use the default level of structure for that size from section 5, because the right amount of architecture depends on it and guessing high is the usual error.
- **CPLX-02** When a task could be done at the project's current level of structure, you MUST do it at that level. Introducing a new architectural element (a new layer, a new pattern used for the first time in the project, a messaging system, a new deployable, a new data store) MUST be justified by a concrete requirement of the task and raised with the user before building it, because such choices change how every later feature is written. See [architectural-decision-workflow](../12-agent-workflow/architectural-decision-workflow.md). Whether the element also needs an ADR is decided by ADEC-03 in [architectural-decisions](../01-architecture/architectural-decisions.md#when-to-write-an-adr).
- **CPLX-03** A performance optimization that makes code harder to read or adds a component (cache, queue, denormalized table, custom data structure) MUST be backed by a measurement or a stated requirement that shows the problem, because an unmeasured optimization adds certain cost for uncertain gain and often optimizes the wrong place.

**MUST NOT**

- **CPLX-04** You MUST NOT add a class, function or layer that only forwards calls to another with the same or renamed parameters, unless the project's architecture mandates that layer for every flow or it marks a boundary defined in [architectural-boundaries](../01-architecture/architectural-boundaries.md), because a pass-through adds a file to read and a place to break while hiding nothing.
- **CPLX-05** You MUST NOT apply the structure of a larger project size "so it can grow", because the growth usually takes a different shape than predicted and the unused structure slows every change until then.
- **CPLX-06** You MUST NOT skip an obviously correct algorithm or query design in the name of avoiding premature optimization. Loading a whole table to filter in memory, or a query per row in a loop, is a defect, not a simplification, because it fails on production data sizes. See [query-optimization](../05-data-and-persistence/query-optimization.md).

**SHOULD**

- You SHOULD prefer the design with the fewest concepts a new reader must learn.
- You SHOULD prefer fewer, deeper modules to many shallow ones.
- When complexity is unavoidable, you SHOULD concentrate it in one well-named place behind a simple interface, not spread it across callers.
- You SHOULD remove structure that no longer earns its place when you are working in that area (an interface left with one implementation after the second was deleted).
- When you notice a design getting harder to change (the same edit in many files, growing flag lists), you SHOULD say so and propose the next step up, not silently keep patching.

**SHOULD NOT**

- You SHOULD NOT introduce a pattern because it is named in these rules. A pattern file describes how to do it well when needed, not a requirement to do it.
- You SHOULD NOT add configurability, plugin points or generic parameters to reduce a hypothetical future edit.
- You SHOULD NOT split code into more files or services to make each one "small" if understanding a feature then requires opening all of them.

**MAY**

- You MAY exceed the default for the project's size in one module that is clearly more complex than the rest (pricing in an otherwise CRUD shop), leaving the other modules at the default.

## 4. Responsibilities

| This file decides | Other files decide |
| --- | --- |
| How to size a project and what the default structure is | Which architecture style fits: [architecture-principles](../01-architecture/architecture-principles.md) |
| What evidence justifies more structure | Each specific "should I add X?": [architectural-decisions](../01-architecture/architectural-decisions.md) |
| What counts as accidental complexity | Which design pattern, if any: [pattern-selection](../04-design-patterns/pattern-selection.md) |
| When optimization is premature | How to measure and optimize: [performance-principles](../10-performance-and-reliability/performance-principles.md) |
| When to say "this needs a bigger change" | Recording and paying down debt: [technical-debt](../07-quality-and-maintainability/technical-debt.md) |

## 5. Implementation Guidelines

### Sizing a project

Read `.ai/project/profile.md` first; if it states the size and architecture, that is the answer. Otherwise look at the code and requirements:

| Signal | Small | Medium | Large / complex domain |
| --- | --- | --- | --- |
| Business rules | Few; mostly store and show | Real rules, multi-step processes | Many interacting rules and invariants |
| Feature areas | A handful | Several, with clear seams | Many; distinct sub-domains with their own language |
| Integrations | 0–2 | More than a handful | Many, some critical |
| Teams | One | One or two | Several |
| Expected life | Months to a few years | Years | Many years |

When signals disagree, size by business-rule complexity: a system with many users but simple rules is still structurally small. When unsure between two sizes, choose the smaller.

### Default structure per size

| | Small | Medium | Large / complex domain |
| --- | --- | --- | --- |
| Architecture | Framework conventions; layered or MVC | Modular monolith | Modular monolith; Clean Architecture inside the complex modules |
| Business logic | In handlers' helper functions or thin services | Services / use cases; entities with behaviour where rules cluster | Rich domain model, DDD tactical patterns where the domain is rich |
| Data access | ORM used directly | Repositories or query services where they earn their place | Repositories for aggregates; separate read models where needed |
| Interfaces | Only where a framework or test needs one | At external integrations and module APIs | At every core/infrastructure boundary |
| Communication | Direct calls | Direct calls through module APIs; in-process events where decoupling helps | As medium, plus messaging where consistency and scale require |
| Deployables | One | One | One by default; more only with written justification |

This table is the stopping condition for the rest of the rule set. If a rule file describes something to the right of your project's column, it does not apply to you unless the evidence below is present.

### Evidence that justifies the next step up

Structure is justified by something observable now, not by a forecast:

- **A service or use-case layer:** the same operation is needed from a second entry point, or a handler has grown multi-step logic.
- **A repository:** queries for one aggregate are duplicated or scattered, or domain logic needs tests without a database.
- **An interface:** a second implementation exists, or a boundary or test requires it.
- **A module boundary:** changes in one area keep breaking another, or two groups of people work in the same folders.
- **Clean Architecture in a module:** the module's rules are complex enough that testing them through the database is slow and painful.
- **Events / messaging:** more than one unrelated reaction to the same occurrence, or work that must survive a crash or happen later.
- **CQRS, caching, read replicas:** a measured read-path problem.
- **A separate service:** a requirement that a module in a monolith cannot meet ([microservices](../01-architecture/microservices.md)).

Each has its decision tree in [architectural-decisions](../01-architecture/architectural-decisions.md).

### Premature optimization versus sensible defaults

Do by default, with no measurement needed (they cost nothing in readability): select only needed columns in hot queries, paginate lists, avoid N+1 queries, add indexes for the lookups you write, use set operations instead of per-row loops, put timeouts on outbound calls.

Do only with evidence: caching, denormalization, hand-written SQL replacing a readable ORM query, batching and parallelism, custom data structures, async pipelines, micro-optimizations of in-memory code.

The procedure when something is slow: reproduce, measure, find the largest contributor, fix that, measure again, stop when the requirement is met.

### Reducing complexity that already exists

- Pull complexity downward: let a module handle a special case internally so its callers do not need to know.
- Define errors out of existence where it is honest to do so: `removeLine(productId)` on an order that has no such line can be a no-op if the caller's goal ("this product is not in the order") is met either way.
- Delete: unused options, dead branches, one-implementation interfaces without a boundary, wrappers that rename.
- Replace a general mechanism used once with the specific code.

## 6. Decision Criteria

```text
I am about to add structure (a layer, pattern, abstraction, component).
├─ Does the project's architecture or profile already require it for this kind of code?
│  └─ yes → add it, in the project's existing style. Stop.
├─ Is it within the default for this project's size (section 5)?
│  ├─ yes → Is the evidence for it present in THIS task (see list above)?
│  │        ├─ yes → add it, minimal form.
│  │        └─ no  → do not add it. Do the simple thing.
│  └─ no (it belongs to a larger size) →
│           Is there a concrete requirement the current structure cannot meet?
│           ├─ no  → do not add it (CPLX-05).
│           └─ yes → stop and raise it with the user; record an ADR if accepted (CPLX-02).

I am about to optimize.
├─ Is it a free sensible default (pagination, index, no N+1)? → do it.
├─ Is there a measurement or stated requirement? → optimize the measured hotspot only.
└─ Otherwise → write the clear version. Stop.
```

## 7. Recommended Examples

A small shop back office needs "mark product as discontinued":

```ts
// Correct for a small project
router.post('/products/:id/discontinue', requireRole('admin'), async (req, res) => {
  const { id } = productIdParams.parse(req.params);
  await db.product.update({ where: { id }, data: { discontinuedAt: new Date() } });
  res.status(204).end();
});
```

One handler, validated input, authorisation by middleware, direct ORM. Nothing else is needed, so nothing else is written.

The same shop, pricing module, where rules have accumulated (tiered discounts, customer-specific price lists, promotions that must not combine). This one module goes a step up while the rest stays small:

```text
pricing/
├─ domain/
│  ├─ price-list.ts          # customer-specific prices, validity periods
│  ├─ promotion.ts           # eligibility and exclusivity rules
│  └─ price-calculator.ts    # pure: (product, customer, date, promotions) → Money
├─ application/
│  └─ quote-order.ts         # loads inputs, calls the calculator
└─ infrastructure/
   └─ price-list.repository.ts
```

A deep module: a simple interface hiding real work.

```ts
// Correct
interface PaymentGateway {
  charge(orderId: OrderId, amount: Money, method: PaymentMethodToken): Promise<PaymentReceipt>;
}
// The adapter behind it handles authentication, idempotency keys, retries on
// transient errors, currency minor units and mapping provider error codes.
// Callers know none of that.
```

## 8. Anti-Patterns

```text
// Incorrect: large-project structure for "mark product as discontinued" in a small app
src/
├─ api/controllers/product.controller.ts
├─ api/dtos/discontinue-product.request.dto.ts
├─ application/commands/discontinue-product.command.ts
├─ application/handlers/discontinue-product.handler.ts
├─ application/interfaces/i-product.repository.ts
├─ domain/entities/product.entity.ts
├─ domain/events/product-discontinued.event.ts
├─ infrastructure/repositories/product.repository.ts
├─ infrastructure/mappers/product.mapper.ts
└─ shared/mediator/…
```

Ten files, a mediator and an event nobody listens to, for one `UPDATE`. Each is defensible in a large system; together here they are pure accidental complexity (CPLX-05).

```ts
// Incorrect: shallow module / pass-through (CPLX-04)
class OrderManager {
  constructor(private readonly orderService: OrderService) {}
  placeOrder(command: PlaceOrderCommand) { return this.orderService.placeOrder(command); }
  cancelOrder(id: string) { return this.orderService.cancelOrder(id); }
}
```

```ts
// Incorrect: premature optimization (CPLX-03)
const productCache = new Map<string, { value: Product; expires: number }>();
async function getProduct(id: string): Promise<Product> {
  const hit = productCache.get(id);
  if (hit && hit.expires > Date.now()) return hit.value;
  /* … */
}
```

A hand-rolled per-process cache, added with no measurement, on a primary-key lookup that takes a millisecond. It now serves stale prices after an update and behaves differently on each instance.

```ts
// Incorrect: "simple" that is a defect (CPLX-06)
const orders = await db.order.findMany();                       // whole table
const mine = orders.filter((o) => o.customerId === customerId); // filter in memory
for (const order of mine) {
  order.lines = await db.orderLine.findMany({ where: { orderId: order.id } }); // N+1
}
```

Also wrong: a config file with forty options of which three have ever been changed; microservices for a three-person team; a generic "workflow engine" for two fixed workflows; splitting one 200-line cohesive file into twelve 20-line files.

## 9. Exceptions

- **The project profile overrides the defaults.** A team may decide that a small service uses the same Clean Architecture layout as its large siblings for consistency across a fleet. That is an explicit project-level decision (level 2 in [instructions](../../instructions.md)); follow it.
- **Regulated or safety-critical domains** may require structure (audit trails, separation of duties, redundancy) beyond what size suggests. Treat those requirements as essential complexity.
- **Known hot paths.** Where a stated requirement exists before any code (a latency budget, a known data volume), designing for it up front satisfies CPLX-03; the requirement is the evidence.
- **Existing over-structured code.** Do not flatten an established architecture as part of an unrelated task. Follow it (ENG-05 in [engineering-principles](./engineering-principles.md)), and suggest simplification separately.

## 10. Verification Checklist

- [ ] The project's size was determined from the profile or the code before choosing an approach (CPLX-01).
- [ ] The change uses the level of structure the project already has; any new architectural element was raised with the user first (CPLX-02).
- [ ] No file in the change only forwards calls (CPLX-04).
- [ ] Nothing was added "so it can scale" or "for the future" without a current requirement (CPLX-05).
- [ ] Any cache, denormalization, parallelism or hand-optimized code has a measurement or stated requirement behind it (CPLX-03).
- [ ] No query loads unbounded data or runs once per row in a loop (CPLX-06).
- [ ] The number of new files and types is proportionate: a reviewer could not remove one without losing behaviour.
- [ ] If the task revealed a design that is getting hard to change, that was reported.
