# Separation of Concerns

> Scope: which kinds of concern must be kept apart in any application (transport, application flow, business rules, persistence, integration, presentation, cross-cutting), how to tell where a line of code belongs, and how much separation each project size needs; the detailed rules for each component are in 03-components-and-responsibilities and layer rules in 01-architecture.
> Rule ID prefix: `SOC`
> Related: [engineering-principles](./engineering-principles.md), [solid-principles](./solid-principles.md), [layered-architecture](../01-architecture/layered-architecture.md), [architectural-boundaries](../01-architecture/architectural-boundaries.md), [controllers](../03-components-and-responsibilities/controllers.md), [services-and-use-cases](../03-components-and-responsibilities/services-and-use-cases.md)

## At a glance

- **SOC-01** Business rules (prices, eligibility, state transitions, permissions on business objects) live in code that runs without an HTTP request, UI event or message envelope.
- **SOC-02** Map external shapes (request bodies, responses, message payloads, third-party responses) to internal models at the edge where data enters or leaves.
- **SOC-03** In medium and large projects, put code in the layer the architecture assigns to its concern. If the architecture does not allow what the change needs, raise it instead of working around it.
- **SOC-04, SOC-05** Transport code (controllers, handlers, consumers, UI components) has no business rules: it parses, delegates and formats. Business code never builds responses, reads request or session objects, renders markup or sets status codes.
- **SOC-06** In projects with an application or data layer, presentation code (templates, components, serializers) never queries the database or calls external services directly.
- **SOC-07** Never hand-copy uniform cross-cutting concerns (auth, request logging, correlation IDs, transactions, error translation) into each handler. Use middleware, filters or decorators.

## 1. Purpose

Separation of concerns means a piece of code deals with one kind of problem, so a change to how orders are stored does not require reading how they are displayed. This file names the concerns that every business application has, states which mixtures are never acceptable, and says how far to separate them at each project size. It applies to backend, frontend and full-stack code. It prevents the two usual outcomes: the controller that does everything, and the six-layer pass-through where every request crosses files that add nothing.

## 2. Core Principles

- **Concerns are separated by reason for change.** HTTP details change when the API changes. Business rules change when the business does. SQL changes when the schema or the database does. Code that mixes them makes each kind of change touch the others.
- **Separation is logical first, physical second.** Two concerns can be separated as two functions in one file. Separate folders, layers and packages are a stronger form that a project earns as it grows.
- **Business rules are the most valuable code and the most protected.** They should be readable and testable without knowing which framework, database or transport surrounds them.
- **A layer must add something.** A layer that only forwards calls is not separation; it is indirection. If a concern has nothing to do in a given flow, it does not need a file in that flow.
- **Cohesion is the other half.** Separating concerns by kind (all controllers here, all services there) must not scatter one feature across the whole tree. Group by feature first, by kind inside the feature, once the project is beyond small.

## 3. Mandatory Rules

**MUST**

- **SOC-01** Business rules (decisions about prices, eligibility, state transitions, permissions on business objects) MUST live in code that can be executed without an HTTP request, UI event or message envelope, because the same rule will be needed from a second entry point (a job, a CLI, another endpoint) and must give the same answer there. This is a correctness rule.
- **SOC-02** Translation between external shapes (request bodies, API responses, message payloads, third-party responses) and internal models MUST happen at the edge where the data enters or leaves, because otherwise an external field rename reaches into business code and internal fields leak out. See [dto-and-data-transfer](../03-components-and-responsibilities/dto-and-data-transfer.md).
- **SOC-03** In medium and large projects, code MUST be placed in the layer or component the project's architecture assigns to its concern, and a change that needs a concern handled where the architecture does not allow it MUST be raised instead of worked around, because one shortcut becomes the precedent the next change copies.

**MUST NOT**

