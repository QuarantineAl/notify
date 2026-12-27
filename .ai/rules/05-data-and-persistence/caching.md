# Caching

> Scope: application-level data caching: when to cache, strategies, keys, expiry, invalidation, stampede protection and what must not be cached. Query and index tuning comes first and is in query-optimization; HTTP cache headers for APIs are in api-design; framework caches (Next.js, React data libraries) are in the technology files.
> Rule ID prefix: `CACHE`
> Related: [query-optimization](./query-optimization.md), [performance-principles](../10-performance-and-reliability/performance-principles.md), [decorator-pattern](../04-design-patterns/decorator-pattern.md), [data-protection](../08-security/data-protection.md), [scalability](../10-performance-and-reliability/scalability.md), [observability](../11-devops-and-delivery/observability.md), [api-design](../06-api-and-integration/api-design.md)

## At a glance

- **CACHE-01, CACHE-10** Work correctly with the cache empty or down: a read failure falls back to the source, a write failure never fails the operation. Never keep the only copy of data in a cache.
- **CACHE-02, CACHE-05** Every entry has a TTL. When the application changes source data, invalidate or update the affected entries after commit, for every entry whose staleness tolerance is shorter than its TTL.
- **CACHE-03, CACHE-07** The key holds every input that changes the value (IDs, parameters, tenant, user or permission scope, locale, currency) plus a format version. A cached value that fails to deserialise is a miss.
- **CACHE-04** Cache user- or tenant-specific data only under a key containing that user or tenant, never in a shared or public layer (CDN, shared proxy, cross-tenant key).
- **CACHE-06** Hot or expensive entries have stampede protection (single flight, stale-while-revalidate, jittered TTLs, early refresh).
- **CACHE-08** Never base a money, stock, security or integrity decision (stock, balance, charge price, permission checks without invalidation, idempotency records) on a cache that can be stale. Read the source in the transaction.
- **CACHE-09, CACHE-11** No secrets, credentials, full payment data or sensitive personal data in a cache below the primary store's protection. No keys from unbounded or unvalidated user input without normalisation and limits.
- **Default:** No cache without a measurement. Fix the query and indexes first, then cache only a frequent, expensive read with a stated staleness tolerance.

## 1. Purpose

A cache trades correctness risk for speed: it serves a copy of data that may no longer match the source. Done well, it removes load and latency from expensive, frequently repeated reads. Done casually, it shows customers stale prices, leaks one user's data to another, and makes bugs that cannot be reproduced because they depend on what happened to be cached. This file says when a cache is justified, how to build one that fails safely, and what must never go through one. It applies to in-process caches, distributed caches (Redis, Memcached and similar) and cached computed results in any project.

## 2. Core Principles

- **A cache is an optimisation, never a requirement for correctness.** The system must give right answers with the cache empty, disabled or unreachable. Only slower.
- **No cache without a measurement.** Caching adds a second copy of the truth and an invalidation problem. Add it for a read that is measured to be expensive and frequent, after the query and its indexes have been fixed.
- **Decide the staleness, in words, per cached item.** "Product descriptions may be up to 5 minutes old" is a decision. No stated tolerance means it should not be cached.
- **Every entry expires.** Invalidation code has bugs and misses paths. A time-to-live bounds how long a mistake lasts.
- **The key is the full identity of the answer.** Everything that changes the result (tenant, user, locale, currency, parameters, schema version) is in the key, or the wrong answer is served to someone.
- **Decisions are made on the source of truth.** A cached value may be displayed. It must not be the basis for taking money, reserving stock or granting access.

## 3. Mandatory Rules

**MUST**

