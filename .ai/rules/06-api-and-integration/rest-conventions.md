# REST Conventions

> Scope: the HTTP mechanics of a resource-oriented API: methods, status codes, URL naming, collections, headers and conditional requests; resource design is in api-design.md, payload formats in request-response-contracts.md, and pagination, filtering and sorting in pagination-filtering-sorting.md.
> Rule ID prefix: `REST`
> Related: [api-design](./api-design.md), [request-response-contracts](./request-response-contracts.md), [api-versioning](./api-versioning.md), [idempotency](./idempotency.md), [pagination-filtering-sorting](../05-data-and-persistence/pagination-filtering-sorting.md), [error-handling](../07-quality-and-maintainability/error-handling.md), [naming-conventions](../02-code-organization/naming-conventions.md), [controllers](../03-components-and-responsibilities/controllers.md)

## At a glance

- **REST-01, REST-07** Use each method with its defined semantics: `GET` and `HEAD` safe, `PUT` and `DELETE` idempotent, `POST` neither by default. `GET`, `HEAD` and `OPTIONS` never change resource state.
- **REST-02, REST-09** The status code reflects the real outcome: 2xx success, 4xx client must change something, 5xx server or dependency failed. Never 200 with a failure body, never 500 for a client error.
- **REST-03** A `POST` that creates returns 201 with a `Location` header (and normally the representation).
- **REST-04** Every error, including routing 404 and 405, uses the project's single error body with the right `Content-Type`.
- **REST-05** URLs use lower-case, hyphenated, plural nouns, IDs in the path, options in the query string, one style across the API.
- **REST-06** Every collection applies the shared pagination, filtering and sorting conventions the same way.
- **REST-08, REST-10** No tokens, passwords, personal or card data in URLs, paths or query strings. A `GET` never requires a body: use query parameters or `POST` to a search resource.

## 1. Purpose

HTTP already defines what methods and status codes mean, and clients, proxies, caches and monitoring all act on those meanings. This file fixes one set of conventions for using them, so every endpoint in a project behaves the way a client would guess. It applies to every HTTP API that follows the resource-oriented style. If the project already has consistent conventions that differ in detail (for example snake_case paths), the project's conventions win; record them in `.ai/project/profile.md`.

## 2. Core Principles

- **Use HTTP as specified.** A `GET` that is safe, a `PUT` that is idempotent and a 404 that means "not found" let every piece of infrastructure between client and server do its job. An API that returns 200 for everything turns them all off.
- **URLs name things; methods say what to do with them.** Verbs in paths duplicate the method and multiply endpoints.
- **The status code is the first line of the answer.** Clients branch on it, monitoring counts it, retries depend on it. It must be accurate before the body is even read.
- **Predictable beats clever.** The same pattern for every resource is worth more than a perfect URL for one.

## 3. Mandatory Rules

**MUST**

- **REST-01** Each HTTP method MUST be used with its defined semantics (table in section 4): `GET` and `HEAD` are safe; `PUT` and `DELETE` are idempotent; `POST` is neither by default. Clients, proxies and retry logic repeat safe and idempotent requests automatically and will corrupt data if an endpoint lies about what it is.
- **REST-02** The status code MUST reflect the real outcome: 2xx only for success, 4xx when the client must change something, 5xx when the server or a dependency failed. Clients decide whether to retry, alerting counts 5xx, and a 200 with an error body defeats both. The mapping from error category to status is owned by [error-handling](../07-quality-and-maintainability/error-handling.md).
- **REST-03** A successful `POST` that creates a resource MUST return 201 with a `Location` header pointing to the new resource (and normally its representation in the body), because the client needs the identifier the server assigned.
- **REST-04** Error responses MUST use the project's single error body (see [error-handling](../07-quality-and-maintainability/error-handling.md), ERR-03) with the right `Content-Type`, on every endpoint, including 404 and 405 produced by routing. This is because clients write one error parser, and a framework-default 404 in another shape breaks it.
- **REST-05** URLs MUST identify resources using lower-case, hyphen-separated, plural nouns, with identifiers in the path and options in the query string, in one consistent style across the API, because URLs are case-sensitive and clients build them by pattern.
- **REST-06** Collection endpoints MUST apply the pagination, filtering and sorting conventions of [pagination-filtering-sorting](../05-data-and-persistence/pagination-filtering-sorting.md), the same way for every collection. This is because a client that has learned one collection must be able to page, filter and sort every other one, and no collection may be left unbounded.

