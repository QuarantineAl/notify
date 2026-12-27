# ORM Guidelines and Connection Management

> Scope: using an ORM or query builder well, whatever the product: loading strategy, sessions and their lifetime, raw SQL, bulk operations, models versus domain entities, and database connection management and pooling. Whether to put a repository over the ORM is in data-access; specific ORMs are covered in the technology files.
> Rule ID prefix: `ORM`
> Related: [data-access](./data-access.md), [query-optimization](./query-optimization.md), [transactions](./transactions.md), [migrations](./migrations.md), [entities-and-models](../03-components-and-responsibilities/entities-and-models.md), [resource-management](../10-performance-and-reliability/resource-management.md), [13-technology-specific](../13-technology-specific/README.md)

## At a glance

- **ORM-01, ORM-11** Bind every value as a parameter, including raw SQL and raw fragments. Unbindable identifiers (sort columns) come from an allow-list. No credentials or connection strings in source code or logs.
- **ORM-02, ORM-08** Scope a session to one request, job or message, never share it between concurrent operations, close it at the end. Never use entities or lazy relations after their session closed or hand them to code that outlives it.
- **ORM-03, ORM-10** Load related data deliberately in the query (eager, join, one batched query), never lazily in a loop. Change many rows with one set-based statement, not load-and-save in a loop.
- **ORM-04, ORM-05** Take every connection from one pool per process and return it on every path, errors included. Set the pool maximum explicitly: instances × pool size plus jobs, migrations and admin stays below the server limit.
- **ORM-06, ORM-09** Put a timeout on acquiring a connection and on each statement. Never hold a connection or open transaction while waiting on something slow that is not the database (HTTP, uploads, brokers, user input).
- **ORM-07** In shared environments, change the schema only through reviewed migrations, and disable the ORM's automatic schema synchronisation there.

## 1. Purpose

An ORM removes a great deal of repetitive code and brings its own failure modes: queries you did not know you ran, objects that reach back to the database at surprising moments, sessions that live too long, and connection pools that run dry. This file gives the product-independent rules for getting the benefit without the surprises. It applies to any project using an ORM, a query builder or a raw driver with a pool. For Eloquent, EF Core, SQLAlchemy, JPA/Hibernate, Prisma and TypeORM specifics, read the matching technology file after this one.

## 2. Core Principles

- **The ORM generates SQL; you are still responsible for the SQL.** Know which statements a piece of code runs. If you cannot say, turn on query logging and look.
- **Loading is a decision, made where the query is written.** What gets loaded with an entity should be visible at the query, not triggered later by whichever property happens to be touched.
- **A session is a unit of work for one operation.** It tracks objects and holds a connection. Short-lived and private to one request, it is safe. Long-lived or shared, it serves stale data and leaks memory.
- **Connections are a scarce, shared resource.** A database accepts a limited number. Every connection held while waiting on something else is capacity taken from other requests.
- **Use the ORM for what it is good at, and SQL for the rest.** Entity loading and saving, yes. Reports, bulk updates and complex aggregates are often clearer and much faster in SQL.
- **Follow the ORM's grain.** Use its documented conventions for the things it does well. Fighting the ORM to make it look like another one produces the worst of both.

## 3. Mandatory Rules

**MUST**

