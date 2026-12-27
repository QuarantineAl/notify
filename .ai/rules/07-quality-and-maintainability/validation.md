# Validation

> Scope: the three layers of validation (input shape at the boundary, application rules that need state, domain invariants), how to keep each rule in one place, and the validator component that does the first layer. Validation as a security control is in input-validation.
> Rule ID prefix: `VALID`
> Related: [controllers](../03-components-and-responsibilities/controllers.md), [input-validation](../08-security/input-validation.md), [error-handling](./error-handling.md), [entities-and-models](../03-components-and-responsibilities/entities-and-models.md), [dto-and-data-transfer](../03-components-and-responsibilities/dto-and-data-transfer.md), [request-response-contracts](../06-api-and-integration/request-response-contracts.md), [database-design](../05-data-and-persistence/database-design.md)

## At a glance

- **VALID-01, VALID-05** Validate the shape of all outside data (body, query, path, headers, messages, webhooks, files, CLI args, provider responses) at the boundary before use. The server validates everything, whatever the client did.
- **VALID-02** Report all failing fields at once, each with a field path and stable reason code, in the project's error shape.
- **VALID-03, VALID-07** The code owning an object's state changes enforces its invariants (entity or value object, or the single service function in small CRUD). Entities never query a database or call a service to validate.
- **VALID-04** Back a rule that concurrent requests can break (unique email, stock, one active cart) with a database constraint, lock or atomic conditional update.
- **VALID-06** Decide deliberately for unknown fields: reject or drop. Never pass them on to persistence.
- **VALID-08, VALID-09** Input validators do no I/O and hold no state- or policy-dependent business rules. No rule copied independently across layers; a boundary mirror of an invariant derives from the domain or stays trivial.
- **VALID-10** Never change the meaning of input (truncate, clamp, replace). Meaning-preserving normalisation (trim, lower-case email) happens before validation.
- **VALID-11** Bound every input: string and array length, numeric ranges, nesting depth, page size.
- **VALID-12** Never echo sensitive input values (passwords, tokens, card numbers) in validation messages or logs. Name the field and the rule.

## 1. Purpose

"Validation" covers three different questions: is this input well formed, is this operation allowed given the current state of the system, and would this change leave a business object in an impossible state. This file says which layer answers which question, so that every rule has one owner, nothing is checked four times, and nothing is checked zero times. It applies to every project; small projects use fewer layers (section 6).

## 2. Core Principles

- **Three questions, three places.** Shape is checked where data enters. State-dependent rules are checked where state is available. Invariants are checked by the object that owns them. A rule in the wrong place is either unreachable from some entry point or needs data it should not have.
- **A rule has one owner.** The same rule written in the request validator, the service and the entity will be changed in one place and forgotten in the others.
- **Validate once, then trust the type.** After the boundary has turned raw input into a typed command, inner code does not re-check that the email is a string. Types carry the proof.
- **The domain protects itself.** An entity cannot assume every caller validated; a job, a migration script or a second endpoint will call it one day without the request validator in front.
- **The database is the last line for integrity.** A check done in code can lose a race; a constraint cannot.

## 3. Mandatory Rules

**MUST**

- **VALID-01** Every piece of data that crosses into the application from outside (HTTP body, query, path, headers, message payload, webhook, file, CLI argument, third-party API response) MUST be validated for shape at the boundary before any application code uses it, because everything after the boundary assumes typed, well-formed data and will fail in obscure ways, or unsafely, without it.
- **VALID-02** Input validation MUST report all failing fields in one response, each with a field path, a stable machine-readable reason code and a human-readable message, translated to the project's error shape by the central error handler (see [error-handling](./error-handling.md), ERR-03 and ERR-08), because a form that reveals one error per submission wastes the user's time, and clients need the path and code to show the message next to the field without parsing free text.
- **VALID-03** A rule that must always hold for a business object (an order has at least one line, a quantity is positive, a shipped order cannot be cancelled) MUST be enforced by the code that owns that object's state changes, so that no caller (a job, a consumer, an import, another use case) can bypass it. A validator is never the only place it is enforced. In a project with a domain model, that is the entity or value object; in a small CRUD project, it is the single service function that performs the change.
- **VALID-04** A rule that depends on other stored data and can be broken by two concurrent requests (unique email, stock not below zero, one active cart per customer) MUST be backed by a database constraint, lock or atomic conditional update, in addition to any earlier check, because a check-then-write in application code has a gap between the check and the write.
- **VALID-05** The server MUST validate everything itself, whatever the client validated, because client-side validation is a convenience for the user and is trivially bypassed.
- **VALID-06** The boundary MUST work from an allow-list: it accepts the fields and values it knows, and decides deliberately what happens to fields it does not know, rejecting the request or dropping them. They are never passed on to persistence, because that lets a caller set fields the endpoint never meant to expose (mass assignment; see [input-validation](../08-security/input-validation.md)).
- **VALID-11** A validator MUST bound every input: maximum string length, maximum array length, numeric ranges, maximum nesting and page size, because a missing upper limit is a denial-of-service and storage-abuse vector (a 10 MB "name", an order with a million lines).