- **CACHE-01** The application MUST behave correctly when the cache is empty, cold, evicted or unavailable: a cache read failure MUST fall back to the source, and a cache write failure MUST NOT fail the operation, because caches are volatile by design and an outage of the cache must not become an outage of the product. (Protect the source from the resulting load; see CACHE-06.)
- **CACHE-02** Every cache entry MUST have an expiry (TTL), even when it is also invalidated explicitly, because any missed invalidation path would otherwise serve stale data forever.
- **CACHE-03** A cache key MUST include every input that affects the cached value: identifiers, query parameters, tenant, the user or permission scope when the result depends on who asks, locale, currency, and a version marker for the stored format, because a key missing one of these returns one caller's answer to another.
- **CACHE-04** Data that is specific to a user or tenant MUST be cached only under a key that contains that user or tenant, and MUST NOT be stored in a shared or public cache layer (CDN, shared proxy, a cross-tenant key), because a cache that crosses that boundary is a data leak that bypasses every authorisation check.
- **CACHE-05** When the source data changes through the application, the code path that changes it MUST invalidate or update the affected cache entries after the change commits, for every entry whose staleness tolerance is shorter than its TTL, because otherwise users see their own change not take effect.
- **CACHE-06** A cache in front of an expensive computation or a heavily requested key MUST have stampede protection (section 5), because when a hot entry expires, every concurrent request recomputes it at once and the load spike can take down the database the cache was protecting.
- **CACHE-07** Cached values MUST be treated as untrusted on read with respect to shape: deserialisation failures or an unexpected format MUST be handled as a miss, and the key MUST carry a format version that is changed when the cached structure changes, because during a deployment old and new code share the cache and a new version reading the old shape otherwise crashes or misreads.

**MUST NOT**

- **CACHE-08** Values used to make a business decision with financial, stock, security or integrity consequences (available stock when accepting an order, account balance, price at the moment of charging, permission checks without an invalidation path, idempotency records) MUST NOT be read from a cache that can be stale, because acting on an outdated value oversells, double-spends or grants revoked access. Read these from the source of truth inside the transaction; see [transactions](./transactions.md).
- **CACHE-09** Secrets, credentials, full payment data and sensitive personal data MUST NOT be placed in a cache unless the cache meets the same protection requirements as the primary store (access control, encryption in transit and at rest where required, erasure), because caches are commonly less protected, more widely reachable and forgotten in data-deletion processes. See [data-protection](../08-security/data-protection.md).
- **CACHE-10** A cache MUST NOT be the only place a piece of data exists, because eviction, restart or flush then loses it. If it must survive, it is a database, with a database's durability and backup rules.
- **CACHE-11** Cache keys MUST NOT be built from unbounded or unvalidated user input (raw search strings, arbitrary query strings) without normalisation and limits, because an attacker or a crawler can fill the cache with useless entries and evict the useful ones.

**SHOULD**

- You SHOULD exhaust [query-optimization](./query-optimization.md) (query shape, index, projection, precomputation) before adding a cache.
- TTLs SHOULD have random jitter (for example ±10%) so entries written together do not expire together.
- Cache access SHOULD be in one place per cached thing (a caching decorator or one function), not `cache.get` calls spread through business code; see [decorator-pattern](../04-design-patterns/decorator-pattern.md).
- Keys SHOULD follow one scheme: `<app>:<entity>:<version>:<identity>` (`shop:product:v2:8f1c…`).
- Hit rate, miss rate, latency and eviction counts SHOULD be measured; a cache with a low hit rate SHOULD be removed. See [observability](../11-devops-and-delivery/observability.md).
- "Not found" results SHOULD be cached briefly when lookups for missing keys are frequent (negative caching), with a short TTL.
- Cached values SHOULD be plain serialisable data (DTOs), not ORM entities or objects with behaviour.

**SHOULD NOT**

- You SHOULD NOT cache data that is cheap to fetch (a primary-key lookup on a healthy database is often as fast as a network cache call).
- You SHOULD NOT cache rarely repeated reads (unique search queries, deep pages); the hit rate will be near zero.
- You SHOULD NOT use an in-process cache for data that must be consistent across instances, unless a short TTL makes the difference acceptable.
- You SHOULD NOT cache inside a database transaction's uncommitted state: populate and invalidate after commit.
- A small project SHOULD NOT introduce a distributed cache server until a measured need exists; an in-process cache or none is the default.

