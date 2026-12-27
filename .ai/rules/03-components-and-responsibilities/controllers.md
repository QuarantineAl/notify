# Controllers

> Scope: the component that receives a request from a delivery mechanism (HTTP controller, route handler, RPC or GraphQL resolver, CLI command, message consumer) and turns it into a call to the application. REST design is in 06-api-and-integration; framework controller syntax is in the technology files.
> Rule ID prefix: `CTRL`
> Related: [services-and-use-cases](./services-and-use-cases.md), [dto-and-data-transfer](./dto-and-data-transfer.md), [validation](../07-quality-and-maintainability/validation.md), [middleware](./middleware.md), [layered-architecture](../01-architecture/layered-architecture.md), [rest-conventions](../06-api-and-integration/rest-conventions.md), [error-handling](../07-quality-and-maintainability/error-handling.md)

## At a glance

- **CTRL-01, CTRL-02** Validate and convert the request into a typed input before passing it on. Return an explicit response shape (response DTO or mapped object) with the correct status code.
- **CTRL-03** Take the caller's identity and permissions from the authenticated context, never from the request body or query.
- **CTRL-04** No business rules or workflow decisions in a controller (pricing, stock checks, state transitions, "if paid then ship"). Put them in a use case, service or entity.
- **CTRL-05, CTRL-06** Never call external systems directly, and no SQL, query-builder chains with business conditions or transaction management (relaxed layering excepted, section 9).
- **CTRL-07** Never pass transport objects (request, response, headers, session) into services, use cases or the domain. Extract the values and pass them.
- **CTRL-08** No per-action catch that converts each error to a response by hand, and never swallow errors. Let them reach the central error handler.

## 1. Purpose

A controller is the adapter between a transport and the application. It understands HTTP (or the queue, or the command line) so that nothing behind it has to. Its whole job is translation: request in, one application call, response out. This file exists because controllers are where business logic accumulates first: it is the first file opened for a feature, and "just one more `if`" is always closest to hand. Logic that lives in a controller cannot be reused by a job, a CLI command or another controller, and can only be tested through HTTP.

The same rules apply to every entry point: route handlers, GraphQL resolvers, queue consumers, scheduled-job entry functions and CLI commands are controllers for their transport.

## 2. Core Principles

- **Thin by definition.** A controller that is deleted and rewritten for a different transport should lose no business behaviour.
- **One request, one application call.** The controller does not decide the steps of an operation; it asks for the operation.
- **The transport stops here.** Request objects, headers, status codes, cookies and sessions do not travel inward.
- **Outside data is untrusted until validated.** The controller (with its validator) is the gate.
- **Thin does not mean a mandatory layer behind it.** In a small CRUD project the "application call" may be a single ORM call made from the controller. What matters is that rules and workflows do not live here.

## 3. Mandatory Rules

**MUST**

- **CTRL-01** A controller MUST validate and convert the incoming request into a typed input (DTO or plain parameters) before passing it on, because everything from the network is untrusted and the layers behind it should never have to parse raw input. The validator component is described in [validation](../07-quality-and-maintainability/validation.md); the security side in [input-validation](../08-security/input-validation.md).
- **CTRL-02** A controller MUST return an explicit response shape (a response DTO or mapped object) and the correct status code for the outcome, because the response is a public contract and must not change when an internal model changes. See [dto-and-data-transfer](./dto-and-data-transfer.md), rule DTO-01.
- **CTRL-03** A controller MUST take the caller's identity and permissions from the authenticated context provided by the framework or middleware, never from the request body or query, because client-supplied identity (`userId` in JSON) lets any caller act as anyone. See [authorization](../08-security/authorization.md).

**MUST NOT**