- **SOC-04** Transport-level code (controllers, route handlers, message consumers, UI components) MUST NOT contain business rules. It parses, delegates and formats, because rules written there cannot be reused or tested without the transport. A trivial CRUD endpoint in a small project with no rule to apply has nothing to delegate and is exempt; see section 5.
- **SOC-05** Business-rule code MUST NOT build HTTP responses, read request or session objects, render markup, or write status codes, because that binds the rule to one delivery mechanism.
- **SOC-06** Presentation code (templates, UI components, serializers) MUST NOT query the database or call external services directly in projects that have an application or data layer, because data access then happens in places nobody looks when changing the schema or fixing query performance. Framework features that are themselves a data layer (server components, loaders) follow their technology file.
- **SOC-07** Cross-cutting concerns that the platform can apply uniformly (authentication, request logging, correlation IDs, transaction boundaries, error-to-response translation) MUST NOT be hand-copied into each handler, because one missed copy is a security or consistency hole. Use the framework's middleware, filter or decorator mechanism ([middleware](../03-components-and-responsibilities/middleware.md)).

**SHOULD**

- A use case or service SHOULD read as a sequence of business steps with no SQL strings, HTTP calls or serialization in it.
- Persistence details (queries, ORM calls, table names) SHOULD be in one place per aggregate or feature, wherever the project's data-access approach puts them ([data-access](../05-data-and-persistence/data-access.md)).
- Third-party APIs SHOULD be called from one adapter per provider, not from wherever a value is needed ([external-integrations](../06-api-and-integration/external-integrations.md)).
- Decisions SHOULD be separated from effects: compute what to do with pure code, then do it.

**SHOULD NOT**

- You SHOULD NOT add a layer to a flow in which that layer would only forward the call.
- You SHOULD NOT separate by technical kind at the top level of a medium or large project (`controllers/`, `services/`, `repositories/` each holding every feature).
- You SHOULD NOT put feature-specific logic into cross-cutting components (a middleware that checks order status).

**MAY**

- In layered code a route handler MAY call the ORM directly for a plain read or a single-record write that has no business rule (relaxed layering; conditions in [layered-architecture](../01-architecture/layered-architecture.md), section 5).
- A concern MAY share a file with another when both are a few lines and separated as functions.

## 4. Responsibilities

The concerns of a typical business application, and where each goes. Names vary by architecture; the split does not.

| Concern | What it covers | Where it goes | Owner file |
| --- | --- | --- | --- |
| Transport / delivery | Routing, parsing, status codes, serialization, auth context extraction | Controllers, handlers, consumers, UI components | [controllers](../03-components-and-responsibilities/controllers.md) |
| Input validation | Shape, type, format, required fields | Edge, before the use case | [validation](../07-quality-and-maintainability/validation.md) |
| Application flow | The steps of one use case, transaction boundary, calling ports | Services / use cases | [services-and-use-cases](../03-components-and-responsibilities/services-and-use-cases.md) |
| Business rules | Invariants, calculations, state transitions | Entities, value objects, domain services (or the service in simpler designs) | [entities-and-models](../03-components-and-responsibilities/entities-and-models.md) |
| Persistence | Queries, mapping rows to objects, transactions mechanics | Repositories, query services or the ORM layer | [repositories](../03-components-and-responsibilities/repositories.md) |
| Integration | Calling other systems, translating their data and errors | Adapters / gateways | [external-integrations](../06-api-and-integration/external-integrations.md) |
| Presentation | What the user sees, formatting for display | Views, components, response mappers | technology files |
| Cross-cutting | Logging, auth, tracing, error translation, rate limiting | Middleware, filters, decorators | [middleware](../03-components-and-responsibilities/middleware.md) |
| Configuration | Reading and validating settings | One config module at startup | [configuration-management](../11-devops-and-delivery/configuration-management.md) |

## 5. Implementation Guidelines

### How to place a line of code

Ask what would make you edit it:

- "The API contract changed" → transport.
- "The business changed its mind" → business rules.
- "The steps of the process changed" → application flow.
- "The schema or database changed" → persistence.
- "The provider changed its API" → integration.
- "The screen design changed" → presentation.

If a function would be edited for two of these, it holds two concerns. Split it along that line.

### How much separation, by project size

