# DTOs and Data Transfer

> Scope: data transfer objects: the shapes that carry data across a boundary (API requests and responses, use case inputs and outputs, messages, module APIs), and who maps them. API contract design and versioning are in 06-api-and-integration.
> Rule ID prefix: `DTO`
> Related: [controllers](./controllers.md), [entities-and-models](./entities-and-models.md), [validation](../07-quality-and-maintainability/validation.md), [services-and-use-cases](./services-and-use-cases.md), [request-response-contracts](../06-api-and-integration/request-response-contracts.md), [api-versioning](../06-api-and-integration/api-versioning.md), [data-protection](../08-security/data-protection.md)

## At a glance

- **DTO-01, DTO-03** Data leaving through an external boundary is an explicit DTO or selected fields, never a serialised entity or ORM model. Response shapes are allow-lists that leave sensitive fields out by construction.
- **DTO-02** Bind external input to an explicit input DTO listing only client-settable fields. Never bind it directly onto an entity or ORM model (mass assignment).
- **DTO-04** A published external DTO changes only in backward-compatible ways (adding optional fields) within one API or message version.
- **DTO-05** No business logic, persistence calls or service dependencies in a DTO. Trivial derived presentation getters and static mapping functions are allowed.
- **DTO-06** Entities and domain services never depend on API DTOs. The outer layer maps the DTO to domain values.

## 1. Purpose

A DTO is a plain data shape with no behaviour, defined for one boundary. It states exactly what crosses that boundary: what a client may send, what it gets back, what a message contains. DTOs exist so the inside of the application (entities, tables) can change without changing the outside contract, and so that nothing crosses a boundary by accident: not the password hash, not the internal cost price, not a field a client should never be able to set.

This file also guards against the opposite failure: a stack of near-identical DTOs and mappers at every layer of a small application, copying the same five fields four times.

## 2. Core Principles

- **A boundary gets an explicit shape.** What goes over the wire is decided deliberately, field by field, and is stable.
- **External contract and internal model change at different speeds.** A column rename must not break a mobile app released last year.
- **Input and output are different things.** What a client may write is rarely what it may read. Separate request and response shapes prevent mass assignment and leaks.
- **DTOs are dumb.** They carry data. Rules belong to entities, format checks to validators.
- **Map at the boundary, once.** Each boundary crossing has one mapping, owned by the outer side. More DTO layers than boundaries is waste.

## 3. Mandatory Rules

**MUST**

- **DTO-01** Data returned across an external boundary (HTTP response, published message, webhook payload, exported file) MUST be an explicit DTO or explicitly selected set of fields, and MUST NOT be an entity or ORM model serialised as it is, because automatic serialisation exposes every field that exists now or is added later (password hashes, internal flags, cost prices), couples the public contract to the table layout, and can trigger lazy loading or infinite recursion.
- **DTO-02** Data accepted from an external boundary MUST be bound to an explicit input DTO that lists exactly the fields a client may supply, and MUST NOT be bound directly onto an entity or ORM model, because binding arbitrary request fields to a model (mass assignment) lets a client set `isAdmin`, `price`, `status` or `customerId`. See [input-validation](../08-security/input-validation.md).
- **DTO-03** Sensitive fields (credentials, tokens, secrets, internal identifiers of other tenants, personal data beyond the purpose of the endpoint) MUST be left out of DTOs by construction: a response DTO lists what is included, it does not start from the model and remove things, because a deny-list fails open when a new sensitive field is added. See [data-protection](../08-security/data-protection.md).
- **DTO-04** Once published, an external DTO MUST change only in backward-compatible ways (adding optional fields) within one API or message version, because clients you do not control depend on it. Breaking changes follow [api-versioning](../06-api-and-integration/api-versioning.md).

**MUST NOT**

- **DTO-05** A DTO MUST NOT contain business logic, persistence calls or service dependencies, because a DTO is created at the edges, serialised and thrown away; logic placed there is unreachable from the domain and untested. Allowed: trivial derived getters for presentation and static mapping functions.
- **DTO-06** Entities and domain services MUST NOT depend on API DTOs (an entity method taking `PlaceOrderRequest`), because the domain would then change every time the API contract does. The outer layer maps the DTO to domain values and calls the domain with those.

