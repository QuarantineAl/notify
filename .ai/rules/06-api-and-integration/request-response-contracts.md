# Request and Response Contracts

> Scope: the shape and formats of API payloads: envelopes, nullability, dates, money, identifiers, enums, and OpenAPI as the contract; the error body is owned by error-handling.md and the DTO component by dto-and-data-transfer.md.
> Rule ID prefix: `CONTR`
> Related: [api-design](./api-design.md), [rest-conventions](./rest-conventions.md), [api-versioning](./api-versioning.md), [error-handling](../07-quality-and-maintainability/error-handling.md), [validation](../07-quality-and-maintainability/validation.md), [dto-and-data-transfer](../03-components-and-responsibilities/dto-and-data-transfer.md), [pagination-filtering-sorting](../05-data-and-persistence/pagination-filtering-sorting.md), [documentation](../07-quality-and-maintainability/documentation.md)

## At a glance

- **CONTR-01** Dates and times are ISO 8601 / RFC 3339 strings: instants in UTC with `Z` (`2026-03-02T14:05:11Z`), calendar dates as `YYYY-MM-DD`. No numeric timestamps or offset-less local times.
- **CONTR-02, CONTR-03** Money is an amount plus ISO 4217 currency, as integer minor units (`{ "amountMinor": 1990, "currency": "EUR" }`) or a decimal string, never a float. IDs are opaque JSON strings.
- **CONTR-04, CONTR-12** The contract states for every field whether it is required, optional or nullable, and the code behaves that way. One field never holds different types by circumstance.
- **CONTR-05, CONTR-06** Every JSON response is an object at the top level, collections included (`{ "items": [...] }`). One naming style for bodies and query parameters, camelCase by default.
- **CONTR-07** Errors use the single error shape from error-handling (Problem Details by default). No second error format.
- **CONTR-08, CONTR-09** Where a contract document is required, OpenAPI is the source of truth, tied to the code by a CI check. Validate request bodies against the contract at the boundary and handle unknown fields deliberately.
- **CONTR-10, CONTR-11** Build responses with explicit mappers: no internal flags, other users' data, secrets, hashes or raw provider payloads. Never change an existing field's type or meaning: add a new field.

## 1. Purpose

A contract is the exact shape of what an API accepts and returns. Ambiguity in it (is this date local or UTC, is a missing field the same as null, is the price 19.9 or 1990) becomes a bug in every client. This file fixes one answer to each of those questions. It applies to every JSON API a project exposes and to message payloads, which follow the same formats. An existing API with other consistent formats keeps them; record them in `.ai/project/profile.md`.

## 2. Core Principles

- **One representation per concept.** A timestamp, an amount of money and an identifier each look the same in every payload of the API. Clients write one parser.
- **Unambiguous formats.** Every value carries what is needed to interpret it: a time has its offset, an amount has its currency, a number that may exceed safe integer range is a string.
- **Absent, null and empty mean different things, and the contract says which can occur.** Leaving it to chance makes clients defensive everywhere.
- **The contract is a document, and the implementation is checked against it.** A contract that lives only in the handler code is discovered by trial and error.
- **Payloads must be able to grow.** Shapes are chosen so that adding a field later breaks nobody.

## 3. Mandatory Rules

**MUST**

- **CONTR-01** Dates and times MUST be ISO 8601 / RFC 3339 strings. Instants are in UTC with the `Z` suffix (`2026-03-02T14:05:11Z`); calendar dates without a time are `YYYY-MM-DD`. Numeric timestamps and local times without an offset are read differently by different clients and cause off-by-hours and off-by-a-day defects.
- **CONTR-02** Money MUST be transmitted as an amount plus an ISO 4217 currency code, with the amount as an integer in minor units (`{ "amountMinor": 1990, "currency": "EUR" }`) or as a decimal string (`"19.90"`), never as a floating-point JSON number. Binary floating point cannot represent most decimal amounts, and clients that parse it accumulate rounding errors.
- **CONTR-03** Identifiers MUST be JSON strings, treated as opaque by clients, because numeric IDs overflow the safe integer range of JavaScript clients and an opaque string lets the server change ID format without a breaking change.
- **CONTR-04** For every field, the contract MUST state whether it is required, optional (may be absent) or nullable (may be `null`), and the implementation MUST behave that way consistently, because clients otherwise crash on the first payload that differs from the sample they tested with.
- **CONTR-05** The top level of every JSON response MUST be an object, including collection responses (`{ "items": [...] }`), because a bare array cannot gain pagination metadata or any other field later without breaking clients.
- **CONTR-06** One field-naming style MUST be used across the API (camelCase by default) for bodies and query parameters, because mixed casing forces per-field special cases in every client.
- **CONTR-07** Error responses MUST follow the single error shape defined in [error-handling](../07-quality-and-maintainability/error-handling.md) (ERR-03; Problem Details by default). Do not define a second error format here or per endpoint, because clients parse errors with one code path and a second shape is mishandled silently.
- **CONTR-08** When a contract document is required ([api-design](./api-design.md), APID-06), the OpenAPI document MUST be the source of truth: generated from the code, or the code generated from or validated against it, with the check running in CI. A hand-maintained document that nothing verifies will disagree with the implementation.
- **CONTR-09** Request bodies MUST be validated against the contract at the boundary and unknown fields handled deliberately, because a contract that is documented but not enforced lets malformed and unexpected data reach application code; see [validation](../07-quality-and-maintainability/validation.md) (VALID-01, VALID-06).

