# API Design

> Scope: how to design an API that other code consumes: resource modelling, consistency, design-first, backward compatibility and the choice between REST, RPC-style and GraphQL; HTTP mechanics, payload formats and versioning each have their own file.
> Rule ID prefix: `APID`
> Related: [rest-conventions](./rest-conventions.md), [request-response-contracts](./request-response-contracts.md), [api-versioning](./api-versioning.md), [idempotency](./idempotency.md), [controllers](../03-components-and-responsibilities/controllers.md), [dto-and-data-transfer](../03-components-and-responsibilities/dto-and-data-transfer.md), [error-handling](../07-quality-and-maintainability/error-handling.md), [authorization](../08-security/authorization.md), [pagination-filtering-sorting](../05-data-and-persistence/pagination-filtering-sorting.md)

## At a glance

- **APID-01, APID-08** Requests and responses use dedicated DTOs, never serialised entities or ORM models. Never expose internals: non-domain column names, enumerable auto-increment keys, internal status codes, stack traces, internal service or provider names.
- **APID-02** Express each concept the same way across the API: field names and casing, ID, date and money formats, pagination, filtering, error body.
- **APID-03** Every operation enforces authentication and authorisation on the server, including whether this caller may access this particular object.
- **APID-04** Paginate every collection that can grow, with an enforced maximum page size, from its first release.
- **APID-05, APID-06** Changes to a published API are backward compatible or follow api-versioning. An API used by another team, deployable or third party has a machine-readable contract (OpenAPI) in the repo, kept in step.
- **APID-07** Operations with effects that must not repeat are safe to retry, as idempotency defines.
- **APID-09, APID-10** One business action is one operation, never several calls that only succeed together. A read never changes state the caller can observe (logging and metrics aside).
- **Default:** Resource-oriented HTTP (REST). RPC-style or GraphQL only where section 6 says they fit, decided once per API and recorded.

## 1. Purpose

An API is a promise to code you do not control: a frontend, a mobile app released months ago, a partner's integration. Once someone depends on it, every mistake in it is expensive to remove. This file covers the design decisions that come before any endpoint is written, so the API is predictable, hard to misuse and able to evolve. It applies to every HTTP API a project exposes, with less ceremony for an internal API that has a single client deployed together with it (section 6).

## 2. Core Principles

- **Design for the consumer's task, not the database's tables.** Clients want to place an order, not insert into `orders` and `order_lines`. An API that mirrors the schema leaks structure, forces clients to orchestrate, and breaks whenever the schema changes.
- **Consistency beats local perfection.** A client that has learned one endpoint should be able to guess the next. One naming style, one error shape, one pagination style, one date format across the whole API.
- **The contract comes first and is written down.** Agreeing on the contract before building lets consumers start in parallel and exposes design mistakes while they are still cheap.
- **Everything published is permanent until proven otherwise.** Fields, status codes, error codes, default sort orders: someone depends on each. Expose the minimum; adding later is easy, removing is not.
- **An API is a security boundary.** Every operation is reachable by anyone who can reach the network. Each one authenticates, authorises and validates on its own.
- **Choose the simplest style that fits.** Resource-oriented HTTP is the default because every tool and developer understands it. Other styles answer specific problems.

## 3. Mandatory Rules

**MUST**

- **APID-01** Requests and responses MUST use dedicated contract types (DTOs), never persistence entities or ORM models serialised directly, because the latter exposes internal and sensitive fields (password hashes, internal flags, cost prices), lets clients write fields they must not, and turns every schema change into an API change. Mapping responsibilities are in [dto-and-data-transfer](../03-components-and-responsibilities/dto-and-data-transfer.md).
- **APID-02** Within one API, the same concept MUST be expressed the same way everywhere: field names and casing, identifier format, date and money formats, pagination, filtering, error body. Each inconsistency is a special case in every client and a source of integration bugs. The formats are in [request-response-contracts](./request-response-contracts.md).
- **APID-03** Every operation MUST enforce authentication and authorisation on the server, including whether this caller may access this particular object, because clients can call any URL with any ID regardless of what the user interface offers. See [authorization](../08-security/authorization.md).
- **APID-04** Every operation that returns a collection that can grow without limit MUST be paginated with an enforced maximum page size, from its first release, because an unbounded list eventually takes the service down and adding pagination later is a breaking change. See [pagination-filtering-sorting](../05-data-and-persistence/pagination-filtering-sorting.md).
- **APID-05** A change to a published API MUST be backward compatible, or go through the versioning and deprecation process in [api-versioning](./api-versioning.md), because consumers cannot all upgrade at the moment the server deploys.
- **APID-06** An API consumed by another team, another deployable or a third party MUST have a machine-readable contract (OpenAPI for HTTP) kept in the repository and in step with the implementation, because without it consumers reverse-engineer behaviour from responses and depend on accidents.
- **APID-07** Operations with effects that must not be repeated MUST be safe to retry, as defined in [idempotency](./idempotency.md) (IDEM-01, IDEM-02), because clients and networks retry.