**SHOULD**

- Request and response SHOULD be separate types (`PlaceOrderRequest`, `OrderResponse`), even when they look alike today.
- A DTO SHOULD be immutable after construction and made of primitives, enums, other DTOs and collections of those. Represent money as amount (string or integer minor units) plus currency, dates as ISO 8601 strings; see [request-response-contracts](../06-api-and-integration/request-response-contracts.md).
- Mapping SHOULD be explicit, hand-written functions (`toOrderResponse(order)`) placed next to the DTO. They are greppable, type-checked and break at compile time when a field changes.
- A DTO SHOULD be named for its role at the boundary, not `OrderDTO` for everything (section 5.1).
- Different use cases SHOULD have different DTOs when their fields differ (`OrderSummary` for lists, `OrderResponse` for detail), not one DTO with twenty optional fields.

**SHOULD NOT**

- A project SHOULD NOT add a DTO between two layers that are not separated by a boundary. Inside one module, a use case can return the entity to its own controller, which maps it; a separate "service DTO" that mirrors the entity adds a copy step and nothing else.
- Reflection- or convention-based auto-mappers SHOULD NOT be used for mappings that carry any logic or renaming, because the mapping becomes invisible, fails at runtime, and silently starts exposing new fields. They are tolerable for flat, same-name copies in projects that already use them.
- DTOs SHOULD NOT inherit from each other to share fields across unrelated endpoints; a change for one endpoint then changes the others. Compose (`customer: CustomerSummary`) or repeat the field.
- One DTO type SHOULD NOT be reused for create, update and response with "ignore this field on create" comments.

**MAY**

- In a small CRUD project, the validated request DTO MAY be passed straight to the ORM call and the response MAY be built with an explicit field selection (`select`) instead of a mapper class.
- Internal read paths MAY return DTOs straight from the query (projection) without going through entities.
- Use case inputs MAY be plain parameter objects (`PlaceOrderInput`) defined beside the use case; they are DTOs for the application boundary.

## 4. Responsibilities

| Belongs in a DTO | Does not belong (and where it goes instead) |
| --- | --- |
| Fields that cross the boundary, with their types | Business rules, state transitions → [entities-and-models](./entities-and-models.md) |
| Serialisation hints required by the framework (field names, formats) | Database mapping annotations → the persistence model |
| Declarative format constraints, where the framework attaches them to the DTO (required, length, pattern) | Checks needing the database or business state → use case ([validation](../07-quality-and-maintainability/validation.md)) |
| Documentation of the contract (OpenAPI descriptions) | Calls to services or repositories |
| | Fields "just in case" a client wants them |

**Who maps what**

| Crossing | Mapped by | Example |
| --- | --- | --- |
| HTTP request → use case input | Controller (with the validator) | `PlaceOrderRequest` → `PlaceOrderInput` |
| Use case result → HTTP response | Controller, or a mapper function next to the response DTO | `Order` → `OrderResponse` |
| Entity ↔ persistence model | Repository | `Order` ↔ `OrderRecord` |
| Domain event → integration message | The publisher adapter | `OrderPlaced` → `OrderPlacedMessageV1` |
| External API response → internal type | The adapter for that API | Stripe charge JSON → `PaymentResult` |
| Module A's entity → what module B sees | Module A's public API | `Order` → `OrderSummary` |

The rule of thumb: **the outer side knows the inner side, never the reverse.** A controller may know the entity to map it; the entity does not know the response.

**Dependencies**

| May depend on | Must not depend on |
| --- | --- |
| Primitives, enums, other DTOs | Entities (as fields), ORM models |
| Validation/serialisation annotations of the framework | Services, repositories |
| | Transport objects (request, response) |