**MUST NOT**

- **REST-07** `GET`, `HEAD` and `OPTIONS` MUST NOT change resource state, because browsers, crawlers, prefetchers and caches issue them without the user asking.
- **REST-08** Sensitive data (tokens, passwords, personal data, card data) MUST NOT be placed in URLs, paths or query strings, because URLs are written to access logs, browser history, proxy logs and `Referer` headers. Use headers or the body.
- **REST-09** An API MUST NOT return 200 with a body that says the request failed, and MUST NOT return 500 for errors caused by the client, because both make monitoring and client retry logic draw the wrong conclusion.
- **REST-10** A `GET` request MUST NOT require a body, because intermediaries may drop it and many clients cannot send one. Use query parameters, or `POST` to a search resource when the criteria are too large or too sensitive for a URL.

**SHOULD**

- Nesting SHOULD be at most one level (`/orders/{orderId}/shipments`), and only when the child is always addressed through its parent. Deeper paths become brittle; address the child directly (`/shipments/{shipmentId}`).
- Business actions that are not create/replace/delete SHOULD be modelled as a sub-resource created by `POST`: `POST /orders/{orderId}/cancellation`, `POST /payments/{paymentId}/refunds`. A verb as the last path segment (`POST /orders/{orderId}/cancel`) is acceptable when no natural noun exists; choose one form and use it throughout.
- `PATCH` SHOULD be used for partial updates and `PUT` for full replacement. Offer only the one clients need.
- `DELETE` of something already gone SHOULD return 404 or 204; pick one per API and apply it everywhere.
- Long-running operations SHOULD return 202 with a status resource the client can poll (`Location: /exports/{exportId}`).
- Responses to mutations SHOULD return the updated representation (200) unless there is nothing useful to return (204).
- Resources that clients edit concurrently SHOULD support optimistic concurrency with `ETag` and `If-Match`, returning 412 on mismatch. See [transactions](../05-data-and-persistence/transactions.md).
- Rate-limited responses SHOULD use 429 with `Retry-After`.

**SHOULD NOT**

- Paths SHOULD NOT contain verbs for standard operations (`/getOrders`, `/createOrder`, `/orders/delete/5`), file extensions, or trailing slashes.
- Paths SHOULD NOT contain query-like structure (`/orders/status/placed/sort/date`); use the query string.
- An API SHOULD NOT use rarely understood status codes where a common one fits; the table below is enough for almost every case.
- Custom headers SHOULD NOT use the `X-` prefix for new headers; give them a plain, specific name.

**MAY**

- An API MAY accept `POST` for an idempotent complex query (`POST /orders/search`) when criteria do not fit a URL.
- An API MAY offer `HEAD` and conditional `GET` (`If-None-Match` → 304) where caching matters.

## 4. Responsibilities

### Methods

| Method | Use for | Safe | Idempotent | Request body | Typical success |
| --- | --- | --- | --- | --- | --- |
| `GET` | Read a resource or collection | Yes | Yes | No | 200 |
| `HEAD` | Same as `GET` without the body | Yes | Yes | No | 200 |
| `POST` | Create in a collection; perform an action; anything not idempotent | No | No (make retry-safe per [idempotency](./idempotency.md)) | Yes | 201, 200, 202 |
| `PUT` | Replace a resource in full at a known URL (create there if the API allows client-chosen IDs) | No | Yes | Yes, the full representation | 200, 204, 201 |
| `PATCH` | Change part of a resource | No | Only if it sets values | Yes, the changes | 200, 204 |
| `DELETE` | Remove a resource | No | Yes | No | 204, 200 |
| `OPTIONS` | Discover allowed methods; CORS preflight | Yes | Yes | No | 204 |

