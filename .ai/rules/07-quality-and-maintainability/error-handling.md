# Error Handling

> Scope: how errors are classified, raised, propagated, handled centrally and translated to HTTP; where and how they are logged belongs to logging.md, and retries belong to resilience-and-retries.md.
> Rule ID prefix: `ERR`
> Related: [logging](./logging.md), [validation](./validation.md), [request-response-contracts](../06-api-and-integration/request-response-contracts.md), [rest-conventions](../06-api-and-integration/rest-conventions.md), [resilience-and-retries](../10-performance-and-reliability/resilience-and-retries.md), [controllers](../03-components-and-responsibilities/controllers.md), [middleware](../03-components-and-responsibilities/middleware.md)

## At a glance

- **ERR-01, ERR-12** Every deliberate error is a domain, application or infrastructure error with a stable `code`. Domain code never mentions HTTP.
- **ERR-02, ERR-03** One central error handler per entry point type. All HTTP errors of an API use one body shape, RFC 9457 Problem Details by default.
- **ERR-04, ERR-10** An unrecognised error gets a generic 500 and is logged in full with the correlation ID. No stack traces, SQL, paths or provider text in production responses.
- **ERR-05, ERR-13** Adapters rethrow driver and provider errors as project infrastructure errors, keeping the original as the cause.
- **ERR-06, ERR-09, ERR-15** Never swallow an error. A catch recovers, translates, adds context or cleans up, and rethrows otherwise. No broad catch mid-chain unless it rethrows.
- **ERR-07** Release transactions, locks, handles and connections on the error path too (`finally`, `using`, `defer`).
- **ERR-08** Reject invalid outside input with a client error that lists the failing fields. Never coerce it to a default.
- **ERR-11** Distinguish failures: not everything is 500, 400 or `200 { success: false }`.
- **ERR-14** Do not use exceptions for ordinary control flow. Ask directly (`findById` returning `null`, `exists`).

## 1. Purpose

This file defines one way to deal with failure, so that every failure reaches the caller as an accurate, safe answer and reaches the team as one useful log entry. It prevents the common failures of error handling: errors that vanish, every problem reported as "something went wrong", stack traces shown to users, and `try/catch` blocks scattered through business code. It applies to every project; the amount of machinery scales with the project size (see section 6).

## 2. Core Principles

- **Raise where the problem is detected, handle where something can be done about it.** Most code can do nothing useful with an error, so it lets the error pass. This keeps business code free of `try/catch` noise.
- **Translate at boundaries, and only there.** An adapter translates a driver or provider error into a project error. The entry point (HTTP, message consumer, job runner, CLI) translates a project error into the transport's answer. Nothing in between translates.
- **An error belongs to a category, and the category decides the response.** The caller needs to know whether to fix the request, try again later, or give up. A category plus a stable code tells them.
- **Expected failures are part of the contract; unexpected failures are bugs or outages.** "Order already shipped" is an expected outcome and deserves a precise answer. A null reference is a bug: stop, report a generic 500, and log everything.
- **Fail fast.** A wrong state detected early, with a clear error, is cheaper than corrupted data found later.

## 3. Mandatory Rules

**MUST**

- **ERR-01** Every error raised deliberately by project code MUST belong to one of the categories in section 4 (domain, application, infrastructure) and carry a stable machine-readable `code` (for example `order.already_shipped`), because the central handler and API clients decide what to do from the category and code, not from message text.
- **ERR-02** Each entry point type (HTTP, message consumer, background job runner, CLI) MUST have exactly one central error handler that turns errors into that transport's answer, because per-endpoint translation drifts apart and some path always forgets a case.
- **ERR-03** All HTTP error responses of one API MUST use one body shape. Use RFC 9457 Problem Details (`application/problem+json`) unless the project already has a documented shape, because clients write one error parser, not one per endpoint.
- **ERR-04** An error the handler does not recognise MUST be answered with a generic 500 that contains no internal detail, and MUST be logged in full with the correlation ID (see [logging](./logging.md), LOG-04), because unknown errors are bugs or outages: the user cannot act on the detail and an attacker can.
- **ERR-05** An adapter (repository, API client, queue client, file store) MUST catch the driver's or provider's own errors and rethrow them as project infrastructure errors with the original error attached as the cause, because callers must not depend on a vendor's error classes and the team still needs the original stack to diagnose.
- **ERR-06** Every `catch` block MUST do at least one of: recover with a defined fallback, translate to another error keeping the cause, add context and rethrow, or release resources and rethrow. A catch that does none of these hides the failure.
- **ERR-07** Resources acquired before a failure (transactions, locks, file handles, connections) MUST be released on the error path too, using the language's `finally`/`using`/`defer` construct, because a leaked lock or connection turns one error into an outage.
- **ERR-08** Input from outside that fails validation MUST be rejected with a client error that lists the failing fields, never coerced silently into a default, because the caller then believes a request succeeded that was not carried out as sent. Layers of validation are in [validation](./validation.md).

