# Pagination, Filtering and Sorting

> Scope: how list queries are bounded, ordered and filtered at the data layer: offset versus keyset (cursor) pagination, page-size limits, stable ordering, and allow-lists for filter and sort inputs. The HTTP shape of list endpoints (parameter names, envelope, links) is in rest-conventions and request-response-contracts.
> Rule ID prefix: `PAGE`
> Related: [rest-conventions](../06-api-and-integration/rest-conventions.md), [request-response-contracts](../06-api-and-integration/request-response-contracts.md), [query-optimization](./query-optimization.md), [database-design](./database-design.md), [input-validation](../08-security/input-validation.md), [authorization](../08-security/authorization.md), [specification-pattern](../04-design-patterns/specification-pattern.md)

## At a glance

- **PAGE-01, PAGE-09** Every collection that can grow has a limit with a server default and server-enforced maximum (clamp or reject, consistently). Never truncate silently: return a next cursor, a has-more flag or the total.
- **PAGE-02** Every paginated query has a total order: the sort ends with a unique tie-breaker, normally the primary key.
- **PAGE-03, PAGE-04** Map client sort fields and directions through an allow-list to known columns and reject unknown values. Filters are a server-defined set of fields and operators, validated and bound as parameters.
- **PAGE-05** The server adds authorisation and tenancy conditions to every list query. Client filters only narrow that result.
- **PAGE-06** Keyset cursors are opaque and validated on receipt. A cursor is never proof of access: re-apply authorisation on each page.
- **PAGE-07** Where offset pagination is used on a large table, validate offset and page as non-negative integers within a maximum depth.
- **PAGE-08** Never paginate, filter or sort in application memory after loading the full result set.
- **Default:** Keyset pagination for large or changing collections, feeds and exports. Offset with a capped depth for small, slow-changing tables that need page numbers.

## 1. Purpose

Every endpoint or screen that returns a collection is a place where a growing table can become a slow response, a memory spike, or a way for a caller to run queries you did not intend. This file sets the rules that keep list queries bounded, deterministic and safe: a maximum size, a stable order, a pagination method that fits the data, and client inputs mapped through allow-lists. It applies to every list, search and export in every project. SQL is PostgreSQL flavour.

## 2. Core Principles

- **No list is unbounded.** The table that has 80 rows today has 800,000 later. The limit is part of the query from the first version.
- **Pagination without a total order is wrong.** If two rows can tie in the sort, the database may return them in a different order on each request, and pages will repeat and skip rows.
- **The client asks; the server decides.** Clients choose from the filters, sort keys and page sizes the server offers. They never supply column names, operators or SQL.
- **Offset is simple and degrades; keyset is stable and constrained.** Offset pagination reads and discards every skipped row and shifts when data changes. Keyset pagination continues from the last row seen and costs the same on page 1 and page 10,000, but cannot jump to an arbitrary page.
- **Counting everything is not free.** An exact total over a large filtered set can cost more than the page itself.
- **Filters do not replace authorisation.** What the caller may see is applied by the server on every query, regardless of the filters sent.

## 3. Mandatory Rules

**MUST**

- **PAGE-01** Every query that returns a collection which can grow MUST apply a limit, with a server-defined default and a server-enforced maximum page size, because a missing or client-controlled limit lets one request load an entire table and exhaust memory or the database. A requested size above the maximum is clamped or rejected, consistently across the API.
- **PAGE-02** Every paginated query MUST have a deterministic total order: the sort MUST end with a unique column (normally the primary key) as tie-breaker, because without it rows that tie can appear on two pages or on none.
- **PAGE-03** Client-supplied sort fields and directions MUST be mapped through an allow-list from public names to known columns or expressions; a value not in the list MUST be rejected with a validation error, because column names cannot be bound as parameters, so passing them through is SQL injection, and even valid names expose internal columns and unindexed sorts.
- **PAGE-04** Client-supplied filters MUST be limited to an explicit set of fields and operators defined by the server, validated for type and range, and passed to the database as bound parameters, because open-ended filters allow injection, probing of hidden columns (`password_hash LIKE 'a%'`), and arbitrarily expensive queries.
- **PAGE-05** Authorisation and tenancy conditions MUST be added by the server to every list query independently of client filters, and client filters MUST only narrow that result, because a filter the client controls can be omitted or changed. See [authorization](../08-security/authorization.md).
- **PAGE-06** Keyset cursors given to clients MUST be opaque and MUST be validated when received (decoded, type-checked, rejected if malformed), because clients will otherwise construct or edit them, and unvalidated cursor contents go straight into the query. A cursor MUST NOT be treated as proof of access: authorisation is re-applied on each page.
- **PAGE-07** Offset and page-number inputs MUST be validated as non-negative integers within a maximum depth where offset pagination is used on a large table, because `OFFSET 5000000` forces the database to read and discard five million rows and is an easy denial-of-service.

