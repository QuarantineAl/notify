# API Versioning

> Scope: what counts as a breaking change to an API or message contract, how to evolve without breaking, which versioning strategy fits when, and how to deprecate and remove; contract formats are in request-response-contracts.md.
> Rule ID prefix: `APIV`
> Related: [api-design](./api-design.md), [request-response-contracts](./request-response-contracts.md), [rest-conventions](./rest-conventions.md), [messaging-and-events](./messaging-and-events.md), [webhooks](./webhooks.md), [documentation](../07-quality-and-maintainability/documentation.md), [migrations](../05-data-and-persistence/migrations.md), [deployment](../11-devops-and-delivery/deployment.md)

## At a glance

- **APIV-01, APIV-07** Never release a breaking change in place to a contract with consumers outside the provider's deployable: add a new version or an additive change beside the old, kept through deprecation. Never break a released version under its identifier.
- **APIV-02** Classify every change to an existing contract as breaking or not using the section 4 table, and state it in the change description.
- **APIV-03, APIV-06** An API with external consumers has a visible versioning scheme from its first release, and a documented compatibility policy saying which changes come without notice and what consumers must tolerate.
- **APIV-04** Deprecate by section 5: mark the contract, announce a removal date, signal at runtime (`Deprecation`, `Sunset`), measure use, remove only after the date and once use stopped or consumers were contacted.
- **APIV-05** Every supported version has automated tests for as long as it is supported.
- **APIV-08, APIV-09** No new version for a non-breaking change. Never version by copying the codebase or service: versions share application and domain code and differ only in thin boundary adapters.
- **Default:** Evolve additively (expand and contract) and avoid a new version. When one is needed, use a URL path major version (`/v1`).

## 1. Purpose

Consumers of an API upgrade on their own schedule, or never: a mobile app version stays installed for years, a partner's integration is touched once. Versioning is how a provider changes its API without breaking them. This file defines what "breaking" means, how to avoid needing a new version, which scheme to use when one is needed, and how to retire the old one. It applies to HTTP APIs, published events and webhooks. An API whose only client is built and deployed together with it needs almost none of this (section 6).

## 2. Core Principles

- **The best version is the one you never have to create.** Every live version is code to maintain, test and secure. Evolve compatibly first; version only when a break is unavoidable.
- **Breaking is defined by the consumer, not the provider.** If a reasonable existing client would stop working or silently misbehave, the change is breaking, however small it looks in the diff.
- **Consumers must be told, given time, and given a path.** A removal without notice is an outage you caused in someone else's system.
- **Versions are for contracts, not for code.** A version number says "this contract is stable". It is not a release counter and does not change with every deployment.
- **Old and new must run side by side.** During any transition both contracts are served by the same running system, including during a rolling deployment.

## 3. Mandatory Rules

**MUST**

- **APIV-01** A breaking change (section 4) to a contract that has consumers outside the provider's own deployable MUST NOT be released in place. It MUST be introduced as a new version, or as an additive change beside the old behaviour, with the old one kept working through a deprecation period, because existing consumers cannot change at the moment the provider deploys.
- **APIV-02** Before changing an existing contract, the change MUST be classified as breaking or non-breaking using the table in section 4, and the classification stated in the change description, because most accidental breaks come from changes nobody stopped to classify.
- **APIV-03** An API with external consumers MUST have its versioning scheme chosen and visible from the first release (even if only `v1` ever exists), because adding a version indicator later is itself a breaking change for the unversioned clients.
- **APIV-04** Deprecating an operation, field or version MUST follow the process in section 5: mark it in the contract document, announce it with a removal date, signal it at runtime, measure remaining use, and remove only after the date and after use has stopped or the consumers have been contacted. Removing something that is still called breaks production systems.
- **APIV-05** Every supported version MUST be covered by automated tests for as long as it is supported, because an old version that nobody tests breaks silently when shared code changes.
- **APIV-06** The provider MUST document its compatibility policy for consumers: which changes can happen without notice (new optional fields, new enum values, new endpoints) and what consumers must therefore tolerate, because consumers written against stricter assumptions turn additive changes into breaks.

**MUST NOT**

- **APIV-07** The behaviour of a released version MUST NOT change in a breaking way under the same version identifier, because the identifier is the consumer's only guarantee.
- **APIV-08** A new version MUST NOT be created for a non-breaking change, because each version multiplies maintenance, and consumers learn to ignore version bumps.
- **APIV-09** Versioning MUST NOT be implemented by copying the whole codebase or service per version. Versions share the application and domain code and differ only in thin contract adapters at the boundary, because business fixes otherwise have to be applied once per copy and the copies drift.

