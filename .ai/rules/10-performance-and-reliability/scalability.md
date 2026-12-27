# Scalability

> Scope: keeping an application able to run on more than one instance, and deciding when scaling work is worth doing; architecture choices such as microservices are owned by section 01.
> Rule ID prefix: `SCALE`
> Related: [performance-principles](./performance-principles.md), [resource-management](./resource-management.md), [background-processing](./background-processing.md), [caching](../05-data-and-persistence/caching.md), [microservices](../01-architecture/microservices.md), [modular-monolith](../01-architecture/modular-monolith.md), [architectural-decisions](../01-architecture/architectural-decisions.md), [deployment](../11-devops-and-delivery/deployment.md)

## At a glance

- **SCALE-01, SCALE-02** Keep state that outlives a request (sessions, carts, upload progress, rate-limit counters, idempotency records) in a shared store. Persistent files go to shared storage, not local disk, when running in containers or on several instances.
- **SCALE-03** Scheduled work and run-once startup tasks are safe when several instances start them at once (a lock, a leader, or a separate single scheduler).
- **SCALE-04, SCALE-06** Never treat an in-process cache as source of truth or as shared. Never assume a single instance: no in-memory locks for shared data, in-memory sequences for business IDs, or in-memory "already processed" sets.
- **SCALE-05** Never introduce sharding, read replicas, a broker, a separate service, multi-region or auto-scaling for scale without a measured or contractually stated load the current design cannot meet; record the decision as an ADR.

## 1. Purpose

Scalability is the ability to handle more load by adding resources. This file sets a small number of cheap habits that keep that option open (mostly statelessness), and stops the agent from building scaling machinery a project does not need. A small shop back office with fifty users must not be designed like a marketplace with fifty million.

## 2. Core Principles

- **Stateless processes are the whole trick.** If any instance can serve any request, scaling out is a deployment setting. If an instance remembers something the others do not, scaling out is a rewrite.
- **Statelessness also buys safe restarts.** Even a project that will only ever run one instance restarts on every deploy. State held in process memory is lost each time.
- **Scale up before scaling out, and scale out before re-architecting.** A bigger machine is the cheapest fix. More instances is the next. Splitting the system is the last and most expensive.
- **The database is usually the limit.** Application instances are easy to multiply; the shared database is not. Query quality ([query-optimization](../05-data-and-persistence/query-optimization.md)) buys more headroom than any amount of application scaling.
- **Scaling work without a number is speculation.** Design for the load you have, plus a known margin, not for a load you imagine.

## 3. Mandatory Rules

Words carry their RFC 2119 meaning. Every MUST and MUST NOT has an ID and a reason.

**MUST**

- **SCALE-01** State that must outlive one request (sessions, shopping carts, upload progress, rate-limit counters, idempotency records) MUST live in a shared store (database, distributed cache, object storage), not in process memory, because a restart or a second instance silently loses or splits it.
- **SCALE-02** Files that must persist (invoice PDFs, product images) MUST be written to shared storage, not the instance's local disk, when the application runs in containers or on more than one instance, because local disks are per-instance and are wiped on redeploy.
- **SCALE-03** Scheduled work and "run once" startup tasks MUST be safe when several instances start them at the same moment (a lock, a leader, or a separate single scheduler), because two instances each sending the daily invoice run means every customer is invoiced twice. Details in [background-processing](./background-processing.md).

**MUST NOT**

- **SCALE-04** An in-process cache MUST NOT be treated as the source of truth or as shared between instances, because each instance holds a different copy and they disagree after the first write.
- **SCALE-05** The agent MUST NOT introduce sharding, read replicas, a message broker, a separate service, multi-region deployment or an auto-scaling setup for the sake of scale without a measured or contractually stated load that the current design cannot meet. Each adds permanent operational cost and failure modes; the decision is recorded as an ADR (see [architectural-decision-workflow](../12-agent-workflow/architectural-decision-workflow.md)).
- **SCALE-06** Code MUST NOT assume it is the only instance: no relying on in-memory locks to protect shared data, no in-memory sequence generators for business identifiers, no "I already processed this" sets held in memory, because these are correct only until a second instance or a restart.

**SHOULD**

- Request handlers SHOULD get everything they need from the request, the shared stores and immutable configuration.
- Medium and large projects SHOULD know their current load and headroom (requests per second, database CPU, connection count) from monitoring. See [observability](../11-devops-and-delivery/observability.md).
- Slow, deferrable work SHOULD be moved out of the request path before adding instances for it.
- Connection pool sizes SHOULD be reviewed whenever the instance count changes (RSRC-03 in [resource-management](./resource-management.md)).

**SHOULD NOT**

- Load balancing SHOULD NOT depend on sticky sessions. They hide state in instances and make deploys drop users.
- A small project SHOULD NOT run more than the instances it needs for availability. One instance, or two for zero-downtime deploys, is normal.

**MAY**

- A single-instance application MAY use an in-process cache or an in-process scheduler when the profile records that it runs as one instance and SCALE-01 still holds for anything that must survive a restart.

## 4. Responsibilities

| Belongs here | Does not belong here (and where it goes instead) |
| --- | --- |
| Where state may live | Session security → [authentication](../08-security/authentication.md) |
| When to scale up, out, or redesign | Splitting into services → [microservices](../01-architecture/microservices.md) |
| Multi-instance safety of application code | Cache design → [caching](../05-data-and-persistence/caching.md) |
| Knowing current load and headroom | Locks and races in code → [concurrency-and-parallelism](./concurrency-and-parallelism.md) |