**MUST NOT**

- **VALID-07** Entities and value objects MUST NOT query a database or call a service to validate themselves, because the domain then depends on infrastructure and cannot be tested or reasoned about alone. State-dependent rules live in the application layer or a domain service that is handed the data.
- **VALID-08** Input validators MUST NOT perform I/O (database queries, HTTP calls, file reads), depend on application state, or contain business rules that need state or policy (credit limits, stock, pricing, permissions), because those rules then run only for that one entry point and are skipped by jobs, imports and other endpoints, and a stateful check there is slow and racy ("email is unique" is still violated by a concurrent request).
- **VALID-09** The same rule MUST NOT be implemented in more than one layer as an independent copy. The one allowed overlap is a cheap shape check at the boundary that mirrors a domain invariant for a better error message; in that case the domain is the owner and the boundary check must be derived from it or kept trivially simple. Independent copies drift, and then the API accepts what the domain rejects with a 500.
- **VALID-10** Validation MUST NOT silently change the meaning of input (truncating a too-long name, clamping a quantity, replacing an invalid date with today), because the caller is told the request succeeded for data it did not send. Normalisation that keeps the meaning (trimming whitespace, lower-casing an email, Unicode normalisation) is allowed and is done before validation.
- **VALID-12** Validation messages and logs MUST NOT echo sensitive input values (passwords, tokens, card numbers), because error responses and logs are widely readable. Name the field and the rule, not the value.

**SHOULD**

- The boundary SHOULD turn raw input into a typed command or DTO in the same step that validates it, so code after the boundary receives `PlaceOrderCommand`, not `unknown`.
- Constrained values that appear in many places (`Money`, `EmailAddress`, `Quantity`, `Sku`) SHOULD be value objects that cannot be constructed invalid, in medium and larger projects.
- Shape rules SHOULD be declared with the project's schema or validation library, not hand-written `if` chains. One library per project, and one schema per input shape, beside the DTO it produces.
- Cross-field rules that need only the request SHOULD be in the validator (`endDate` after `startDate`, exactly one of `email` or `phone`).
- A format rule shared by several inputs (a postal code, an SKU pattern) SHOULD be defined once and reused, or become a value object if the domain also needs it.
- When the API has an OpenAPI or schema document, input rules SHOULD be generated from it or it from them, so the documented contract and the enforced one cannot differ (see [request-response-contracts](../06-api-and-integration/request-response-contracts.md)).

**SHOULD NOT**

- Inner layers SHOULD NOT re-validate shape that the boundary already guarantees through the type (defensive null checks on a non-nullable field of a validated command).
- A separate validator class SHOULD NOT be created where the framework already validates from the DTO definition, or for an input of one or two primitives that the route already constrains (an ID in the path).
- A project SHOULD NOT validate data it reads from its own database on every read. Guard at write time and with constraints.

**MAY**

- A client MAY duplicate shape rules for instant feedback. This is the accepted exception to "one owner", because the server stays authoritative (VALID-05).
- A small CRUD project MAY keep all its rules in the request validator plus database constraints, when the conditions in section 6 hold.
- Schemas MAY be shared between client and server in a full-stack TypeScript project when both import them from one place.
- The schema-validation step MAY run as a pipeline behaviour for non-HTTP entry points (consumers, CLI), so every entry point is covered.

## 4. Responsibilities