### Status codes

| Code | Meaning | Use when |
| --- | --- | --- |
| **200 OK** | Success with a body | `GET`; `PUT`/`PATCH`/action returning the result |
| **201 Created** | A resource was created | `POST` (or `PUT`) that creates; include `Location` |
| **202 Accepted** | Accepted for later processing | Asynchronous work; body or `Location` points to a status resource |
| **204 No Content** | Success, nothing to return | `DELETE`; updates with no body |
| **304 Not Modified** | Client's cached copy is current | Conditional `GET` |
| **400 Bad Request** | Malformed request or failed input validation | Unparseable body, wrong types, missing required fields |
| **401 Unauthorized** | Not authenticated | Missing, expired or invalid credentials; include `WWW-Authenticate` |
| **403 Forbidden** | Authenticated, not allowed | Permission denied |
| **404 Not Found** | No such resource | Unknown ID or route; also when existence must not be revealed to this caller |
| **405 Method Not Allowed** | Route exists, method does not | Include `Allow` |
| **406 / 415** | Cannot produce / does not accept that media type | Content negotiation failures |
| **409 Conflict** | Conflicts with current state | Duplicate, concurrent modification, idempotent request still in progress |
| **410 Gone** | Existed, permanently removed | Retired endpoints or resources, when the distinction helps |
| **412 Precondition Failed** | `If-Match` did not match | Optimistic concurrency |
| **413 Content Too Large** | Request body too big | Upload and payload limits |
| **422 Unprocessable Content** | Well formed, but a business rule refuses | `order.already_shipped`, insufficient stock |
| **429 Too Many Requests** | Rate limit hit | With `Retry-After` |
| **500 Internal Server Error** | Unexpected failure | Bugs; generic body |
| **502 / 503 / 504** | Dependency failed / unavailable / timed out | Upstream problems; 503 also for overload and maintenance, with `Retry-After` |

Whether input validation answers 400 or 422 is a project-wide choice made once (default here: 400 for shape, 422 for business rules); see the mapping table in [error-handling](../07-quality-and-maintainability/error-handling.md).

### What belongs where in a request

| Data | Goes in |
| --- | --- |
| Which resource | Path |
| Filtering, sorting, pagination, field options | Query string |
| The resource's data, action parameters | Body |
| Credentials, content type, idempotency key, correlation ID, conditional checks, API version (if header-versioned) | Headers |
| Secrets and personal data | Never the URL (REST-08) |

## 5. Implementation Guidelines

### URL naming

```text
/orders                              collection, plural noun
/orders/{orderId}                    one item
/orders/{orderId}/shipments          child collection, one level of nesting
/shipments/{shipmentId}              the child addressed directly
/order-returns                       multi-word: lower-case, hyphenated
/customers/me                        alias for "the authenticated customer"
/orders/{orderId}/cancellation       business action as a sub-resource
/orders?status=placed&sort=-placedAt filtering and sorting in the query string
```

- Path segments: lower-case with hyphens. Query parameter and JSON field casing: whatever the API uses for fields (camelCase by default; see [request-response-contracts](./request-response-contracts.md)).
- Path parameters are identifiers only.
- No trailing slash; no file extension; the format is negotiated with `Accept`.
- A version prefix, if the project uses URL versioning, comes first: `/v1/orders`. See [api-versioning](./api-versioning.md).
- Singleton resources (one per parent) are singular: `/orders/{orderId}/invoice`.

### Collections

- `GET /orders` returns a page, not everything (APID-04 in [api-design](./api-design.md)). An empty result is 200 with an empty list, not 404.
- Filters are query parameters named after the field: `?status=placed&customerId=…`. Unknown parameters are rejected with 400 or ignored; choose one for the whole API (rejecting catches client typos).
- The exact parameter names, cursor or offset style, sort syntax and response metadata are defined in [pagination-filtering-sorting](../05-data-and-persistence/pagination-filtering-sorting.md).
- Scope collections by the caller: `GET /orders` for a customer returns that customer's orders. Do not rely on the client passing its own `customerId`.