Size words (small, medium, large) are defined in [complexity-management](./complexity-management.md), section 5.

- **Small.** Two physical layers are enough: handlers (transport plus validation) and the framework's model/ORM. Add a service function only where there is a rule or a multi-step operation. SOC-01, SOC-02, SOC-05 and SOC-07 still hold; they are satisfied by a plain function, not a layer.
- **Medium.** Feature modules, each with handlers, use cases/services and data access. Business rules in services or entities. Adapters for external systems. See [modular-monolith](../01-architecture/modular-monolith.md).
- **Large / complex domain.** As medium, with the domain model isolated from infrastructure in the complex modules ([clean-architecture](../01-architecture/clean-architecture.md)). Simple modules in the same system stay simple.

### The pass-through test

For each layer a request crosses, name what the layer did: validated, decided, coordinated, translated, stored. If the answer for a file is "called the next one with the same arguments", that file should not exist for this flow. A read endpoint that returns rows as they are may go handler → query, skipping a service that would add nothing, if the project's architecture allows reads to do so.

### Decisions and effects

Structure a use case as: load what is needed (effect), decide (pure), save and notify (effect). The middle part holds the rules and needs no mocks to test. This is the cheapest form of separation and works at every project size.

### Frontend

The same concerns exist under other names: components render and handle events (presentation and transport); hooks, composables, stores or services hold state and flow; an API client module owns HTTP calls and response mapping. A component that formats prices, decides discount eligibility and calls `fetch` mixes three concerns. Details are in the technology files.

## 6. Decision Criteria

```text
Where does this code go?
├─ Does it mention request, response, status code, header, cookie, event payload?
│  └─ transport. Keep it at the edge.
├─ Does it state something the business would recognise as a rule?
│  └─ business rule. Entity/value object if it concerns one object's own state;
│     service or domain service otherwise.
├─ Does it sequence steps, open a transaction, call other components?
│  └─ application flow (service / use case).
├─ Does it mention tables, queries, ORM calls?
│  └─ persistence.
├─ Does it call a system you do not own?
│  └─ integration adapter.
└─ Does it apply to every request regardless of feature?
   └─ cross-cutting: middleware / filter.

Do I need a new layer or file for this concern?
├─ Does the project's architecture already have a place for it? → use that place.
├─ Would the new file only forward the call? → no. Call the next thing directly.
└─ Is there real logic of a kind that has no home yet? → add the smallest home:
   a function first, a class or folder when there are several.
```

## 7. Recommended Examples

A medium project: each concern in its place, each file doing something.

```ts
// Correct
// orders/api/orders.controller.ts — transport
async function cancelOrder(req: Request, res: Response): Promise<void> {
  const { orderId } = cancelOrderParams.parse(req.params);
  await cancelOrderUseCase.execute({ orderId, requestedBy: req.auth.customerId });
  res.status(204).end();
}

// orders/application/cancel-order.ts — application flow
class CancelOrder {
  constructor(private readonly orders: OrderRepository, private readonly payments: PaymentGateway) {}

  async execute(command: { orderId: string; requestedBy: string }): Promise<void> {
    const order = await this.orders.getById(command.orderId);
    order.cancel(command.requestedBy);
    if (order.paymentId) await this.payments.refund(order.paymentId, order.total);
    await this.orders.save(order);
  }
}

// orders/domain/order.ts — business rule
class Order {
  cancel(requestedBy: string): void {
    if (this.customerId !== requestedBy) throw new NotOrderOwnerError(this.id);
    if (!this.canBeCancelled()) throw new OrderNotCancellableError(this.id, this.status);
    this.status = 'cancelled';
  }
}
```

The controller knows HTTP and nothing about cancellation rules. The use case knows the steps and nothing about HTTP or SQL. The entity knows the rule and nothing else.

A small project: same separation of the rule, without layers.