**MUST NOT**

- **APID-08** An API MUST NOT expose internal implementation detail: database column names that are not domain terms, auto-increment keys where enumeration is a risk, internal status codes, stack traces, the names of internal services or providers. Clients come to depend on it and attackers learn from it.
- **APID-09** An API MUST NOT require a client to make several calls that only succeed together to complete one business action (create order, then add lines, then confirm), because a failure midway leaves inconsistent state that only the server can prevent. Offer one operation for one business action.
- **APID-10** A read operation MUST NOT change state that the caller can observe (beyond logging and metrics), because clients, proxies and crawlers repeat and prefetch reads freely.

**SHOULD**

- Resources SHOULD be named with the nouns of the business domain as the consumer knows them (`orders`, `shipments`, `invoices`), not internal or technical terms.
- The API SHOULD be designed before it is implemented when it has a consumer outside the implementing team: write the contract, review it with a consumer, then build.
- Responses SHOULD contain what a typical client needs for its screen or task in one call, without requiring a call per related item (the "N+1 API").
- State changes that are not plain create/update/delete SHOULD be modelled explicitly (`POST /orders/{id}/cancellation`), not as a generic update of a `status` field that hides business rules.
- New fields SHOULD be optional and additive; new required behaviour SHOULD be opt-in.
- Limits (page size, payload size, rate limits) SHOULD be defined, enforced and documented. See [security-principles](../08-security/security-principles.md) for rate limiting.
- Error responses SHOULD follow one shape with stable codes; see [error-handling](../07-quality-and-maintainability/error-handling.md) (ERR-03).

**SHOULD NOT**

- An API SHOULD NOT add endpoints, fields, filters or options "in case someone needs them". Each is a permanent commitment.
- A project SHOULD NOT implement hypermedia controls (HATEOAS), field-selection languages, or generic query endpoints unless a real consumer needs them.
- One endpoint SHOULD NOT serve very different purposes switched by a flag or a `type` parameter.
- A general-purpose API SHOULD NOT be shaped around one particular screen; if screens need tailored responses, give that client its own thin facade (backend-for-frontend) on top.

**MAY**

- An internal API with a single client that is built and deployed together with it MAY skip the formal contract document and versioning (section 6).
- An API MAY offer RPC-style or GraphQL interfaces where section 6 says they fit.

## 4. Responsibilities

| API design decides | Decided elsewhere |
| --- | --- |
| Which resources and operations exist, and what business action each performs | HTTP methods, status codes, URL shape → [rest-conventions](./rest-conventions.md) |
| What each operation accepts and returns, at the level of concepts | Field formats, nullability, envelopes, OpenAPI → [request-response-contracts](./request-response-contracts.md) |
| What is exposed and what stays internal | How it is versioned and deprecated → [api-versioning](./api-versioning.md) |
| The API style (REST, RPC, GraphQL) | Error categories and body → [error-handling](../07-quality-and-maintainability/error-handling.md) |
| Which operations must be retry-safe | How → [idempotency](./idempotency.md) |
| | What a controller does with the request → [controllers](../03-components-and-responsibilities/controllers.md) |
| | Outbound notifications → [webhooks](./webhooks.md) |

The API layer translates between the outside contract and the application's use cases. It holds no business rules: a rule enforced only in the API is bypassed by every job and consumer that calls the use case directly.

## 5. Implementation Guidelines

### Resource modelling