**SHOULD**

- Changes SHOULD be additive: new optional fields, new endpoints, new optional parameters with defaults that preserve old behaviour.
- A field that must change meaning SHOULD be replaced by a new field with a new name, with both served during the transition ("expand and contract").
- At most two major versions SHOULD be live at once: the current one and the one being retired.
- Deprecation periods SHOULD match the consumers: at least 6 months for public and partner APIs, at least one full release cycle (often longer) for mobile apps in the field, and "until all known consumers have migrated" for internal ones.
- Use of deprecated elements SHOULD be logged or counted per consumer, so the provider knows who still needs to move.
- Contract changes SHOULD be checked in CI by comparing the new contract document with the released one and failing on undeclared breaking differences.
- Version identifiers SHOULD be simple major numbers (`v1`, `v2`). Minor and patch levels are not part of the request.

**SHOULD NOT**

- A project SHOULD NOT build versioning infrastructure (version negotiation, per-version routing layers) before a second version exists. Reserve the place for the identifier (APIV-03) and stop.
- Different resources of one API SHOULD NOT be at different major versions from the consumer's point of view, unless the API explicitly versions per resource.
- Consumers SHOULD NOT be asked to migrate for the provider's internal convenience (a refactoring, a rename).

**MAY**

- An internal API with one co-deployed client MAY have no version identifier and MAY make breaking changes when client and server change in the same release (section 9).
- A provider MAY make a breaking change without a new version to close a security vulnerability, with the fastest notice that is practical.

## 4. Responsibilities

### What is a breaking change

| Change | Breaking? | Why |
| --- | --- | --- |
| Remove or rename an endpoint, field, parameter, header, enum value, event type | **Yes** | Clients use it |
| Change a field's type, format, unit or meaning | **Yes** | Clients parse it the old way |
| Make an optional request field or parameter required; add a new required one | **Yes** | Existing requests become invalid |
| Tighten validation (shorter maximum, narrower range, stricter format) | **Yes** | Previously valid requests fail |
| Make a previously always-present response field nullable or absent | **Yes** | Clients do not null-check |
| Change a default (page size, sort order, filter default, time zone) | **Yes** | Clients rely on the default, often unknowingly |
| Change status codes or error codes for existing cases | **Yes** | Clients branch on them |
| Change authentication or permission requirements | **Yes** | Existing callers are refused |
| Change URL structure or resource identifiers' format where clients parse them | **Yes** | |
| Lower a rate limit or size limit | **Yes** | Working clients start failing |
| Change observable semantics (an operation becomes asynchronous; an action gains a side effect such as sending an email) | **Yes** | Client's assumptions about state break |
| Add an endpoint or event type | No | |
| Add an optional request field or parameter whose default keeps old behaviour | No | |
| Add a field to a response or event | No, **if** consumers were told to ignore unknown fields (APIV-06) | |
| Add an enum value in a response | No, **if** documented as extensible; otherwise treat as breaking | Strict clients fail on unknown values |
| Loosen validation; raise a limit | No | |
| Add a new error code for a new situation | No, if clients fall back on the status class | |
| Fix a bug so behaviour matches the documented contract | Usually no; **yes** in practice if consumers depend on the bug. Check usage before fixing | |
| Performance, internals, refactoring with identical behaviour | No | |

For events and webhooks, the consumer side is everyone subscribed, and old messages already in queues must remain readable; see [messaging-and-events](./messaging-and-events.md) (MSG-05).

### Who does what

| Provider | Consumer |
| --- | --- |
| Classifies changes; keeps released versions stable | Ignores unknown fields and enum values |
| Publishes the compatibility policy and changelog | Does not depend on undocumented behaviour (field order, error text) |
| Announces deprecations with dates; signals them at runtime | Watches deprecation signals; migrates before the date |
| Measures use of deprecated elements; contacts remaining consumers | Identifies itself (API key, client header) so it can be contacted |

## 5. Implementation Guidelines

### Evolving without a new version (expand and contract)

1. **Expand**: add the new field, parameter or endpoint beside the old. Both work.
2. **Migrate**: consumers move to the new one; the provider marks the old as deprecated and measures its use.
3. **Contract**: remove the old once unused and past its date.