**MUST NOT**

- **CONTR-10** A response MUST NOT include fields the consumer has no need for or right to: internal flags, other users' data, secrets, hashes, raw provider payloads. Each response is built by an explicit mapper ([api-design](./api-design.md), APID-01), because anything serialised is eventually depended upon or exploited.
- **CONTR-11** The meaning or type of an existing field MUST NOT change (string to object, minor units to major, UTC to local), because existing clients keep parsing it the old way without any error. Add a new field instead; see [api-versioning](./api-versioning.md).
- **CONTR-12** One field MUST NOT hold different types depending on circumstances (an object or `false`, a string or an array), because typed clients cannot represent it and untyped ones break on the rare variant.

**SHOULD**

- Single-resource responses SHOULD return the resource itself as the top-level object, without a `data` wrapper. Success or failure is expressed by the HTTP status, not a `success` field.
- Collection responses SHOULD use one shape everywhere: `items` plus the pagination metadata defined in [pagination-filtering-sorting](../05-data-and-persistence/pagination-filtering-sorting.md).
- Enumerations SHOULD be strings in a single style (`"placed"`, `"shipped"`), documented as extensible: clients must tolerate values they do not know.
- A collection field with no elements SHOULD be an empty array, never `null` or absent.
- Optional fields with no value SHOULD be handled one way across the API: either omitted or `null`. Default: include the field with `null` in responses so the shape is stable.
- Durations SHOULD be ISO 8601 durations (`"PT30M"`) or integers with the unit in the name (`timeoutSeconds`). Quantities with units SHOULD name the unit (`weightGrams`).
- Booleans SHOULD be named as positive statements (`isGift`, `hasInvoice`). Where a third state is likely later, use an enum from the start.
- Large integers and precise decimals (beyond 2^53 or needing exact scale) SHOULD be strings.
- Field names SHOULD be the domain's words, spelled the same as in the ubiquitous language of the project.

**SHOULD NOT**

- Responses SHOULD NOT wrap everything in a status envelope (`{ "success": true, "data": …, "error": null }`); it duplicates HTTP and makes every client unwrap twice.
- Contracts SHOULD NOT expose internal enum numbers, database codes or abbreviations.
- Requests SHOULD NOT accept the same information in two places (ID in both path and body); if both are present, they must match or the request is rejected.
- Deeply nested structures SHOULD NOT be used where a reference by ID would do.

**MAY**

- A project MAY use a consistent envelope (`{ "data": …, "meta": … }`) when it follows a published specification or needs metadata on most responses; then every endpoint uses it.
- An API MAY include formatted, display-ready values (`"19,90 €"`) in addition to, never in place of, the machine-readable ones.

## 4. Responsibilities

| The contract defines | Defined elsewhere |
| --- | --- |
| Field names, types, formats, required/optional/nullable | Which resources and operations exist → [api-design](./api-design.md) |
| Shape of single and collection responses | Status codes, headers, URLs → [rest-conventions](./rest-conventions.md) |
| Formats for time, money, IDs, enums | The error body → [error-handling](../07-quality-and-maintainability/error-handling.md) |
| The OpenAPI document and how it is kept true | Pagination parameters and metadata → [pagination-filtering-sorting](../05-data-and-persistence/pagination-filtering-sorting.md) |
| | Who maps entities to DTOs → [dto-and-data-transfer](../03-components-and-responsibilities/dto-and-data-transfer.md) |
| | How contracts evolve → [api-versioning](./api-versioning.md) |

### Standard formats