1. **List the consumer's tasks**: browse products, place an order, see my orders, cancel an order, track a shipment, download an invoice.
2. **Find the nouns** those tasks act on: `Product`, `Order`, `Shipment`, `Invoice`. These are candidate resources. They often correspond to aggregates, not tables: `OrderLine` lives inside `Order` and has no endpoint of its own unless clients manipulate lines independently.
3. **Decide each resource's representation**: the fields a consumer needs, in domain terms. Leave out anything internal. Decide which related data is embedded (order lines inside the order), which is referenced by ID (customer), and keep that choice consistent.
4. **Map tasks to operations**: standard ones (list, get, create, replace/update, delete) where they fit; explicit action resources for business transitions (cancel, refund, dispatch).
5. **Decide relationships**: nest only where the child cannot exist without the parent and is always addressed through it (`/orders/{id}/shipments`). Otherwise use a top-level collection with a filter (`/shipments?orderId=…`).
6. **Check each operation**: who may call it, is it safe to retry, can it return an unbounded list, what are its failure cases and their error codes.

### Design-first, sized to the project

| Situation | What "design-first" means |
| --- | --- |
| Public or partner API | Write the OpenAPI document, review with consumers, publish it, generate server stubs or validate the implementation against it in CI |
| API between teams or deployables | Write or generate the OpenAPI document; agree on it in the pull request before implementing behind it |
| Internal API, one client, same team and release | Sketch the request and response in the task or pull request; generate the document from code if the framework does it for free |

### Backward compatibility by design

- Make clients tolerant: document that new fields and new enum values may appear and must be ignored.
- Use objects, not bare values or arrays, at every level that might grow (`{ "items": [...] }`, `{ "amountMinor": 4990, "currency": "EUR" }`).
- Do not expose anything you are not ready to support: start narrow.
- Prefer opaque string identifiers; they can change format without breaking clients.
- Give enums an explicit "unknown/other" handling rule for clients.

What counts as breaking, and what to do when a break is unavoidable, is in [api-versioning](./api-versioning.md).

## 6. Decision Criteria

### Which API style?

| Style | Fits when | Costs |
| --- | --- | --- |
| **Resource-oriented HTTP (REST)**, the default | The domain is naturally nouns with a lifecycle; clients are varied or external; caching, tooling and familiarity matter | Awkward for pure actions and for clients needing many shapes of the same data |
| **RPC-style** (action endpoints over HTTP, or a binary RPC framework) | The operations are verbs that do not map to resources (`calculateShippingQuote`, `validateAddress`); service-to-service calls inside one organisation where both ends are generated from a shared schema and low latency matters | Coupling between caller and callee; no HTTP caching semantics; binary RPC needs tooling on every client and does not suit browsers or third parties directly |
| **GraphQL** | Many different clients (web, mobile, partners) need different shapes and combinations of a rich, connected data model, and round trips are costly | Needs query cost limits, per-field authorisation, N+1 protection and its own caching approach; overkill for one client with stable needs |

Decide once per API and record it. Mixing is fine in a controlled way: a REST API may have a few RPC-style action endpoints (`POST /shipping-quotes`), following [rest-conventions](./rest-conventions.md). Do not introduce GraphQL or a binary RPC framework for a small application with one frontend; the plain HTTP API the framework gives you is enough. A style change for an existing API is an architectural decision and needs an ADR.

### How much process?

```text
Who consumes this API?
├─ Only this project's own frontend, deployed together
│     → contract types in code, consistent conventions, no versioning scheme,
│       generated docs if free. Stop.
├─ Other teams or deployables in the organisation
│     → OpenAPI in the repository, compatibility rules, deprecation process.
└─ Third parties / public
      → all of the above, plus design review with consumers, published docs,
        explicit versioning policy, rate limits, changelog.
```

### New endpoint or extend an existing one?

Extend when the new need is the same resource with an optional addition (a filter, an optional field). Add a new operation when the business action is different, the authorisation differs, or the response shape diverges. Do not bend an endpoint with a `mode` parameter.

## 7. Recommended Examples

```text
Correct: resources designed from consumer tasks

GET    /products?category=mugs&limit=20            browse products
GET    /products/{productId}                        product detail
POST   /orders                                      place an order (lines included; one call, one business action)
GET    /orders?status=placed                        my orders (scoped to the authenticated customer)
GET    /orders/{orderId}                            order with its lines embedded
POST   /orders/{orderId}/cancellation               cancel (business rule decides if allowed)
GET    /orders/{orderId}/shipments                  shipments of an order
GET    /invoices/{invoiceId}                        invoice
POST   /shipping-quotes                             RPC-style calculation, modelled as creating a quote
```

