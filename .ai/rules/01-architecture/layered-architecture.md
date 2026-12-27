# Layered Architecture and MVC

> Scope: the classic layered architecture (presentation, application, data) and MVC: what they are, when they fit, their structure, boundaries, dependency direction and anti-patterns; dependency-inverted layering is in clean-architecture.md and splitting by business module is in modular-monolith.md.
> Rule ID prefix: `LAYER`
> Related: [architecture-principles](./architecture-principles.md), [clean-architecture](./clean-architecture.md), [modular-monolith](./modular-monolith.md), [dependency-management](./dependency-management.md), [separation-of-concerns](../00-foundation/separation-of-concerns.md), [controllers](../03-components-and-responsibilities/controllers.md), [services-and-use-cases](../03-components-and-responsibilities/services-and-use-cases.md), [data-access](../05-data-and-persistence/data-access.md)

## At a glance

- **LAYER-01** A layer calls only layers below it: data code never imports a controller, a service never imports a request type.
- **LAYER-02, LAYER-04** An operation with a business rule, more than one write, a transaction or an external call lives in a service or use case. Controllers and views hold no business rules or multi-step data changes.
- **LAYER-03** Presentation maps input to validated data and output to an explicit response shape. Never return persistence models directly.
- **LAYER-05** Views and templates never query the database or trigger lazy-loaded queries in loops. The controller or service loads what the view needs.
- **LAYER-06** When the profile declares strict layering, no layer skips the one directly below it.
- **Default:** Relaxed layering: a handler may call the data layer directly for a plain read or single-record write with no rule, second write, transaction, external call or second entry point.

## 1. Purpose

Layered architecture is the default for small projects and for the inside of simple modules in larger ones. Most web frameworks scaffold it. This file defines the layers, what each may do, which way calls go, and where the style stops being enough. MVC, the most common form at the presentation edge, is covered in the second half. It prevents the two typical failures of layered code: fat controllers, and layers that only forward.

## 2. Core Principles

- **Each layer has one kind of job.** Presentation deals with the outside world, application with what the system does, data with storage. A reader finds code by asking which job it is.
- **Calls go downward only.** A layer uses the one below it and knows nothing about the one above. This keeps lower layers reusable from any entry point.
- **Layers are as many as the project needs, not a fixed number.** Two layers (handlers and models) are a legitimate layered architecture for a small CRUD app. Add the application layer where there is logic to put in it.
- **Classic layering depends on the database.** The application layer calls the data layer directly, often the ORM's own types. That is the trade: less code and indirection, but business logic is tied to the persistence model. When that tie starts to hurt, the answer is [clean-architecture](./clean-architecture.md) for that module, not more layers.
- **MVC is a presentation pattern, not a whole architecture.** The "M" in a non-trivial application is everything behind the controller, and needs its own structure.

## 3. Mandatory Rules

**MUST**

- **LAYER-01** In a layered project, a layer MUST call only layers below it, never above (data code never imports a controller; a service never imports a request type), because an upward dependency makes the lower layer unusable from jobs, CLIs and tests.
- **LAYER-02** An operation that involves a business rule, more than one write, a transaction or an external call MUST be implemented in the application layer (a service or use case) and called from the presentation layer, because it will be needed from another entry point and must be transactional in one place. See [services-and-use-cases](../03-components-and-responsibilities/services-and-use-cases.md) and [transactions](../05-data-and-persistence/transactions.md).
- **LAYER-03** The presentation layer MUST map incoming data to validated input and outgoing data to an explicit response shape, because returning persistence models directly exposes internal columns and breaks clients on schema change. See [dto-and-data-transfer](../03-components-and-responsibilities/dto-and-data-transfer.md).

**MUST NOT**

- **LAYER-04** Controllers and views MUST NOT contain business rules or multi-step data changes (LAYER-02 says where they go), because logic placed there cannot be reused from another entry point or tested without the transport. Under relaxed layering (section 5) a controller MAY use the data layer directly for a plain read or a single-record write with no rule.
- **LAYER-05** Views and templates MUST NOT query the database or trigger lazy-loaded queries in loops, because data access in views is invisible to whoever optimises queries and is the usual source of N+1 problems. The controller or service loads what the view needs.
- **LAYER-06** In a project that has chosen strict layering (stated in the profile), a layer MUST NOT skip the one directly below it, because the skipped layer is then no longer the single place for its concern. Projects without that statement use relaxed layering as described in section 5.

