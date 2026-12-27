# Performance Principles

> Scope: how to decide whether, where and how to optimise; query tuning, caching and resilience have their own files.
> Rule ID prefix: `PERF`
> Related: [query-optimization](../05-data-and-persistence/query-optimization.md), [caching](../05-data-and-persistence/caching.md), [pagination-filtering-sorting](../05-data-and-persistence/pagination-filtering-sorting.md), [scalability](./scalability.md), [concurrency-and-parallelism](./concurrency-and-parallelism.md), [observability](../11-devops-and-delivery/observability.md), [dry-kiss-yagni](../00-foundation/dry-kiss-yagni.md)

## At a glance

- **PERF-01, PERF-02** Before a performance change, measure and write down the baseline (what, how, the number). Afterwards measure again the same way; keep the change only if the number improved meaningfully.
- **PERF-03, PERF-04** Bound every operation over a collection that grows with business data (pagination, limit, batching, streaming). No query or network call per item when a batch form exists (`IN`, a join, a bulk endpoint).
- **PERF-05** An optimisation never changes behaviour: no stale prices or stock where current values are needed, no skipped validation, no dropped transaction. Accepted staleness is a product decision recorded in the profile.
- **PERF-06** Never add a cache, queue, denormalised table, read replica or hand-written data structure as a performance fix without a measurement showing the problem and that index, batch and limit were not enough.

## 1. Purpose

This file tells the agent when performance work is justified and how to do it without guessing. It prevents two opposite failures: code that falls over when the `orders` table reaches production size, and code made hard to read by optimisations nobody measured. It applies to every project; the amount of performance work it asks for grows with the project's size and load.

## 2. Core Principles

- **Measure first.** Intuition about where time goes is wrong more often than right. A profile, a query log or a trace turns a guess into a fact.
- **Correct, then clear, then fast.** Readable code is cheap to make fast later. Fast, unreadable code is expensive to make correct.
- **Avoiding premature optimisation is not permission to be careless.** Choosing a query per row over one query for all rows is not "simple", it is a defect that only shows with real data. Getting the shape right (bounded work, batch I/O, a sensible data structure) costs nothing in readability.
- **Almost all slowness in business applications is I/O.** Database queries, HTTP calls and file access dominate. CPU work in application code is rarely the problem.
- **A budget defines "fast enough".** Without a target there is no point at which optimisation stops.

## 3. Mandatory Rules

Words carry their RFC 2119 meaning. Every MUST and MUST NOT has an ID and a reason.

**MUST**

- **PERF-01** Before changing code for performance, the agent MUST measure the slow operation and write down the baseline (what was measured, how, the number), because without a baseline nobody can tell whether the change helped.
- **PERF-02** After an optimisation, the agent MUST measure again with the same method and keep the change only if the number improved meaningfully, because an optimisation that does not pay for its added complexity is pure cost.
- **PERF-03** Any operation over a collection that grows with business data (orders, customers, products, invoices) MUST be bounded by pagination, a limit, batching or streaming, because a list that has 50 rows in development has 5 million in production and loading it all exhausts memory and time.

**MUST NOT**

- **PERF-04** Code MUST NOT run a database query or a network call once per item of a collection when a batch form exists (one query with `IN`, a join, a bulk endpoint), because the cost multiplies by the collection size. This is the N+1 problem; the fixes are in [query-optimization](../05-data-and-persistence/query-optimization.md).
- **PERF-05** An optimisation MUST NOT change behaviour: no serving stale prices or stock from a cache where the business needs current values, no skipping validation, no dropping a transaction. Speed that breaks correctness is a bug. If the business accepts staleness, that is a product decision and is recorded in `.ai/project/profile.md`.
- **PERF-06** The agent MUST NOT add a cache, a queue, a denormalised table, a read replica or a hand-written data structure as a performance fix without a measurement that shows the problem and shows the simpler fixes (index, batch, limit) were not enough, because each of these adds a consistency problem that lives forever.

**SHOULD**

- Medium and large projects SHOULD write performance budgets for their main user journeys in `.ai/project/profile.md` (for example "p95 of `GET /orders` under 300 ms at 50 requests per second").
- New code SHOULD fetch only the columns and rows it uses.
- Independent I/O calls in one operation SHOULD run concurrently when each is slow and the count is small and fixed (see [concurrency-and-parallelism](./concurrency-and-parallelism.md)).
- Lookups inside a loop SHOULD use a map or set built once, not a linear search per iteration, when the collection can exceed a few hundred items.
- Work the user does not wait for (sending the order confirmation email, generating the invoice PDF) SHOULD move to a background job once it is measurably slow. See [background-processing](./background-processing.md).

**SHOULD NOT**

- The agent SHOULD NOT micro-optimise (replacing `map` with hand-rolled loops, caching property lookups, avoiding small allocations) outside a hot path proven by a profile.
- The agent SHOULD NOT optimise code while doing an unrelated task. Report the finding instead.

**MAY**

- A small project with no stated budget MAY use these working defaults: interactive reads under 300 ms and writes under 1 s at p95, measured on the server.

## 4. Responsibilities

| Belongs here | Does not belong here (and where it goes instead) |
| --- | --- |
| Deciding whether to optimise and proving the result | Index design, N+1 fixes, query plans → [query-optimization](../05-data-and-persistence/query-optimization.md) |
| Bounded work and batch I/O as defaults | What to cache and how to invalidate → [caching](../05-data-and-persistence/caching.md) |
| Performance budgets | Running more instances → [scalability](./scalability.md) |
| The list of usual culprits | Front-end rendering performance → the technology files in section 13 |

## 5. Implementation Guidelines

Work in this order. Stop as soon as the budget is met.