| Concept | Format | Example |
| --- | --- | --- |
| Instant | RFC 3339, UTC | `"2026-03-02T14:05:11Z"` |
| Calendar date | `YYYY-MM-DD` | `"2026-03-02"` |
| Time zone (when the zone itself is data) | IANA name | `"Europe/Tirane"` |
| Duration | ISO 8601, or integer with unit suffix | `"PT30M"`, `"timeoutSeconds": 30` |
| Money | Minor units + ISO 4217 | `{ "amountMinor": 1990, "currency": "EUR" }` |
| Identifier | Opaque string | `"ord_5501"`, a UUID |
| Enum | Lower-case string | `"shipped"` |
| Country / language / currency | ISO 3166-1 alpha-2 / BCP 47 / ISO 4217 | `"AL"`, `"sq-AL"`, `"EUR"` |
| Percentage, rate | Decimal string, or integer basis points with the unit in the name | `"taxRate": "0.20"` |
| Boolean | JSON boolean | `true` |
| Binary | Not in JSON; a URL to download, or multipart upload | |

### Absent, null, empty

| In a response | Means |
| --- | --- |
| Field present with a value | The value |
| Field present, `null` | Known to have no value (order not yet shipped → `"shippedAt": null`) |
| Field absent | Not part of this representation or version; clients treat as unknown |
| Empty array / empty string | A value that is empty; never used to mean "no value" for non-collections |

| In a `PATCH` request | Means |
| --- | --- |
| Field absent | Leave unchanged |
| Field `null` | Clear the value (only allowed for nullable fields) |
| Field with a value | Set it |

In a `PUT` request the whole representation is sent; an absent optional field is reset to its default.

## 5. Implementation Guidelines

**Write the types first.** For each operation define a request type and a response type, named for the operation (`PlaceOrderRequest`, `OrderResponse`, `OrderSummaryResponse` for list items). Share small building blocks (`MoneyDto`, `AddressDto`), not whole resource types between unrelated operations: a create request and a response rarely have the same fields.

**Server-controlled fields are response-only.** `id`, `status`, `createdAt`, totals and anything computed never appear in a request type, so a client cannot set them.

**OpenAPI.** One document per API in the repository. Every operation lists parameters, request schema, each response status with its schema, including errors, and examples. Mark `required` and `nullable` accurately; they are the machine-readable form of CONTR-04. In CI, either regenerate and fail on difference, or run contract tests that validate real responses against the document. Generate client types from it where consumers are in the same organisation.

**Conversions happen at the edge.** Inside the application, time is a date-time type and money is a `Money` value object. The mapper converts to and from the wire formats; nothing inside handles ISO strings or minor-unit integers directly.

**Message payloads** (events, webhooks) use the same formats, so a consumer handling both the API and events parses money and time once. See [messaging-and-events](./messaging-and-events.md) and [webhooks](./webhooks.md).

**Small projects.** Typed request and response definitions, the formats table and consistent collection shape are the whole requirement. No hand-written OpenAPI is needed for an internal API with one co-deployed client; turn on the framework's generated document if it has one.

## 6. Decision Criteria

```text
Envelope or not?
├─ Does the project already use one consistently?            → keep it everywhere.
├─ Does it follow a specification that prescribes one?       → follow the specification.
└─ Otherwise → no envelope for single resources;
               an object with `items` + pagination metadata for collections;
               the standard error body for errors.
```

```text
Embed or reference a related object?
├─ Is it part of the same aggregate and always shown together (order lines)?  → embed.
├─ Is it a separate resource that most clients need a few fields of (product name on a line)?
│                                                           → embed those few fields, plus the ID.
└─ Is it a separate resource needed only sometimes?         → ID only; client fetches it.
```

```text
Boolean or enum?
└─ Could a third state ever exist (pending / approved / rejected)?  → enum now.
```

```text
Minor units or decimal string for money?
├─ Fixed, standard currencies and integer arithmetic in clients → integer minor units (default).
└─ Arbitrary precision, unit prices with sub-cent fractions, or crypto-like scales → decimal string.
Pick one per API.
```

## 7. Recommended Examples

```json
{
  "id": "ord_5501",
  "status": "paid",
  "placedAt": "2026-03-02T14:05:11Z",
  "shippedAt": null,
  "requestedDeliveryDate": "2026-03-06",
  "customerId": "cus_204",
  "lines": [
    {
      "productId": "prd_81",
      "productName": "Stoneware mug",
      "quantity": 2,
      "unitPrice": { "amountMinor": 1000, "currency": "EUR" },
      "lineTotal": { "amountMinor": 2000, "currency": "EUR" }
    }
  ],
  "discount": { "amountMinor": 200, "currency": "EUR" },
  "total": { "amountMinor": 2160, "currency": "EUR" },
  "isGift": false
}
```

A single order: no wrapper, opaque string IDs, UTC instants, a calendar date without time, money as minor units with currency, `shippedAt` explicitly `null`.

```json
{
  "items": [
    { "id": "ord_5501", "status": "paid", "placedAt": "2026-03-02T14:05:11Z", "total": { "amountMinor": 2160, "currency": "EUR" } }
  ],
  "nextCursor": "b3JkXzU1MDA"
}
```