| | **1. Input validation** | **2. Application validation** | **3. Domain invariants** |
| --- | --- | --- | --- |
| Question | Is this request well formed? | Is this operation allowed right now, for this caller? | Would this leave the object in an impossible state? |
| Needs | Only the input itself | Stored state, the current user, other services | Only the object's own data (and what is passed in) |
| Examples | `quantity` is an integer ≥ 1; `email` looks like an email; `currency` is a known code; `lines` is a non-empty array; string lengths; date format | Customer exists and is active; product is on sale; coupon not used before by this customer; email not already registered; enough stock | Order total equals the sum of its lines; an order has at least one line; shipped orders cannot be cancelled; money amounts are not negative |
| Lives in | Boundary: request validator / schema, message schema | Use case / application service; database constraints for races | Entity and value object constructors and methods |
| On failure | 400 with field list | 404, 409 or 422 with a code | Domain error → 422 (or 500 if it means a bug got through) |
| Depends on | Nothing internal | Repositories, gateways | Nothing outside the domain |

What validation is not responsible for: authorisation decisions ([authorization](../08-security/authorization.md)), output encoding and injection defence ([input-validation](../08-security/input-validation.md)), and the HTTP translation of failures ([error-handling](./error-handling.md)).

## 5. Implementation Guidelines

**Deciding the layer.** Ask of each rule: "what do I need to know to evaluate it?"

- Only the request → layer 1.
- Something stored, or who is asking → layer 2.
- Only the object and its own rules, and it must hold no matter who calls → layer 3.

**The validator component.** The schema, annotated DTO or class that does layer 1. It turns untyped input into a typed, normalised value, or fails with all field errors.

- *It may depend on* the schema library, the DTO type it produces, shared format definitions, value-object parsers and static limits. Never on repositories, services, use cases or the request context beyond the data it checks.
- *Naming:* after the input, never the entity alone: `placeOrderRequestSchema`, `parsePlaceOrderRequest(raw)` or `PlaceOrderValidator`, not `OrderValidator`. The error is a `ValidationError` with `fields: Array<{ path, code, message }>`.
- *Location:* the DTO's file or next to it, so the two cannot drift (`src/orders/place-order.request.ts`; `modules/orders/api/place-order.request.ts` in a layered module).
- *Where it runs:* in the framework's binding step if it has one (pipe, form request, model binder), otherwise as the first line of the controller action, consumer or command. Never inside the use case, and never "later, when the value is used".
- *Value objects:* when one owns a format (`EmailAddress.parse`), the validator calls it or shares its pattern, so the format has one definition.
- *Codes:* stable per rule (`required`, `too_long`, `invalid_format`, `out_of_range`, `unknown_field`), so clients can translate them. The response shape is in [request-response-contracts](../06-api-and-integration/request-response-contracts.md).

**Avoiding duplication.**

1. Write the rule once in its owner layer.
2. If the rule is a domain invariant and you also want a friendly field error at the boundary, either construct the value object in the boundary mapper and convert its error into a field error, or keep a one-line mirror (`quantity ≥ 1`) and accept that the domain is the authority.
3. Share constants, not logic: `MAX_ORDER_LINES` is defined in the domain and referenced by the schema.
4. Never copy a state-dependent rule to the client or the validator "to save a round trip".

**Order of checks in a request.** Parse → shape validation → authentication → authorisation → load state → application rules → domain operation (invariants) → persist (constraints). Cheap, stateless checks come first so invalid requests cost little.

**Error reporting.** Layer 1 collects every failure and returns them together. Layers 2 and 3 stop at the first failure, because later checks usually depend on earlier ones being true.

**Data from other systems.** A provider's response and a consumed message are external input: validate their shape in the adapter or consumer before mapping to internal types (VALID-01). A broken partner payload then fails at the edge with a clear error, not deep inside with `undefined`.

**Database constraints.** `NOT NULL`, `UNIQUE`, foreign keys and `CHECK` constraints back up layers 2 and 3. The repository adapter translates a constraint violation into a `ConflictError` or domain error so it does not surface as a 500. Schema guidance is in [database-design](../05-data-and-persistence/database-design.md).

## 6. Decision Criteria