1. **State the target.** Which operation, how slow it is, how fast it has to be. If no budget exists, use the defaults above or ask.
2. **Reproduce with realistic data.** A table with 20 rows hides every problem. Seed the volume production has, or measure in an environment that has it.
3. **Measure where the time goes.** Use the cheapest tool that answers the question:
   - Query log or ORM debug output: how many queries does one request run, and how long does each take?
   - `EXPLAIN` / `EXPLAIN ANALYZE`: does the slow query use an index?
   - Request trace or timing logs: which outbound call dominates?
   - CPU profiler (`node --prof` or `--cpu-prof`, `py-spy`, `dotnet-trace`, Java Flight Recorder, Xdebug/Blackfire): only when the time is not in I/O.
4. **Fix the largest contributor only.** Then measure again.
5. **Record** the before and after numbers in the change description.

The usual culprits, in the order to check them:

| Culprit | Sign | First fix |
| --- | --- | --- |
| N+1 queries | Query count grows with the number of rows shown | Eager load or one batched query |
| Missing index | One query is slow; plan shows a full scan | Add the index |
| Unbounded result | Memory and time grow with table size | Paginate or stream |
| Over-fetching | `SELECT *` on wide rows, loading whole aggregates for a list | Select needed columns, use a read query |
| Chatty I/O | Many small sequential calls to a database, cache or API | Batch them, or run independent ones concurrently |
| Slow work inside the request | The user waits for email, PDF or a third-party sync | Background job |
| Repeated identical work | Same query or computation several times per request | Compute once and pass the result |
| Quadratic loop | Nested loop over two large collections | Build a map of one, loop the other |

Caching comes after all of these, because a cache hides the cause and adds invalidation.

## 6. Decision Criteria

```text
Is there a measurement or a user complaint showing an operation misses its budget?
├─ no  → Does the code do unbounded work or per-item I/O (PERF-03, PERF-04)?
│        ├─ yes → fix that shape now; it is a defect, not an optimisation.
│        └─ no  → do nothing. Write the clear version. Stop.
└─ yes → Measure where the time goes.
         ├─ database → query-optimization.md (queries, indexes), then pagination.
         ├─ outbound calls → batch, parallelise, then consider caching or a background job.
         └─ CPU in application code → profile, fix the algorithm, then consider a worker.
         After each fix: measure. Budget met? Stop.
```

## 7. Recommended Examples

```ts
// Correct: one query for the orders, one for all their customers, bounded by a page size.
async function listRecentOrders(page: PageRequest): Promise<OrderSummary[]> {
  const orders = await orderRepository.findRecent({ limit: page.size, after: page.cursor });
  const customerIds = [...new Set(orders.map((order) => order.customerId))];
  const customers = await customerRepository.findByIds(customerIds);
  const customerById = new Map(customers.map((customer) => [customer.id, customer]));

  return orders.map((order) => ({
    id: order.id,
    total: order.total,
    customerName: customerById.get(order.customerId)?.name ?? 'Unknown',
  }));
}
```

Two queries regardless of page size, a map for the lookup, and a limit on the result.

A change description that satisfies PERF-01 and PERF-02:

```text
GET /orders p95 was 1 840 ms with 200 000 orders (measured with k6, 20 virtual users, staging).
Cause: 51 queries per request (1 for orders, 50 for customers).
Fix: batch customer lookup. Now 2 queries, p95 95 ms, same test.
```

## 8. Anti-Patterns

```ts
// Incorrect: loads every order, then one query per order.
async function listRecentOrders(): Promise<OrderSummary[]> {
  const orders = await orderRepository.findAll();
  const summaries: OrderSummary[] = [];
  for (const order of orders) {
    const customer = await customerRepository.findById(order.customerId);
    summaries.push({ id: order.id, total: order.total, customerName: customer.name });
  }
  return summaries;
}
```

`findAll` is unbounded (PERF-03) and the loop issues one query per order (PERF-04). It passes every test with ten rows.

Other anti-patterns:

- **Cache as the first fix.** `GET /products` is slow, so its response is cached for ten minutes. The missing index is still missing, and now prices are stale. Fix the query first.
- **Optimising by reading.** Rewriting a function "because it looks slow" with no profile. The result is usually harder to read and no faster.
- **Parallel everything.** Wrapping a 10 000-item loop of API calls in `Promise.all` to "speed it up" exhausts the connection pool and gets the client rate-limited. Use a batch endpoint or a concurrency limit (CONC-03 in [concurrency-and-parallelism](./concurrency-and-parallelism.md)).
- **Benchmarks on a laptop with an empty database** presented as proof.
- **Designing for load the project does not have**: see [scalability](./scalability.md).

## 9. Exceptions

- PERF-01 and PERF-02 do not apply to fixing PERF-03 and PERF-04 violations: unbounded loads and per-item I/O are fixed on sight.
- A collection that is small and fixed by nature (order statuses, countries, the lines of one order with a validated maximum) may be loaded whole. Say what bounds it in a comment if it is not obvious.
- A one-off script or migration may trade speed for simplicity, but still must not load an unbounded table into memory.
- A lasting accepted deviation (for example an admin export allowed to take 30 s) is recorded in `.ai/project/profile.md` with the rule ID.

## 10. Verification Checklist

- [ ] No new query or network call sits inside a loop over a data-sized collection.
- [ ] Every new list query has a limit, pagination or streaming.
- [ ] If the change is an optimisation, the description contains the before and after measurement and how it was taken.
- [ ] No cache, queue or denormalisation was added without a measurement justifying it.
- [ ] Behaviour is unchanged: the existing tests pass without edits to their expectations.
- [ ] No unrelated code was "optimised" along the way.
