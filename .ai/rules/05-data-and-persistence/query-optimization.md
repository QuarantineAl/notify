# Query Optimization

> Scope: finding and fixing slow or wasteful database access: N+1 queries, over-fetching, unbounded results, reading query plans, and adding indexes for specific queries. Baseline indexes and schema shape are in database-design; pagination is in pagination-filtering-sorting; caching is in caching.
> Rule ID prefix: `QOPT`
> Related: [database-design](./database-design.md), [orm-guidelines](./orm-guidelines.md), [pagination-filtering-sorting](./pagination-filtering-sorting.md), [caching](./caching.md), [performance-principles](../10-performance-and-reliability/performance-principles.md), [observability](../11-devops-and-delivery/observability.md), [migrations](./migrations.md)

## At a glance

- **QOPT-01** No query per item of a collection (N+1) when a join, eager load or one batched `IN` query can fetch the same data.
- **QOPT-02, QOPT-03** Bound every query on a growing set with a `LIMIT`, or stream or batch it. Filter, aggregate, check existence and sort in the database, not in application code.
- **QOPT-04** Check every new or changed query on a table expected to be large against its query plan with representative data volume before release.
- **QOPT-05** An optimisation that adds complexity (denormalisation, caching, hand-written SQL, hints) needs a before-and-after measurement in the change description.
- **QOPT-06** On hot paths and list endpoints, never select all columns (`SELECT *`, full entities) when only some are used.
- **QOPT-07** Never create or drop indexes on large, live tables in a way that blocks writes. Use the online method (`CREATE INDEX CONCURRENTLY`).
- **QOPT-08** Never weaken correctness for speed: no dropped constraints, removed transactions or uncommitted reads.

## 1. Purpose

In most business applications the database is where the time goes, and a small number of mistakes cause most of it: a query per row, loading far more than is used, queries with no usable index, and queries with no limit. This file tells you which of those to avoid always, because avoiding them is free, and how to approach everything else: measure, read the plan, change one thing, measure again. It applies to every project with a database. SQL examples are PostgreSQL flavour; `EXPLAIN` output and some index features differ by database.

## 2. Core Principles

- **Avoid the known-bad shapes always; optimise everything else only on evidence.** N+1, unbounded queries and work done in the application that belongs in the database are defects, not tuning opportunities. Beyond those, do not optimise without a measurement. See [performance-principles](../10-performance-and-reliability/performance-principles.md).
- **Count round trips first.** One query returning 100 rows is far cheaper than 100 queries returning one row each. The number of statements per request is the first number to check.
- **Fetch what you use.** Rows and columns you do not need still cost I/O, memory, network and mapping time.
- **Let the database do set work.** Filtering, joining, aggregating and sorting belong in SQL, close to the data and its indexes, not in loops over loaded objects.
- **An index is a trade.** It speeds reads that can use it and slows every write to the table. Add each one for a query you can name.
- **The query plan is the evidence.** Guessing which index helps is unreliable. `EXPLAIN` tells you what the database does.
- **Test with realistic volume.** Every query is fast on 50 rows.

## 3. Mandatory Rules

**MUST**

- **QOPT-02** Every query that can return a growing number of rows MUST be bounded by a `LIMIT` (through pagination or an explicit maximum) or processed as a stream or in batches, because an unbounded result set grows with the table until it exhausts memory or times out. See [pagination-filtering-sorting](./pagination-filtering-sorting.md).
- **QOPT-03** Filtering, aggregation (count, sum, min, max), existence checks and sorting MUST be done in the database query, not by loading rows and computing in application code, because the database can use indexes and returns only the answer, while the application version transfers and maps every row.
- **QOPT-04** A new or changed query on a table expected to be large MUST be checked against its query plan with representative data volume before release, because a full table scan is invisible on small development data and becomes an incident in production.
- **QOPT-05** An optimisation that makes code more complex (denormalisation, caching, hand-written SQL replacing clear ORM code, hints) MUST be justified by a measurement before and after, recorded in the change description, because unmeasured optimisations add permanent complexity and frequently do not help.

**MUST NOT**

