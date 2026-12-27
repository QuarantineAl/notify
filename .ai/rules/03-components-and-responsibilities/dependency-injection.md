# Dependency Injection

> Scope: how components receive their collaborators: constructor injection, explicit dependencies, lifetimes (singleton, scoped, transient) and captive-dependency bugs, the composition root, the service locator anti-pattern, and manual wiring without a container. Dependency direction between layers is in dependency-management; container syntax is in the technology files.
> Rule ID prefix: `DI`
> Related: [interfaces-and-abstractions](./interfaces-and-abstractions.md), [services-and-use-cases](./services-and-use-cases.md), [factories](./factories.md), [solid-principles](../00-foundation/solid-principles.md), [dependency-management](../01-architecture/dependency-management.md), [mocking-and-test-doubles](../09-testing/mocking-and-test-doubles.md), [resource-management](../10-performance-and-reliability/resource-management.md), [configuration-management](../11-devops-and-delivery/configuration-management.md)

## At a glance

- **DI-01, DI-07** Receive required collaborators through the constructor (or function parameters). Never construct impure collaborators inside a class (`new SqlOrderRepository()`, `new StripeClient(...)`, a static database handle).
- **DI-02** One composition root chooses, configures and wires implementations. Modules may contribute a wiring function that the root calls.
- **DI-03, DI-04** A consumer never outlives what is injected into it (no scoped or stateful transient held by a singleton). Singletons are concurrency-safe and hold no per-request or per-user mutable state.
- **DI-05** Whoever created a resource releases it: the container when it manages the lifetime, otherwise the composition root on shutdown. Consumers never dispose injected dependencies.
- **DI-06** No service locator in application or domain code: no `container.resolve(...)`, `ServiceLocator.get(...)`, static `Instance`, or injected container. Only the composition root and framework integration points resolve.
- **DI-08** Never read secrets or configuration from the environment or a global config object inside components. Read once at the composition root, validate, inject typed values.
- **Default:** small and medium projects without a framework container wire by hand in the composition root (no DI library), and inject concrete classes unless an interface is warranted.

## 1. Purpose

Dependency injection means a component is *given* the things it works with instead of finding or creating them itself. `PlaceOrder` does not open a database connection or construct a Stripe client; it receives an `OrderRepository` and a `PaymentGateway`. That one habit makes dependencies visible in the signature, makes components testable with substitutes, and puts the decision "which implementation, with which configuration, living how long" in one place.

Dependency injection is a technique, not a framework. A container automates it and is useful in large applications, but plain constructor calls in a start-up file are dependency injection too, and for small and many medium projects they are the better choice. Dependency inversion does not require a container, and injecting a dependency does not require an interface.

## 2. Core Principles

- **Explicit dependencies.** Everything a component needs appears in its constructor (or function parameters). Reading the signature tells you what it touches.
- **Construct in one place, use everywhere else.** Object graphs are assembled at the composition root. Application code never calls `new` on a service or asks a container for one.
- **Lifetime is a design decision.** How long an instance lives and who shares it determines whether state leaks between requests. It is chosen on purpose, per dependency.
- **Inject what varies or is impure; construct what is plain.** Repositories, gateways, clocks and configuration are injected. Entities, value objects and DTOs are created with `new` where they are needed.
- **The container is infrastructure.** Only the composition root knows it exists.

## 3. Mandatory Rules

**MUST**