- **CTRL-04** A controller MUST NOT contain business rules or workflow decisions (price calculation, stock checks, state transitions, "if paid then ship"), because logic here is unreachable from jobs, events and other entry points, gets duplicated when a second entry point needs it, and can only be tested through the transport. Put it in a use case, service or entity.
- **CTRL-05** A controller MUST NOT call external systems directly (payment provider, mail, other services' HTTP APIs, message broker), because failure handling, retries, timeouts and idempotency then have to be solved inside request-mapping code and repeated per endpoint. Call them from a use case through an adapter; see [external-integrations](../06-api-and-integration/external-integrations.md).
- **CTRL-06** A controller MUST NOT contain SQL, query-builder chains with business conditions, or transaction management, because the query and its transaction boundary belong to the operation, not to the transport. Exception for relaxed layering in section 9.
- **CTRL-07** A controller MUST NOT pass transport objects (the request, the response, headers, the session) into services, use cases or the domain, because that couples the application to HTTP and makes those components impossible to call from anywhere else. Extract the values and pass them.
- **CTRL-08** A controller MUST NOT catch exceptions only to convert each to a response by hand in every action, and MUST NOT swallow them, because per-action handling is inconsistent and hides failures. Let errors propagate to the central error handler; see [error-handling](../07-quality-and-maintainability/error-handling.md).

**SHOULD**

- A controller action SHOULD fit on one screen: roughly 5 to 20 lines of validate, call, map, respond.
- A controller SHOULD group the actions of one resource (`OrdersController`), and SHOULD be split when it passes about 7 to 10 actions or serves two resources.
- A controller SHOULD depend on the use cases it calls and nothing else.
- Authorization that depends on the resource ("may this customer cancel *this* order?") SHOULD be enforced in the use case or a policy the use case calls, so that every entry point gets it. Coarse checks ("is authenticated", "has role admin") SHOULD be declared at the route.

**SHOULD NOT**

- A controller SHOULD NOT call several services in sequence and combine the results; that sequence is a use case. A controller that orchestrates is a use case in the wrong file.
- A controller SHOULD NOT call another controller. Share the use case.
- A controller SHOULD NOT build domain entities itself. It passes data; the use case or factory builds.

**MAY**

- Under relaxed layering a controller MAY call the ORM directly for a plain read or a single-record write that has no business rule (conditions in section 9).
- A controller MAY perform response-only concerns: pagination links, `Location` header, content negotiation, ETag handling.

## 4. Responsibilities

| Belongs in a controller | Does not belong (and where it goes instead) |
| --- | --- |
| Route binding: path, method, parameters | Business rules, calculations → use case or entity ([services-and-use-cases](./services-and-use-cases.md), [entities-and-models](./entities-and-models.md)) |
| Reading path, query, body, headers; converting to a typed input | Workflow of several steps → use case |
| Triggering input validation | Domain invariants → entity; application checks → use case ([validation](../07-quality-and-maintainability/validation.md)) |
| Reading the authenticated principal from context | Authentication mechanism → middleware ([authentication](../08-security/authentication.md)) |
| Calling exactly one use case, service or (relaxed layering) ORM operation | Database queries, transactions → repository / use case ([transactions](../05-data-and-persistence/transactions.md)) |
| Mapping the result to a response DTO | External API calls, sending mail, publishing messages → use case via adapter |
| Choosing the status code and response headers | Error-to-HTTP translation for all errors → central error handler |
| | Logging of the request → middleware ([logging](../07-quality-and-maintainability/logging.md)) |

**Dependencies**

| May depend on | Must not depend on |
| --- | --- |
| Use cases / application services | Repositories and ORM (except the relaxed-layering case, section 9) |
| Request and response DTOs, validators, mappers | External API clients, message broker, mail |
| The framework's HTTP types | Other controllers |
| The authenticated-user context | Domain entities' mutating methods |

**What may depend on a controller:** only the router or framework registration, and its tests. Nothing in the application or domain imports a controller.

## 5. Implementation Guidelines

### 5.1 Shape of an action

Every action is the same four steps:

1. **Read and validate** the input into a typed object.
2. **Call** one application operation, passing plain values plus the caller's identity.
3. **Map** the result to a response DTO.
4. **Respond** with the right status code.

Errors are thrown by the layers below and translated centrally.

### 5.2 Naming

- Class: plural resource + `Controller`: `OrdersController`, `CustomersController`, `PaymentsController`. A single-action controller is named for the action: `PlaceOrderController`.
- Actions: the framework's conventional names when it has them (`index/show/store/update/destroy`, or `list/get/create/update/delete`); otherwise the business action (`cancel`, `capturePayment`).
- Non-HTTP entry points: `OrderPlacedConsumer`, `SendInvoiceRemindersCommand`, `ExpireCartsJob`.
- General rules: [naming-conventions](../02-code-organization/naming-conventions.md).

### 5.3 Folder location

| Project structure | Location |
| --- | --- |
| Layer-based | `src/controllers/orders.controller.ts` |
| Feature-based | `src/orders/orders.controller.ts` |
| Modular, layered module | `src/modules/orders/api/orders.controller.ts` |

Request and response DTOs sit beside the controller. See [project-structure](../02-code-organization/project-structure.md).

### 5.4 Status codes

The controller chooses the success status (`200`, `201` with `Location`, `202`, `204`). Failure statuses come from the central handler's mapping of error types (`OrderNotFoundError` → `404`). Conventions are in [rest-conventions](../06-api-and-integration/rest-conventions.md).

## 6. Decision Criteria

**When to introduce a controller:** whenever the application is reached through a transport. Every HTTP endpoint, consumer and command has one; this is not optional and not an abstraction. The question is only how much sits behind it.

```text
What does this action call?
├─ Plain read or single-record write: no rule, no transaction, no external call,
│  one entry point, layered code (not a Clean Architecture module)
│  → the ORM directly (section 9). Stop.
├─ Anything with a rule, more than one write, a transaction, or an external call
│  → one use case / service method.
└─ The same operation is needed by a job, event or second endpoint
   → one use case, called by each entry point.
```

**When not to add one:** do not create a controller to "wrap" another controller, and do not create a base controller class to share logic between controllers. Shared behaviour is middleware (cross-cutting) or a use case (business). Whether a service is warranted behind the controller is decided by the tree [Should I create a service?](../01-architecture/architectural-decisions.md#should-i-create-a-service); the tree above is its short form.

## 7. Recommended Examples

```ts
// Correct: orders.controller.ts
export class OrdersController {
  constructor(
    private readonly placeOrder: PlaceOrder,
    private readonly cancelOrder: CancelOrder,
    private readonly getOrder: GetOrder,
  ) {}

  async create(req: HttpRequest): Promise<HttpResponse> {
    const input = parsePlaceOrderRequest(req.body);               // 1. validate → typed DTO
    const order = await this.placeOrder.execute({                 // 2. one application call
      customerId: req.auth.customerId,                            //    identity from context (CTRL-03)
      lines: input.lines,
      shippingAddress: input.shippingAddress,
    });
    return created(`/orders/${order.id}`, toOrderResponse(order)); // 3. map, 4. respond
  }

  async cancel(req: HttpRequest): Promise<HttpResponse> {
    await this.cancelOrder.execute({ orderId: req.params.orderId, requestedBy: req.auth.customerId });
    return noContent();
  }

  async show(req: HttpRequest): Promise<HttpResponse> {
    const order = await this.getOrder.execute(req.params.orderId, req.auth.customerId);
    return ok(toOrderResponse(order));
  }
}
```

Each action is four steps. No rule about orders is visible, no try/catch, no query. `OrderNotFoundError` and `OrderNotCancellableError` are thrown below and mapped to `404` and `422` by the central handler (a business-rule refusal is 422; 409 is for conflicts such as a concurrent edit).

```ts
// Correct for a small CRUD project: no service layer needed
export class ProductCategoriesController {
  constructor(private readonly db: Database) {}

  async index(): Promise<HttpResponse> {
    const categories = await this.db.productCategory.findMany({ orderBy: { name: "asc" } });
    return ok(categories.map(toCategoryResponse));
  }
}
```

There is no rule to protect, so a pass-through service would add a file and nothing else.

## 8. Anti-Patterns

```ts
// Incorrect: the fat controller
export class OrdersController {
  async create(req: HttpRequest, res: HttpResponse) {
    try {
      const { customerId, items } = req.body;                       // identity from the body (CTRL-03), no validation (CTRL-01)
      const customer = await db.query("SELECT * FROM customers WHERE id = $1", [customerId]); // SQL (CTRL-06)
      if (customer.blocked) return res.status(400).json({ error: "blocked" });  // business rule (CTRL-04)

      let total = 0;
      for (const item of items) {
        const product = await db.query("SELECT * FROM products WHERE id = $1", [item.productId]);
        if (product.stock < item.quantity) return res.status(400).json({ error: "no stock" }); // rule
        total += product.price * item.quantity * (customer.vip ? 0.9 : 1);                     // pricing rule
      }

      const order = await db.query("INSERT INTO orders …");
      await stripe.charges.create({ amount: total, customer: customer.stripeId });  // external call (CTRL-05)
      await mailer.send(customer.email, "Order confirmed");
      res.json(order);                                              // raw row as response (CTRL-02)
    } catch (e) {
      res.status(500).json({ error: "Something went wrong" });      // swallows everything (CTRL-08)
    }
  }
}
```

The pricing rule, stock rule and payment step cannot be reused or unit-tested; there is no transaction, so a failed charge leaves an order behind; every error is a 500. All of it except the first and last line belongs in `PlaceOrder`.

```ts
// Incorrect: transport leaking inward (CTRL-07)
await this.placeOrder.execute(req, res);
```

`PlaceOrder` can now only be called with an HTTP request. Pass values.

```ts
// Incorrect: controller as orchestrator
const customer = await this.customerService.get(id);
const cart = await this.cartService.getFor(customer);
const order = await this.orderService.createFrom(cart);
await this.paymentService.charge(order);
await this.notificationService.orderPlaced(order);
```

No single rule is in the controller, but the workflow is. Five calls in sequence is a use case.

## 9. Exceptions

- **Relaxed layering** (the default for layered code in small projects and simple modules; see [layered-architecture](../01-architecture/layered-architecture.md), section 5): CTRL-06 is relaxed for a plain read or a single-record write with no business rule, no second write, no transaction, no external call and no second entry point, where a controller may use the ORM directly (see [data-access](../05-data-and-persistence/data-access.md)). The moment one of those appears, move the action's body to a use case. It does not apply where the profile declares strict layering (LAYER-06), or in a Clean Architecture module, where a plain read goes through a query service and every write through a use case.
- **Framework idioms** that bind validation, authorization or model lookup declaratively (attributes, decorators, form requests, route-model binding) satisfy CTRL-01 and coarse authorization; use them.
- **Streaming, file download, server-sent events and websockets** need transport-specific code in the controller; keep the business decision (what to stream, who may) in a use case.
- **Webhook receivers** verify the signature at the edge before anything else; see [webhooks](../06-api-and-integration/webhooks.md).
- **Health and readiness endpoints** have no use case; see [observability](../11-devops-and-delivery/observability.md).

When deviating, name the CTRL rule and the reason; record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] Each action validates input into a typed object before using it.
- [ ] Each action makes one application call (or, under relaxed layering, one ORM operation with no rule).
- [ ] No `if` in the controller encodes a business rule; the only branches concern the transport.
- [ ] No SQL, transaction, external API client, mailer or message publisher is used in the controller.
- [ ] The caller's identity comes from the authenticated context, not from the body or query.
- [ ] No request, response or session object is passed to a service, use case or entity.
- [ ] Responses are mapped DTOs, not entities or ORM models.
- [ ] There is no per-action try/catch that converts errors to responses; errors reach the central handler.
- [ ] The same operation, if needed by another entry point, is one shared use case, not copied controller code.
- [ ] The controller is in the project's conventional location and named after its resource.