```text
Where does this rule go?
Can it be decided from the request alone?
├─ yes → Is it about format, type, range, required, length?
│        ├─ yes → input validation (layer 1). Stop.
│        └─ no (it is business policy, e.g. "max 50 lines per order")
│                → domain owns it; boundary may mirror it using the same constant.
└─ no  → Does it need stored state or the caller's identity?
         ├─ yes → application layer (layer 2). Can two requests race on it?
         │        ├─ yes → add a constraint / atomic update (VALID-04).
         │        └─ no  → the check in the use case is enough.
         └─ no  → it is an invariant of one object → entity / value object (layer 3).
```

How many layers a project needs:

| Project | Layers in practice |
| --- | --- |
| **Small**, CRUD, no domain model | Request validator + database constraints. A handful of state rules in the service function. No value objects, no separate domain validation classes |
| **Medium** | All three, with value objects for the few types used everywhere (`Money`, `EmailAddress`) |
| **Large / complex domain** | All three; invariants in aggregates; application rules in use cases; boundary schemas derived from the contract |

Do not introduce a "validation service", a rules engine or a specification framework for rules that fit in an `if`. See [specification-pattern](../04-design-patterns/specification-pattern.md) for when that pattern earns its place.

## 7. Recommended Examples

```ts
// Correct: layer 1. Shape only, all errors collected, typed command out.
// `schema` stands for the project's validation library.
const placeOrderSchema = schema.object({
  customerId: schema.uuid(),
  lines: schema.array(
    schema.object({
      productId: schema.uuid(),
      quantity: schema.integer().min(1).max(MAX_QUANTITY_PER_LINE),
    }),
  ).min(1).max(MAX_ORDER_LINES),
  shippingAddressId: schema.uuid(),
  couponCode: schema.string().trim().maxLength(32).optional(),
}).rejectUnknownFields();

export type PlaceOrderCommand = InferType<typeof placeOrderSchema>;

export function parsePlaceOrder(raw: unknown): PlaceOrderCommand {
  const result = placeOrderSchema.safeParse(raw);
  if (!result.success) throw ValidationError.fromIssues(result.issues);   // every field, structured (VALID-02)
  return result.data;
}
```

```ts
// Correct: layer 2. Rules that need state, in the use case.
class PlaceOrder {
  async execute(command: PlaceOrderCommand): Promise<OrderId> {
    const customer = await this.customers.findById(command.customerId);
    if (!customer) throw new NotFoundError('customer.not_found', 'Customer does not exist.');
    if (!customer.isActive) throw new DomainError('customer.inactive', 'Customer account is suspended.');

    const products = await this.products.findByIds(command.lines.map((l) => l.productId));
    const order = Order.place(customer.id, toOrderLines(command.lines, products), this.clock.now());

    // Race-safe: the conditional update fails if stock ran out since we read it (VALID-04).
    await this.inventory.reserve(order.lines);
    await this.orders.save(order);
    return order.id;
  }
}
```

```ts
// Correct: layer 3. The entity cannot be created or changed into an invalid state.
class Order {
  static place(customerId: CustomerId, lines: OrderLine[], now: Date): Order {
    if (lines.length === 0) throw new DomainError('order.empty', 'An order needs at least one line.');
    if (lines.length > MAX_ORDER_LINES) throw new DomainError('order.too_many_lines', `An order has at most ${MAX_ORDER_LINES} lines.`);
    return new Order(OrderId.generate(), customerId, lines, 'placed', now);
  }
}

class Quantity {
  private constructor(readonly value: number) {}
  static of(value: number): Quantity {
    if (!Number.isInteger(value) || value < 1) throw new DomainError('quantity.invalid', 'Quantity must be a whole number of at least 1.');
    return new Quantity(value);
  }
}
```

`MAX_ORDER_LINES` is defined once in the domain and referenced by the schema: one owner, one mirror.

## 8. Anti-Patterns

```ts
// Incorrect: business rules that need state inside the input validator (VALID-08).
const placeOrderSchema = schema.object({
  customerId: schema.uuid().refine(async (id) => (await db.customers.count({ id })) === 1),
  couponCode: schema.string().refine(async (code) => !(await db.coupons.isUsed(code))),
});
```

An order created by the subscription-renewal job never passes through this schema, so the coupon rule does not apply to it. Move both checks to the use case.

