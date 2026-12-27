# Resource Management

> Scope: acquiring and releasing connections, pools, file handles, memory, streams, timers and subscriptions, and shutting a process down cleanly; deployment-side draining is owned by the deployment file.
> Rule ID prefix: `RSRC`
> Related: [deployment](../11-devops-and-delivery/deployment.md), [containers](../11-devops-and-delivery/containers.md), [resilience-and-retries](./resilience-and-retries.md), [background-processing](./background-processing.md), [scalability](./scalability.md), [transactions](../05-data-and-persistence/transactions.md), [dependency-injection](../03-components-and-responsibilities/dependency-injection.md)

## At a glance

- **RSRC-01** Release every resource with a release operation (connection, transaction, file handle, socket, lock, stream, temp file) on all paths, via a scoped construct (`try/finally`, `using`, `with`, try-with-resources, `defer`) or a helper wrapping one.
- **RSRC-02, RSRC-03** Take database connections from a pool created once per process at startup. Every pool has an explicit maximum, and database `pool size × instances (web and workers)` stays below the connection limit with room for migrations and admin.
- **RSRC-04** Process user- or data-sized payloads (uploads, downloads, exports, imports, large results) as a stream or in bounded pages, with a maximum input size enforced.
- **RSRC-05** On the termination signal, long-running processes stop accepting work, finish in-flight work within a bounded grace period, close pools, flush buffers, then exit.
- **RSRC-06, RSRC-07** No collections that grow without limit (caches without size or expiry, per-request appends, unbounded queues). Remove every listener, timer, interval or subscription when its owner goes away.
- **RSRC-08** Never hold a pooled connection while waiting on something unrelated to the database (a call to another system, a user, a sleep).

## 1. Purpose

A process has a limited number of database connections, sockets, file handles and bytes of memory. Code that takes one and does not give it back works for hours and then fails all at once, usually under load and far from the line that leaked. This file defines how resources are acquired, bounded and released, and how a process shuts down without dropping work. It applies to every project.

## 2. Core Principles

- **Whoever acquires, releases.** Acquisition and release belong in the same scope, tied together by a language construct, so the release happens on every path including errors.
- **Everything finite gets a limit.** Pools, caches, buffers, queues and upload sizes need an upper bound chosen on purpose. An unbounded resource is an outage waiting for enough traffic.
- **Expensive resources are created once and shared.** Database pools and HTTP clients are built at startup and reused. Creating one per request wastes handshakes and exhausts the server.
- **Size does not fit in memory by default.** Anything whose size is set by a user or by data volume is processed as a stream or in pages.
- **A process will be told to stop.** Deploys, scaling and restarts all send a termination signal. Stopping cleanly is part of normal operation, not an edge case.

## 3. Mandatory Rules

Words carry their RFC 2119 meaning. Every MUST and MUST NOT has an ID and a reason.

**MUST**

- **RSRC-01** Every resource that has a release operation (database connection or transaction, file handle, socket, lock, stream, temporary file) MUST be released on all paths, using the language's scoped construct (`try/finally`, `using`, `with`, try-with-resources, `defer`) or a helper that wraps it. A release written only on the success path leaks on every error, and errors arrive in bursts.
- **RSRC-02** Database connections MUST come from a pool that is created once per process at startup, because opening a connection per request costs a network and authentication round trip each time and quickly exceeds the database's connection limit.
- **RSRC-03** Every pool MUST have an explicit maximum size, and for database pools `pool size × number of instances (web and workers)` MUST stay below the database's connection limit with room for migrations and admin access. Defaults that look harmless per instance add up to more than the server accepts once the app scales out.
- **RSRC-04** Data whose size is set by users or by data volume (uploads, downloads, exports, imports, large query results) MUST be processed as a stream or in bounded pages, with a maximum size enforced on input, because buffering it whole lets one request exhaust the memory of the process.
- **RSRC-05** A long-running process (web server, worker, scheduler) MUST handle the termination signal by: stopping acceptance of new work, letting in-flight work finish within a bounded grace period, closing pools and flushing buffers, then exiting. Otherwise every deploy cuts off requests mid-flight and leaves transactions and jobs half done.

**MUST NOT**