Example: `total` (a number in euros) must become a money object. Add `totalAmount: { amountMinor, currency }`, keep `total`, deprecate `total`, remove it later. Never change `total` in place (CONTR-11 in [request-response-contracts](./request-response-contracts.md)). The same pattern applies to database changes behind the API; see [migrations](../05-data-and-persistence/migrations.md).

### Versioning strategies

| Strategy | Looks like | Fits when | Drawbacks |
| --- | --- | --- | --- |
| **URL path** | `/v1/orders` | Default for public and partner APIs. Visible, trivially routable, cacheable, easy to try and to log | Version applies to the whole API surface; URLs of unchanged resources also change on a major bump |
| **Header / media type** | `Accept: application/vnd.shop.v2+json` or `Api-Version: 2` | URLs should stay stable; versions are per resource or per representation; consumers are sophisticated | Invisible in links and logs unless captured; harder to test by hand; caches need `Vary` |
| **Date-based version header** | `Api-Version: 2026-03-01`, pinned per consumer | Large public APIs with many small breaking changes over time and many consumers; each consumer is pinned to the behaviour of a date | Requires a chain of per-change transformations in the provider; heavy machinery |
| **Query parameter** | `/orders?api-version=2` | Only when the platform or an existing convention already uses it | Easy to omit; mixes with business parameters |
| **No explicit version, compatible evolution only** | `/orders` | Internal APIs where provider and consumers are coordinated, and breaks are handled by expand and contract | Offers no escape for a true redesign without adding versioning later |

Choose one strategy per API and record it. Do not combine them.

### Structuring versions in code

Keep one application core. Each version has its own request/response types and mappers at the boundary (`api/v1/`, `api/v2/`), calling the same use cases. When `v2` changes a response shape, `v1`'s mapper adapts the current domain model to the old shape. Shared behaviour changes (bug fixes, security) then apply to all versions at once (APIV-09).

### Deprecation process

1. **Decide and date it.** Set the removal ("sunset") date according to the consumers (see SHOULD).
2. **Mark the contract.** `deprecated: true` in the OpenAPI document with a description naming the replacement and the date; a changelog entry.
3. **Announce.** Through the channel consumers actually read: developer changelog, email to registered consumers, release notes.
4. **Signal at runtime.** Add the `Deprecation` response header (RFC 9745) and the `Sunset` header with the removal date (RFC 8594), plus a `Link` header to the migration guide, on responses from deprecated operations.
5. **Measure.** Log or count calls to deprecated elements per consumer at WARN (see [logging](../07-quality-and-maintainability/logging.md)).
6. **Chase.** Contact consumers still calling as the date approaches.
7. **Remove.** After the date and when use is zero or accepted. Removed endpoints return 410 (or 404) with the standard error body pointing to the replacement; they do not silently change behaviour.
8. **Clean up.** Delete the old mappers, tests and documentation.

## 6. Decision Criteria

```text
I need to change an existing contract. What do I do?
Is the change breaking by the table in section 4?
├─ no  → make it. No version change. Update the contract document and changelog. Stop.
└─ yes → Is every consumer built and deployed together with the provider (same repo, same release)?
         ├─ yes → change both in one release. Mind rolling deployments: old clients/pages may still
         │        be running for minutes or hours, so prefer expand and contract even here. Stop.
         └─ no  → Can it be done additively (new field/endpoint beside the old)?
                  ├─ yes → expand and contract, with the deprecation process. Stop.
                  └─ no  (a redesign across many resources) → new major version; keep the old
                           through the deprecation period; record the decision.
```

```text
Which strategy for a new API?
├─ One co-deployed client, internal                 → no explicit version.
├─ Internal, several consumers in the organisation  → URL path `/v1` (cheap insurance), compatible evolution.
├─ Public / partner                                 → URL path `/v1`, written compatibility policy.
└─ Very large public API with frequent small breaks → consider date-based versions; needs an ADR.
```

The stopping condition for small projects: a web application with its own frontend does not need `/v1` in its URLs, version negotiation, deprecation headers or a compatibility policy. It needs the breaking-change table, so the agent notices when a change would break a cached page, a mobile build or an integration that turns out to exist.

## 7. Recommended Examples

```ts
// Correct: one use case, two thin contract adapters (APIV-09).
// api/v1/order-response.ts — the released shape, kept stable.
export function toOrderResponseV1(order: Order): OrderResponseV1 {
  return {
    id: order.id,
    status: order.status === 'partially_shipped' ? 'shipped' : order.status,   // v1 has no such status
    total: order.total.amountMinor / 100,                                      // v1 exposed a number in euros
  };
}

// api/v2/order-response.ts — the current shape.
export function toOrderResponseV2(order: Order): OrderResponseV2 {
  return { id: order.id, status: order.status, total: toMoneyDto(order.total) };
}

router.get('/v1/orders/:orderId', async (request) => toOrderResponseV1(await getOrder.execute(request.params.orderId)));
router.get('/v2/orders/:orderId', async (request) => toOrderResponseV2(await getOrder.execute(request.params.orderId)));
```

