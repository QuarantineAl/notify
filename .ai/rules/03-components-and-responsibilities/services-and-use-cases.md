# Services and Use Cases

> Scope: the application-layer component that carries out one business operation (use case) or a small group of related ones (application service): what it coordinates, what it leaves to entities, repositories and controllers. Domain services are in domain-services; the "should I create a service?" tree is in architectural-decisions.
> Rule ID prefix: `SVC`
> Related: [controllers](./controllers.md), [domain-services](./domain-services.md), [entities-and-models](./entities-and-models.md), [repositories](./repositories.md), [dependency-injection](./dependency-injection.md), [architectural-decisions](../01-architecture/architectural-decisions.md), [transactions](../05-data-and-persistence/transactions.md)

## At a glance

- **SVC-01** An operation with rules, more than one write, a transaction or an external side effect lives in exactly one use case or service method that every entry point calls.
- **SVC-02** When several writes must succeed or fail together, the use case defines the transaction boundary itself or through the unit of work it is given.
- **SVC-03** Receive everything through the constructor or parameters (repositories, gateways, clock, acting user's ID). No globals, static calls, service locator or "current request" lookups.
- **SVC-04** A use case that depends on the acting user enforces resource-level authorization itself or through a policy it calls.
- **SVC-05** Never accept or return transport types (request, response, headers, status codes, cookies, framework context) and never throw HTTP exceptions. Throw application or domain errors.
- **SVC-06** No SQL or ORM query construction in a service when the project uses repositories or query services for that data. In direct-ORM projects, ORM calls belong in the service.
- **SVC-07** Same as TXN-09: never keep a transaction open across a call to an external system; call before or after, or through an outbox.

## 1. Purpose

A use case is one thing the application does for a caller: place an order, cancel it, capture a payment, issue an invoice. The component that implements it coordinates the work: load what is needed, ask the domain to decide, persist, and trigger side effects, inside the right transaction. It is the single place where the steps of an operation are written down, so that the HTTP endpoint, the queue consumer and the nightly job all run the same operation.

Two shapes exist and both are acceptable:

- **Use case class or function**: one operation per unit (`PlaceOrder`, `CancelOrder`).
- **Application service**: a few closely related operations on one class (`OrderService.place`, `.cancel`).

"Service" in this file means application service. A class that wraps an external API is an adapter, and a class holding domain rules is a domain service or entity.

## 2. Core Principles

- **A service represents meaningful application behaviour.** It exists because there is an operation with steps, rules or a transaction. A method that only forwards to a repository is not behaviour.
- **Coordinate, do not decide.** The service knows the order of the steps. The rules about whether an order can be cancelled live in `Order`. Where there is no rich domain model, the rules may live in the service, but then they live *only* there.
- **Transport-agnostic.** Nothing in a service knows whether it was called from HTTP, a queue or a test.
- **One operation, one transaction boundary.** The use case is where the unit of work begins and ends.
- **Cohesion over size.** A service is defined by what belongs together, not by an entity name. `OrderService` with 40 methods is a namespace, not a component.

## 3. Mandatory Rules

**MUST**

- **SVC-01** A business operation that has rules, more than one write, a transaction or an external side effect MUST be implemented in exactly one use case or service method that every entry point calls, because an operation written in two places (a controller and a job) will diverge, and one of them will skip a rule.
- **SVC-02** A use case that performs several writes that must succeed or fail together MUST define the transaction boundary itself (or through the unit of work it is given), because only the use case knows which steps form one consistent change; repositories do not, and controllers should not. See [transactions](../05-data-and-persistence/transactions.md).
- **SVC-03** A service MUST receive everything it needs through its constructor or parameters (repositories, gateways, clock, the acting user's ID), because hidden dependencies (globals, static calls, a service locator, "current request" lookups) make the operation untestable and its requirements invisible. See [dependency-injection](./dependency-injection.md), rule DI-01.
- **SVC-04** A use case that depends on the acting user MUST enforce resource-level authorization for that user itself or through a policy it calls, because the use case is the only code every entry point shares; a check that lives only in the HTTP layer is skipped by jobs, consumers and other use cases. See [authorization](../08-security/authorization.md).

**MUST NOT**

- **SVC-05** A service MUST NOT accept or return transport types (HTTP request/response, headers, status codes, cookies, framework context objects) and MUST NOT throw HTTP exceptions, because that ties the operation to one transport and prevents reuse from jobs and consumers. It throws application or domain errors; the edge translates them ([error-handling](../07-quality-and-maintainability/error-handling.md)).
- **SVC-06** A service MUST NOT contain SQL or ORM query construction when the project uses repositories or query services for that data, because the persistence abstraction is then bypassed and the two paths drift. In projects that use the ORM directly, the service is where ORM calls belong (see [data-access](../05-data-and-persistence/data-access.md)).
- **SVC-07** Same rule as TXN-09 in [transactions](../05-data-and-persistence/transactions.md): never keep a transaction open across a call to an external system; make the call before or after the transaction, or through an outbox.

**SHOULD**

- A use case SHOULD be named verb + noun in the business's language (`PlaceOrder`, `RefundPayment`) and expose one public method (`execute`, `handle`, or the function itself).
- An application service SHOULD be split into use cases when it passes about 5 to 7 public methods, about 300 lines, or more than 4 or 5 constructor dependencies, or when its methods use disjoint sets of dependencies.
- A use case SHOULD take an input object and return an output object or DTO, not a long positional parameter list.
- Domain decisions SHOULD be delegated to entities and domain services where they exist: the use case calls `order.cancel(now)`, it does not set `order.status = "cancelled"`.
- A use case SHOULD depend on abstractions for things outside the process (payment, mail, clock, other modules), and MAY depend on concrete classes for things inside its own module. See [interfaces-and-abstractions](./interfaces-and-abstractions.md).
- Side effects that are not part of the consistent change (confirmation email, analytics) SHOULD be triggered after the commit, by an event or an explicit post-commit step.

**SHOULD NOT**

- A service SHOULD NOT be created to forward a single call to a repository or ORM (`getOrder(id) { return this.orders.findById(id); }`). The caller can use the repository or ORM directly.
- Services SHOULD NOT call each other in long chains or cycles. A use case may call a domain service or another module's public operation; two application services that need each other usually hide a third concept or a shared domain rule.
- A service SHOULD NOT be named `Manager`, `Helper`, `Processor`, `CommonService` or `UtilService`; each is an invitation to add unrelated methods.
- A service SHOULD NOT hold per-request mutable state in fields. Keep it stateless so that any lifetime is safe.

**MAY**

- Plain reads MAY skip the use case: the controller calls a query service, or the ORM directly under relaxed layering ([layered-architecture](../01-architecture/layered-architecture.md), section 5). A single-record write with no rule MAY do the same in layered code, never in a Clean Architecture module.
- A use case MAY be a plain function with its dependencies passed in, where the language and project favour functions.

## 4. Responsibilities

| Belongs in a service / use case | Does not belong (and where it goes instead) |
| --- | --- |
| The sequence of steps of one operation | Parsing requests, status codes, response formatting → [controllers](./controllers.md) |
| Loading the entities and data the operation needs | Query construction, mapping rows → [repositories](./repositories.md) or the ORM |
| Application-level checks: does the customer exist, is this request allowed for this user, is the idempotency key new | Format validation of raw input → [validation](../07-quality-and-maintainability/validation.md) |
| Calling entities and domain services to apply rules | Invariants of one entity → [entities-and-models](./entities-and-models.md) |
| Transaction boundary | Rules spanning entities with no I/O → [domain-services](./domain-services.md) |
| Calling ports for external effects; publishing events | Protocol details of the external system → adapter ([adapter-pattern](../04-design-patterns/adapter-pattern.md)) |
| Mapping the result to an output DTO (or returning the entity inside the module) | Retry and timeout mechanics → [resilience-and-retries](../10-performance-and-reliability/resilience-and-retries.md) |
| Business-level logging of the outcome | Request logging, correlation IDs → middleware ([logging](../07-quality-and-maintainability/logging.md)) |

**Dependencies**

| May depend on | Must not depend on |
| --- | --- |
| Entities, value objects, domain services | Controllers, HTTP types, framework request context |
| Repositories, query services (or the ORM, in direct-ORM projects) | Concrete external SDKs when a port exists |
| Ports for external systems, clock, ID generator, event publisher | Another module's internals (only its public API) |
| Other modules' public operations | UI or presentation code |

**What may depend on a service:** controllers, consumers, jobs, CLI commands, other modules through the public API, and tests. Entities, domain services and repositories never depend on application services.

## 5. Implementation Guidelines

### 5.1 The shape of a use case

1. **Authorize and check** preconditions that need data (customer exists, order belongs to the caller).
2. **Load** the entities.
3. **Decide** by calling the domain (`order.cancel(now)`), or apply the rule here if the model is anaemic by design.
4. **Persist** inside the transaction.
5. **Effect**: publish events and call external ports at the correct point relative to the commit.
6. **Return** a result the caller can map.

### 5.2 Use case or application service?

| Use | When |
| --- | --- |
| One class or function per use case | Operations are substantial (several steps, own dependencies); medium and large projects; operations are called from several entry points |
| Application service with a few methods | Small project; operations are short and share the same two or three dependencies |

Do not mix both styles for the same feature. Follow the project's existing style.

### 5.3 Naming

- Use case: `PlaceOrder`, `CancelOrder`, `CapturePayment`, `IssueInvoice`. Add the suffix `UseCase` or `Handler` only if the project already does.
- Application service: `OrderService`, `CheckoutService`: a noun naming the business capability, not a table.
- Input and output: `PlaceOrderInput` / `PlaceOrderResult`, or `PlaceOrderCommand` when the project uses command objects.
- See [naming-conventions](../02-code-organization/naming-conventions.md).

### 5.4 Folder location

| Project structure | Location |
| --- | --- |
| Layer-based | `src/services/order.service.ts` |
| Feature-based | `src/orders/place-order.ts`, `src/orders/cancel-order.ts` |
| Modular, layered module | `src/modules/orders/application/place-order.ts` |

### 5.5 Reads

A read that only fetches and shapes data needs no use case ceremony. Use a query function or query service that returns a DTO directly from the database. Loading full entities through a repository to display a list is wasteful. See [data-access](../05-data-and-persistence/data-access.md) and [cqrs](../04-design-patterns/cqrs.md).

## 6. Decision Criteria

**When to introduce a service or use case** (essentials; the full tree is [Should I create a service?](../01-architecture/architectural-decisions.md#should-i-create-a-service)):

- The project routes every operation through a service or use case by convention. → Yes, in the project's style.
- The operation applies a business rule, performs more than one write, calls an external system (including publishing a message) or needs a transaction. → Yes.
- It is needed from more than one entry point (HTTP and a job). → Yes.
- None of the above: a plain read or a single-record write with no rule. → No. Under relaxed layering the controller uses the ORM directly ([layered-architecture](../01-architecture/layered-architecture.md), section 5); in a Clean Architecture module a plain read uses a query service and a write still gets a use case.
- It would only forward to one repository method. → No.

**When not to:** do not create a service per entity by default, do not create one "for consistency" with a sibling feature that needs it, and do not add an interface in front of a use case unless [interfaces-and-abstractions](./interfaces-and-abstractions.md) says it earns its place. A use case is normally a concrete class.

## 7. Recommended Examples

```ts
// Correct: application/place-order.ts
export interface PlaceOrderInput {
  customerId: string;
  lines: Array<{ productId: string; quantity: number }>;
  shippingAddress: Address;
}

export class PlaceOrder {
  constructor(
    private readonly customers: CustomerRepository,
    private readonly products: ProductRepository,
    private readonly orders: OrderRepository,
    private readonly unitOfWork: UnitOfWork,
    private readonly events: EventPublisher,
    private readonly clock: Clock,
  ) {}

  async execute(input: PlaceOrderInput): Promise<Order> {
    const customer = await this.customers.getById(input.customerId);
    const products = await this.products.getByIds(input.lines.map((l) => l.productId));

    const order = Order.place({                       // the entity enforces its own rules
      customer,
      lines: input.lines.map((l) => ({ product: products.get(l.productId)!, quantity: l.quantity })),
      shippingAddress: input.shippingAddress,
      placedAt: this.clock.now(),
    });

    await this.unitOfWork.run(async () => {           // one consistent change (SVC-02)
      for (const line of order.lines) {
        await this.products.reserveStock(line.productId, line.quantity);
      }
      await this.orders.save(order);
    });

    await this.events.publish(new OrderPlaced(order.id, order.customerId, order.total));  // after commit
    return order;
  }
}
```

The steps are readable top to bottom, the rules (blocked customer, empty order, pricing) are inside `Order.place`, the two writes share a transaction, and nothing mentions HTTP. Payment is captured by a listener of `OrderPlaced` or a later step, outside the database transaction (SVC-07).

```ts
// Correct for a small project: a short application service using the ORM directly
export class OrderService {
  constructor(private readonly db: Database, private readonly clock: Clock) {}

  async cancel(orderId: string, requestedBy: string): Promise<void> {
    const order = await this.db.order.findUniqueOrThrow({ where: { id: orderId } });
    if (order.customerId !== requestedBy) throw new ForbiddenError("Not your order");
    if (order.status === "shipped") throw new OrderNotCancellableError(orderId, order.status);
    await this.db.order.update({ where: { id: orderId }, data: { status: "cancelled", cancelledAt: this.clock.now() } });
  }
}
```

No repository, no interface, no entity class: the rule is in one place and that is enough at this size.

## 8. Anti-Patterns

```ts
// Incorrect: pass-through service
export class ProductService {
  constructor(private readonly products: ProductRepository) {}
  findById(id: string) { return this.products.findById(id); }
  findAll() { return this.products.findAll(); }
  save(p: Product) { return this.products.save(p); }
}
```

A layer that adds nothing. Callers should use `ProductRepository` (or the ORM) until there is behaviour to put here.

```ts
// Incorrect: HTTP inside the service (SVC-05)
async placeOrder(req: Request, res: Response) {
  if (!req.body.items?.length) throw new HttpException(400, "items required");
  // …
  res.status(201).json(order);
}
```

Cannot be called from a job or tested without a fake request.

```ts
// Incorrect: god service
export class OrderService {
  constructor(a: OrderRepository, b: CustomerRepository, c: ProductRepository, d: PaymentGateway,
              e: Mailer, f: PdfRenderer, g: CsvWriter, h: ShippingCarrier, i: LoyaltyClient, j: Cache) {}
  placeOrder() {} cancelOrder() {} refundOrder() {} exportOrdersCsv() {} renderInvoicePdf() {}
  syncToWarehouse() {} recalculateLoyalty() {} sendReminderEmails() {} /* 30 more */
}
```

Ten dependencies, each used by two methods. Split by operation; each use case takes only what it uses.

```ts
// Incorrect: remote call inside the transaction (SVC-07)
await this.unitOfWork.run(async () => {
  await this.orders.save(order);
  await this.paymentGateway.charge(order.total, card);   // seconds of latency while holding locks
  await this.mailer.sendConfirmation(order);             // sent even if the commit then fails
});
```

Other shapes to avoid: the service that sets entity fields directly while the entity has methods for it (rules duplicated or skipped); service A calling service B calling service A; a `BaseService<T>` with generic CRUD that every service inherits.

## 9. Exceptions

- **Small CRUD projects** may have no services for most endpoints; SVC-01 only applies once an operation has rules, several writes or side effects.
- **Framework-specific forms** of a use case (Laravel Actions, MediatR handlers, NestJS providers, Spring `@Service` with `@Transactional`) are the same component; follow the technology file for mechanics.
- **Declarative transactions** (annotations, decorators) satisfy SVC-02 when placed on the use case method.
- **Framework HTTP exceptions in a small project.** A small project whose only entry point is HTTP, and which uses the framework's built-in HTTP exceptions consistently, may keep throwing them from services (the SVC-05 ban on HTTP exceptions is relaxed; the ban on request and response objects is not). Record it in `.ai/project/profile.md`, and switch to application errors when a second entry point (job, consumer, CLI) appears. See [error-handling](../07-quality-and-maintainability/error-handling.md).
- **Long-running or multi-step processes** across transactions (sagas, background workflows) are covered in [background-processing](../10-performance-and-reliability/background-processing.md) and [messaging-and-events](../06-api-and-integration/messaging-and-events.md).

When deviating, name the SVC rule and the reason; record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] The operation is implemented once and every entry point calls it.
- [ ] The service exists because of real behaviour; it is not a one-line forward to a repository.
- [ ] No HTTP or framework request types appear in its signature or body, and it throws application or domain errors, not HTTP ones.
- [ ] All dependencies arrive through the constructor or parameters.
- [ ] Writes that belong together share one transaction, opened at the use case.
- [ ] No external call happens inside the database transaction unless the design says so.
- [ ] Rules that belong to an entity are called on the entity, not re-implemented here.
- [ ] Resource-level authorization is enforced here or in a policy it calls.
- [ ] The class has a focused set of dependencies (about five or fewer) and one cohesive purpose.
- [ ] I did not add an interface, base class or extra layer that this operation does not need.
