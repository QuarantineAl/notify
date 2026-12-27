# Middleware

> Scope: components that run around every request (or a class of requests) before and after the handler: middleware, filters, interceptors, guards, pipeline behaviours. Covers what is cross-cutting and belongs there and what is feature logic and does not. Framework-specific pipeline types are in the technology files.
> Rule ID prefix: `MW`
> Related: [controllers](./controllers.md), [validation](../07-quality-and-maintainability/validation.md), [authentication](../08-security/authentication.md), [authorization](../08-security/authorization.md), [logging](../07-quality-and-maintainability/logging.md), [error-handling](../07-quality-and-maintainability/error-handling.md), [decorator-pattern](../04-design-patterns/decorator-pattern.md), [observability](../11-devops-and-delivery/observability.md)

## At a glance

- **MW-01** Register the pipeline in one place, in explicit order: request ID and error handling outermost, then security headers/CORS, rate limiting (after authentication when limits are per user), authentication, authorization, handler.
- **MW-02, MW-08** Call the next handler exactly once or produce a complete response, on every path including errors. Never swallow errors or replace them with a generic success.
- **MW-03** Authentication fails closed: a missing, malformed, expired or unverifiable credential (including provider unreachable) is rejected or anonymous, never authenticated.
- **MW-04** Store per-request data (user, tenant, request ID, locale) in the framework's request-scoped context, never in module-level or static variables.
- **MW-05** Apply the redaction rules when logging. Never log credentials, tokens, cookies, or full bodies with personal or payment data.
- **MW-06, MW-07** No feature business logic in middleware, and no business data reads or writes or use case calls, unless that is its one declared technical purpose (session, API key, rate-limit counter).

## 1. Purpose

Middleware handles concerns that apply to requests regardless of which feature they are for: assigning a request ID, authenticating the caller, logging, rate limiting, CORS, compression, turning uncaught errors into responses. Doing these once, in the pipeline, keeps them out of every controller and guarantees no endpoint forgets them.

The danger is the reverse: because middleware runs for everything and can see everything, it is a tempting place for logic that belongs to one feature. Feature logic in middleware is invisible when reading the feature, runs in an order defined somewhere else, and is skipped by every non-HTTP entry point.

"Middleware" here covers every pipeline component, whatever the framework calls it: HTTP middleware, filters, interceptors, guards, pipes, message-consumer middleware and command-pipeline behaviours.

## 2. Core Principles

- **Cross-cutting means feature-agnostic.** A middleware should be describable without naming a business concept. "Adds a correlation ID" is cross-cutting. "Applies the VIP discount" is not.
- **Middleware is infrastructure.** It knows the transport and technical policy. It does not know what an order is.
- **Order is behaviour.** The pipeline is a sequence; the same middleware in a different position does a different thing. The order must be visible in one place and intentional.
- **Pass or stop, explicitly.** A middleware either calls the next step exactly once or ends the request with a response. Anything else is a bug.
- **Prefer what the framework ships.** Authentication, CORS, compression, rate limiting, body parsing and security headers have maintained, tested implementations. Configure them; do not rewrite them.

## 3. Mandatory Rules

**MUST**

- **MW-01** The middleware pipeline MUST be registered in one place, in an explicit order, with security-relevant steps placed deliberately: request ID and error handling outermost, then security headers/CORS, rate limiting (after authentication when limits are per user), authentication, then authorization, then the handler, because a step that runs before the thing it depends on silently does nothing (authorization before authentication sees no user; logging before the request ID logs no correlation). Follow the framework's documented order where it defines one.
- **MW-02** A middleware MUST either call the next handler exactly once or produce a complete response, on every code path including errors, because skipping `next` hangs the request and calling it twice runs the handler twice (double charges, double writes) or corrupts the response.
- **MW-03** Authentication middleware MUST fail closed: when the credential is missing, malformed, expired or cannot be verified (including when the identity provider is unreachable), the request is rejected or treated as anonymous, never as authenticated, because a fail-open path is an authentication bypass. See [authentication](../08-security/authentication.md).
- **MW-04** Middleware that stores per-request data (user, tenant, request ID, locale) MUST put it in the request-scoped context the framework provides, never in module-level or static variables, because the process serves many requests concurrently and shared state leaks one caller's identity into another's request.
- **MW-05** Middleware that logs requests or responses MUST apply the project's redaction rules and MUST NOT log credentials, tokens, cookies or full bodies containing personal or payment data, because the pipeline sees every secret that passes through the application. See [logging](../07-quality-and-maintainability/logging.md).