```ts
// Correct: additive evolution without a new version. Old field kept and deprecated, new field added.
export interface OrderResponse {
  id: string;
  /** @deprecated Use `totalAmount`. Removed after 2026-12-31. */
  total: number;
  totalAmount: MoneyDto;
}
```

```text
Correct: runtime deprecation signals on a deprecated operation

GET /v1/orders/ord_5501

200 OK
Deprecation: @1767225600
Sunset: Thu, 31 Dec 2026 23:59:59 GMT
Link: <https://developers.shop.example/migrations/v1-to-v2>; rel="deprecation"
```

```yaml
# Correct: deprecation in the contract document.
/v1/orders/{orderId}:
  get:
    deprecated: true
    description: "Deprecated. Use GET /v2/orders/{orderId}. Will be removed on 2026-12-31."
```

## 8. Anti-Patterns

```diff
// Incorrect: breaking changes released in place under the same version (APIV-01, APIV-07).
export interface OrderResponse {
  id: string;
- total: number;                 // euros
+ total: MoneyDto;               // type changed: every existing client breaks or misreads
- customerName: string;          // removed
+ status: 'placed' | 'paid' | 'partially_shipped' | 'shipped';   // new enum value, clients not warned
}
```

```text
Incorrect: versioning by copy (APIV-09)

src/
  v1/   controllers, services, repositories, entities      ← full copy
  v2/   controllers, services, repositories, entities      ← full copy; the VAT fix landed only here
```

Other anti-patterns:

- **Version per release.** `/v7` after seven deployments, each with one additive field (APIV-08).
- **Silent default change.** Page size 100 becomes 20; a partner's nightly sync now processes a fifth of the orders without any error.
- **Removal by surprise.** An endpoint deleted because "nobody should be using it", with no measurement (APIV-04).
- **Eternal versions.** `v1` to `v4` all live, none tested, no sunset dates.
- **Deprecated forever.** A warning in the docs for three years, no date, no measurement; consumers rightly ignore it.
- **Versioning the internals.** A new API version because a table or class was renamed.
- **Mixed schemes.** `/v2/orders` that also honours `Api-Version` and `?version=`; nobody knows which wins.
- **Premature machinery.** Version negotiation middleware and per-version module trees in an application with one version and one client.
- **Tightening validation as a "fix".** Rejecting input that was accepted yesterday, without treating it as breaking.

## 9. Exceptions

- **Co-deployed single client.** Breaking changes are allowed when client and server ship together; still account for clients that stay loaded across the deployment (open browser tabs, cached bundles) by keeping the old shape working for that window.
- **Security fixes.** A change that closes a vulnerability may break consumers immediately. Announce as soon as it is safe to do so and document it in the changelog.
- **Pre-release APIs.** An API explicitly labelled experimental, beta or `v0`, with that status documented to its consumers, may change without the full process.
- **Legal or regulatory removal.** When data must stop being exposed by law, remove it and notify; compliance outranks compatibility.
- **Third-party-driven breaks.** When an upstream provider removes something the API passed through, shield consumers where possible (emulate, default) and otherwise run the shortest deprecation the upstream date allows.

When deviating, name the rule ID and the reason in the change description, and record the project's versioning strategy and any lasting deviation in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] Every change to an existing endpoint, field, default, status code, validation rule, limit or event was classified against the table in section 4, and the classification is in the change description.
- [ ] No breaking change was made in place to a contract with consumers that deploy separately.
- [ ] Additive changes keep old behaviour by default; new request fields are optional.
- [ ] The contract document and changelog are updated; the contract diff check (if present) passes or the break is declared.
- [ ] Deprecated elements are marked in the contract, carry a removal date, emit `Deprecation`/`Sunset` headers, and their use is measured.
- [ ] Nothing was removed before its date or while still in measurable use without contact with the consumer.
- [ ] Each supported version has tests that still run.
- [ ] Versions share use cases and domain code; only boundary adapters differ.
- [ ] No new version was created for a non-breaking change.
- [ ] No versioning machinery was added to an API that has one version and one co-deployed client.