```ts
// Correct: contract types separate from the entity; only what the consumer needs (APID-01, APID-08).
export interface PlaceOrderRequest {
  lines: Array<{ productId: string; quantity: number }>;
  shippingAddressId: string;
  couponCode?: string;
}

export interface OrderResponse {
  id: string;
  status: 'placed' | 'paid' | 'shipped' | 'delivered' | 'cancelled';
  placedAt: string;                                  // ISO 8601 UTC
  lines: Array<{ productId: string; productName: string; quantity: number; unitPrice: MoneyDto; lineTotal: MoneyDto }>;
  total: MoneyDto;
  shippingAddressId: string;
}

export function toOrderResponse(order: Order): OrderResponse {
  return {
    id: order.id,
    status: order.status,
    placedAt: order.placedAt.toISOString(),
    lines: order.lines.map(toOrderLineResponse),
    total: toMoneyDto(order.total),
    shippingAddressId: order.shippingAddressId,
  };
}
```

The response has no `customerPasswordHash`, `internalRiskScore`, `costPrice` or `deletedAt`, whatever the entity holds, because the mapper lists fields explicitly.

## 8. Anti-Patterns

```ts
// Incorrect: the entity is the contract (APID-01, APID-08).
async function getCustomerHandler(request: Request) {
  return customerRepository.findById(request.params.id);      // serialises passwordHash, internalNotes, isFraudSuspect
}

async function updateCustomerHandler(request: Request) {
  await customerRepository.update(request.params.id, request.body);   // client can set isAdmin, creditLimit
}
```

```text
Incorrect: table-shaped API that makes the client orchestrate (APID-09)

POST /orders                       → creates an empty order row
POST /order-lines                  → one call per line; fails halfway → orphan order
PUT  /orders/{id}  { "status": 2 } → client sets an internal status number; business rules bypassed
GET  /getOrdersByCustomerAndStatusNew?cust=5&s=2      → inconsistent naming, internal codes
```

```text
Incorrect: inconsistency within one API (APID-02)

GET /orders        → { "data": [...], "total": 120 }          created_at: "2026-03-02 14:00"
GET /products      → [ ... ]                                   createdAt: 1772460000
GET /invoices      → { "items": [...], "nextCursor": "…" }     created: "02/03/2026"
```

Other anti-patterns:

- **Speculative surface.** Twenty filters and an `include` language built before any client asked; all must now be supported forever.
- **Boolean-flag endpoints.** `GET /orders?forAdmin=true&export=true&light=true` returning different shapes.
- **Security by obscurity.** Relying on the frontend not showing a button; the endpoint itself does not check ownership (APID-03).
- **Unbounded lists.** `GET /orders` returning everything because "there aren't many yet" (APID-04).
- **State-changing GET.** `GET /orders/{id}/cancel` (APID-10).
- **Screen-shaped core API.** `/homepage-data` in the general API; the next redesign breaks it.
- **Premature GraphQL or binary RPC.** A second API technology adopted for one internal client.
- **Leaky identifiers.** Sequential IDs on resources where counting or guessing them reveals business data.

## 9. Exceptions

- **Internal API with one co-deployed client**: no contract document or versioning required (APID-06 does not apply); APID-01 to APID-04 still do.
- **Admin and back-office tools** may expose broader, more CRUD-like operations, behind stricter authorisation. They still use DTOs and pagination.
- **Bulk and export endpoints** may return large results by streaming or as an asynchronous job with a download; they are exempt from page-size limits but must be bounded some other way.
- **Third-party-mandated shapes** (implementing a standard protocol or a partner's specification) follow that specification even where it differs from these conventions. Keep it at the edge and record it.
- **Existing APIs** with established conventions keep them (consistency within the API outranks these rules); new APIs in the same project follow the rules. Record the existing convention in `.ai/project/profile.md`.

When deviating, name the rule ID and the reason in the change description.

## 10. Verification Checklist

- [ ] Each new operation corresponds to a consumer task, and one business action needs one call.
- [ ] Requests and responses use contract types; no entity or ORM model is serialised or bound directly. Response mappers list fields explicitly.
- [ ] Names, casing, IDs, dates, money, pagination and errors match the rest of this API.
- [ ] Every new operation checks authentication, permission and ownership of the addressed object on the server; a test calls it as another customer and gets 403 or 404.
- [ ] Every collection endpoint is paginated with an enforced maximum.
- [ ] No internal identifiers, codes, provider names or technical detail appear in the contract.
- [ ] No read operation changes state.
- [ ] Non-repeatable operations are retry-safe.
- [ ] The change is backward compatible, or the versioning process was followed.
- [ ] The contract document (where required) is updated and matches the implementation.
- [ ] Nothing was added that no current consumer needs.