**MUST NOT**

- **ERR-09** Code MUST NOT swallow an error: no empty `catch`, no `catch` that only returns `null`, `false`, `[]` or a default. The failure then surfaces later, somewhere unrelated, with no trace of its cause.
- **ERR-10** A production response MUST NOT contain stack traces, SQL, file paths, class names, library error text or provider payloads, because they disclose the system's internals to attackers and are useless to users.
- **ERR-11** An API MUST NOT return the same generic error for every failure (always 500, always 400, or 200 with `{ "success": false }`), because clients cannot tell a mistake they can fix from an outage they should wait out, and monitoring cannot tell either.
- **ERR-12** Domain entities and value objects MUST NOT throw transport errors or mention HTTP status codes, because the same rule is used by HTTP, jobs and message consumers, and each needs a different answer.
- **ERR-13** A wrapping error MUST NOT drop the original error. Pass it as the cause, because without the cause chain the log shows where the error was rewrapped, not where it happened.
- **ERR-14** Exceptions MUST NOT be used for ordinary control flow such as "check whether a product exists by catching not-found" inside a loop, because it hides the normal path and is slow in most runtimes. Ask the question directly (`findById` returning `null`, `exists`).
- **ERR-15** Code MUST NOT catch a broad base error type in the middle of the call chain unless it rethrows, because that also catches bugs (null access, type errors) and treats them as business outcomes.

**SHOULD**

- Application services SHOULD raise project errors, not the web framework's HTTP exceptions. In a small project that has only an HTTP entry point and uses the framework's built-in HTTP exceptions consistently, keeping them is acceptable; record it in `.ai/project/profile.md`.
- Error messages SHOULD say what happened and what identifies the object: `Order 8f2c cannot be cancelled: it was shipped on 2026-03-02`, not `Invalid state`.
- Errors SHOULD be raised as early as the fact is known (guard clauses at the top of the function).
- A caught error that is rethrown as another type SHOULD add information the original lacks (which order, which provider, which operation).

**SHOULD NOT**

- A project SHOULD NOT create one error class per message. Create a class when a caller or the handler treats it differently; otherwise use a category class with a different `code`.
- Code SHOULD NOT return error codes or `null` to signal failure where the language's exceptions or a result type would carry the reason.

**MAY**

- A use case MAY return a result type instead of throwing for expected business outcomes, under the conditions in section 6.
- Development and test environments MAY include the stack trace in the error body, behind an explicit configuration switch that defaults to off.

## 4. Responsibilities

### Error taxonomy

| Category | Meaning | Raised by | Examples | Caller can fix it? |
| --- | --- | --- | --- | --- |
| **Domain error** | A business rule or invariant refused the operation | Entities, value objects, domain services | `OrderAlreadyShipped`, `InsufficientStock`, `InvalidMoneyAmount` | Yes, by changing what they ask for |
| **Application error** | The use case cannot run for this caller or this state | Use cases / services, auth | `NotFound`, `Forbidden`, `Unauthenticated`, `Conflict`, `ValidationFailed` | Usually |
| **Infrastructure error** | A technical dependency failed | Adapters only | `DatabaseUnavailable`, `PaymentGatewayTimeout`, `PaymentGatewayRejected`, `StorageError` | No; retry later or operator action |
| **Unexpected error (bug)** | Anything not raised deliberately | Runtime | null access, type error, assertion failure | No |