### Create, update, delete

- **Create**: `POST /orders` → 201, `Location: /orders/{id}`, body with the created order. Retry safety via `Idempotency-Key` where required.
- **Replace**: `PUT /customers/{id}/addresses/{addressId}` with the full representation; omitted optional fields are reset.
- **Partial update**: `PATCH` with only the fields to change. State the semantics of `null` (clear the field) against absent (leave unchanged) in the contract.
- **Delete**: `DELETE` → 204. If deletion is refused by a business rule, 422 with a code; 409 only for a conflict with current state such as a concurrent change.
- **Action**: `POST /orders/{id}/cancellation` → 200 or 201 with the result; rule violation → 422.
- **Asynchronous**: `POST /order-exports` → 202, `Location: /order-exports/{id}`; `GET` on it returns `pending`, `completed` with a download link, or `failed`.

### Standard headers

`Content-Type` and `Accept` on every request and response with a body; `Location` on 201 and 202; `Retry-After` on 429 and 503; `ETag`/`If-Match`/`If-None-Match` where concurrency or caching is supported; `Idempotency-Key` per [idempotency](./idempotency.md); the correlation ID header per [logging](../07-quality-and-maintainability/logging.md); `Cache-Control` explicitly, especially `no-store` on personal data.

## 6. Decision Criteria

```text
Which method?
├─ Only reads?                                              → GET
├─ Creates something whose ID the server assigns?           → POST to the collection
├─ Replaces the whole resource at a known URL?              → PUT
├─ Changes some fields?                                     → PATCH
├─ Removes it?                                              → DELETE
└─ A business action (cancel, refund, dispatch, calculate)? → POST to a sub-resource
```

```text
Nested or top-level URL?
├─ Can the child be fetched or changed without knowing the parent?  → top-level (/shipments/{id}),
│                                                                      plus a filter (?orderId=) for listing.
└─ Does the child only exist within the parent and is listed per parent?
      → /orders/{orderId}/shipments for the list; still at most one level.
```

```text
404 or 403 when the object belongs to someone else?
├─ Would confirming that it exists leak something (another customer's order)?  → 404.
└─ Is existence public and only the action restricted?                         → 403.
```

These conventions are already the simplest level. A small project follows them as is; what it skips is the optional part: `ETag` support, `HEAD`, asynchronous status resources and content negotiation, until a need appears.

## 7. Recommended Examples

```text
Correct: create

POST /orders
Content-Type: application/json
Idempotency-Key: 6f1c2a9e-0b7d-4c1e-9a53-2f0c1d7e8b21

{ "lines": [{ "productId": "prd_81", "quantity": 2 }], "shippingAddressId": "adr_12" }

201 Created
Location: /orders/ord_5501
Content-Type: application/json

{ "id": "ord_5501", "status": "placed", "placedAt": "2026-03-02T14:05:11Z", "total": { "amountMinor": 2160, "currency": "EUR" } }
```

```text
Correct: business action refused by a rule

POST /orders/ord_5501/cancellation

422 Unprocessable Content
Content-Type: application/problem+json

{ "type": "https://api.shop.example/problems/order-already-shipped", "title": "Order already shipped",
  "status": 422, "code": "order.already_shipped", "correlationId": "0af7651916cd43dd8448eb211c80319c" }
```

```text
Correct: optimistic concurrency

GET /customers/me/addresses/adr_12          → 200, ETag: "7"
PUT /customers/me/addresses/adr_12
If-Match: "7"                                → 200, ETag: "8"
PUT (again, stale) If-Match: "7"             → 412 Precondition Failed
```