- **QOPT-01** Code MUST NOT execute a query per item of a collection (the N+1 pattern) when the same data can be fetched with a join, an eager load or one batched `IN` query, because the cost grows linearly with data size: unnoticed with 10 rows in development, a timeout with 1,000 in production.
- **QOPT-06** Queries on hot paths and list endpoints MUST NOT select all columns (`SELECT *` or loading full entities) when only some are used, particularly where rows include large text, JSON or binary columns, because the unused data dominates the I/O and can prevent index-only access.
- **QOPT-07** Indexes on large, live tables MUST NOT be created or dropped in a way that blocks writes for the duration; use the database's online method (in PostgreSQL `CREATE INDEX CONCURRENTLY`), because a blocking index build on a busy table is an outage. See [migrations](./migrations.md).
- **QOPT-08** You MUST NOT disable or weaken correctness (dropping a constraint, removing a transaction, reading uncommitted data) to make a query faster, because data integrity ranks above performance; find another optimisation.

**SHOULD**

- You SHOULD check the number of statements a new endpoint executes (query log or test assertion) before calling it done.
- You SHOULD use `EXISTS` for existence checks and avoid `COUNT(*)` when the question is "is there at least one".
- Predicates SHOULD be written so an index can be used: compare the bare column (`placed_at >= $1`), not a function of it (`date(placed_at) = $1`), and avoid leading-wildcard `LIKE '%term'`.
- Slow-query logging SHOULD be enabled in every environment with a threshold, and statement timeouts set ([orm-guidelines](./orm-guidelines.md) ORM-06).
- When several independent queries are needed for one response, you SHOULD consider whether one query can return it; if not, running a small fixed number of queries is fine.

**SHOULD NOT**

- You SHOULD NOT add an index without naming the query it serves and confirming with the plan that the query uses it.
- You SHOULD NOT keep indexes that no query uses; check the database's index usage statistics periodically on large tables.
- You SHOULD NOT reach for caching, read replicas or read models before the query and its indexes have been examined.
- You SHOULD NOT rewrite readable ORM code into SQL for a query that is not slow.

**MAY**

- You MAY use database-specific features (partial indexes, covering indexes, materialised views, window functions) where they solve a measured problem; say in a comment which database feature the code depends on.

## 4. Responsibilities

| Who | Is responsible for |
| --- | --- |
| The author of a query | Knowing its statement count, that it is bounded, and that it has a usable index at production volume |
| The data access layer (service, repository, query service) | Batching and eager loading so callers cannot cause N+1 by accident |
| The schema / migrations | Indexes, created safely |
| Monitoring | Surfacing slow statements, statement counts per request and pool saturation ([observability](../11-devops-and-delivery/observability.md)) |

Not here: application-level performance (CPU, memory, concurrency) is in [performance-principles](../10-performance-and-reliability/performance-principles.md); scaling the database tier is in [scalability](../10-performance-and-reliability/scalability.md).

## 5. Implementation Guidelines

### N+1: recognise and fix

It appears when code loads a list and then, for each item, loads something related. The loop may be hidden: in a template, a serialiser, a mapper, a GraphQL resolver, or a lazy property.

| Where it hides | Fix |
| --- | --- |
| Lazy relation accessed in a loop | Eager load / batched include in the original query ([orm-guidelines](./orm-guidelines.md)) |
| `for (order of orders) await customers.findById(order.customerId)` | Collect IDs, one `WHERE id IN (…)` query, build a map by ID |
| Per-row count or sum (`order.lines.length`) | Aggregate in SQL: join with `GROUP BY`, or a correlated subquery |
| Serialiser or resolver loading children per parent | Batch loader keyed by parent ID, or load in the query that feeds the serialiser |
| Repository method called per item by a use case | Add a batch method (`findByIds`) |

Detection: enable the query log and look for the same statement repeated with different parameters; in tests, assert a maximum statement count for list endpoints.

### Adding an index for a query