### Who does what

| Place | Responsibility | Not its job |
| --- | --- | --- |
| Entity / value object | Throw a domain error when an invariant would break | Knowing about HTTP, logging |
| Use case / service | Throw application errors; let domain and infrastructure errors pass; compensate when a multi-step operation half-fails | Catching errors to log them; building HTTP responses |
| Adapter | Translate vendor errors to infrastructure errors with cause (ERR-05); mark whether the failure is retryable | Deciding the HTTP status |
| Controller / handler | Nothing. It lets errors pass to the central handler | `try/catch` around every action |
| Central error handler | Map category to status and body, log once, hide internals | Business decisions, retries |

### Mapping errors to HTTP

The central HTTP handler holds this table and nothing else does.

| Error | Status | When |
| --- | --- | --- |
| Malformed request, input validation failed | 400 | Body cannot be parsed, or a field fails a shape rule. A project MAY use 422 here instead, if it does so everywhere |
| `Unauthenticated` | 401 | No or invalid credentials |
| `Forbidden` | 403 | Authenticated but not allowed |
| `NotFound` | 404 | The resource does not exist, or the caller must not learn that it does |
| `Conflict` | 409 | Duplicate, optimistic-lock failure, a request with the same idempotency key still in progress (see [idempotency](../06-api-and-integration/idempotency.md)) |
| Precondition failed | 412 | `If-Match` did not match |
| Domain error (business rule refused) | 422 | The request is well formed but the rule says no: `order.already_shipped` |
| Rate limited | 429 | With `Retry-After` |
| Unexpected error | 500 | Bugs. Generic body |
| Infrastructure: upstream returned an invalid answer | 502 | Provider error that is not the caller's fault |
| Infrastructure: dependency unavailable, circuit open | 503 | With `Retry-After` when known |
| Infrastructure: upstream timeout | 504 | |

A provider rejecting the customer's card is not an infrastructure failure. The adapter reports it as an outcome (`PaymentDeclined`), and the use case turns it into a domain or application error (422).

## 5. Implementation Guidelines

**Base classes.** Define one small base type per category. Each carries `code`, a human message, optional `details`, and the cause. Keep them in the shared kernel or the `errors` file of the layer that raises them.

**Problem Details body.** RFC 9457 fields: `type` (a URI identifying the error kind), `title` (short, constant per type), `status`, `detail` (this occurrence), `instance` (optional). Add extension members: `code` (the stable code), `errors` (field list for validation), `traceId` or `correlationId` (so a user can quote it to support).

```json
{
  "type": "https://api.shop.example/problems/order-already-shipped",
  "title": "Order already shipped",
  "status": 422,
  "code": "order.already_shipped",
  "detail": "Order 8f2c1a cannot be cancelled because it was shipped on 2026-03-02.",
  "correlationId": "0af7651916cd43dd8448eb211c80319c"
}
```

**Propagation.** The default for any function is to not catch. Add a `catch` only when one of the four reasons in ERR-06 applies. Asynchronous code needs the same care: every promise/task is awaited or has its rejection handled, otherwise the error is lost outside the handler (ERR-09).

**Other entry points.** A message consumer's handler decides: retryable infrastructure error → negative-acknowledge so the broker redelivers; domain or validation error → do not retry, send to the dead-letter queue (see [messaging-and-events](../06-api-and-integration/messaging-and-events.md)). A job runner does the same with its retry policy (see [background-processing](../10-performance-and-reliability/background-processing.md)).

**Logging.** The central handler logs. Where, at what level, and with which fields is defined in [logging](./logging.md) (LOG-04, LOG-05). Do not add logging to `catch` blocks that rethrow.

**Partial failure.** When a use case has done step one (payment captured) and step two fails (order save), the use case owns the compensation (refund, or mark for reconciliation). Do not leave it to the error handler.

## 6. Decision Criteria

### How much error machinery?