**MAY**

- Reference data that changes with deployments or very rarely (countries, tax-rate tables, feature configuration) MAY be cached in process with a long TTL.
- You MAY serve a stale value while refreshing in the background (stale-while-revalidate) for data whose tolerance allows it.

## 4. Responsibilities

| Belongs to the cache layer | Does not (and where it goes) |
| --- | --- |
| Storing and returning copies with a TTL | Being the system of record (database) |
| Key construction, versioning, serialisation | Authorisation decisions: the check happens before the cached value is returned to a caller ([authorization](../08-security/authorization.md)) |
| Stampede protection, fallback on failure | Business rules; decisions with consequences (use case, on the source of truth) |
| Invalidation hooks called after writes | Deciding whether data is allowed to be stale (a product decision, recorded next to the cache code) |

Cache layers, nearest the user first: browser and CDN (HTTP caching, see [api-design](../06-api-and-integration/api-design.md)), application distributed cache, in-process cache, database-level precomputation (materialised views). Prefer the layer nearest the user that is safe for the data: public, identical-for-everyone content belongs at the HTTP layer; per-user data never does (CACHE-04).

## 5. Implementation Guidelines

### Strategies

| Strategy | How it works | Use when | Watch out for |
| --- | --- | --- | --- |
| **Cache-aside (lazy loading)** | Read: look in the cache; on a miss, load from the source and store. Write: update the source, then delete the key. | The default. Read-heavy data, tolerant of brief staleness. | First request after expiry is slow; stampede on hot keys; the race in "Invalidation" below. |
| **Read-through** | The cache library loads from the source on a miss by a loader you register. | Same as cache-aside, with loading centralised. | Same as above. |
| **Write-through** | Every write goes to the source and updates the cache in the same code path. | Values read immediately after being written. | Writes to items never read waste the cache; the two writes are not atomic, so keep a TTL. |
| **Write-behind (write-back)** | Writes go to the cache and are flushed to the source later. | Rarely: high-volume counters where loss is acceptable. | Data loss on failure; breaks CACHE-10 unless loss is explicitly accepted. Not for business data. |
| **Refresh-ahead / precompute** | A job recomputes entries before they expire. | Expensive aggregates on a schedule (dashboard totals). | Work done for entries nobody reads. |

### Expiry and staleness

For each cached item, write down next to the code: what it is, its staleness tolerance, its TTL, and what invalidates it. Typical starting points: reference data, hours; catalogue content, minutes; computed dashboards, tens of seconds to minutes; anything involved in a decision, not cached.

### Invalidation

- **On write, delete; do not update.** After the database commit, delete the key; the next read repopulates. Updating the cache from the writer risks two writers leaving the older value in place.
- **After commit, not before.** Deleting before commit lets a concurrent reader repopulate the cache with the old value just before the new one is committed.
- **Know the remaining race.** A reader that loaded the old value before the commit can store it just after the delete. The TTL bounds this; for sensitive entries, delete again after a short delay or use versioned keys.
- **Versioned keys for groups.** To invalidate "all listings of category 7", keep a version number per category and include it in the key (`shop:category-listing:v1:7:<categoryVersion>:page1`). Bumping the number orphans all old entries, which then expire by TTL. This avoids scanning or pattern-deleting keys.
- **Changes from outside the application** (imports, manual fixes, another service) do not trigger your invalidation. Rely on the TTL, or subscribe to a change event; see [messaging-and-events](../06-api-and-integration/messaging-and-events.md).
- **Lists are hard to invalidate.** One changed product affects many cached pages and filters. Prefer caching the items by ID and running the (indexed) list query live, or use short TTLs for lists.

### Stampede protection

