# Express Conventions

> Scope: how to structure and write an HTTP API with Express: the router / controller / service split, async handlers, the error middleware, request validation and security middleware; runtime rules are in general.md, typing rules in typescript.md.
> Rule ID prefix: `EXPR`
> Related: [general](./general.md), [typescript](./typescript.md), [nestjs](./nestjs.md), [controllers](../../../03-components-and-responsibilities/controllers.md), [middleware](../../../03-components-and-responsibilities/middleware.md), [error-handling](../../../07-quality-and-maintainability/error-handling.md), [layered-architecture](../../../01-architecture/layered-architecture.md)

## At a glance

- **EXPR-01, EXPR-02, EXPR-03** Register one four-argument error middleware `(err, req, res, next)` last. If `res.headersSent`, only call `next(err)`. Map known errors to statuses; others get a generic 500 with no stack, SQL or paths, logged once.
- **EXPR-04, EXPR-05** On Express 5, async handlers are `async` or return their promise. On Express 4, every async handler forwards errors via one shared `asyncHandler` or `try/catch` with `next(err)`.
- **EXPR-06** Validate `req.body`, `req.query` and `req.params` with a schema before controller logic, and use only the parsed result.
- **EXPR-07** Give body parsers an explicit size limit (`express.json({ limit: '100kb' })`); larger payloads opt in per route.
- **EXPR-08, EXPR-14** Internet-facing APIs set `helmet()`, an explicit CORS origin list for cross-origin browsers, disable `x-powered-by`, and rate-limit abuse-prone routes. Never reflect any origin with `credentials: true`.
- **EXPR-09, EXPR-10** Behind a proxy, set `trust proxy` to the hop count or addresses, never `true`. Create the app in a module without `listen` (`createApp()` in `app.ts`).
- **EXPR-11, EXPR-12** Handlers parse input, call one service and shape the response: no business rules, multi-step writes, transactions or external calls (a plain read or single-record write is allowed). Services never receive `req`, `res` or `next`.
- **EXPR-13, EXPR-15** A handler sends exactly one response and never calls `next()` after it. No feature-specific business logic in middleware.

## 1. Purpose

Express gives you a router and a middleware chain and nothing else. Structure, validation, error handling and security headers are yours to add, and projects go wrong by adding them inconsistently or not at all. This file fixes one way to do each so that every route in a project looks the same.