```ts
// Correct: a route table that reads as resources and methods. `router` stands for the project's routing mechanism.
router.get('/orders', listOrders);                               // 200, paginated
router.post('/orders', placeOrder);                              // 201 + Location
router.get('/orders/:orderId', getOrder);                        // 200 | 404
router.post('/orders/:orderId/cancellation', cancelOrder);       // 200 | 404 | 422
router.get('/orders/:orderId/shipments', listOrderShipments);    // 200
router.delete('/customers/me/addresses/:addressId', deleteAddress);   // 204 | 404
```

## 8. Anti-Patterns

```text
Incorrect

GET  /getOrderById?id=5501                      verb in path; ID as query (REST-05)
POST /orders/delete/5501                        method semantics ignored (REST-01)
GET  /orders/5501/cancel                        state change on GET (REST-07)
GET  /customers/login?email=a@b.c&password=…    secrets in the URL (REST-08)
GET  /Orders/5501/Order_Lines/                  mixed case, underscore, trailing slash
GET  /customers/9/orders/5501/lines/3/product   four levels of nesting
POST /orders → 200 { "id": 5501 }               no 201, no Location (REST-03)
```

```ts
// Incorrect: 200 for everything (REST-02, REST-09). Monitoring sees no errors; clients must parse the body to learn the truth.
async function getOrderHandler(request: Request, response: Response) {
  const order = await orders.findById(request.params.orderId);
  if (!order) return response.status(200).json({ success: false, message: 'not found' });
  return response.status(200).json({ success: true, data: order });
}
```

Other anti-patterns:

- **500 for client mistakes.** A validation failure or unknown ID surfacing as 500 because nothing translated it.
- **404 for an empty list.** `GET /orders?status=cancelled` with no matches is 200 and `[]`.
- **PUT as partial update.** Fields the client omitted get nulled, or worse, silently kept in some endpoints and nulled in others.
- **POST for everything.** Reads through `POST` without need, losing caching and safe-retry behaviour.
- **Tunnelling.** One endpoint `/api` with an `action` field in the body.
- **Status in two places.** HTTP 200 with `"status": 404` in the body.
- **Different error bodies** from the router, the validator and the application (REST-04).
- **Client-supplied scope.** `GET /orders?customerId=…` trusted to restrict results.

## 9. Exceptions

- **Existing API conventions.** A published API that uses other consistent conventions (snake_case, a different validation status, an envelope) keeps them. Consistency within the API outranks this file.
- **Non-REST endpoints by design.** RPC-style operations, GraphQL endpoints, webhooks receivers and health checks follow their own conventions; see [api-design](./api-design.md), [webhooks](./webhooks.md) and [observability](../11-devops-and-delivery/observability.md).
- **Framework defaults.** Where the framework's default for a detail (the status of a successful `DELETE`, the 405 body) is reasonable and consistent, keep it instead of fighting the framework.
- **Clients that cannot use some methods or headers** (old proxies, HTML forms) may need `POST` substitutes; document them and keep the proper endpoints as the primary ones.
- **Login and token endpoints** are action endpoints (`POST /sessions`, `POST /tokens`) and never use `GET`.

When deviating, name the rule ID and the reason in the change description, and record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] Each new endpoint's method matches its behaviour: reads do not write; `PUT` and `DELETE` can be repeated safely.
- [ ] Each success path returns the right 2xx: 201 with `Location` for creation, 202 for asynchronous work, 204 when there is no body.
- [ ] Each failure path returns the status from the mapping table, with the standard error body; a test asserts status and code for the main failures.
- [ ] No endpoint returns 200 for a failure or 500 for a client error.
- [ ] URLs are lower-case, hyphenated, plural nouns; no verbs for standard operations; at most one level of nesting; no trailing slash.
- [ ] Nothing sensitive is in a path or query string.
- [ ] Collections are paginated and follow the shared filtering and sorting conventions; empty results return 200.
- [ ] Results are scoped by the authenticated caller on the server.
- [ ] `PATCH`/`PUT` semantics for omitted and `null` fields are stated in the contract and tested.
- [ ] The new endpoints look like their neighbours: same patterns, same headers, same casing.