```ts
// Correct
// routes/products.ts — plain CRUD, no rule, ORM used directly
router.get('/products', async (req, res) => {
  const page = pageParams.parse(req.query);
  res.json(await db.product.findMany({ skip: page.offset, take: page.limit, orderBy: { name: 'asc' } }));
});

// routes/orders.ts — has a rule, so the rule is a function
router.post('/orders/:id/cancel', async (req, res) => {
  const order = await db.order.findUniqueOrThrow({ where: { id: req.params.id } });
  assertCancellable(order, req.auth.customerId);        // orders/rules.ts
  await db.order.update({ where: { id: order.id }, data: { status: 'cancelled' } });
  res.status(204).end();
});
```

## 8. Anti-Patterns

```ts
// Incorrect: every concern in the handler (SOC-04, SOC-07)
router.post('/orders/:id/cancel', async (req, res) => {
  const token = req.headers.authorization?.split(' ')[1];
  const user = jwt.verify(token!, process.env.JWT_SECRET!) as any;      // auth copied per route
  const rows = await pool.query('SELECT * FROM orders WHERE id = $1', [req.params.id]);
  const order = rows.rows[0];
  if (order.status !== 'placed' && order.status !== 'paid') {           // business rule
    return res.status(400).json({ error: 'Cannot cancel' });
  }
  await axios.post('https://api.payments.example/refunds', { id: order.payment_id });  // integration
  await pool.query("UPDATE orders SET status = 'cancelled' WHERE id = $1", [order.id]);
  res.json(order);                                                       // leaks the table row
});
```

The nightly job that cancels unpaid orders cannot reuse any of this, so it will re-implement the rule slightly differently.

```ts
// Incorrect: business code that knows HTTP (SOC-05)
class OrderService {
  async cancel(req: Request, res: Response) {
    if (!req.session.user) return res.status(401).send();
    /* … */
    return res.status(200).json({ ok: true });
  }
}
```

```ts
// Incorrect: layers that only forward
class ProductController { list() { return this.productService.list(); } }
class ProductService   { list() { return this.productManager.list(); } }
class ProductManager   { list() { return this.productRepository.list(); } }
class ProductRepository { list() { return this.db.product.findMany(); } }
```

Four files, one line of work. In a small project the handler calls the ORM. In a larger one, keep only the layers the architecture requires for a read.

Also wrong: a middleware that loads the order and checks whether it is cancellable; an entity that sends email; a UI component computing tax; top-level `controllers/ services/ repositories/` folders in a 15-feature application, so one feature change touches three distant folders.

## 9. Exceptions

- **Framework-integrated layers.** Where the framework merges concerns by design (active-record models that hold both data and persistence, server components that fetch and render, form objects that validate and authorise), follow the framework and its technology file. Keep business rules callable on their own (SOC-01).
- **Scripts, prototypes and one-off tools** may mix concerns in one file. SOC-01 applies as soon as a rule in the script duplicates one in the application: call the application's rule.
- **Performance.** A reporting query may compute in SQL what the domain model also knows how to compute, when loading entities is too slow. Mark the duplication with a comment naming the domain rule it mirrors ([cqrs](../04-design-patterns/cqrs.md), [query-optimization](../05-data-and-persistence/query-optimization.md)).
- **Legacy code.** Do not restructure a mixed handler to fix a typo in it. When adding a rule to such a handler, put the new rule in a separate function.

Record lasting deviations in `.ai/project/profile.md` with the rule ID.

## 10. Verification Checklist

- [ ] Every business rule added or changed can be called from a test without constructing a request, response or UI event (SOC-01).
- [ ] No handler, consumer or component added in this change contains a business decision beyond parse, delegate, format (SOC-04).
- [ ] No service, use case or entity references request, response, session or status-code types (SOC-05).
- [ ] External shapes are mapped at the edge; no ORM row or third-party response object is returned to a client as it is (SOC-02).
- [ ] Authentication, logging, error translation and similar were applied through the framework mechanism, not copied into the handler (SOC-07).
- [ ] No file was added that only forwards its arguments to the next layer.
- [ ] The code sits where the project's architecture puts that concern (SOC-03).
- [ ] In a small project, no service or repository layer was added for plain CRUD with no rule.