**What may depend on a DTO:** the boundary component that owns it (controller, consumer, adapter), its mapper, validators, API clients and tests. Use cases depend on their own input/output types, not on HTTP DTOs. Entities depend on none.

## 5. Implementation Guidelines

### 5.1 Naming

| Role | Name | Avoid |
| --- | --- | --- |
| HTTP request body | `PlaceOrderRequest`, `UpdateShippingAddressRequest` | `OrderDTO`, `OrderInput2`, `OrderData` |
| HTTP response | `OrderResponse`, `OrderSummary` (list item), `OrderDetails` | `OrderDTO`, `OrderOutput`, `OrderVM` mixed with `OrderView` |
| Use case input / output | `PlaceOrderInput` / `PlaceOrderResult`, or `PlaceOrderCommand` | `Params`, `Args`, `Payload` |
| Query parameters | `ListOrdersQuery` | `Filter`, `Options` |
| Message / integration event | `OrderPlacedMessageV1` | `OrderEventDTO` |
| External API shapes | Vendor prefix, kept inside the adapter: `StripeChargeResponse` | Same name as an internal type |

If the project already uses a `Dto` suffix (`PlaceOrderDto`), follow it. See [naming-conventions](../02-code-organization/naming-conventions.md).

### 5.2 Folder location

| Project structure | Location |
| --- | --- |
| Layer-based | `src/dto/place-order.request.ts`, or beside the controller |
| Feature-based | `src/orders/order.dto.ts` or one file per DTO in `src/orders/` |
| Modular, layered module | HTTP DTOs in `modules/orders/api/`; use case inputs beside the use case in `application/`; module-public DTOs exported from the module's `index` |

Mapper functions live in the same file as the DTO they produce, or in a sibling `order.mapper.ts`.

### 5.3 How many DTOs

Count the boundaries, not the layers:

- **Small CRUD project**: request DTO in, response DTO out. Two shapes per endpoint, often with the ORM `select` acting as the mapper.
- **Medium, with use cases**: request DTO → use case input (often the same fields plus the caller's identity) → entity → response DTO. The use case input may be the validated request type when it carries no HTTP concepts and the project accepts it.
- **Modular / Clean Architecture module**: add the persistence model ↔ entity mapping in the repository, and module-public DTOs for other modules.

If two adjacent shapes have identical fields and nothing separates the layers (same module, same deployable, changed together), use one.

## 6. Decision Criteria

**When to introduce a DTO:**

- Data leaves or enters the process (HTTP, message, file, external API). → Always (DTO-01, DTO-02).
- Data crosses a module's public API. → Yes: the module exposes DTOs, not entities ([modular-monolith](../01-architecture/modular-monolith.md), MODMON-04).
- A use case takes more than two or three parameters. → An input object.
- A read needs a different shape from the entity (lists, joins, aggregates). → A projection DTO straight from the query.

**When not to:**

- Between a use case and a repository in the same module. → Pass the entity.
- Between two classes in the same layer. → Pass the domain object.
- A second DTO identical to the first, "for the service layer". → No.
- A mapper class, interface and DI registration for a five-field copy. → A function.

## 7. Recommended Examples

```ts
// Correct: api/order.dto.ts
export interface PlaceOrderRequest {
  lines: Array<{ productId: string; quantity: number }>;
  shippingAddress: AddressDto;
  // no customerId: it comes from the authenticated context
  // no status, no total: the client cannot set them
}

export interface OrderResponse {
  id: string;
  status: "pending" | "paid" | "shipped" | "cancelled";
  lines: Array<{ productId: string; productName: string; quantity: number; unitPrice: MoneyDto }>;
  total: MoneyDto;
  placedAt: string; // ISO 8601
}

export interface MoneyDto { amount: string; currency: string }  // "49.90", "EUR"

export function toOrderResponse(order: Order): OrderResponse {
  return {
    id: order.id,
    status: order.status,
    lines: order.lines.map((l) => ({
      productId: l.productId,
      productName: l.productName,
      quantity: l.quantity,
      unitPrice: toMoneyDto(l.unitPrice),
    })),
    total: toMoneyDto(order.total()),
    placedAt: order.placedAt.toISOString(),
  };
}
```

The request lists only what a client may send. The response is an allow-list: a new internal field on `Order` (say `fraudScore`) does not reach clients unless someone adds it here on purpose. The mapping is a plain function that fails to compile if `Order` changes.

```ts
// Correct for a small project: the select is the mapper
const customer = await db.customer.findUniqueOrThrow({
  where: { id },
  select: { id: true, name: true, email: true, createdAt: true },   // passwordHash is never read
});
return ok(customer);
```

## 8. Anti-Patterns

```ts
// Incorrect: entity straight out, request straight in (DTO-01, DTO-02)
async show(req: HttpRequest) {
  return ok(await this.db.customer.findUnique({ where: { id: req.params.id } }));
  // → { id, email, passwordHash, resetToken, isAdmin, internalNotes, … }
}

async update(req: HttpRequest) {
  await this.db.customer.update({ where: { id: req.params.id }, data: req.body });
  // client sends { "isAdmin": true, "creditLimit": 1000000 }
}
```

The first leaks credentials; the second is a privilege escalation. Both are also contracts that change with every migration.

```ts
// Incorrect: deny-list response (DTO-03)
const { passwordHash, ...safe } = customer;
return ok(safe);            // resetToken, added last month, is now public
```

```ts
// Incorrect: DTO with behaviour and dependencies (DTO-05)
export class PlaceOrderDto {
  constructor(private readonly products: ProductRepository) {}
  async calculateTotal() { /* loads products, applies discounts */ }
  async save() { /* … */ }
}
```

```ts
// Incorrect: four identical shapes for one five-field record
CreateCategoryRequest → CreateCategoryCommand → CategoryServiceDto → CategoryEntity → CategoryModel → CategoryResponse
// plus CategoryRequestMapper, CategoryCommandMapper, CategoryEntityMapper, CategoryResponseMapper
```

A product category has a name and a parent. One request shape, the ORM model and one response shape are enough.

Other shapes to avoid: one `OrderDTO` with every field optional used for create, update, list and detail; an entity method `Order.fromRequest(req: PlaceOrderRequest)` (DTO-06); response DTOs that nest full entities of other aggregates and so expose them too.

## 9. Exceptions

- **Internal tools and prototypes** with no external clients may return selected ORM fields directly, provided DTO-03 holds (explicit selection) and input is still bound to an allow-list (DTO-02). DTO-02 and DTO-03 have no exceptions for convenience, because they are security rules.
- **Framework resource/serialiser classes** (Laravel API Resources, DRF-style serialisers, Jackson views, NestJS serialisation with explicit expose) are DTO mechanisms; use them the allow-list way.
- **Serializer deny-lists are not DTOs.** Hiding fields on the model (`$hidden`, `@JsonIgnore`, an exclude list) does not satisfy DTO-03, because every new column is exposed until someone remembers to hide it.
- **GraphQL** types are the DTOs; resolvers map. The same allow-list principle applies.
- **Server-rendered views and Server Components** may receive entities or query results inside the server boundary; what is serialised to the browser is still an explicit shape. See the Next.js files.
- **Generated clients/contracts** (OpenAPI, protobuf): the generated types are the DTOs; do not hand-write duplicates.

When deviating, name the DTO rule and the reason; record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] No endpoint, message or export serialises an entity or ORM model directly.
- [ ] Every input is bound to a type that lists only client-settable fields; identity, status, prices and ownership are not among them unless intended.
- [ ] Response shapes are allow-lists; I checked the output for secrets and personal data that the endpoint does not need.
- [ ] Request and response are separate types.
- [ ] Changes to an existing external DTO are additive and optional, or go through versioning.
- [ ] DTOs have no logic and no dependencies; entities do not import API DTOs.
- [ ] Each boundary crossing has exactly one mapping, owned by the outer side.
- [ ] I did not add a DTO or mapper between layers that have no boundary between them.
- [ ] Money and dates use the project's contract formats.