- **RSRC-06** A process MUST NOT hold collections that grow without limit: caches without a maximum size or expiry, arrays or maps appended to per request, queues with no bound. These are memory leaks that look like features.
- **RSRC-07** Code MUST NOT register an event listener, timer, interval or subscription without a matching removal when its owner goes away, because each one keeps its closure and everything it references alive.
- **RSRC-08** A pooled connection MUST NOT be held while waiting on something unrelated to the database (a call to another system, a user, a sleep), because the pool then empties under load while its connections sit idle.

**SHOULD**

- Acquiring from a pool SHOULD have a timeout, so an exhausted pool produces a clear error instead of a hang (RESIL-01 in [resilience-and-retries](./resilience-and-retries.md)).
- HTTP clients SHOULD be created once and reused, so connections are kept alive.
- Pools SHOULD start small (5–10 connections per instance is enough for most applications) and grow only on evidence of waiting.
- Temporary files SHOULD be created in the system temp directory and removed in a `finally`.
- Stream pipelines SHOULD use a construct that propagates errors and back-pressure between stages and closes all of them when one fails.
- Shutdown SHOULD have a hard deadline shorter than the platform's kill timeout, after which the process exits anyway.

**SHOULD NOT**

- Code SHOULD NOT rely on garbage collection or finalisers to release non-memory resources. They run late or never.
- The agent SHOULD NOT tune memory or pool settings without a measurement ([performance-principles](./performance-principles.md)).

**MAY**

- A short-lived script MAY let process exit release its resources, as long as it flushes writes and closes transactions before exiting.

## 4. Responsibilities

| Belongs here | Does not belong here (and where it goes instead) |
| --- | --- |
| Release on all paths | Transaction scope and boundaries → [transactions](../05-data-and-persistence/transactions.md) |
| Pool creation, sizing, limits | Object lifetimes in the DI container → [dependency-injection](../03-components-and-responsibilities/dependency-injection.md) |
| Streaming and memory bounds | Upload security (type, content checks) → [input-validation](../08-security/input-validation.md) |
| In-process graceful shutdown | Load balancer draining and rollout order → [deployment](../11-devops-and-delivery/deployment.md) |
| Listener and timer cleanup | Cache policy → [caching](../05-data-and-persistence/caching.md) |

## 5. Implementation Guidelines

**Who owns what**

| Resource | Created | Released |
| --- | --- | --- |
| Database pool, HTTP client, cache client, queue client | Once at startup (composition root) | At shutdown |
| A connection or transaction from the pool | Per operation, by the framework, ORM or unit of work | End of that operation, always |
| File handle, stream, temp file | In the function that uses it | Same function, `finally` |
| Listener, timer, subscription | By a component | When that component is disposed |

Most frameworks and ORMs handle per-operation connections for you. Use that. Take a raw connection by hand only when you must, and then inside a scoped helper.

**Sizing a database pool.** Work it out, do not guess:

```text
database max connections        100
reserved (migrations, admin)    −10
available                        90
web instances 4 × pool 10        40
worker instances 2 × pool 10     20
total used                       60   → fits, with headroom for a rolling deploy
                                         (old and new instances overlap)
```

Remember the overlap: during a rolling deploy both versions hold pools. On serverless or very high instance counts, put a connection pooler in front of the database rather than raising its limit.

**Graceful shutdown sequence** for a web process:

1. Receive the termination signal (`SIGTERM`).
2. Report "not ready" on the readiness check so the load balancer stops sending traffic ([observability](../11-devops-and-delivery/observability.md)).
3. Stop accepting new connections; let in-flight requests finish.
4. Stop consumers and schedulers; finish or release in-flight jobs (BGJOB-07 in [background-processing](./background-processing.md)).
5. Flush logs and telemetry; close database pools and other clients.
6. Exit with code 0. If the deadline passes first, log what was still running and exit non-zero.

Use the framework's shutdown hooks where they exist; they already implement most of this. In containers the signal must reach the application process ([containers](../11-devops-and-delivery/containers.md)).

**Memory.** Set an explicit memory limit for the process or container and make the runtime aware of it. Investigate steady growth with a heap snapshot before raising the limit.

## 6. Decision Criteria

```text
Does the code obtain something that has close/release/dispose/unsubscribe?
├─ no  → nothing to do.
└─ yes → Does the framework manage its lifetime (request-scoped session, DI-managed client)?
         ├─ yes → let it. Do not close it yourself.
         └─ no  → wrap the use in the scoped construct (RSRC-01).

Is the data size decided by a user or by table size?
├─ no (small, fixed) → loading it into memory is fine.
└─ yes → stream or page it, and cap the input size (RSRC-04).
```