**MUST NOT**

- **PAGE-08** Pagination, filtering and sorting MUST NOT be applied in application memory after loading the full result set, because the database then does all the work for every request and the application holds every row. Same constraint as QOPT-03 in [query-optimization](./query-optimization.md).
- **PAGE-09** A list endpoint MUST NOT silently return a truncated result with no indication that more exists, because clients then treat a partial list as complete. Return a next cursor, a has-more flag or the total.

**SHOULD**

- Large or frequently changing collections, infinite scroll, exports and data feeds SHOULD use keyset pagination.
- Small, slow-changing collections and back-office tables where users jump to a page number MAY use offset pagination, and SHOULD cap the depth.
- Each allowed sort SHOULD be backed by an index whose column order matches the sort including the tie-breaker; a sort with no supporting index on a large table SHOULD NOT be offered.
- Exact total counts SHOULD be optional or omitted on large collections; offer has-more, a capped count ("1,000+") or an estimate instead.
- Text search inputs SHOULD have a minimum length and SHOULD use a search feature of the database (full-text, trigram) or a search engine for "contains" matching.
- Filter parsing SHOULD produce a typed filter object at the edge, which the data layer turns into a query; request structures SHOULD NOT reach the query code.

**SHOULD NOT**

- You SHOULD NOT build a generic "any field, any operator" filter language unless the product is a data-exploration tool and each exposed field is deliberately chosen.
- You SHOULD NOT combine offset pagination with data that is inserted at the head of the list while users page through it; they will see duplicates and miss rows.
- You SHOULD NOT default to the largest page size.

**MAY**

- Collections that are bounded by nature (the lines of one order, the countries list) MAY be returned whole; state the bound in a comment.

## 4. Responsibilities

| Layer | Does |
| --- | --- |
| API edge (controller, request DTO) | Parses and validates page size, cursor, sort and filter parameters into a typed `PageRequest` and filter object; returns validation errors. Parameter names and the response shape are defined in section 5 ("Request parameters and response shape"); HTTP mechanics are in [rest-conventions](../06-api-and-integration/rest-conventions.md). |
| Use case / query handler | Adds authorisation scope; applies defaults and maximums; calls the query. |
| Data access (query service, repository, ORM query) | Maps allowed sort keys to columns; builds the parameterised query with limit and total order; encodes and decodes cursors; returns a `Page<T>`. |
| Database | Indexes that match the offered filters and sorts ([database-design](./database-design.md), [query-optimization](./query-optimization.md)). |

## 5. Implementation Guidelines

### Offset versus keyset

| | Offset / page number | Keyset / cursor |
| --- | --- | --- |
| Query | `ORDER BY … LIMIT n OFFSET m` | `WHERE (sort cols) < (last seen) ORDER BY … LIMIT n` |
| Cost of deep pages | Grows with the offset | Constant with a matching index |
| Rows inserted or deleted while paging | Items shift: duplicates and gaps | Stable: continues after the last seen row |
| Jump to page N, show page count | Yes | No (next / previous only) |
| Sort flexibility | Any allowed sort | Each sort needs a cursor definition and an index; sort keys should be immutable or rarely changing |
| Implementation | Trivial | Moderate |
| Use for | Admin tables, small sets, numbered pages | Feeds, infinite scroll, large tables, sync and export APIs |

### Keyset mechanics

1. Choose the sort and its unique tie-breaker: `ORDER BY placed_at DESC, id DESC`.
2. Fetch `limit + 1` rows. If the extra row exists, there is a next page; drop it from the result.
3. The cursor is the sort values of the last returned row (`placed_at`, `id`), serialised and encoded (for example base64url of JSON). Sign or encrypt it if it would reveal values the client should not see, or to prevent tampering.
4. The next query adds a row-value comparison: `WHERE (placed_at, id) < ($1, $2)`. PostgreSQL and MySQL 8 support row-value comparison; elsewhere expand it: `placed_at < $1 OR (placed_at = $1 AND id < $2)`.
5. Include the sort key in the cursor or pin it server-side; a cursor made under one sort must be rejected if used with another.
6. Nullable sort columns complicate the comparison; prefer non-null sort columns or define `NULLS LAST` and handle it explicitly.

### Limits

Define once, for the project: default page size (20 to 50 is typical), maximum (100 to 200 is typical for JSON APIs), and whether an over-limit request is clamped or rejected. Use the same values and behaviour in every endpoint unless an endpoint documents otherwise.

### Sorting allow-list

A map from the public sort name to the column list including the tie-breaker. The client never sees or sends column names. Offer few sorts; each is a commitment to keep an index.