1. Get the actual SQL and its parameters (from the query log).
2. Run `EXPLAIN (ANALYZE, BUFFERS)` (PostgreSQL) on data of production-like size. Look for sequential scans on large tables, row estimates far from actual, sorts spilling to disk, and nested loops over many rows.
3. Design the index for the predicate:
   - **Composite order**: equality columns first, then the range or sort column. For `WHERE customer_id = $1 AND status = $2 ORDER BY placed_at DESC`: `(customer_id, status, placed_at DESC)`.
   - A composite index serves queries on its **leading** columns only. `(customer_id, placed_at)` helps `WHERE customer_id = …`; it does not help `WHERE placed_at > …` alone.
   - **Selectivity**: an index on a column with few distinct values (a boolean, a status with three values) rarely helps by itself. Combine it, or use a **partial index** on the rare value: `CREATE INDEX … ON orders (placed_at) WHERE status = 'pending'` (PostgreSQL).
   - **Covering**: including the selected columns lets the database answer from the index alone (`INCLUDE (…)` in PostgreSQL and SQL Server). Use for hot, narrow queries.
   - **Sorting**: an index in the query's `ORDER BY` order lets the database stop after `LIMIT` rows without sorting everything.
4. Create it online (QOPT-07) and re-run `EXPLAIN` to confirm it is used and the time dropped.
5. Remove any index it makes redundant (`(customer_id)` is redundant once `(customer_id, placed_at)` exists).

### Query shapes to prefer

- `EXISTS (SELECT 1 …)` over `COUNT(*) > 0`.
- Keyset pagination over large `OFFSET`s ([pagination-filtering-sorting](./pagination-filtering-sorting.md)).
- One `INSERT … VALUES (…), (…), (…)` or bulk API over many single inserts; batch size bounded (hundreds to low thousands).
- `UPDATE … WHERE` over load-modify-save loops ([orm-guidelines](./orm-guidelines.md) ORM-10).
- Upsert (`INSERT … ON CONFLICT … DO UPDATE` in PostgreSQL; `MERGE` or the equivalent elsewhere) over select-then-insert-or-update, which is also a race.
- Streaming or batched iteration by key for exports and jobs over loading the full table.
- `UNION ALL` of two indexed queries over an `OR` across different columns, when the plan shows the `OR` preventing index use.

### Order of remedies for a slow read

1. Fix the query shape (N+1, over-fetching, missing limit, non-indexable predicate).
2. Add or correct an index.
3. Rewrite as a purpose-built query (projection, SQL).
4. Precompute in the database: a stored total, a materialised view refreshed on a schedule.
5. Cache ([caching](./caching.md)).
6. Read replica, or a read model ([cqrs](../04-design-patterns/cqrs.md)).

Each step down adds more to operate and more ways to serve stale data. Do not skip steps.

## 6. Decision Criteria

```text
Is the code running a query inside a loop, or loading rows to filter/count/sum in memory,
or running a query with no bound on rows?
├─ yes → fix now, no measurement needed.                 (QOPT-01, QOPT-02, QOPT-03)
└─ no  → Is there a measured problem (slow endpoint, slow-query log entry, load test)?
         ├─ no  → leave it. Clear code wins. Stop.        (QOPT-05)
         └─ yes → EXPLAIN the statement on realistic data.
                  ├─ scan / sort on a large table → index for the predicate; re-measure.
                  ├─ plan is fine, too much data returned → projection, pagination.
                  ├─ many statements → batch / join.
                  └─ inherently expensive (large aggregate) → precompute, then cache.
```

On a small project with small tables, the first branch is the whole of this file. Do not go index-hunting on a table with 2,000 rows.

## 7. Recommended Examples

```ts
// Correct: one query for the list, one batched query for the related data.
export async function listRecentOrders(db: Database, limit: number): Promise<OrderWithCustomer[]> {
  const orders = await db.query<OrderRow>(
    `SELECT id, order_number, customer_id, total_cents, placed_at
       FROM orders
      ORDER BY placed_at DESC, id DESC
      LIMIT $1`,
    [Math.min(limit, 100)],
  );
  const customerIds = [...new Set(orders.map((o) => o.customer_id))];
  const customers = await db.query<CustomerRow>(
    `SELECT id, full_name FROM customers WHERE id = ANY($1)`,     // PostgreSQL array parameter
    [customerIds],
  );
  const byId = new Map(customers.map((c) => [c.id, c]));
  return orders.map((o) => ({ ...o, customerName: byId.get(o.customer_id)!.full_name }));
}
```

Two statements regardless of how many orders are listed. A single `JOIN` is equally correct here.