A collection: an object at the top level. The exact pagination fields are defined in [pagination-filtering-sorting](../05-data-and-persistence/pagination-filtering-sorting.md).

```ts
// Correct: request and response types differ; conversions happen in the mapper.
export interface MoneyDto { amountMinor: number; currency: string; }

export interface UpdateShippingAddressRequest {     // PATCH: absent = unchanged, null = clear
  recipientName?: string;
  line1?: string;
  line2?: string | null;
  postalCode?: string;
  countryCode?: string;                              // ISO 3166-1 alpha-2
}

export interface ShipmentResponse {
  id: string;
  orderId: string;
  status: 'pending' | 'dispatched' | 'delivered' | 'returned';
  carrier: string | null;                            // null until dispatched
  trackingNumber: string | null;
  dispatchedAt: string | null;                       // RFC 3339 UTC
}

export function toMoneyDto(money: Money): MoneyDto {
  return { amountMinor: money.amountMinor, currency: money.currency };
}
```

```yaml
# Correct: the OpenAPI schema states required and nullable explicitly (CONTR-04, CONTR-08).
ShipmentResponse:
  type: object
  required: [id, orderId, status, carrier, trackingNumber, dispatchedAt]
  properties:
    id: { type: string }
    orderId: { type: string }
    status: { type: string, enum: [pending, dispatched, delivered, returned], description: "Extensible; tolerate unknown values." }
    carrier: { type: [string, "null"] }
    trackingNumber: { type: [string, "null"] }
    dispatchedAt: { type: [string, "null"], format: date-time }
```

## 8. Anti-Patterns

```json
{
  "success": true,
  "data": {
    "ID": 5501,
    "order_status": 2,
    "created": "02/03/2026 15:05",
    "ship_date": "",
    "Total": 21.6,
    "lines": null,
    "customer": { "id": 204, "email": "ana@example.com", "password_hash": "$2b$12$…", "is_fraud_suspect": false }
  },
  "error": null
}
```

Incorrect on almost every rule: a status envelope; numeric ID; mixed casing; internal status number; an ambiguous local date; an empty string standing for "no value"; floating-point money with no currency; `null` for an empty collection; an embedded entity with internal and secret fields (CONTR-01, 02, 03, 06, 10).

```ts
// Incorrect: polymorphic field and changed meaning (CONTR-11, CONTR-12).
interface OrderResponse {
  discount: number | false | { code: string; amount: number };   // three types in one field
  total: number;                                                  // was cents last month, euros now
}
```

Other anti-patterns:

- **One DTO for everything.** `OrderDto` used for create, update, list and detail, with most fields optional and none trustworthy.
- **Unverified documentation.** An OpenAPI file edited by hand that last matched the code two releases ago (CONTR-08).
- **Bare arrays.** `GET /orders` → `[ … ]`; pagination can never be added compatibly (CONTR-05).
- **Sometimes-null collections.** `lines: null` in one path, `[]` in another.
- **Local time on the wire.** Server time zone leaking into payloads.
- **Display strings as data.** `"total": "€21.60"` with no machine-readable value.
- **Client-settable server fields.** `status` or `total` accepted in a create request.
- **Duplicated identifiers** in path and body that are allowed to disagree.

## 9. Exceptions

- **Existing published formats.** An API already returning, for example, numeric IDs or snake_case keeps doing so; changing them is a breaking change. New fields follow the existing style of that API, so it stays internally consistent.
- **External standards.** When implementing a standard payload (a payment scheme message, a feed format, a partner's schema), follow the standard at that endpoint.
- **Non-JSON content.** File downloads, CSV exports and binary uploads use the appropriate media type; these rules cover their metadata only.
- **Performance-critical internal APIs** may use a compact binary format with a schema; the semantic rules (UTC, money with currency, explicit nullability) still apply.

When deviating, name the rule ID and the reason in the change description, and record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] Every new operation has its own request and response types; server-controlled fields are not in request types.
- [ ] Dates are RFC 3339 UTC (or `YYYY-MM-DD`), money has an amount in minor units or a decimal string plus currency, IDs are strings.
- [ ] Each field's required, optional or nullable status is declared in the type and the contract document, and matches what the code returns.
- [ ] Every response is a top-level object; collections use the shared `items` + pagination shape; empty collections are `[]`.
- [ ] Field naming and enum style match the rest of the API.
- [ ] Responses are built by explicit mappers and contain no internal or sensitive fields.
- [ ] No existing field changed type or meaning.
- [ ] `PATCH` handling of absent versus `null` is implemented and tested.
- [ ] Errors use the standard error body.
- [ ] Where a contract document is required, it was regenerated or updated and the CI check that ties it to the implementation passes.