- **ORM-01** Queries MUST pass all values as bound parameters, including in raw SQL and in ORM "raw fragment" escape hatches, because interpolating values into SQL text is SQL injection regardless of which library sends it. Identifiers that cannot be parameterised (column names for sorting) come from an allow-list; see [pagination-filtering-sorting](./pagination-filtering-sorting.md).
- **ORM-02** A session / context / entity manager / unit of work MUST be scoped to a single request, job or message, MUST NOT be shared between concurrent operations, and MUST be closed when the operation ends, because sessions are not safe for concurrent use, accumulate tracked entities, and hold a connection.
- **ORM-03** Related data that a piece of code will use MUST be loaded deliberately in the query (eager loading, a join, or one batched second query), because relying on lazy loading inside a loop produces one query per row (the N+1 problem); see [query-optimization](./query-optimization.md).
- **ORM-04** Every database connection MUST come from a connection pool created once per process and MUST be returned to it on every code path, including errors, because opening a connection per query is slow and exhausts the server, and a connection that is not returned is lost to all later requests until the process restarts.
- **ORM-05** The pool's maximum size MUST be set explicitly and sized against the database's connection limit across all running instances (instances × pool size, plus migrations, jobs and admin access, below the server's maximum), because defaults multiplied by autoscaling exhaust the database and take down every instance at once.
- **ORM-06** Acquiring a connection and running a statement MUST each have a timeout, because a query that never returns, or a wait for a connection that never frees, otherwise holds a request thread indefinitely and spreads the outage. Timeout policy is owned by [resilience-and-retries](../10-performance-and-reliability/resilience-and-retries.md).
- **ORM-07** Schema changes in shared environments (staging, production) MUST be made by reviewed migrations, and the ORM's automatic schema synchronisation MUST be disabled there, because auto-sync can drop columns and data on a model change and leaves no record of what changed. See [migrations](./migrations.md).

**MUST NOT**

- **ORM-08** Entities or lazily loading relations MUST NOT be accessed after their session has closed, and MUST NOT be handed to code (serialisers, templates, background tasks) that outlives it, because the access either fails or, worse, opens a new implicit connection outside any transaction. Convert to plain data first.
- **ORM-09** Code MUST NOT hold a database connection or open transaction while waiting on anything slow that is not the database (HTTP calls, file uploads, message brokers, user input), because the pool drains under load while the connections sit idle. See TXN rules in [transactions](./transactions.md).
- **ORM-10** Bulk changes to many rows MUST NOT be done by loading each entity and saving it in a loop when a single set-based statement can express the change, because it issues thousands of round trips, holds a long transaction, and loads data the code never needed. Section 5 covers what to remember when bypassing entity logic.
- **ORM-11** Database credentials and connection strings MUST NOT appear in source code or logs, because they grant full data access. See [secrets-management](../08-security/secrets-management.md).

**SHOULD**

- Read-only queries SHOULD select only the columns they need (projections) and SHOULD disable change tracking where the ORM supports it.
- Lazy loading SHOULD be disabled or made to raise an error by default where the ORM allows, so that an unplanned load is a visible failure in tests and not a silent slowdown in production.
- Query logging SHOULD be enabled in development and in tests for the code being written, and the number of statements checked for new endpoints.
- Model classes SHOULD declare their table, keys and relations explicitly enough that the mapping is readable without running the application.
- The ORM's own exceptions (unique violation, optimistic lock failure, not found) SHOULD be translated to application errors at the data access boundary; see [error-handling](../07-quality-and-maintainability/error-handling.md).

**SHOULD NOT**

- You SHOULD NOT put business queries in ORM lifecycle hooks (before/after save), because they run on every save from every code path, including imports and fixes.
- You SHOULD NOT use the ORM's "load everything" call (`all()`, `findMany()` without limit) on tables that grow.
- You SHOULD NOT hand-tune pool sizes upward to fix slowness before checking for slow queries and held connections; a bigger pool usually moves the bottleneck to the database.

**MAY**

- You MAY use raw SQL or the query builder for reports, complex joins, window functions, upserts and bulk statements.
- You MAY let ORM models carry business behaviour when the ORM does not distort them; see [data-access](./data-access.md) for when to split domain and persistence models.

## 4. Responsibilities

| The ORM / data layer is responsible for | Not responsible for (and where it goes) |
| --- | --- |
| Mapping rows to objects and back | Business rules and decisions (entities, use cases) |
| Generating and executing parameterised SQL | Input validation ([validation](../07-quality-and-maintainability/validation.md)) |
| Tracking changes and flushing them in a transaction | Deciding the transaction boundary (use case; see [transactions](./transactions.md)) |
| Managing the connection pool | API response shape ([dto-and-data-transfer](../03-components-and-responsibilities/dto-and-data-transfer.md)) |
| Translating database errors | Schema evolution ([migrations](./migrations.md)) |

## 5. Implementation Guidelines

### Loading strategies

| Strategy | What happens | Use when |
| --- | --- | --- |
| **Eager (join or batched include)** | Related rows are loaded with the query, in the same statement or one extra statement for all parents | You know the code will use the relation. The default for anything in a loop. |
| **Explicit** | You call a load for the relation when you decide you need it | The relation is needed only on some paths |
| **Lazy** | First access to the property runs a query | Rarely. Single-entity paths where the relation is occasionally needed. Never in loops. |
| **Projection** | Select only chosen columns into a DTO | Lists, reports, API responses |

Joining several one-to-many relations in one statement multiplies rows (an order with 10 lines and 3 payments returns 30 rows). Prefer the ORM's batched include (one extra `WHERE parent_id IN (…)` query per relation) for collections.

### Session lifetime

- Web request: one session per request, opened on first use, closed at the end by the framework or DI container.
- Background job or message: one session per job or message, never per worker process.
- Long batch: a fresh session per batch of rows, cleared between batches, so tracked entities do not accumulate.
- Never: a session stored in a static field, a singleton service or shared between parallel tasks. Parallel work needs one session per task.
- After an error inside a session, discard it (TXN-13 in [transactions](./transactions.md)).

### Connection management and pooling

- **One pool per process**, created at start-up, closed on graceful shutdown ([resource-management](../10-performance-and-reliability/resource-management.md)).
- **Sizing.** Start small. A pool of 5 to 20 connections per instance serves most web workloads, because a connection is only needed while a statement runs. Compute: `instances × max pool size + reserve ≤ database max connections`. With many instances or serverless functions, put an external connection pooler between the application and the database, or use the provider's pooled endpoint, and keep each instance's pool very small.
- **Acquire late, release early.** Take a connection when the first statement runs and give it back as soon as the transaction ends. Most ORMs do this when sessions are scoped correctly.
- **Timeouts.** Set a connection-acquire timeout (seconds, not minutes), a statement timeout, and an idle-in-transaction timeout on the database side where available. Without them, one stuck query can consume the pool.
- **Always-release construct.** Use the language's scoped-resource construct (`try/finally`, `using`, `with`, a callback API) for every manually acquired connection (ORM-04).
- **Health.** Enable the pool's connection validation or maximum lifetime so connections dropped by a firewall or a database fail-over are replaced. Expose pool metrics (in use, idle, waiting) per [observability](../11-devops-and-delivery/observability.md).
- **Read replicas.** If used, route only reads that tolerate replication lag to them, and never the read half of a read-then-write decision.

### Raw SQL and bulk operations

- Use the ORM's parameter binding for raw SQL (ORM-01). Keep raw SQL in the data access layer the project uses (query function, repository, query service), not inline in business code.
- Map raw results to typed DTOs at once; do not pass untyped rows around.
- A set-based update or delete bypasses entity logic: lifecycle hooks do not run, optimistic `version` columns are not bumped unless you write it, tracked entities in the current session become stale, and domain events are not raised. Handle each of those explicitly, or do not bypass.
- Insert many rows with a multi-row insert or the driver's bulk API, in batches of a bounded size.

### Models and domain entities

Default: the ORM model is the entity, and it may hold behaviour. Split into a separate domain entity and persistence model only under the conditions in [data-access](./data-access.md) step 3. Either way: API responses are DTOs (DACC-08), and nothing outside the data layer receives a live, lazily loading object unless the session is guaranteed to be open (ORM-08).

## 6. Decision Criteria

```text
Writing a query. ORM API or SQL?
├─ Load / save entities by key or simple conditions            → ORM API.
├─ List or report with joins, grouping, window functions       → query builder or SQL, into a DTO.
├─ Change many rows by a condition                             → one set-based statement.
└─ The ORM expression is harder to read than the SQL it emits  → SQL.

Loading a relation?
├─ Used for every row in a collection → eager / batched include, or a projection.
├─ Used on some code paths only       → explicit load on those paths.
└─ Not used                           → do not load it.

Pool exhausted or slow?
1. Look for slow statements and missing indexes.          (query-optimization)
2. Look for connections held across external calls.       (ORM-09)
3. Look for leaked connections / unclosed sessions.       (ORM-02, ORM-04)
4. Only then consider the pool size, within the database's limit. (ORM-05)
```

A small project needs: correct session scope, explicit loading, a sized pool with timeouts, migrations. It does not need read replicas, an external pooler, or split domain/persistence models.

## 7. Recommended Examples

```ts
// Correct: loading is decided at the query; the response is plain data. (Illustrative ORM API.)
export async function getOrderDetails(orm: Orm, orderId: string): Promise<OrderDetails | null> {
  const order = await orm.orders.findUnique({
    where: { id: orderId },
    include: { lines: true, customer: { select: { id: true, fullName: true } } },
  });
  return order ? toOrderDetails(order) : null;      // mapped before the session ends
}
```

```ts
// Correct: a set-based statement instead of load-modify-save in a loop.
export async function cancelStalePendingOrders(db: Database, olderThan: Date): Promise<number> {
  const result = await db.execute(
    `UPDATE orders
        SET status = 'cancelled', cancelled_at = now(), version = version + 1
      WHERE status = 'pending' AND placed_at < $1`,
    [olderThan],
  );
  return result.rowCount;
}
```

The statement bumps `version` itself because the ORM's optimistic locking is bypassed.

```ts
// Correct: pool created once, bounded, with timeouts; connection always released.
export const pool = createPool({
  connectionString: config.databaseUrl,      // from configuration, never hard-coded
  max: 10,
  acquireTimeoutMs: 5_000,
  statementTimeoutMs: 15_000,
  maxLifetimeMs: 30 * 60_000,
});

export async function withConnection<T>(work: (conn: Connection) => Promise<T>): Promise<T> {
  const conn = await pool.acquire();
  try {
    return await work(conn);
  } finally {
    conn.release();
  }
}
```

## 8. Anti-Patterns

```ts
// Incorrect: lazy loading in a loop, and entities escaping the session.
const orders = await orm.orders.findMany({ where: { status: 'paid' } });
for (const order of orders) {
  const customer = await order.customer;     // 1 query per order
  const lines = await order.lines;           // 1 more per order
  report.push({ order, customer, lines });
}
return report;                               // live entities handed to the serialiser
```

For 200 orders this is 401 queries (ORM-03), and the serialiser may trigger more after the session has closed (ORM-08). Use an include or a projection and return DTOs.

```ts
// Incorrect: interpolated raw SQL and a connection per call.
async function findByEmail(email: string) {
  const conn = await connect(process.env.DB_URL!);            // new connection each time
  const rows = await conn.query(`SELECT * FROM customers WHERE email = '${email}'`);
  return rows[0];                                             // never closed
}
```

SQL injection (ORM-01), no pool and a leaked connection (ORM-04), `SELECT *`.

```ts
// Incorrect: a connection held while calling the payment provider.
await db.transaction(async (tx) => {
  const order = await loadOrder(tx, orderId);
  const result = await paymentGateway.charge(order.id, order.total, token);   // seconds, sometimes
  await markPaid(tx, order.id, result.providerReference);
});
```

Under load every pooled connection waits on the provider (ORM-09). See [transactions](./transactions.md) for the restructured version.

**Other forms:**

- One session in a singleton service used by all requests (ORM-02).
- `for (const p of products) { p.price *= 1.1; await p.save(); }` over 50,000 rows (ORM-10).
- Auto-sync enabled in production "to save writing migrations" (ORM-07).
- Pool `max: 100` on each of 20 instances against a database that allows 200 connections (ORM-05).
- Joining three collections in one query and de-duplicating 40,000 returned rows in memory.
- A lifecycle hook that sends an email on every save.
- Wrapping the ORM so thoroughly that eager loading and projections are no longer reachable; see [data-access](./data-access.md) DACC-06.

## 9. Exceptions

- **Local development and automated tests** may use schema auto-sync or recreate the schema from models, provided migrations are also run in CI so they stay valid (ORM-07 covers shared environments).
- **Command-line scripts and migrations** may open a single dedicated connection without a pool.
- **Streaming large result sets** holds a connection for the duration by design. Use a dedicated, bounded concurrency for such jobs so they cannot starve request traffic.
- **Serverless platforms** may not keep a process-level pool alive between invocations; use the platform's pooled database endpoint and the technology file's guidance.

Name the rule ID and the reason when deviating; record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] I know (from the query log or by reading) how many statements each new operation runs.
- [ ] No relation is lazily loaded inside a loop.
- [ ] All values are bound parameters, including in raw SQL.
- [ ] Sessions are per request / job; none is static, singleton or shared across parallel tasks.
- [ ] No entity or lazy relation is used after its session closed or passed to a serialiser or background task.
- [ ] The pool is created once, has an explicit maximum that fits the database limit across instances, and has acquire and statement timeouts.
- [ ] Every manually acquired connection is released in a `finally` or equivalent.
- [ ] No connection or transaction is held across an external call.
- [ ] Bulk changes use set-based statements and handle version columns, hooks and events deliberately.
- [ ] Auto-sync is off outside local development; schema changes are migrations.