### Filtering allow-list

A typed filter object per list, with named fields and fixed semantics: `status` (one of the enum), `placedFrom` / `placedTo` (dates, inclusive-exclusive), `customerId`. Validate enum membership, date order, maximum range and list lengths (`status in […]` capped). Every field corresponds to a predicate written by the server. Ranges on timestamps use half-open intervals (`>= from AND < to`) to avoid boundary errors.

### Totals

- Keyset: return `nextCursor` (null at the end). No total by default.
- Offset: return the total when the UI needs page numbers and the count is affordable; otherwise `hasMore` via the `limit + 1` technique.
- When a total is required on a large set, compute it in a separate query the client can skip, cap it, or use the database's estimate.

### Request parameters and response shape

This file owns the collection contract. [rest-conventions](../06-api-and-integration/rest-conventions.md) and [request-response-contracts](../06-api-and-integration/request-response-contracts.md) link here and do not define their own.

- **Keyset request:** `?limit=25&cursor=<opaque>`. **Response:** `{ "items": [...], "nextCursor": "<opaque>" }`, with `nextCursor` set to `null` on the last page.
- **Offset request:** `?page=2&pageSize=25`. **Response:** `{ "items": [...], "page": 2, "pageSize": 25, "total": 120 }`. Where no total is computed, `"hasMore": true` takes its place.
- **Sort:** `?sort=<public name>` from the allow-list (PAGE-03). A field name with `-` for descending (`sort=-placedAt`) or a named sort (`sort=newest`); one style per API.
- **Filters:** one query parameter per allow-listed field (`?status=paid&placedFrom=2026-03-01`).
- `items` is always an array, empty when nothing matches. A project that already has a documented envelope keeps it and uses it for every collection.

### Exports

A "download all" is not a list endpoint with a huge page size. Stream it with keyset iteration, or produce it in a background job and deliver a file; see [background-processing](../10-performance-and-reliability/background-processing.md).

## 6. Decision Criteria

```text
Can the collection grow without a small natural bound?
├─ no  → return it whole. Stop.
└─ yes → paginate. Which method?
         Do users need numbered pages / jump-to-page AND the set stays modest
         (tens of thousands of rows after filtering) AND it changes slowly?
         ├─ yes → offset, with max page size and max depth.
         └─ no  → keyset, with an opaque cursor.

For each sort or filter someone asks for:
├─ Is there a real user need?                       no → do not add it.
├─ Can it be served by an index on realistic data?  no → do not offer it, or add the index first.
└─ yes → add it to the allow-list with validation.
```

A small back-office project: offset pagination with a maximum page size, two or three allowed sorts and a typed filter object is complete. Do not build cursor infrastructure for a table of 300 products.

## 7. Recommended Examples

```ts
// Correct: keyset pagination with allow-listed sort and typed filters.
type OrderSort = 'newest' | 'oldest';

const ORDER_SORTS: Record<OrderSort, { orderBy: string; comparator: '<' | '>' }> = {
  newest: { orderBy: 'placed_at DESC, id DESC', comparator: '<' },
  oldest: { orderBy: 'placed_at ASC, id ASC',  comparator: '>' },
};

const MAX_PAGE_SIZE = 100;
const DEFAULT_PAGE_SIZE = 25;

export type OrderListFilter = {
  status?: OrderStatus;        // validated against the enum at the edge
  placedFrom?: Date;
  placedTo?: Date;
};

export async function listCustomerOrders(
  db: ReadDatabase,
  customerId: CustomerId,      // authorisation scope: set by the server, not a client filter
  filter: OrderListFilter,
  sort: OrderSort,
  limit: number = DEFAULT_PAGE_SIZE,
  cursor?: string,
): Promise<Page<OrderListItem>> {
  const size = Math.min(Math.max(limit, 1), MAX_PAGE_SIZE);
  const { orderBy, comparator } = ORDER_SORTS[sort];       // only allow-listed SQL text
  const after = cursor ? decodeOrderCursor(cursor, sort) : null;   // throws InvalidCursor

  const rows = await db.query<OrderListItem & { placed_at: Date; id: string }>(
    `SELECT id, order_number, status, total_cents, placed_at
       FROM orders
      WHERE customer_id = $1
        AND ($2::text        IS NULL OR status = $2)
        AND ($3::timestamptz IS NULL OR placed_at >= $3)
        AND ($4::timestamptz IS NULL OR placed_at <  $4)
        AND ($5::timestamptz IS NULL OR (placed_at, id) ${comparator} ($5, $6))
      ORDER BY ${orderBy}
      LIMIT $7`,
    [customerId, filter.status ?? null, filter.placedFrom ?? null, filter.placedTo ?? null,
     after?.placedAt ?? null, after?.id ?? null, size + 1],
  );

  const hasMore = rows.length > size;
  const items = rows.slice(0, size);
  const last = items[items.length - 1];
  return {
    items,
    nextCursor: hasMore && last ? encodeOrderCursor({ placedAt: last.placed_at, id: last.id }, sort) : null,
  };
}
```