- **DI-01** A component MUST receive its required collaborators (repositories, gateways, other services, clock, configuration, logger) through its constructor, or through function parameters in functional code, because dependencies that are passed in are visible, replaceable in tests, and cannot be forgotten: the object cannot exist without them.
- **DI-02** The application MUST have a single composition root (the entry point, a bootstrap module, or the framework's registration files) where implementations are chosen, configured and wired, because scattered construction makes it impossible to see or change what the application is made of. Modules may each contribute a wiring function that the root calls ([modular-monolith](../01-architecture/modular-monolith.md), MODMON-09).
- **DI-03** A consumer MUST live no longer than the dependencies injected into it (no scoped or stateful transient service held by a singleton), because the long-lived consumer captures one instance forever: a request's database session, transaction or user context is then shared by every later request, causing data leaks between users, stale data and "connection already closed" errors. This is the captive dependency. Fix it by shortening the consumer's lifetime, or by injecting a factory/scope provider and resolving the short-lived dependency per operation.
- **DI-04** A singleton MUST be safe for concurrent use and MUST NOT hold per-request or per-user mutable state in its fields, because one instance serves all requests at once. Per-request data travels as method arguments or lives in scoped objects.
- **DI-05** Resources owned by injected objects (connections, pools, file handles, clients) MUST be released by whoever created them: the container when it manages the lifetime, otherwise the composition root on shutdown, because a consumer that disposes an injected dependency breaks every other consumer sharing it, and nobody disposing it is a leak. See [resource-management](../10-performance-and-reliability/resource-management.md).

**MUST NOT**

- **DI-06** Application and domain code MUST NOT use the service locator pattern: no calls to a container, registry or global accessor to fetch dependencies from inside a class (`container.resolve(...)`, `ServiceLocator.get(...)`, `app(OrderRepository::class)`, static `Instance` properties, injecting the container itself), because the class's real dependencies are hidden from its signature, missing registrations fail at runtime deep in a request instead of at start-up, and tests must configure a global container. Only the composition root and framework integration points (section 9) may resolve from the container.
- **DI-07** A class MUST NOT construct its own impure collaborators internally (`new SqlOrderRepository()`, `new StripeClient(process.env.STRIPE_KEY)`, a static database handle), because that hard-wires the implementation and its configuration, and the class can no longer be tested or reconfigured without editing it.
- **DI-08** Secrets and configuration MUST NOT be read from the environment or a global configuration object inside components; they are read once at the composition root, validated, and injected as typed values, because scattered environment reads fail late, cannot be tested, and hide what a component depends on. See [configuration-management](../11-devops-and-delivery/configuration-management.md) and [secrets-management](../08-security/secrets-management.md).

**SHOULD**

- Injected fields SHOULD be immutable after construction (`readonly`, `final`).
- A constructor SHOULD only assign its arguments. No I/O, no heavy work, no calls on the injected dependencies, so that building the object graph is fast and cannot fail halfway.
- A class with more than about five injected dependencies SHOULD be examined: it usually has more than one responsibility (see [services-and-use-cases](./services-and-use-cases.md)). Do not hide the count by bundling them into a "dependencies" bag or by injecting the container.
- Lifetimes SHOULD default to the shortest that is correct: stateless services as singletons or transient (equivalent when stateless; follow the framework's default), anything holding request or transaction state as scoped.
- Small and medium projects without a framework container SHOULD wire manually (section 5.3) rather than add a DI library.
- Concrete classes SHOULD be injected directly when no interface is warranted; see [interfaces-and-abstractions](./interfaces-and-abstractions.md). Constructor injection of a concrete class keeps the later extraction of an interface a local change.
- Missing or misconfigured registrations SHOULD be detected at start-up (the framework's validate-on-build option, or a smoke test that builds the root), not on first use.

**SHOULD NOT**

- Property/setter injection and field injection by annotation SHOULD NOT be used for required dependencies: the object can exist without them and fails later with a null reference. They are acceptable for optional dependencies with a safe default, or where the framework leaves no alternative.
- Entities, value objects and DTOs SHOULD NOT be registered in a container or have services injected into them. Pass a collaborator as a method argument if an entity method needs one ([domain-services](./domain-services.md)).
- Optional dependencies SHOULD NOT be modelled as nullable constructor parameters checked on every use; inject a no-op implementation (`NullMetrics`) instead.
- Auto-registration by scanning SHOULD NOT hide the binding of anything with more than one implementation; bind those explicitly.
- Do not create an interface, a module or a provider class solely so that something "can be injected".

**MAY**

- Pure, deterministic helpers (formatters, calculators without I/O) MAY be called directly or instantiated inline instead of injected.
- A factory function MAY be injected when a consumer needs to create short-lived instances with runtime parameters ([factories](./factories.md), section 5.4).
- Ambient context provided by the runtime for cross-cutting data (request-scoped async context for a correlation ID in logging) MAY be used for that cross-cutting data only; business inputs such as the acting user are passed explicitly.

## 4. Responsibilities

| The composition root is responsible for | Not for (and where it goes instead) |
| --- | --- |
| Loading and validating configuration once | Business rules or decisions → use cases |
| Choosing implementations for each abstraction (Stripe or fake gateway, SQL repository) | Per-request logic → middleware / controllers |
| Constructing the object graph, or registering it with the container | Being called from application code to fetch things (that is a service locator) |
| Declaring each registration's lifetime | |
| Starting the application and disposing resources on shutdown | |

| A component is responsible for | Not for |
| --- | --- |
| Declaring what it needs in its constructor | Knowing which implementation it gets |
| Using its dependencies | Creating, configuring or disposing them |
| | Knowing its own lifetime or the container |

**Lifetimes**

| Lifetime | Meaning | Fits | Hazard |
| --- | --- | --- | --- |
| **Singleton** | One instance for the whole process | Stateless services, configuration, connection pools, HTTP clients, caches, loggers | Must be thread/concurrency-safe; must not hold request state; must not depend on scoped or transient-with-state objects |
| **Scoped** | One instance per request, message or job | Database session/unit of work, transaction, current-user context, per-request caches | Captured by a singleton (DI-03); used after the scope ended (background work started in a request) |
| **Transient** | New instance on every resolution | Lightweight stateless or single-use objects | Disposable transients resolved from the root scope are never released; captured by a singleton they become singletons |

A dependency may be injected only into a consumer with the same or a shorter lifetime: singleton ← singleton; scoped ← singleton or scoped; transient ← anything, subject to what the transient itself holds.

**Dependencies**

| The composition root may depend on | Application components must not depend on |
| --- | --- |
| Everything: all modules' wiring, all adapters, the container, configuration, the framework | The container, a locator, or the composition root |

**What may depend on the composition root:** nothing in the application. The process entry point calls it; tests may call it to build the real graph for integration tests.

## 5. Implementation Guidelines

### 5.1 Naming

- Composition root: `main.ts`, `bootstrap/`, `composition-root.ts`, `container.ts`, or the framework's file (`Program.cs`, module/provider classes, service providers).
- Module wiring: `registerOrdersModule(...)`, `orders.module.ts`, `OrdersServiceProvider`.
- Constructor parameters are named for the role: `orders: OrderRepository`, `payments: PaymentGateway`, `clock: Clock`, not `repo`, `svc`, `dep1`.
- Injection tokens, where the language needs them, are named constants beside the interface (`PAYMENT_GATEWAY`), not string literals repeated at call sites.

### 5.2 Folder location

| Project structure | Location |
| --- | --- |
| Small / layer-based | `src/main.ts` holds the wiring |
| Feature-based | `src/main.ts` + one `*.routes.ts` or wiring function per feature |
| Modular | `src/bootstrap/` (root) + `modules/<name>/<name>.module.ts` (per module) |

### 5.3 Manual wiring ("pure DI")

For a project without a container, the composition root is ordinary code:

1. Load and validate configuration.
2. Create singletons: pool, HTTP clients, logger, clock, gateways.
3. Create stateless services and use cases from them.
4. For per-request objects (transaction, current user), create them in a per-request function or middleware and pass them down, or pass them as method arguments.
5. Register routes with the constructed controllers.
6. On shutdown, close what step 2 opened, in reverse order.

This is compile-time checked, debuggable with "go to definition", and needs no library. Move to a container when the wiring file is large enough that maintaining construction order by hand is a real burden, when you need per-request scopes in many places, or when the framework ships a container anyway (then use the framework's, not a second one).

### 5.4 Choosing a lifetime

```text
Does the object hold state?
├─ no  → singleton (or the framework's default for stateless services).
└─ yes → Whose state?
         ├─ the whole process (pool, cache, config) → singleton, concurrency-safe.
         ├─ one request / message / job (DB session, transaction, user) → scoped.
         └─ one use, then discarded → transient, created by a factory or the container.
Then check every dependency of the object: none may have a shorter lifetime (DI-03).
```

### 5.5 Background work started from a request

A job or fire-and-forget task started during a request outlives the request's scope. Do not hand it scoped objects. Pass plain data (IDs) and let the job create its own scope and resolve its own session. See [background-processing](../10-performance-and-reliability/background-processing.md).

### 5.6 Testing

Unit tests construct the class directly with fakes or real collaborators: no container. Integration tests may build the real composition root with selected overrides (a fake payment gateway). If a unit test needs a container to create its subject, the subject is using a locator. See [mocking-and-test-doubles](../09-testing/mocking-and-test-doubles.md).

## 6. Decision Criteria

**Constructor injection is always in force** for services with collaborators; it costs nothing. The decisions are about machinery:

| Question | Answer |
| --- | --- |
| Do I need a DI container? | Not if the framework has none and the wiring fits comfortably in a file or two. Use manual wiring. If the framework has one, use it. |
| Do I need an interface to inject this? | No. Inject the concrete class unless [interfaces-and-abstractions](./interfaces-and-abstractions.md) section 6 applies. |
| Should this be injected or created inline? | Inject if it does I/O, is non-deterministic, is configured, is shared, or has variants. Create inline if it is a pure value, entity or DTO. |
| Which lifetime? | Section 5.4. |
| The class needs a runtime value to build a collaborator? | Inject a factory function for that collaborator, not the container. |
| A class has seven dependencies? | Split the class by responsibility; do not bundle the dependencies. |

The "should I add an abstraction / dependency?" trees are in [architectural-decisions](../01-architecture/architectural-decisions.md).

## 7. Recommended Examples

```ts
// Correct: explicit constructor injection (DI-01)
export class CapturePayment {
  constructor(
    private readonly orders: OrderRepository,
    private readonly payments: PaymentGateway,
    private readonly clock: Clock,
  ) {}

  async execute(orderId: OrderId, paymentMethodToken: string): Promise<void> {
    const order = await this.orders.getById(orderId);
    const result = await this.payments.capture({
      orderId, amount: order.total(), paymentMethodToken, idempotencyKey: `capture-${orderId}`,
    });
    order.markPaid(result.paymentId, this.clock.now());
    await this.orders.save(order);
  }
}
```

```ts
// Correct: manual composition root — src/main.ts (DI-02, DI-05, DI-08)
async function main() {
  const config = loadConfig(process.env);                       // the only place the environment is read

  // singletons
  const pool = createPool(config.database);
  const clock = new SystemClock();
  const logger = createLogger(config.logging);
  const paymentGateway = new StripePaymentGateway(new StripeClient(config.stripe.secretKey));

  // stateless services built on a per-call transactional database
  const db = new TransactionalDatabase(pool);                   // takes a connection per unit of work
  const orders = new SqlOrderRepository(db);
  const capturePayment = new CapturePayment(orders, paymentGateway, clock);
  const placeOrder = new PlaceOrder(new SqlCustomerRepository(db), new SqlProductRepository(db), orders, db, clock);

  const app = createHttpServer(config.http, logger);
  registerOrderRoutes(app, new OrdersController(placeOrder, capturePayment));

  const server = await app.listen(config.http.port);
  onShutdown(async () => { await server.close(); await pool.end(); });   // the creator disposes
}

main();
```

Every dependency is visible, the graph is checked by the compiler, and replacing Stripe with a fake for local development is one line. No container, no interfaces beyond the ones that already had a reason.

```ts
// Correct: a singleton that needs a scoped thing resolves it per operation (avoids DI-03)
export class InvoiceReminderJob {                               // singleton, runs on a timer
  constructor(private readonly createScope: () => RequestScope) {}

  async run(): Promise<void> {
    const scope = this.createScope();                           // fresh session per run
    try {
      await scope.sendInvoiceReminders.execute();
    } finally {
      await scope.dispose();
    }
  }
}
```

## 8. Anti-Patterns

```ts
// Incorrect: service locator (DI-06)
export class PlaceOrder {
  async execute(input: PlaceOrderInput) {
    const orders = Container.resolve<OrderRepository>("OrderRepository");
    const payments = ServiceLocator.get(PaymentGateway);
    const mailer = this.container.get("mailer");                // the container itself was injected
    // …
  }
}
```

The constructor says this class needs nothing (or "everything"). A missing `"mailer"` registration is discovered when the first customer checks out. A unit test must set up a global container.

```ts
// Incorrect: constructing collaborators and reading the environment inside (DI-07, DI-08)
export class CapturePayment {
  private readonly stripe = new StripeClient(process.env.STRIPE_SECRET_KEY!);
  private readonly orders = new SqlOrderRepository(Database.instance);     // static singleton

  async execute(orderId: string) { /* cannot be tested without Stripe and a database */ }
}
```

```ts
// Incorrect: captive dependency (DI-03, DI-04)
container.registerSingleton(OrderReportService);      // lives for the whole process
container.registerScoped(DbSession);                  // meant to live for one request
container.registerScoped(CurrentUser);

export class OrderReportService {
  constructor(private readonly session: DbSession, private readonly user: CurrentUser) {}
  // The first request's session and user are captured forever:
  // every later request reads through a stale (soon closed) session and is authorised as the first user.
}
```

Make `OrderReportService` scoped, or pass the user as a method argument and inject a session factory.

```ts
// Incorrect: singleton with request state (DI-04)
export class CartService {                             // registered as a singleton
  private currentCustomerId?: string;
  setCustomer(id: string) { this.currentCustomerId = id; }
  async addItem(productId: string) { /* uses this.currentCustomerId — another request has overwritten it */ }
}
```

Other shapes to avoid:

- **Property injection for required dependencies**: `service.orders = repo` after construction; forget it and get a null reference at 2 a.m.
- **Constructor that works**: connecting to the database or calling an API in a constructor; graph construction now fails unpredictably and slowly.
- **The dependencies bag**: `constructor(private readonly deps: AppDependencies)` passing thirty services to everyone, hiding what each class uses.
- **Container everywhere "for consistency"**: a DI library, decorators and tokens added to a 15-file service that a 30-line `main.ts` would wire.
- **Interface per injectable** created only so the container has a token.
- **Disposing an injected dependency** in the consumer (`await this.pool.end()` inside a repository).

## 9. Exceptions

- **Framework integration points** legitimately resolve from the container: the framework's controller activation, middleware/filter factories, job runners creating a scope per job, and factories registered with the container. This is the composition root's extended surface, not application code using a locator. Keep such resolution in infrastructure files.
- **Framework-mandated injection styles** (field injection in some test frameworks, function-based `inject()` in Angular, decorators in NestJS, FastAPI `Depends`) are followed as the technology file describes; the principle of explicit, declared dependencies still applies.
- **Plug-in or dynamically keyed resolution** (choose a handler by message type): inject a map or a typed factory for that family ([factories](./factories.md)), not the general container.
- **Scripts, one-off tools and very small programs** may construct what they need inline at the top of the script: that *is* their composition root.
- **Rule-free handlers in small projects** that follow the framework's convention may use its module-level database handle or facade directly (the relaxed-layering case in [layered-architecture](../01-architecture/layered-architecture.md), section 5). DI-01 applies as soon as the code holds a business rule (ENG-02 in [engineering-principles](../00-foundation/engineering-principles.md)); DI-06 to DI-08 apply throughout.
- **Legacy code using a locator or static singletons**: do not spread it. When changing such a class and the task allows, add constructor parameters and let the old static path call the new constructor (a seam), as described in [refactoring](../07-quality-and-maintainability/refactoring.md).

When deviating, name the DI rule and the reason; record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] Every collaborator of the classes I wrote or changed arrives through the constructor (or function parameters).
- [ ] No application or domain class references the container, a locator, a static instance or the composition root.
- [ ] No class constructs its own repository, client or gateway, or reads environment variables.
- [ ] New wiring is in the composition root or the module's wiring file, with a lifetime chosen on purpose.
- [ ] No singleton depends on a scoped or stateful transient dependency; no singleton stores per-request state.
- [ ] Constructors only assign; no I/O.
- [ ] Whoever creates a resource disposes it; consumers do not dispose injected dependencies.
- [ ] Background work started from a request receives plain data and creates its own scope.
- [ ] The application starts with the new registrations (start-up validation or a smoke test passes).
- [ ] Unit tests construct their subject directly without a container.
- [ ] I did not add a DI library, an interface or a provider class that manual wiring or a concrete class would have covered.