**MUST NOT**

- **MW-06** Middleware MUST NOT contain feature-specific business logic (pricing, stock, order state, "customers with unpaid invoices cannot check out"), because the rule is then invisible from the feature's code, depends on pipeline order and route patterns, cannot be reused by jobs or consumers, and can only be tested through a full request. It belongs in the use case or entity.
- **MW-07** Middleware MUST NOT read or write business data in the database, or call business use cases, as a side effect of passing requests (updating `last_seen`, creating audit rows of business actions, decrementing quotas that are business rules), unless that is its one declared technical purpose (session lookup, API key lookup, rate-limit counter), because hidden writes on every request are a performance and correctness hazard nobody finds when reading the feature.
- **MW-08** Middleware MUST NOT swallow errors or replace them with a generic success, because the central error handler and the logs are then blind to the failure. It lets errors propagate; exactly one outermost component translates them ([error-handling](../07-quality-and-maintainability/error-handling.md)).

**SHOULD**

- A middleware SHOULD do one thing and be named for it: `requestId`, `authenticate`, `rateLimit`, `requestLogger`.
- Middleware SHOULD be cheap. It runs on every request: no unbounded work, and any I/O (session or API-key lookup) SHOULD be cached or indexed.
- Middleware SHOULD be applied at the narrowest scope that needs it: globally for request ID and error handling; per route group for authentication; per route for special limits.
- Coarse authorization (authenticated? has role or scope?) SHOULD be declared at the route through the framework's guard or policy mechanism. Resource-level authorization (owns this order?) SHOULD be in the use case; see [authorization](../08-security/authorization.md) and SVC-04 in [services-and-use-cases](./services-and-use-cases.md).
- Configuration (allowed origins, limits, header names) SHOULD come from typed configuration, not literals in the middleware; see [configuration-management](../11-devops-and-delivery/configuration-management.md).
- Request-shape transformation in middleware SHOULD be limited to protocol concerns (decompression, body parsing, content negotiation). Field-level validation belongs to the endpoint's validator.

**SHOULD NOT**