```text
Small project, HTTP only, framework has a built-in exception-to-response mechanism?
├─ yes → use it. Add: one consistent error body, a NotFound/Conflict/Validation/Domain error,
│        and the generic 500 fallback. Stop there.
└─ no / medium and up → the three base categories, a code per error, one central handler
         per entry point. Add a new class only when something handles it differently.
```

### Exception or result type?

| Use | When |
| --- | --- |
| **Exception** | The default. Failures that most callers cannot handle; invariant violations; infrastructure failures; anything where unwinding to the boundary is the right answer |
| **Result type** (`Result<T, E>`, discriminated union) | The failure is an expected business outcome that the direct caller must branch on (payment declined, coupon not applicable, stock partly available), and the language can force the caller to check it |
| **`null` / optional** | Only for "there is none" on a lookup (`findById`), never for "something went wrong" |

Follow the codebase: if it throws everywhere, do not introduce result types for one feature, and the reverse. Mixing both styles in one module makes every call site a guess. A result type that the caller immediately unwraps and throws adds nothing; throw in the first place.

## 7. Recommended Examples

```ts
// Correct: small taxonomy, stable codes, cause preserved.
export abstract class AppError extends Error {
  abstract readonly category: 'domain' | 'application' | 'infrastructure';
  constructor(
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = new.target.name;
  }
}

export class DomainError extends AppError { readonly category = 'domain'; }
export class NotFoundError extends AppError { readonly category = 'application'; }
export class ConflictError extends AppError { readonly category = 'application'; }
export class InfrastructureError extends AppError {
  readonly category = 'infrastructure';
  retryable = false;
}

// Domain: the entity refuses, and knows nothing about HTTP.
class Order {
  cancel(now: Date): void {
    if (this.status === 'shipped') {
      throw new DomainError('order.already_shipped',
        `Order ${this.id} cannot be cancelled because it was shipped.`, { orderId: this.id });
    }
    this.status = 'cancelled';
    this.cancelledAt = now;
  }
}

// Application: no try/catch. Errors pass through.
class CancelOrder {
  constructor(private readonly orders: OrderRepository, private readonly clock: Clock) {}

  async execute(orderId: string): Promise<void> {
    const order = await this.orders.findById(orderId);
    if (!order) throw new NotFoundError('order.not_found', `Order ${orderId} does not exist.`);
    order.cancel(this.clock.now());
    await this.orders.save(order);
  }
}
```

```ts
// Correct: the adapter translates vendor errors and keeps the cause (ERR-05, ERR-13).
class HttpPaymentGateway implements PaymentGateway {
  async capture(paymentId: string, amount: Money): Promise<CaptureResult> {
    try {
      const response = await this.http.post(`/payments/${paymentId}/capture`, toProviderAmount(amount));
      return response.status === 'declined'
        ? { outcome: 'declined', reason: response.declineCode }
        : { outcome: 'captured', providerReference: response.id };
    } catch (error) {
      const failure = new InfrastructureError('payment_gateway.unavailable',
        'Payment provider did not answer the capture request.', { paymentId }, { cause: error });
      failure.retryable = isTimeoutOrServerError(error);
      throw failure;
    }
  }
}
```

A declined card comes back as a value, because the caller must branch on it. A timeout is thrown, because the caller cannot do anything with it.

```ts
// Correct: one central translation for HTTP (ERR-02, ERR-03, ERR-04, ERR-10).
const STATUS_BY_CODE_PREFIX: Array<[test: (e: AppError) => boolean, status: number]> = [
  [(e) => e instanceof NotFoundError, 404],
  [(e) => e instanceof ConflictError, 409],
  [(e) => e.category === 'domain', 422],
  [(e) => e.category === 'infrastructure', 503],
];

export function toProblem(error: unknown, correlationId: string): ProblemDetails {
  if (error instanceof ValidationFailedError) {
    return { type: problemUri('validation-failed'), title: 'Request validation failed', status: 400,
             code: error.code, errors: error.fieldErrors, correlationId };
  }
  if (error instanceof AppError) {
    const status = STATUS_BY_CODE_PREFIX.find(([matches]) => matches(error))?.[1] ?? 500;
    const expose = error.category !== 'infrastructure';
    return {
      type: problemUri(error.code), title: titleFor(error.code), status, code: error.code,
      detail: expose ? error.message : 'A dependency is temporarily unavailable. Try again later.',
      correlationId,
    };
  }
  return { type: problemUri('internal-error'), title: 'Internal error', status: 500,
           code: 'internal_error', correlationId };
}
```