**SHOULD**

- Each layer SHOULD expose plain functions or classes that take and return data; the layer above SHOULD NOT need to know how the lower one is implemented.
- Services SHOULD be organised by business capability (`PlaceOrder`, `OrderService`), not one per table.
- Once the project has more than a handful of features, layers SHOULD be grouped inside feature folders, not features inside layer folders ([folder-conventions](../02-code-organization/folder-conventions.md)).
- Active-record style models SHOULD hold rules about their own data (an `Order` knows whether it can be cancelled) and SHOULD NOT orchestrate other models or external calls.

**SHOULD NOT**

- You SHOULD NOT add a service method that only forwards to a single data-layer call with the same arguments.
- You SHOULD NOT add a repository layer over an ORM in a small layered project; see [Should I create a repository?](./architectural-decisions.md#should-i-create-a-repository).
- You SHOULD NOT let one service grow into the home of every operation on an entity.

**MAY**

- Plain reads and single-record writes with no business rule MAY go from presentation straight to the data layer in relaxed layering (conditions in section 5).

## 4. Responsibilities

### What it is

Code is divided into horizontal layers, each depending on the next one down:

| Layer | Responsible for | Not responsible for | May depend on |
| --- | --- | --- | --- |
| **Presentation** (controllers, route handlers, views, serializers, CLI commands, job entry points) | Parsing and validating input, authentication context, calling the application layer, shaping the response | Business rules, transactions, SQL | Application layer; data layer for plain reads in relaxed layering |
| **Application / business** (services, use cases, domain model if any) | Business rules, workflows, transaction boundaries, calling integrations | HTTP, rendering, SQL details | Data layer, integration clients |
| **Data access** (ORM models, repositories or query modules, migrations) | Reading and writing storage, mapping rows | Business decisions, HTTP | Database driver / ORM |

Some descriptions add a separate domain layer between application and data; in classic layering it still depends on the data layer. If you need the domain to be independent of the database, you need dependency inversion, which is the defining feature of [clean-architecture](./clean-architecture.md).

### When to use it

- Small projects: one team, mostly CRUD, few rules.
- Inside simple modules of a modular monolith.
- When the framework is built around it and the project gains nothing by departing from it.
- Prototypes and internal tools.

### When not to use it (alone)

- Many interacting business rules that need fast tests without a database: use Clean Architecture in that module.
- Several feature areas that keep breaking each other: layers do not separate features; add modules ([modular-monolith](./modular-monolith.md)).
- The persistence model and the business model have diverged, so services are full of mapping and workarounds.

## 5. Implementation Guidelines

### Folder structure

Small project, layer-first (fine while features are few):

```text
src/
├─ controllers/        # or routes/, handlers/: presentation
│  ├─ orders.controller.ts
│  └─ products.controller.ts
├─ services/           # application: only operations with rules or several steps
│  └─ order.service.ts
├─ models/             # data: ORM models / schema
│  ├─ order.model.ts
│  └─ product.model.ts
├─ middleware/         # cross-cutting: auth, errors, logging
├─ views/              # templates, if server-rendered
└─ config/
```

Growing project, feature-first with layers inside:

```text
src/
├─ orders/
│  ├─ orders.controller.ts
│  ├─ order.service.ts
│  ├─ order.queries.ts       # data access for this feature
│  └─ order.schemas.ts       # input/response shapes
├─ products/
│  └─ …
└─ platform/                 # db, config, middleware
```

When features get public APIs and import rules, this has become a modular monolith.

### Boundaries and dependency direction

```text
Presentation ──▶ Application ──▶ Data access ──▶ Database
      │                               ▲
      └──── plain reads (relaxed) ────┘
```

- **Strict layering:** every call passes through each layer. Predictable; produces pass-through methods for simple reads. Choose it only when the profile says so.
- **Relaxed layering (default for layered code):** a handler may call the data layer directly for a plain read or a single-record write, when the operation has no business rule, no second write, no transaction, no external call and no second entry point. Anything else goes through the application layer (LAYER-02). This is the "no service" branch of [Should I create a service?](./architectural-decisions.md#should-i-create-a-service). It does not apply in Clean Architecture modules, where every write goes through a use case and a plain read uses a query service (CARCH-08 in [clean-architecture](./clean-architecture.md)).

### Communication between layers

- Presentation → application: a function call with a plain input object (validated values, the acting user's ID). Not the request object.
- Application → data: function calls returning models or plain data. The application layer owns the transaction.
- Results come back up as return values; failures as exceptions that an error-handling middleware translates to responses ([error-handling](../07-quality-and-maintainability/error-handling.md)).
- Lower layers never call upward. If the data layer must notify something, it returns a value or the application layer raises an event ([observer-and-events](../04-design-patterns/observer-and-events.md)).

### MVC

**What it is.** A way to organise the presentation side: the **controller** receives input and decides what to do, the **model** holds data and business behaviour, the **view** renders output. On the server ("web MVC") a request reaches a controller, which calls the model and returns a view or a serialized response. In an API there is no template; the serializer or response DTO is the view.

**When to use it.** Whenever the framework provides it; it is the natural presentation layer of a layered application. **When not to rely on it alone:** as soon as logic outgrows "controller calls model". MVC says nothing about where workflows, integrations and transactions go. Without a service layer they land in controllers (fat controllers) or in models (god models).

**Boundaries.** View knows only the data it is given. Controller knows the view and the application layer or model, and holds no rules. Model knows neither view nor controller.

```text
Request ─▶ Controller ─▶ Service / Model ─▶ Database
                │
                └─▶ View / serializer ─▶ Response
```

**Folder structure.** The framework's own: `controllers/`, `models/`, `views/`, with `services/` added for the application layer.

**Mapping to layers.** Controller and view are the presentation layer. "Model" covers both application and data layers; in anything but a small app, split it into services (application) and ORM models or repositories (data).

## 6. Decision Criteria

```text
Is the project small, or is this a simple module?
├─ no  → see architecture-principles.md section 6.
└─ yes → layered / MVC.
         Does this operation have a business rule, more than one write, a transaction
         or an external call, or is it needed from a second entry point?
         ├─ no  → controller validates and calls the ORM/query directly. Stop.
         └─ yes → put it in a service/use case; controller calls that.
                  Is the same query used in several services, or is it complex?
                  ├─ no  → service uses the ORM directly.
                  └─ yes → move it to a query function or repository for that feature.

Signs it is time to leave plain layering for this module:
- service tests need a database for every rule and are slow or brittle;
- services contain more mapping and persistence workarounds than rules;
- changes in one feature's services break another feature.
→ report it; do not restructure inside an unrelated task (ARCH-05).
```

## 7. Recommended Examples

```ts
// Correct
// orders/orders.controller.ts — presentation
router.post('/orders', requireCustomer, async (req, res) => {
  const input = placeOrderSchema.parse(req.body);
  const order = await orderService.placeOrder(req.auth.customerId, input);
  res.status(201).json(toOrderResponse(order));
});

router.get('/orders/:id', requireCustomer, async (req, res) => {
  // plain read, no rule: relaxed layering lets the controller query directly
  const order = await db.order.findFirst({
    where: { id: req.params.id, customerId: req.auth.customerId },
    include: { lines: true },
  });
  if (!order) throw new NotFoundError('Order', req.params.id);
  res.json(toOrderResponse(order));
});

// orders/order.service.ts — application
export class OrderService {
  constructor(private readonly db: Database, private readonly payments: PaymentClient) {}

  async placeOrder(customerId: string, input: PlaceOrderInput): Promise<OrderWithLines> {
    return this.db.$transaction(async (tx) => {
      const products = await tx.product.findMany({ where: { id: { in: input.lines.map((l) => l.productId) } } });
      assertAllAvailable(products, input.lines);                 // business rule
      const total = calculateTotal(products, input.lines);       // business rule
      const order = await tx.order.create({ data: buildOrderData(customerId, input, total), include: { lines: true } });
      await tx.product.updateMany(/* decrement stock */);
      return order;
    });
  }
}
```

The controller handles HTTP only. The write with rules and several steps is in the service, inside one transaction. The service uses the ORM directly: in this style that is correct. The read skips the service because the service would add nothing. `toOrderResponse` keeps the table shape from leaking.

## 8. Anti-Patterns

```ts
// Incorrect: fat controller (LAYER-04)
router.post('/orders', async (req, res) => {
  const products = await db.product.findMany({ where: { id: { in: req.body.lines.map((l: any) => l.productId) } } });
  let total = 0;
  for (const line of req.body.lines) {
    const product = products.find((p) => p.id === line.productId);
    if (!product || product.stock < line.quantity) return res.status(400).json({ error: 'Out of stock' });
    total += product.price * line.quantity;
  }
  if (total > 1000 && !req.user.verified) return res.status(403).json({ error: 'Verification required' });
  const order = await db.order.create({ data: { /* … */ } });
  await db.product.updateMany(/* … */);          // not in a transaction with the create
  res.json(order);                               // leaks the row
});
```

Rules, writes and HTTP in one place; no transaction; unvalidated input; nothing reusable by the "reorder" feature.

```ts
// Incorrect: upward dependency (LAYER-01)
// services/order.service.ts
import { Request } from 'express';
async function placeOrder(req: Request) { const customerId = req.session.customerId; /* … */ }
```

```ts
// Incorrect: pass-through service created "for the layer"
class ProductService {
  findAll() { return this.productRepository.findAll(); }
  findById(id: string) { return this.productRepository.findById(id); }
}
class ProductRepository {
  findAll() { return this.db.product.findMany(); }
  findById(id: string) { return this.db.product.findUnique({ where: { id } }); }
}
```

Two layers that do nothing. In a small project the controller calls `db.product` directly.

Other forms:

- **God service:** `OrderService` with 60 methods covering checkout, returns, reporting and exports. Split by use case or sub-area.
- **God model:** an active-record `Order` that sends email, calls the payment provider and generates PDFs in lifecycle hooks.
- **Query in view (LAYER-05):** a template looping over orders and touching `order.customer.name`, issuing one query per row.
- **Service per table:** `OrderService`, `OrderLineService`, `OrderStatusService` mirroring the schema; the real operation "place order" is spread across three.
- **Sinkhole architecture:** most requests pass through every layer unchanged. A sign the project chose strict layering it does not need.

## 9. Exceptions

- **Framework idioms.** Where the framework's documented approach merges layers (form requests that validate and authorise, active-record models that persist themselves, view models), use it as documented; see the technology file under [13-technology-specific](../13-technology-specific/README.md).
- **Reporting and exports** may query from a dedicated read-side function with hand-written SQL, bypassing models, when the ORM is a poor fit ([data-access](../05-data-and-persistence/data-access.md)).
- **Legacy fat controllers.** When changing one, do not rewrite it. Put new rules into a service function and call it; move old logic only as far as your change needs ([refactoring](../07-quality-and-maintainability/refactoring.md)).
- **Admin scaffolds and generated CRUD** (framework admin panels) are outside these rules as long as business rules are not written into them.

Record lasting deviations in `.ai/project/profile.md` with the rule ID.

## 10. Verification Checklist

- [ ] No file in a lower layer imports from a higher one; no service or model references request or response types (LAYER-01).
- [ ] Every operation with a rule or more than one write is in a service or use case and wrapped in one transaction (LAYER-02).
- [ ] Controllers added or changed only validate, delegate and shape the response (LAYER-04).
- [ ] Responses are built from explicit shapes, not returned ORM models (LAYER-03).
- [ ] No template or serializer triggers queries (LAYER-05).
- [ ] No service method or repository was added that only forwards a call.
- [ ] If the profile declares strict layering, no layer was skipped (LAYER-06).
- [ ] No repository layer was added over the ORM in a small project without the evidence in architectural-decisions.md.