Version baseline, checked December 2026: **Express 5** is the current major and requires Node.js 18 or later ([migration guide](https://expressjs.com/en/guide/migrating-5.html)). Check `package.json` first. Several rules below behave differently on Express 4, and each says so. Do not upgrade the major inside a feature change.

## 2. Core Principles

- **Express is the HTTP adapter, not the application.** `req` and `res` stop at the controller. Services take plain values and return plain values, so they can be called from a job, a CLI or a test without an HTTP request.
- **Order is behaviour.** Middleware runs in the order it is registered. Security and parsing come first, routes next, the 404 handler after the routes, the error handler last.
- **One place turns errors into responses.** Handlers throw; a single error middleware decides status codes and bodies. A handler that formats its own error responses will format them differently from the next one.
- **Nothing reaches a handler unvalidated.** Body, query and params are parsed by a schema before the controller runs.
- **Keep it flat until it hurts.** A router file with inline handlers that call a service is a complete design for a small API. Controllers as separate files, repositories and a module system are added when size demands them, not on day one.

## 3. Mandatory Rules

Words carry their RFC 2119 meaning. Every MUST and MUST NOT has an ID and a reason.

**MUST**

- **EXPR-01** The application MUST register exactly one error-handling middleware, with the four-argument signature `(err, req, res, next)`, after all routes and other middleware, because Express identifies an error handler by its four parameters and only runs handlers registered after the point of failure. Without it the default handler answers, with a stack trace whenever `NODE_ENV` is not `production`. Applies universal `ERR-02`.
- **EXPR-02** The error middleware MUST call `next(err)` and do nothing else when `res.headersSent` is true, because the status line has already gone out and writing a second response throws; delegating lets Express close the connection.
- **EXPR-03** The error middleware MUST map known application errors to their status codes and MUST answer every other error with a generic 500 body that contains no stack trace, SQL, file path or internal message, while logging the full error once, because error details are an information leak and the client cannot act on them. The mapping rules are in [error-handling](../../../07-quality-and-maintainability/error-handling.md). Applies universal `ERR-04`, `ERR-10`, `LOG-04`.
- **EXPR-04** On Express 5, an asynchronous handler or middleware MUST be an `async` function or return its promise, because Express 5 forwards a rejected promise to the error middleware only when the handler returns it. A promise started and not returned is invisible to Express and its rejection crashes the process.
- **EXPR-05** On Express 4, every asynchronous handler MUST forward its errors itself, through one shared wrapper (`asyncHandler`) or `try { … } catch (err) { next(err) }`, because Express 4 does not observe the returned promise and a rejection leaves the request hanging until the client times out.
- **EXPR-06** Every route that reads `req.body`, `req.query` or `req.params` MUST validate them with a schema before the controller logic runs, and the controller MUST use the parsed result rather than the raw `req` properties, because they are untrusted input and on Express 5 `req.body` is `undefined` when no parser matched. See [typescript](./typescript.md) NODETS-02 and [input-validation](../../../08-security/input-validation.md). Applies universal `CTRL-01`, `VALID-01`.
- **EXPR-07** Body parsers MUST be given an explicit size limit (`express.json({ limit: '100kb' })`), and routes that accept larger payloads MUST opt in individually, because an unlimited or generous global limit lets one request exhaust memory.
- **EXPR-08** An API reachable from the internet MUST set security headers (`helmet()`), MUST configure CORS with an explicit origin list when browsers call it from another origin, MUST disable the `x-powered-by` header, and MUST rate-limit authentication and other abuse-prone endpoints, because Express sets none of these by default. The policies themselves are in [secure-communication](../../../08-security/secure-communication.md) and [security-principles](../../../08-security/security-principles.md).
- **EXPR-09** When the service runs behind a proxy or load balancer, `trust proxy` MUST be set to the specific number of hops or the proxy addresses, because without it `req.ip` is the proxy's address (so rate limiting treats all clients as one) and with `true` any client can spoof `X-Forwarded-For`.
- **EXPR-10** The Express app MUST be created in a module that does not call `listen` (`createApp()` in `app.ts`), with `listen` in the entry point, because tests need the app without a port and the shutdown code needs the server handle ([general](./general.md) NODE-07).

**MUST NOT**

- **EXPR-11** Route handlers and controllers MUST NOT contain business rules, multi-step data changes, transactions or calls to external APIs, because logic tied to `req`/`res` cannot be reused or unit-tested and drifts between routes. They parse input, call one service function, and shape the response. This is [controllers](../../../03-components-and-responsibilities/controllers.md) CTRL-04, CTRL-05 and CTRL-06 applied to Express, including the relaxation CTRL-06 and `LAYER-04` allow: a handler MAY use the ORM directly for a plain read or a single-record write when there is no business rule, no second write, no transaction, no external call and no second entry point, and the module is not a Clean Architecture module. Move the body to a service the first time one of those appears.
- **EXPR-12** Services and anything below them MUST NOT receive or import `req`, `res` or `next`, because that couples business code to HTTP and to Express (CTRL-07 and SVC-05 in the universal rules). Pass the values the service needs.
- **EXPR-13** A handler MUST NOT send more than one response or call `next()` after responding, because the second attempt throws `ERR_HTTP_HEADERS_SENT`. Every branch ends in exactly one `return res…` or one `throw`.
- **EXPR-14** `cors()` MUST NOT be configured to reflect any origin together with `credentials: true`, because that lets any website make authenticated requests with the user's cookies.
- **EXPR-15** Middleware MUST NOT carry feature-specific business logic (checking stock, applying a discount), because middleware runs for many routes and the rule becomes invisible to whoever reads the feature. Middleware is for cross-cutting request concerns; see [middleware](../../../03-components-and-responsibilities/middleware.md).

**SHOULD**

- Routes SHOULD be grouped with `express.Router()`, one router per resource, mounted under a versioned prefix in `app.ts` (`app.use('/api/v1/orders', ordersRouter)`).
- Authentication SHOULD be a middleware that verifies the credential and attaches a typed principal to the request; authorisation decisions that depend on the resource (does this customer own this order?) SHOULD be made in the service, per [authorization](../../../08-security/authorization.md).
- The validated input SHOULD be handed to the handler in a typed way: a `validate(schema)` middleware that stores the result on `res.locals`, or a small helper called at the top of the handler. Pick one per project.
- A JSON API SHOULD register a final non-error middleware that answers unmatched routes with a JSON 404, so clients never receive Express's HTML page.
- Responses SHOULD be shaped by an explicit mapper or a response schema, not by returning the ORM object, per [dto-and-data-transfer](../../../03-components-and-responsibilities/dto-and-data-transfer.md).

**SHOULD NOT**

- A project SHOULD NOT add `express-async-errors` or an `asyncHandler` wrapper on Express 5; the framework already forwards rejections. Remove the wrapper when a project is upgraded.
- A project SHOULD NOT add `body-parser` as a dependency; `express.json()` and `express.urlencoded()` are built in.
- Handlers SHOULD NOT write to `req.query` or rely on `req.body` defaulting to `{}`; in Express 5 `req.query` is a read-only getter and `req.body` is `undefined` until parsed.
- A small API SHOULD NOT split each route into router, controller class, service class, repository class and interface for each. Start with router plus service functions.

**MAY**

- A small API MAY keep handlers inline in the router file. Extract a `*.controller.ts` when a router file passes roughly 200 lines or handlers need to be reused.
- A project MAY choose Fastify or NestJS instead when it needs schema-first validation and serialisation or a module system out of the box. That is an architectural decision, recorded per [architectural-decisions](../../../01-architecture/architectural-decisions.md), not something to do mid-feature.

## 4. Responsibilities

| Piece | Owns | Must not own |
| --- | --- | --- |
| `app.ts` | Building the app: middleware order, mounting routers, 404 and error handlers | Business logic, `listen` |
| Router (`orders.routes.ts`) | Path and verb, the per-route middleware chain (auth, validate), which handler runs | Request parsing logic, database access |
| Controller / handler | Reading validated input and the principal, calling one service function, choosing the success status, mapping to the response shape | Rules, multi-step queries and transactions (a plain read or single-record write is allowed, EXPR-11), `try/catch` that formats errors |
| Service (`order.service.ts`) | The use case: rules, orchestration, transactions, throwing application errors | `req`, `res`, status codes |
| Data access (ORM calls or repository) | Queries | HTTP anything; see [data-access](../../../05-data-and-persistence/data-access.md) for when a repository is worth having |
| Error middleware | Error to status and body, logging once | Recovering business operations |

## 5. Implementation Guidelines

### Middleware order in `app.ts`

1. `app.disable('x-powered-by')`, `app.set('trust proxy', …)`
2. Request ID and request logging (`pino-http`), so every later log line has the ID. See [logging](../../../07-quality-and-maintainability/logging.md).
3. `helmet()`, then `cors(…)` when needed
4. Rate limiting (global loose limit; strict limits on the auth router)
5. Body parsers with limits
6. Health endpoints (`/healthz`), before authentication
7. Authentication middleware, then routers
8. 404 handler
9. Error handler

Official references: [routing](https://expressjs.com/en/guide/routing.html), [using middleware](https://expressjs.com/en/guide/using-middleware.html), [error handling](https://expressjs.com/en/guide/error-handling.html), [production security best practices](https://expressjs.com/en/advanced/best-practice-security.html), [behind proxies](https://expressjs.com/en/guide/behind-proxies.html).

### Folder structure

Small API:

```text
src/
├─ server.ts               # listen + signals (general.md)
├─ app.ts                  # createApp(deps): middleware order, routers, error handler
├─ config.ts
├─ db.ts
├─ middleware/
│  ├─ authenticate.ts
│  ├─ validate.ts
│  └─ error-handler.ts
├─ routes/
│  ├─ orders.routes.ts     # router + inline handlers
│  └─ products.routes.ts
├─ services/
│  ├─ order.service.ts
│  └─ payment.service.ts
├─ schemas/                # request schemas, one file per resource
└─ errors.ts
```

Medium or large API, by feature:

```text
src/
├─ server.ts
├─ app.ts
├─ platform/               # db, logger, http client, shared middleware
└─ modules/
   ├─ orders/
   │  ├─ index.ts              # exports ordersRouter and the functions other modules may call
   │  ├─ orders.routes.ts
   │  ├─ orders.controller.ts
   │  ├─ orders.schemas.ts
   │  ├─ place-order.ts        # use case
   │  ├─ order.repository.ts   # only where it earns its place
   │  └─ orders.routes.test.ts
   ├─ payments/
   └─ customers/
```

### Express 5 details that change code

Apply these only when the installed major is 5; they come from the [migration guide](https://expressjs.com/en/guide/migrating-5.html).

- Wildcards must be named: `/*splat`, or `/{*splat}` to include the root path. Optional segments use braces: `/:file{.:ext}`. Regular-expression characters in path strings are not supported.
- Removed: `app.del()`, `req.param(name)`, `res.send(status)`, `res.json(obj, status)`, `res.redirect('back')`. Use `app.delete()`, `req.params`/`req.query`/`req.body`, `res.sendStatus()`, `res.status(n).json(obj)`.
- `express.urlencoded()` defaults to `extended: false`.
- `res.status()` throws for anything that is not an integer from 100 to 999.
- `express.static` ignores dotfiles by default.

### Typing the request

Augment `Express.Request` once for what your auth middleware adds, rather than casting in every handler:

```ts
// src/types/express.d.ts
import type { AuthenticatedCustomer } from '../middleware/authenticate.js';

declare global {
  namespace Express {
    interface Request {
      customer?: AuthenticatedCustomer;
    }
  }
}
```

This type-only `namespace` is erasable and is the one accepted use of declaration merging ([typescript](./typescript.md)).

### Testing

Use supertest against `createApp()` with real services and a test database for route tests; they cover routing, validation, auth, the service and the error mapping in one pass. Unit-test services directly where the rules are dense. Assert the error middleware's behaviour once (unknown error gives a generic 500, validation error gives 400 with field details) instead of in every route test. Tooling is in [general](./general.md); strategy in [integration-testing](../../../09-testing/integration-testing.md).

## 6. Decision Criteria

```text
Where does this code go?
├─ Reads headers / cookies / IP, applies to many routes?        → middleware
├─ Decides path, verb, which middleware applies?                → router
├─ Turns validated input into a service call and a status?      → handler / controller
├─ A business rule, a calculation, a multi-step workflow?       → service
└─ A query?  → service calling the ORM; a repository when data-access.md says it earns its place

Inline handler or controller file?
├─ Router file under ~200 lines, handlers are 5–15 lines → inline.
└─ otherwise → orders.controller.ts exporting plain functions (a class only if the project already uses them).

Does a handler need try/catch?
├─ To translate a specific, expected error into a different outcome (e.g. fall back to a default)? → yes, narrow catch.
└─ To send a 500 or log? → no. Throw; the error middleware does it (EXPR-01, EXPR-03).
```

## 7. Recommended Examples

App assembly (Express 5):

```ts
// Correct: src/app.ts
import express, { type Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { rateLimit } from 'express-rate-limit';
import { pinoHttp } from 'pino-http';
import { config } from './config.js';
import { authenticate } from './middleware/authenticate.js';
import { errorHandler } from './middleware/error-handler.js';
import { createOrdersRouter } from './routes/orders.routes.js';
import type { OrderService } from './services/order.service.js';
import type { Logger } from 'pino';

export function createApp(deps: { orderService: OrderService; logger: Logger }): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustedProxyHops);

  app.use(pinoHttp({ logger: deps.logger }));
  app.use(helmet());
  app.use(cors({ origin: config.allowedOrigins, credentials: true }));
  app.use(rateLimit({ windowMs: 60_000, limit: 300 }));
  app.use(express.json({ limit: '100kb' }));

  app.get('/healthz', (_req, res) => res.json({ status: 'ok' }));

  app.use('/api/v1/orders', authenticate, createOrdersRouter(deps.orderService));

  app.use((_req, res) => res.status(404).json({ error: { code: 'not_found', message: 'Route not found' } }));
  app.use(errorHandler(deps.logger));
  return app;
}
```

Validation middleware, router and handler:

```ts
// Correct: src/middleware/validate.ts
import type { RequestHandler } from 'express';
import type { z } from 'zod';

export function validate<S extends z.ZodType>(schema: S): RequestHandler {
  return (req, res, next) => {
    // Throws ZodError on bad input; Express 5 forwards the throw to the error middleware.
    res.locals.input = schema.parse({ body: req.body, query: req.query, params: req.params });
    next();
  };
}
```

```ts
// Correct: src/routes/orders.routes.ts
import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { placeOrderSchema } from '../schemas/orders.schemas.js';
import { toOrderResponse } from './orders.mappers.js';
import type { OrderService } from '../services/order.service.js';

const placeOrderRequest = z.object({ body: placeOrderSchema });
const getOrderRequest = z.object({ params: z.object({ orderId: z.uuid() }) });

export function createOrdersRouter(orderService: OrderService): Router {
  const router = Router();

  router.post('/', validate(placeOrderRequest), async (req, res) => {
    const { body } = res.locals.input as z.infer<typeof placeOrderRequest>;
    const order = await orderService.placeOrder(req.customer!.id, body);
    res.status(201).location(`/api/v1/orders/${order.id}`).json(toOrderResponse(order));
  });

  router.get('/:orderId', validate(getOrderRequest), async (req, res) => {
    const { params } = res.locals.input as z.infer<typeof getOrderRequest>;
    const order = await orderService.getOrderForCustomer(params.orderId, req.customer!.id);
    res.json(toOrderResponse(order)); // the service throws OrderNotFoundError; no branch needed here
  });

  return router;
}
```

The two casts read back what `validate` has just parsed with the same schema, and `req.customer!` follows the `authenticate` middleware mounted on this router; both are the "a preceding check guarantees it" case of NODETS-08. A project that dislikes them can wrap the pattern in one typed `route(schema, handler)` helper.

Error middleware:

```ts
// Correct: src/middleware/error-handler.ts
import type { ErrorRequestHandler } from 'express';
import type { Logger } from 'pino';
import { ZodError } from 'zod';
import { AppError } from '../errors.js';

const STATUS_BY_CODE: Record<string, number> = {
  order_not_found: 404,
  product_out_of_stock: 409,
  payment_declined: 402,
  forbidden: 403,
};

export function errorHandler(logger: Logger): ErrorRequestHandler {
  // All four parameters are required, even though `next` is used only once.
  return (err, req, res, next) => {
    if (res.headersSent) return next(err);

    if (err instanceof ZodError) {
      return res.status(400).json({
        error: { code: 'validation_failed', message: 'Request is invalid', details: err.issues },
      });
    }
    if (err instanceof AppError) {
      // Expected failures carry a stable code; HTTP knowledge stays in this file.
      const status = STATUS_BY_CODE[err.code] ?? 422;
      return res.status(status).json({ error: { code: err.code, message: err.message } });
    }

    logger.error({ err, requestId: req.id }, 'unhandled error');
    res.status(500).json({ error: { code: 'internal_error', message: 'Something went wrong' } });
  };
}
```

The status mapping lives here and not on the error classes, so services throw errors that know nothing about HTTP ([services-and-use-cases](../../../03-components-and-responsibilities/services-and-use-cases.md) SVC-05). The error taxonomy is in [error-handling](../../../07-quality-and-maintainability/error-handling.md).

## 8. Anti-Patterns

```ts
// Incorrect: everything in the handler (EXPR-06, EXPR-11, EXPR-03)
router.post('/orders', async (req, res) => {
  try {
    const { customerId, lines } = req.body;                       // unvalidated; undefined body crashes
    let total = 0;
    for (const line of lines) {
      const product = await db.product.findUnique({ where: { id: line.productId } });
      if (product.stock < line.quantity) return res.status(400).send('Out of stock');
      total += product.price * line.quantity;                      // pricing rule lives in a route
    }
    const order = await db.order.create({ data: { customerId, total, lines: { create: lines } } });
    await stripe.paymentIntents.create({ amount: total, currency: 'eur' });
    res.json(order);                                               // ORM object as the contract
  } catch (e) {
    res.status(500).json({ error: e.message, stack: e.stack });   // leaks internals
  }
});
```

The customer ID is taken from the body instead of the authenticated principal, stock is checked and the order written without a transaction, the payment call has no idempotency key, and none of it can be tested without HTTP. Move the body of the `try` into `orderService.placeOrder` and let the error middleware answer failures.

```ts
// Incorrect on Express 5: the promise is not returned (EXPR-04)
router.post('/orders/:orderId/cancel', (req, res) => {
  orderService.cancel(req.params.orderId).then(() => res.sendStatus(204));
});
```

If `cancel` rejects, nothing catches it. Make the handler `async` and `await`, or `return` the chain.

```ts
// Incorrect: error handler with three parameters, registered before the routes (EXPR-01)
app.use((err, req, res) => res.status(500).json({ error: 'oops' }));
app.use('/api/v1/orders', ordersRouter);
```

Express treats a three-parameter function as ordinary middleware; this one runs on every request with `err` bound to the request object.

```ts
// Incorrect: two responses (EXPR-13)
if (!order) res.status(404).json({ error: 'not found' });
res.json(order);                                                   // runs as well; throws ERR_HTTP_HEADERS_SENT
```

Also refuse: `app.use(cors())` with defaults on an API that uses cookies; `express.json()` with no limit; `app.set('trust proxy', true)`; services that accept `req`; a `utils/response.js` helper that wraps every response in `{ success: true, data }` while errors are formatted elsewhere in a different shape.

## 9. Exceptions

- **Streaming and file downloads** write to `res` over time; the "one response" rule becomes "one stream", and errors after headers are sent are handled by destroying the stream (EXPR-02 path).
- **Webhook endpoints that verify a signature** need the raw body. Mount `express.raw({ type: 'application/json', limit: '1mb' })` on that route before any JSON parser and validate after verifying. See [webhooks](../../../06-api-and-integration/webhooks.md).
- **Internal services not reachable from browsers** may omit CORS and relax EXPR-08's header requirement; keep the size limit and the error handler.
- **Legacy Express 4 code** keeps its `asyncHandler` wrapper (EXPR-05) until the upgrade.

Record lasting deviations with the rule ID in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] `package.json` confirms the Express major; path patterns and removed methods match it.
- [ ] `app.ts` exports the app without calling `listen`; middleware order matches section 5.
- [ ] One error middleware exists, has four parameters, is registered last, checks `res.headersSent`, and returns no stack or internal message for unknown errors.
- [ ] Every new route has a schema for the body, query and params it reads, and the handler uses the parsed values.
- [ ] No handler contains an external API call, a business rule, a transaction or more than a plain read or single-record write (EXPR-11); no service imports from `express`.
- [ ] Every async handler is `async` or returns its promise (Express 5), or uses the project's wrapper (Express 4).
- [ ] `express.json` has a limit; `helmet` is on; CORS has an explicit origin list; `trust proxy` is a number or address list.
- [ ] A supertest test covers the new route's success case, a validation failure and an authorisation failure.