```sql
-- Correct: aggregate in the database, existence with EXISTS (PostgreSQL)
SELECT c.id, c.full_name,
       count(o.id)                         AS order_count,
       coalesce(sum(o.total_cents), 0)     AS lifetime_total_cents
  FROM customers c
  LEFT JOIN orders o ON o.customer_id = c.id AND o.status <> 'cancelled'
 WHERE c.id = $1
 GROUP BY c.id, c.full_name;

SELECT EXISTS (SELECT 1 FROM orders WHERE customer_id = $1 AND status = 'pending');
```

```sql
-- Correct: an index designed for a named query, created without blocking writes (PostgreSQL)
-- Serves: "orders awaiting shipment, oldest first" in OrderQueries.ordersAwaitingShipment
CREATE INDEX CONCURRENTLY orders_paid_placed_idx
    ON orders (placed_at)
 WHERE status = 'paid';
```

## 8. Anti-Patterns

```ts
// Incorrect: N+1, in-memory aggregation, unbounded.
const customers = await orm.customers.findMany();                        // whole table
const result = [];
for (const customer of customers) {
  const orders = await orm.orders.findMany({ where: { customerId: customer.id } });  // 1 per customer
  const total = orders
    .filter((o) => o.status !== 'cancelled')                             // filter in memory
    .reduce((sum, o) => sum + o.totalCents, 0);                          // sum in memory
  result.push({ name: customer.fullName, total });
}
result.sort((a, b) => b.total - a.total);                                // sort in memory
return result.slice(0, 10);                                              // "top 10" after loading everything
```

With 20,000 customers this is 20,001 queries and every order row in memory to return ten lines. Breaks QOPT-01, QOPT-02, QOPT-03. One `GROUP BY … ORDER BY … LIMIT 10` statement does it.

```sql
-- Incorrect: predicates the index cannot serve
SELECT * FROM orders WHERE date(placed_at) = '2026-03-01';        -- function on the column
SELECT * FROM customers WHERE lower(email) = lower($1);           -- unless an expression index exists
SELECT * FROM products WHERE name LIKE '%chair%';                 -- leading wildcard
```

Rewrite the first as a range (`placed_at >= '2026-03-01' AND placed_at < '2026-03-02'`). Store emails normalised, or add an expression index. Use full-text or trigram search for "contains" queries.

**Other forms:**

- `if ((await count(orders where …)) > 0)` on a large table, where `EXISTS` stops at the first row.
- An index per column, none composite, and the slow query still scanning.
- Adding a cache in front of a query nobody has `EXPLAIN`ed.
- "Optimising" by removing the foreign key or the transaction (QOPT-08).
- A list endpoint that loads full entities including a large `description` and a JSON blob to show three columns (QOPT-06).
- Building an index with a plain blocking statement on a 50-million-row table during business hours (QOPT-07).
- `OFFSET 500000` on a user-facing list.
- Tuning on a laptop database with 100 rows and concluding the query is fast (QOPT-04).

## 9. Exceptions

- **Small, bounded tables.** Lookup tables (countries, tax rates, a few hundred rows) may be loaded whole and filtered in memory; state the bound in a comment.
- **A bounded N.** A fixed, small number of sequential queries (the three aggregates of one order) is not N+1. N+1 means the count grows with the data.
- **Cross-service data.** When related data lives in another service, a join is impossible; use the other service's batch endpoint, and cache with care.
- **Scheduled reports and exports** may run heavy queries, off the request path, with their own statement timeout and, where available, on a replica.

Name the rule ID and the reason when deviating; record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] No query runs inside a loop over rows; related data is joined or batched.
- [ ] I know the statement count of each new endpoint, and it does not grow with result size.
- [ ] Every query on a growing table has a limit, or streams / batches.
- [ ] Filtering, counting, summing and sorting happen in SQL.
- [ ] List and hot-path queries select only the columns used.
- [ ] New queries on large tables were checked with `EXPLAIN` on realistic volume and use an index.
- [ ] Each new index names the query it serves, was created with the online method, and replaced any index it made redundant.
- [ ] Any complexity added for speed has before/after numbers in the change description.
- [ ] No constraint, transaction or isolation guarantee was weakened for speed.