```ts
// Incorrect: the same rule copied into three layers (VALID-09).
// validator:   quantity: schema.integer().min(1).max(100)
// service:     if (line.quantity < 1 || line.quantity > 99) throw ...
// entity:      if (quantity <= 0 || quantity > 100) throw ...
```

The copies already disagree (99 against 100). Keep the invariant in `Quantity`, and let the schema reference the same constant.

```ts
// Incorrect: check-then-write with no constraint (VALID-04).
if (await customers.existsByEmail(email)) throw new ConflictError('customer.email_taken', 'Email already registered.');
await customers.insert({ email, name });
```

Two simultaneous sign-ups both pass the check. Keep the check for the friendly message, add a unique index, and translate the constraint violation to the same `ConflictError`.

```ts
// Incorrect: entity reaching into infrastructure (VALID-07).
class Customer {
  async changeEmail(email: string) {
    if (await customerRepository.existsByEmail(email)) throw new Error('taken');
    this.email = email;
  }
}
```

```ts
// Incorrect: no bounds, unknown fields pass (VALID-06, VALID-11).
const productSchema = schema.object({ name: schema.string(), tags: schema.array(schema.string()) }).passthrough();
await db.products.insert(productSchema.parse(body));   // { name: 'x'.repeat(5e6), isFeatured: true, price: 0 }
```

Other anti-patterns:

- **Anemic trust.** Entities with public setters and all rules in the controller; any other caller can produce invalid data.
- **Validation in the controller body.** Twenty lines of `if (!req.body.x)` per action instead of a declared schema.
- **A boolean `isValid()`.** The raw input carries on afterwards and the type records nothing. Parse, and return the typed value.
- **First-error-only.** Returning one field error at a time (VALID-02).
- **Silent fixing.** Clamping `quantity: -3` to `1` (VALID-10).
- **Stringly-typed core.** Passing raw strings for money and IDs through every layer and re-validating them in each.
- **Re-validating your own database.** Running the full input schema over rows on every read.

## 9. Exceptions

- **Client-side mirror.** Shape rules repeated in a frontend for immediate feedback (see MAY). The server remains authoritative.
- **Framework validators that look things up.** Some frameworks offer "exists" or "unique" rules that query the database. They are acceptable for early, friendly feedback when the use case or a database constraint still enforces the rule (VALID-04, VALID-08) and the technology file permits the idiom.
- **Streaming and very large uploads** are validated incrementally: size limits first, then content; see [input-validation](../08-security/input-validation.md).
- **Bulk imports.** An import may validate rows in a dedicated pass and collect errors per row, calling the same domain rules as the single-item path. It must not bypass invariants for speed.
- **Trusted internal callers.** A call between two modules of the same process, passing an already-validated typed command, does not re-run shape validation. A call across a network boundary is not trusted, even between your own services.
- **Legacy data.** When existing rows violate a new invariant, enforce the rule on writes and record the cleanup as debt (see [technical-debt](./technical-debt.md)); do not weaken the invariant.

When deviating, name the rule ID and the reason in the change description.

## 10. Verification Checklist

- [ ] Every new external input (endpoint, message, webhook, file, provider response) has a declared shape check at its boundary.
- [ ] A request with several invalid fields returns all of them, with field paths and codes, in the standard error shape.
- [ ] Unknown fields are rejected or dropped, and a test shows a field such as `status` or `role` cannot be set through an endpoint that does not declare it.
- [ ] Each new rule exists in exactly one owner layer; any boundary mirror uses the same constant.
- [ ] No input validator performs database or service lookups for business rules.
- [ ] No entity or value object calls a repository or service.
- [ ] Each rule that two concurrent requests could break has a constraint, lock or atomic update, and the violation is translated to a 409 or 422, not a 500.
- [ ] Invariants hold when the entity is used without the HTTP layer: a unit test calls the entity directly with invalid data and gets a domain error.
- [ ] Validation never changes the meaning of input.
- [ ] Every string, array, number and page size has an upper bound, and no error message or log repeats a sensitive value.
- [ ] Tests cover valid input, each boundary, a missing required field and an unknown field.
- [ ] For a small project: no validation classes, value objects or rule engines were added beyond what section 6 allows.