## 5. Implementation Guidelines

**Where each kind of state goes**

| State | Home |
| --- | --- |
| Business data (orders, customers) | Database |
| Login session | Signed token, or session record in database or distributed cache |
| Cart of an anonymous visitor | Database or distributed cache keyed by a cookie ID |
| Uploaded files, generated documents | Object storage or shared volume |
| Rate-limit counters, short locks | Distributed cache, or the database |
| Derived data that is cheap to rebuild | In-process cache is fine, with TTL and size limit |
| Configuration | Loaded at startup, immutable |

**Vertical or horizontal**

| | Vertical (bigger machine) | Horizontal (more instances) |
| --- | --- | --- |
| Effort | Change one setting | Needs stateless code and a load balancer |
| Limit | Largest machine available | The shared database |
| Availability | Still one point of failure | Survives the loss of an instance |
| Use when | First response to load on app or database | Need availability, zero-downtime deploys, or the machine limit is near |

**What to do at each size**

- **Small**: follow SCALE-01 to SCALE-04 and SCALE-06 (they are habits, not infrastructure). One instance, or two behind the platform's load balancer. One database. No broker, no replicas, no auto-scaling rules. Stop here.
- **Medium**: the same, plus a distributed cache if sessions or rate limits need one, a job queue for slow work, monitoring of load and headroom, and a load test before a known peak (a sale, a launch).
- **Large**: capacity targets written down, load tests in the pipeline or on a schedule, read replicas or partitioning where measurements demand, and ADRs for each of those.

## 6. Decision Criteria

```text
Is there measured load (or a signed requirement) the system cannot meet?
├─ no  → keep processes stateless. Do nothing else. Stop.
└─ yes → Where is the limit?
         ├─ one slow operation → performance-principles.md. Not a scaling problem.
         ├─ application CPU or memory → bigger instance; then more instances.
         ├─ database → fix queries and indexes; bigger database; then read replica
         │             for read-heavy load; partitioning only after those. ADR.
         ├─ slow work in requests → background job queue.
         └─ one module with very different load from the rest
                       → scale the whole monolith first; extracting a service
                         needs the justification in microservices.md.
```

## 7. Recommended Examples

```ts
// Correct: the cart lives in a shared store, so any instance can serve the next request.
class CartService {
  constructor(private readonly carts: CartStore) {} // backed by the database or a distributed cache

  async addLine(cartId: string, productId: string, quantity: number): Promise<Cart> {
    const cart = (await this.carts.find(cartId)) ?? Cart.empty(cartId);
    cart.addLine(productId, quantity);
    await this.carts.save(cart, { expiresInDays: 30 });
    return cart;
  }
}
```

```ts
// Correct: an in-process cache used only for rebuildable data, bounded, with expiry.
const shippingZonesCache = new ExpiringCache<ShippingZone[]>({ maxEntries: 1, ttlSeconds: 300 });

async function getShippingZones(): Promise<ShippingZone[]> {
  return shippingZonesCache.getOrLoad('all', () => shippingZoneRepository.findAll());
}
```

Each instance may hold a copy up to five minutes old. That is acceptable for shipping zones and would not be for stock levels.

## 8. Anti-Patterns

```ts
// Incorrect: carts live in the memory of whichever instance handled the request.
const carts = new Map<string, Cart>();

function addLine(cartId: string, productId: string, quantity: number): Cart {
  const cart = carts.get(cartId) ?? Cart.empty(cartId);
  cart.addLine(productId, quantity);
  carts.set(cartId, cart);
  return cart;
}
```

Every deploy empties every cart, a second instance sees a different cart, and the map grows without limit (SCALE-01, and RSRC-06 in [resource-management](./resource-management.md)).

Other anti-patterns:

- **Invoice numbers from a counter in memory.** Two instances issue the same number. Use a database sequence.
- **Saving uploads to `./uploads`.** Works on a laptop, loses files on the first container redeploy (SCALE-02).
- **Hyperscale by default.** A new internal tool is given a broker, three services, a replica and auto-scaling "so it can grow". It has ten users, and now needs someone to operate all of that (SCALE-05).
- **Scaling instead of fixing.** Adding instances because `GET /orders` is slow, when one missing index is the cause. More instances send more slow queries to the same database.
- **Sticky sessions as a fix** for state in memory, instead of moving the state.

## 9. Exceptions

- A command-line tool, a desktop app or a batch script that runs as one process by nature is not bound by SCALE-01 to SCALE-03.
- A single-instance deployment recorded in `.ai/project/profile.md` may use local disk for persistent files if the disk is a persistent, backed-up volume. Record the deviation with SCALE-02.
- Real-time connections (WebSockets) hold per-connection state in the instance by nature. Keep only the connection there; put anything another instance needs (who is subscribed to what, messages to fan out) in a shared store or pub/sub.

## 10. Verification Checklist

- [ ] No new module-level variable or singleton field holds per-user or per-request data.
- [ ] Nothing that must survive a restart is kept only in memory or on local disk.
- [ ] New scheduled or startup tasks are safe if two instances run them at once.
- [ ] Any in-process cache is bounded, expires, and holds only rebuildable data.
- [ ] No scaling infrastructure was added without a measured need and an ADR.
- [ ] If the instance count changed, database connection totals were recalculated.