A small project meets this file by using the framework's connection handling, setting the pool size, streaming uploads and exports, and enabling the framework's shutdown hook. It does not need custom pool managers, object pools or memory tuning.

## 7. Recommended Examples

```ts
// Correct: the connection goes back to the pool on every path.
async function withConnection<T>(pool: Pool, work: (connection: Connection) => Promise<T>): Promise<T> {
  const connection = await pool.acquire({ timeoutMs: 2_000 });
  try {
    return await work(connection);
  } finally {
    connection.release();
  }
}
```

```ts
// Correct: export streams rows to the response; memory stays flat whatever the row count.
async function exportOrdersCsv(filter: OrderFilter, response: WritableStream): Promise<void> {
  const rows = orderQueries.streamForExport(filter);   // database cursor, not an array
  await pipeline(rows, toCsvLines(), response);        // back-pressure and cleanup on error
}
```

```ts
// Correct: graceful shutdown with a hard deadline.
async function shutdown(signal: string): Promise<void> {
  logger.info('Shutdown started', { signal });
  const forceExit = setTimeout(() => {
    logger.error('Shutdown deadline exceeded; exiting');
    process.exit(1);
  }, 25_000);                                          // platform kills at 30 s

  health.markNotReady();
  await httpServer.close();                            // stop accepting; wait for in-flight requests
  await jobWorker.stop();                              // finish or release current jobs
  await databasePool.close();
  await logger.flush();
  clearTimeout(forceExit);
  process.exit(0);
}

process.once('SIGTERM', () => void shutdown('SIGTERM'));
process.once('SIGINT', () => void shutdown('SIGINT'));
```

## 8. Anti-Patterns

```ts
// Incorrect: connection leaks whenever the query throws; a new pool on every call.
async function findOrder(orderId: string): Promise<Order> {
  const pool = new Pool(databaseConfig);
  const connection = await pool.acquire();
  const row = await connection.query('SELECT * FROM orders WHERE id = $1', [orderId]);
  connection.release();
  return toOrder(row);
}
```

Violates RSRC-01 and RSRC-02. After enough errors the database refuses new connections.

```ts
// Incorrect: whole upload and whole table in memory.
async function importProducts(request: UploadRequest): Promise<void> {
  const content = await request.file.readAll();                // 2 GB upload → 2 GB of memory
  const existing = await productRepository.findAll();          // every product
  // …
}
```

Violates RSRC-04. Enforce a size limit, parse the file as a stream, and look products up in batches.

```ts
// Incorrect: a "cache" that never forgets, and a listener that is never removed.
const invoiceCache = new Map<string, Invoice>();

class OrderStatusBanner {
  constructor(orderEvents: EventBus) {
    orderEvents.on('order.shipped', (event) => this.render(event));
  }
}
```

Violates RSRC-06 and RSRC-07. Bound the cache with a size and TTL; keep the unsubscribe function and call it on dispose.

Other anti-patterns: holding a transaction open while calling the payment gateway (RSRC-08); no `SIGTERM` handler, so each deploy returns 502s (RSRC-05); raising the database connection limit instead of fixing a leak; closing a framework-managed session by hand and breaking the next user of it.

## 9. Exceptions

- Serverless functions do not control their own shutdown; RSRC-05 reduces to "finish and flush before returning". Clients are still created once per execution environment, outside the handler.
- Front-end code follows RSRC-06 and RSRC-07 through the framework's cleanup mechanism; see the technology files in section 13.
- A lasting deviation is recorded in `.ai/project/profile.md` with the rule ID.

## 10. Verification Checklist

- [ ] Every manually acquired resource in the change is released in a scoped construct.
- [ ] No pool or client is constructed per request or per call.
- [ ] Pool maximums are set explicitly, and the total across instances fits the database limit.
- [ ] User-sized or data-sized payloads are streamed or paged, with an input size limit.
- [ ] No new unbounded in-memory collection; caches have a size and expiry.
- [ ] Listeners, timers and subscriptions added in the change have a removal.
- [ ] The process handles the termination signal, with a deadline, and closes its pools.
- [ ] No connection or transaction is held across a call to another system.