Choose at least one for hot or expensive entries (CACHE-06):

1. **Single flight**: per key, only one caller recomputes; concurrent callers wait for that result. In process, a map of in-flight promises; across instances, a short-lived lock in the cache (`SET key value NX EX seconds` in Redis), with waiters retrying the read.
2. **Stale-while-revalidate**: keep the value past its soft expiry; serve it while one caller refreshes.
3. **Jittered TTLs**: spread expiry times so a batch of keys does not expire in the same second.
4. **Early probabilistic refresh**: as an entry nears expiry, an increasing fraction of readers refresh it early.
5. **Pre-warming** on deployment or on a schedule for the few entries everything depends on.

Also bound the damage when the cache is down: timeouts on cache calls (tens of milliseconds), a circuit breaker so requests skip a failing cache quickly, and enough headroom or rate limiting on the source ([resilience-and-retries](../10-performance-and-reliability/resilience-and-retries.md)).

### In-process versus distributed

| | In-process | Distributed |
| --- | --- | --- |
| Speed | Fastest; no network | A network round trip |
| Consistency across instances | None: each instance has its own copy | Shared |
| Survives restart / deploy | No | Yes |
| Memory | Competes with the application; must be size-bounded (LRU) | Separate, must have a max memory and eviction policy |
| Use for | Small reference data, per-request memoisation | Shared computed results, sessions (with their own rules), rate-limit counters |

Any in-process cache has a maximum size. An unbounded map used as a cache is a memory leak.

## 6. Decision Criteria

```text
Is this read measured to be slow or heavy, AND frequent?
├─ no  → do not cache. Stop.
└─ yes → Have the query, indexes and projection been fixed first?   (query-optimization)
         ├─ no  → do that. Re-measure. Stop if solved.
         └─ yes → Is the value used to make a decision with money, stock,
                  security or integrity consequences?
                  ├─ yes → do not cache it for that use. Read the source.      (CACHE-08)
                  └─ no  → Can someone state an acceptable staleness?
                           ├─ no  → do not cache.
                           └─ yes → Is the same answer requested repeatedly (hit rate)?
                                    ├─ no  → do not cache.
                                    └─ yes → cache-aside with TTL ≤ tolerance (or with
                                             invalidation on write), full key, stampede
                                             protection if hot. Same for everyone and
                                             public? → prefer HTTP caching.
```

## 7. Recommended Examples

```ts
// Correct: cache-aside with versioned key, TTL with jitter, single flight and safe fallback.
const PRODUCT_TTL_SECONDS = 300;      // tolerance: product content may be up to 5 minutes old
const inFlight = new Map<string, Promise<ProductView | null>>();

const productKey = (id: ProductId, locale: string) => `shop:product-view:v2:${locale}:${id}`;

export async function getProductView(id: ProductId, locale: string): Promise<ProductView | null> {
  const key = productKey(id, locale);

  const cached = await readCache<ProductView>(key);           // returns undefined on miss OR error
  if (cached !== undefined) return cached;

  const existing = inFlight.get(key);
  if (existing) return existing;                              // single flight within this instance

  const load = (async () => {
    const view = await productQueries.findView(id, locale);   // source of truth
    if (view) {
      const ttl = Math.round(PRODUCT_TTL_SECONDS * (0.9 + Math.random() * 0.2));
      await writeCache(key, view, ttl);                       // failure is logged, not thrown
    }
    return view;
  })().finally(() => inFlight.delete(key));

  inFlight.set(key, load);
  return load;
}

async function readCache<T>(key: string): Promise<T | undefined> {
  try {
    const raw = await cache.get(key);
    return raw ? (parseAs<T>(raw) ?? undefined) : undefined;  // bad shape → miss (CACHE-07)
  } catch (error) {
    metrics.increment('cache.read_error');
    return undefined;                                         // CACHE-01
  }
}
```