- Middleware SHOULD NOT branch on specific route paths inside its body (`if (req.path.startsWith("/orders"))`). Register it for those routes instead. Path checks inside middleware are a sign of feature logic.
- A custom middleware SHOULD NOT be written where the framework or a maintained package provides one (CORS, security headers, body size limits, compression, rate limiting, authentication schemes).
- Middleware SHOULD NOT modify response bodies of business endpoints (wrapping every response in an envelope is acceptable if it is the project's declared contract and done in exactly one place).
- Middleware SHOULD NOT depend on the result of another middleware except through the documented request context (user, request ID).

**MAY**

- A project MAY use pipeline behaviours around use cases (logging, transaction, validation decorators on a command bus) for cross-cutting application concerns that must also apply to non-HTTP entry points. The same rules apply. See [decorator-pattern](../04-design-patterns/decorator-pattern.md).
- Middleware MAY short-circuit with a response for technical reasons: `401`, `403`, `429`, `413`, CORS preflight, maintenance mode, cached response.

## 4. Responsibilities

| Belongs in middleware | Does not belong (and where it goes instead) |
| --- | --- |
| Request ID / correlation ID creation and propagation | Business rules of any feature → use case / entity |
| Authentication: establishing who the caller is | Resource-level permission checks → use case / policy |
| Coarse authorization gates (role, scope) on route groups | Field validation of one endpoint's body → [validation](../07-quality-and-maintainability/validation.md) |
| Rate limiting, throttling, body size limits | Feature-specific quotas that are business rules ("max 3 open orders") → use case |
| CORS, security headers, HTTPS redirect, compression | Mapping entities to responses → controller / DTO mapper |
| Request/response logging, metrics, tracing spans | Business audit trail of actions → use case ([logging](../07-quality-and-maintainability/logging.md)) |
| Central translation of uncaught errors to responses | Per-feature error recovery → use case |
| Tenant, locale and time-zone resolution into request context | Loading business entities "for convenience" → use case |
| Session handling, CSRF protection | Sending notifications, publishing domain events |
| Idempotency-key replay for unsafe HTTP methods, when done generically ([idempotency](../06-api-and-integration/idempotency.md)) | |

**Dependencies**

| May depend on | Must not depend on |
| --- | --- |
| The framework's request/response/context types | Use cases and application services of features |
| Configuration, logger, metrics, tracer | Repositories of business aggregates |
| Token verifier, session store, API-key store, rate-limit store | Domain entities and domain services |
| The clock | Controllers |

**What may depend on middleware:** the pipeline registration in the composition root, and tests. Controllers and use cases do not call middleware; they read what it left in the request context (and use cases receive those values as parameters, per CTRL-07).

## 5. Implementation Guidelines

### 5.1 Naming

- A function or class named for its single job: `requestId`, `authenticate`, `requireRole("admin")`, `rateLimit`, `requestLogger`, `errorHandler`; class style: `RequestIdMiddleware`, `AuthenticationMiddleware`.
- Not `commonMiddleware`, `appMiddleware`, `checkStuff`, `orderMiddleware`.

### 5.2 Folder location

| Project structure | Location |
| --- | --- |
| Layer-based | `src/middleware/request-id.ts` |
| Feature-based or modular | `src/infrastructure/http/middleware/` (global), registered in `src/main.ts` or `src/bootstrap/http.ts` |
| Framework-defined | The framework's folder (`app/Http/Middleware`, `middleware.ts`/`proxy.ts`, etc.; see the technology file) |

Middleware does not live in feature folders. If a piece of middleware feels like it belongs in `orders/`, it is feature logic.

### 5.3 Recommended order

```text
1. request ID / correlation ID        (everything after can log with it)
2. error handler                      (catches everything inside)
3. request logging, metrics, tracing
4. security headers, CORS, HTTPS
5. body parsing with size limits
6. rate limiting                      (before expensive work; after auth if limits are per user)
7. authentication                     (who is calling)
8. tenant / locale resolution
9. authorization gate per route       (may they call this at all)
10. validation → controller → use case
```

Some frameworks register the error handler last instead of first; the effect must be the same: it wraps everything. Follow the framework's documented order.

### 5.4 Testing

Test each middleware alone with a fake request and a spy for `next`: calls next once on the happy path, does not call it when it rejects, sets the context it promises. Add one integration test that asserts the pipeline order (an unauthenticated request to a protected route returns `401`, with a request ID header).

## 6. Decision Criteria

**When to introduce a middleware** (all should be true):

- The concern applies to all requests or a whole class of routes, independent of the feature.
- It can be described without business vocabulary.
- It needs to run before or after the handler, not in the middle of an operation.
- The framework or a maintained package does not already provide it.

**When not to:**

```text
Does the logic mention a business concept (order, invoice, stock, customer tier)?
├─ yes → it is feature logic. Put it in the use case. Stop.
└─ no  → Does it apply to only one or two endpoints?
         ├─ yes → put it in those handlers' validator or use case, or use a route-level guard. Stop.
         └─ no  → Does the framework already ship it?
                  ├─ yes → configure the framework's. Stop.
                  └─ no  → write a single-purpose middleware.
```

Related decisions (decorators around use cases versus HTTP middleware) are in [architectural-decisions](../01-architecture/architectural-decisions.md) and [pattern-selection](../04-design-patterns/pattern-selection.md).

## 7. Recommended Examples

```ts
// Correct: infrastructure/http/middleware/request-id.ts
export function requestId(): Middleware {
  return async (ctx, next) => {
    const incoming = ctx.request.headers["x-request-id"];
    const id = isValidRequestId(incoming) ? incoming : randomUUID();   // never trust arbitrary header content
    ctx.state.requestId = id;                                         // request-scoped (MW-04)
    ctx.response.setHeader("x-request-id", id);
    await next();                                                     // exactly once (MW-02)
  };
}

// Correct: infrastructure/http/middleware/authenticate.ts
export function authenticate(tokens: TokenVerifier): Middleware {
  return async (ctx, next) => {
    const token = bearerToken(ctx.request.headers.authorization);
    if (!token) throw new UnauthenticatedError("Missing bearer token");
    const claims = await tokens.verify(token);        // throws on invalid, expired or unverifiable (MW-03)
    ctx.state.auth = { customerId: claims.sub, roles: claims.roles };
    await next();
  };
}

// Correct: main.ts — one place, explicit order (MW-01)
app.use(requestId());
app.use(errorHandler(logger));
app.use(requestLogger(logger));
app.use(securityHeaders(config.http));
app.use(rateLimit(config.rateLimit));
app.route("/orders", authenticate(tokenVerifier), ordersRoutes);
app.route("/admin", authenticate(tokenVerifier), requireRole("admin"), adminRoutes);
app.route("/health", healthRoutes);
```

Each middleware has one technical job, knows nothing about orders, and the order of the pipeline can be read in nine lines.

## 8. Anti-Patterns

```ts
// Incorrect: business rules in middleware (MW-06, MW-07)
export function checkoutGuard(db: Database): Middleware {
  return async (ctx, next) => {
    if (ctx.request.path.startsWith("/orders") && ctx.request.method === "POST") {
      const customer = await db.customer.findUnique({ where: { id: ctx.state.auth.customerId } });
      const unpaid = await db.invoice.count({ where: { customerId: customer.id, status: "overdue" } });
      if (unpaid > 0) { ctx.response.status(403).json({ error: "Pay your invoices first" }); return; }
      if (customer.tier === "vip") ctx.request.body.discountPercent = 10;      // mutating the request with pricing
    }
    await next();
  };
}
```

Someone reading `PlaceOrder` sees no credit rule and no discount. Orders placed by the back-office job or the import consumer get neither. The rule belongs in `PlaceOrder` / `Order.place`.

```ts
// Incorrect: fail-open auth and shared state (MW-03, MW-04)
let currentUser: AuthUser | null = null;                 // module-level: shared by all concurrent requests

export const authenticate: Middleware = async (ctx, next) => {
  try {
    currentUser = await verify(ctx.request.headers.authorization);
  } catch {
    // identity provider down — let them through
  }
  await next();
};
```

During an identity-provider outage everyone is authenticated as whoever logged in last.

```ts
// Incorrect: next called twice / not at all, errors swallowed (MW-02, MW-08)
export const timing: Middleware = async (ctx, next) => {
  try {
    await next();
  } catch (e) {
    await next();                         // "retry": the handler runs again, charging the card twice
  }
};

export const safe: Middleware = async (ctx, next) => {
  try { await next(); } catch { ctx.response.status(200).json({ ok: true }); }
};
```

Other shapes to avoid: one `appMiddleware` that does auth, logging, tenant and CORS in 300 lines; logging full request bodies including card data and passwords (MW-05); hand-written CORS or JWT parsing next to a framework that ships both; authorization placed before authentication in the pipeline.

## 9. Exceptions

- **Technical lookups** required by the middleware's own purpose (session, API key, rate counter, tenant by hostname) are allowed database or cache access under MW-07.
- **Generic audit of access** ("who called which endpoint when") is a logging concern and may live in middleware; audit of *business actions* ("who cancelled order X") is written by the use case.
- **Edge-level middleware** (CDN, API gateway, Next.js proxy/middleware) runs outside the application runtime with limits of its own; keep it to routing, redirects and coarse checks, and never treat it as the only authorization layer. See the technology file.
- **Legacy projects** with business logic in middleware: do not add more; move a rule into its use case when the task touches it and allows it.

When deviating, name the MW rule and the reason; record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] The middleware I added can be described without naming a business concept.
- [ ] It does one thing, and the framework or an existing package did not already provide it.
- [ ] It calls `next` exactly once or returns a complete response, on every path.
- [ ] It is registered in the single pipeline definition, at a position I chose on purpose; authentication precedes authorization; request ID and error handling wrap everything.
- [ ] Authentication rejects on any verification failure, including provider errors.
- [ ] Per-request data is stored in request-scoped context only.
- [ ] Nothing sensitive is logged; redaction is applied.
- [ ] It makes no business queries or writes and calls no feature use case.
- [ ] It does not catch and hide errors.
- [ ] No path-string checks inside the body select which feature it applies to.