The only text interpolated into the SQL comes from the `ORDER_SORTS` constant, never from the request. Every value is a bound parameter. The `customer_id` condition is always present. The matching index is `orders (customer_id, placed_at DESC, id DESC)`.

```ts
// Correct: offset pagination for a small admin table, with the same protections.
const PRODUCT_SORTS = { name: 'name ASC, id ASC', price: 'price_cents ASC, id ASC' } as const;

export async function listProducts(db: ReadDatabase, page: number, pageSize: number, sort: keyof typeof PRODUCT_SORTS) {
  const size = Math.min(Math.max(pageSize, 1), 100);
  const offset = Math.min(Math.max(page - 1, 0), 500) * size;       // depth cap
  const items = await db.query(
    `SELECT id, name, price_cents FROM products ORDER BY ${PRODUCT_SORTS[sort]} LIMIT $1 OFFSET $2`,
    [size, offset],
  );
  const total = await db.queryValue<number>('SELECT count(*) FROM products');
  return { items, page, pageSize: size, total };
}
```

## 8. Anti-Patterns

```ts
// Incorrect
app.get('/orders', async (req, res) => {
  const { sort = 'created_at', dir = 'desc', limit, ...filters } = req.query;
  let sql = 'SELECT * FROM orders WHERE 1=1';
  for (const [field, value] of Object.entries(filters)) {
    sql += ` AND ${field} = '${value}'`;                    // any column, unescaped value
  }
  sql += ` ORDER BY ${sort} ${dir}`;                         // client-controlled SQL
  if (limit) sql += ` LIMIT ${limit}`;                       // optional, uncapped
  res.json(await db.query(sql));
});
```

SQL injection through field names, values, sort and direction (PAGE-03, PAGE-04). Any column can be probed, including ones not in the response. No limit unless the client is kind enough to send one (PAGE-01). No tie-breaker (PAGE-02). No ownership filter: every customer's orders are returned (PAGE-05).

```ts
// Incorrect: paginating in memory.
const all = await orders.findAllByCustomer(customerId);          // every row, every request
const filtered = all.filter((o) => !status || o.status === status);
filtered.sort((a, b) => b.placedAt.getTime() - a.placedAt.getTime());
return filtered.slice((page - 1) * size, page * size);
```

Breaks PAGE-08.

**Other forms:**

- `ORDER BY placed_at DESC` alone, on a table where bulk imports give many rows the same timestamp (PAGE-02).
- A cursor that is a plain row offset or a readable `id=123`, edited by clients (PAGE-06).
- Returning the first 100 rows with no next link or flag (PAGE-09).
- `?pageSize=100000` honoured (PAGE-01); `?page=900000` honoured on a 50-million-row table (PAGE-07).
- An exact `count(*)` over a filtered 50-million-row table on every page request.
- Passing the request's query object straight into the ORM's `where` (PAGE-04): the client can add operators and relations the ORM understands.
- Offering "sort by any column" on a large table, most of them unindexed.
- Using a mutable column (for example `updated_at`) as a keyset sort key for a feed: rows move while the client pages.
- Building a specification object per request field; see SPEC-05 in [specification-pattern](../04-design-patterns/specification-pattern.md).

## 9. Exceptions

- **Naturally bounded collections** are returned whole (see MAY).
- **Internal batch jobs** iterate by key without the API's maximum page size, using their own bounded batch size.
- **Data-exploration products** (report builders, admin query tools) may expose a richer filter language. Every exposed field and operator is still an allow-list entry, results are still limited, and statement timeouts apply.
- **GraphQL and similar** follow the same rules through their own conventions (connection-style cursors, depth and complexity limits); see the technology files.

Name the rule ID and the reason when deviating; record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] Every list query has a limit with a server default and a server maximum.
- [ ] The `ORDER BY` ends in a unique column.
- [ ] Sort inputs go through an allow-list; no request value is interpolated into SQL.
- [ ] Filters are a fixed, typed set; values are validated and bound as parameters.
- [ ] The authorisation / tenant condition is in the query regardless of client filters.
- [ ] Cursors are opaque, validated on receipt and tied to their sort.
- [ ] Offset inputs are validated and depth-capped, or keyset is used.
- [ ] Paging, filtering and sorting happen in the database.
- [ ] The response tells the client whether more results exist.
- [ ] Each offered sort and filter has a supporting index at realistic volume.