```ts
// Correct: invalidate after commit, by deleting.
export class UpdateProductDescription {
  async execute(cmd: UpdateProductDescriptionCommand): Promise<void> {
    await this.tx.run(async ({ products }) => {
      const product = await products.getById(cmd.productId);
      product.changeDescription(cmd.locale, cmd.description);
      await products.save(product);
    });
    await this.cache.delete(productKey(cmd.productId, cmd.locale));   // after commit
  }
}
```

Placing an order does **not** call `getProductView` for price or stock. It reads `products` in the order's transaction (CACHE-08).

## 8. Anti-Patterns

```ts
// Incorrect
async function getCart(userId: string, req: Request) {
  const key = `cart:${req.query.currency}`;                 // no user in the key
  let cart = await cache.get(key);                          // throws when the cache is down
  if (!cart) {
    cart = await orm.carts.findUnique({ where: { userId }, include: { items: true } });
    await cache.set(key, cart);                             // no TTL; an ORM entity
  }
  return cart;
}
```

Every user with the same currency receives the first user's cart (CACHE-03, CACHE-04). The entry never expires (CACHE-02). A cache outage fails the request (CACHE-01). A live ORM entity is serialised into the cache.

```ts
// Incorrect: a decision made on cached data.
const product = await getProductView(productId, locale);           // up to 5 minutes old
if (product.stock >= quantity) {
  await createOrder(customerId, productId, quantity, product.priceCents);
}
```

Stock and price may both have changed. Breaks CACHE-08.

**Other forms:**

- Caching to hide an N+1 or a missing index; the first request after every expiry still takes eight seconds.
- `cache.set` before the transaction commits; a rollback leaves the cache holding data that never existed.
- Invalidation in one of the three code paths that update a product (CACHE-05).
- A hot key expiring under load with 500 concurrent recomputations (CACHE-06).
- Deploying a new DTO shape under the same key; old instances crash deserialising it (CACHE-07).
- Session data, the only copy of a shopping cart or a job queue kept in a cache configured to evict (CACHE-10).
- `cache:search:<raw query string>` with a 24-hour TTL (CACHE-11).
- A module-level `Map` that grows forever.
- Cached permission lists with a one-hour TTL and no invalidation when a role is revoked.
- Pattern-deleting keys (`KEYS product:*`) on a large production cache, blocking it.
- Caching everything "for performance" with no measurement and a 3% hit rate.

## 9. Exceptions

- **Per-request memoisation** (computing a value once within one request) is not a cache in this file's sense; it needs no TTL and ends with the request.
- **Purpose-built uses of a cache server** as a primary store for ephemeral data (rate-limit counters, short-lived locks, one-time tokens with TTL) are acceptable where losing the data is harmless or fails safe. State what happens on loss.
- **Sessions** in a distributed cache are common; they need persistence or an accepted "users are logged out on flush" decision, and follow [authentication](../08-security/authentication.md).
- **Immutable data** (content addressed by hash, a finalised invoice PDF) may use very long TTLs; a TTL is still set (CACHE-02), and the key includes the format version.

Name the rule ID and the reason when deviating; record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] There is a measurement showing the read is expensive and frequent, and the query was optimised first.
- [ ] The staleness tolerance, TTL and invalidation triggers are written next to the cache code.
- [ ] Every entry has a TTL, with jitter for entries written in bulk.
- [ ] The key contains every input that changes the answer, including tenant / user scope, locale and a format version.
- [ ] No per-user or per-tenant data can be served from a shared key or public cache layer.
- [ ] With the cache disabled or failing, the feature still works; cache errors are caught and counted.
- [ ] Writes invalidate after commit, in every code path that changes the data.
- [ ] Hot or expensive entries have stampede protection.
- [ ] No decision about money, stock, access or integrity reads from the cache.
- [ ] No secret or sensitive personal data is cached outside the data-protection rules.
- [ ] In-process caches are size-bounded; hit rate is measured.