The handler that calls `toProblem` also writes the single log entry. Infrastructure messages are not exposed because they often name hosts and providers.

## 8. Anti-Patterns

```ts
// Incorrect: swallowed error (ERR-09). The caller sees "no orders" when the database is down.
async function findOrdersForCustomer(customerId: string): Promise<Order[]> {
  try {
    return await orderRepository.findByCustomer(customerId);
  } catch {
    return [];
  }
}
```

Let the error pass. An empty list must mean "this customer has no orders".

```ts
// Incorrect: per-endpoint translation, generic error, leaked internals (ERR-02, ERR-10, ERR-11).
async function cancelOrderHandler(req: Request, res: Response) {
  try {
    await cancelOrder.execute(req.params.id);
    res.status(200).json({ success: true });
  } catch (e: any) {
    res.status(500).json({ success: false, error: e.message, stack: e.stack });
  }
}
```

A missing order, a shipped order and a dead database all become 500, and the stack trace goes to the client. Remove the `try/catch`; the central handler answers 404, 422 or 503.

```ts
// Incorrect: cause dropped and context lost (ERR-13).
try {
  await this.db.insert(orderRow);
} catch (e) {
  throw new Error('Could not save order');
}
```

```ts
// Incorrect: HTTP knowledge inside the domain (ERR-12).
class Order {
  cancel() {
    if (this.status === 'shipped') throw new HttpError(422, 'Already shipped');
  }
}
```

Other anti-patterns:

- **Error code soup.** Returning `-1`, `false` or `{ ok: false }` with no reason, so every caller invents its own message.
- **Catch-log-continue.** Logging an error and carrying on as if the step succeeded. Logging is not handling (see [logging](./logging.md), LOG-11).
- **Exception class per sentence.** Forty classes that nothing distinguishes. Use codes.
- **Unhandled async rejection.** Starting an asynchronous call without awaiting it or attaching a handler; the failure never reaches the central handler.
- **Validation by exception from the database.** Letting a unique-constraint error surface as a 500. The repository adapter translates it to `ConflictError`.

## 9. Exceptions

- **Best-effort side effects.** A non-essential step (sending a "thanks for your order" email, updating a recommendation cache) may be caught so it does not fail the main operation. The catch MUST log at WARN with the cause and, if the step matters later, hand it to a retry mechanism. Say in a comment why failure is acceptable.
- **Top-level process handlers.** The process-level "uncaught error" hook may catch everything; it logs at FATAL and exits so the supervisor restarts a clean process.
- **Existing error shape.** A project with a published, documented error body keeps it (changing it is a breaking change, see [api-versioning](../06-api-and-integration/api-versioning.md)). Record the shape in `.ai/project/profile.md` and apply ERR-03 to it.
- **Framework HTTP exceptions in small projects.** As described under SHOULD.

When deviating, name the rule ID and the reason in the change description.

## 10. Verification Checklist

- [ ] Every new error has a category and a stable `code`; no bare `throw new Error('…')` for an expected business outcome.
- [ ] No new `catch` block is empty, returns a default, or drops the cause.
- [ ] No controller or handler builds its own error response; the central handler does.
- [ ] Each new error maps to the right status in the table in section 4, and a test asserts status and `code` for at least the main failure paths.
- [ ] An unknown error produces a generic 500 with a correlation ID and no internal text. Checked with a test or by forcing an error locally.
- [ ] No stack trace, SQL or provider payload appears in any response body in production configuration.
- [ ] Adapters wrap vendor errors; no vendor error type is imported outside the adapter.
- [ ] No `catch` block both logs and rethrows.
- [ ] Every asynchronous call is awaited or has its failure handled.
- [ ] Multi-step operations that can half-fail have a written compensation or reconciliation path.
