# Database Design

> Scope: designing a relational schema: tables, keys, column types, constraints, relationships, and the indexes every schema needs. Changing a schema safely is in migrations; tuning indexes for specific queries is in query-optimization; naming is in naming-conventions.
> Rule ID prefix: `DBD`
> Related: [migrations](./migrations.md), [query-optimization](./query-optimization.md), [orm-guidelines](./orm-guidelines.md), [transactions](./transactions.md), [naming-conventions](../02-code-organization/naming-conventions.md), [data-protection](../08-security/data-protection.md), [entities-and-models](../03-components-and-responsibilities/entities-and-models.md)

## At a glance

- **DBD-01, DBD-03** Every table has a primary key. Always-required columns are `NOT NULL`. Business-unique values (email, invoice number, order number) have a `UNIQUE` constraint.
- **DBD-02, DBD-06** Every reference is a foreign key with an explicit `ON DELETE`, and every foreign key column is indexed (alone or leading a composite) unless the referencing table stays tiny.
- **DBD-04** Store money as integer minor units (`BIGINT`) or fixed decimal (`NUMERIC(12,2)`), with the currency when several are possible. Never binary floating point.
- **DBD-05** Store instants as an absolute timestamp type (`TIMESTAMPTZ`) in UTC. Calendar dates with no time use `DATE`.
- **DBD-07** A row recording a business event copies the values that can change later (unit price and product name on an order line, address on a shipment).
- **DBD-08, DBD-09** Many-to-many is a join table with two foreign keys and a unique pair. No lists or several facts encoded in one column (`"red,blue"`, `"12|34"`).
- **DBD-10** No entity-attribute-value layout or schemaless JSON column for fields whose names and types are known at design time.
- **DBD-11** Never store secrets or sensitive personal data in plain form where data-protection requires hashing or encryption (passwords, card data, government IDs).

## 1. Purpose

The schema outlives the code. Application code is rewritten every few years; the data and its shape stay. A wrong column type or a missing constraint lets bad rows in, and bad rows must then be handled by every piece of code, forever. This file sets the rules for a schema that keeps data correct by construction. It applies to every project with a relational database. Examples are standard SQL in PostgreSQL flavour; where a feature differs between databases, that is said. Document and key-value stores follow the same principles (explicit identity, validated shape, declared access paths), but the specific rules here are for relational schemas.

## 2. Core Principles

- **The database is the last line of defence for data integrity.** Application validation can be bypassed by a bug, a script, a second application or a race. A constraint cannot.
- **Model the business facts, then the screens.** Tables represent things and events of the business (orders, payments). Screens come and go and are served by queries.
- **Normalise first.** Each fact stored once means it cannot contradict itself. Denormalise later, for a measured reason, knowing which copy is the truth.
- **History is data.** An order must show the price the customer paid, not today's price. Copy the facts that must not change into the row that records the event.
- **Simple and explicit beats flexible.** Real columns with real types beat generic key-value structures for anything you know the shape of.

## 3. Mandatory Rules

**MUST**

- **DBD-01** Every table MUST have a primary key, because rows without identity cannot be updated, referenced or de-duplicated safely, and replication and ORMs depend on one.
- **DBD-02** Every reference to another table's row MUST be declared as a foreign key constraint with an explicit `ON DELETE` behaviour, because without it orphan rows (order lines without an order) appear as soon as any code path forgets to check. Section 9 lists the narrow exceptions.
- **DBD-03** Columns that are always required MUST be declared `NOT NULL`, and values that must be unique in the business (customer email, invoice number, order number) MUST have a `UNIQUE` constraint, because an application-level "check then insert" has a race window in which two requests both pass the check.
- **DBD-04** Monetary amounts MUST be stored as an exact type: an integer count of minor units (`total_cents BIGINT`) or a fixed-precision decimal (`NUMERIC(12,2)`), together with the currency whenever more than one currency is possible; they MUST NOT be stored as binary floating point, because `0.1 + 0.2 ≠ 0.3` in floating point and the rounding errors accumulate into wrong invoices.
- **DBD-05** Points in time MUST be stored in a timestamp type that records an absolute instant (in PostgreSQL `TIMESTAMPTZ`), written in UTC, because local times without an offset become ambiguous at daylight-saving changes and when servers or users are in different zones. Calendar dates with no time (a birth date, an invoice date) use `DATE`.
- **DBD-06** Every foreign key column MUST be indexed, alone or as the leading column of a composite index, unless the referencing table is known to stay tiny, because joins and "children of this parent" lookups scan the whole table without one, and in many databases deleting or updating a parent row scans the child table to check the constraint.
- **DBD-07** A row that records a business event MUST store its own copy of values that can change later in the referenced rows (the unit price and product name on an order line, the address on a shipment), because joining to current product or customer data rewrites history: old invoices would change when a price does.
- **DBD-08** A many-to-many relationship MUST be modelled as a join table with two foreign keys and a uniqueness constraint over the pair, because storing lists of IDs in a text or array column cannot be constrained, joined efficiently or kept consistent.

**MUST NOT**

- **DBD-09** A column MUST NOT hold more than one fact, or a list of values, in an encoded string (`"red,blue"`, `"12|34"`, `status_and_date`), because the database cannot constrain, index or query the parts, and every reader must re-implement the parsing.
- **DBD-10** The schema MUST NOT use an entity-attribute-value layout (`entity_id, attribute_name, attribute_value`) or a schemaless JSON column for fields whose names and types are known at design time, because types, `NOT NULL`, foreign keys and useful indexes are all lost. JSON columns are for data that is variable by nature (section 5).
- **DBD-11** Secrets and sensitive personal data MUST NOT be stored in plain form where [data-protection](../08-security/data-protection.md) requires hashing or encryption (passwords, payment card data, government identifiers), because a database leak or an over-broad query then exposes them directly.

**SHOULD**

- Tables SHOULD have `created_at` and, when rows are updated, `updated_at`, set by the database default or the persistence layer, not by each caller.
- A value restricted to a known set (order status) SHOULD be enforced in the database: a `CHECK` constraint, a native enum type or a lookup table with a foreign key.
- Rules that span columns of one row SHOULD be `CHECK` constraints (`CHECK (quantity > 0)`, `CHECK (shipped_at IS NULL OR shipped_at >= placed_at)`).
- The schema SHOULD start in third normal form. Each denormalisation SHOULD have a comment naming the source of truth and how the copy is kept in step.
- Table and column names SHOULD follow one convention across the schema; see [naming-conventions](../02-code-organization/naming-conventions.md).

**SHOULD NOT**

- You SHOULD NOT use polymorphic associations (`commentable_type` + `commentable_id` pointing at different tables), because no foreign key can be declared. Prefer one nullable foreign key per target with a `CHECK` that exactly one is set, or a join table per target.
- You SHOULD NOT add soft delete (`deleted_at`) to a table by default. Add it where the business needs to restore or audit removed rows, and accept its costs (section 5).
- You SHOULD NOT use natural business values (email, SKU, order number) as primary keys. They change, and every referencing table must then change with them.
- You SHOULD NOT add indexes speculatively beyond those in section 5; each index slows every write and takes space.

**MAY**

- You MAY denormalise (a stored `total_cents` on `orders`, a counter column) when a measured read cost justifies it and the write path keeps it correct in the same transaction.
- You MAY use a JSON column for variable, opaque or third-party-shaped data (a provider's raw webhook payload, per-product attribute sets that differ by category).

## 4. Responsibilities

| Enforced by the schema | Enforced by the application (and where) |
| --- | --- |
| Identity, required fields, types, uniqueness | Input format and friendly messages ([validation](../07-quality-and-maintainability/validation.md)) |
| References between rows (foreign keys) | Rules spanning several rows or aggregates (entity / use case, inside a transaction) |
| Single-row rules (`CHECK`) | Workflow and state transitions (entity methods) |
| Uniqueness under concurrency | Authorisation ([authorization](../08-security/authorization.md)) |

Both layers validate; they do not replace each other. The application gives good errors early; the schema guarantees the result. When a constraint fires, the persistence layer translates it into a meaningful application error (a duplicate email becomes `EmailAlreadyRegistered`); see [error-handling](../07-quality-and-maintainability/error-handling.md).

Business logic in stored procedures and triggers is avoided by default: it is invisible from the application code, hard to test and version, and splits the rules across two places. Triggers MAY be used for technical concerns (maintaining `updated_at`, audit capture) when the project has decided so.

## 5. Implementation Guidelines

### Keys

| Choice | Use when | Watch out for |
| --- | --- | --- |
| Auto-incrementing `BIGINT` (identity column) | Single database, IDs not exposed publicly or guessability does not matter | Reveals volume and is enumerable if exposed in URLs: authorisation must not rely on IDs being secret |
| Time-ordered UUID (version 7) | IDs generated by the application before insert, several writers, IDs exposed in APIs | 16 bytes; still requires authorisation checks |
| Random UUID (version 4) | As above when time-ordering is unwanted | Random inserts fragment B-tree indexes on large tables |

Use one strategy across the schema unless there is a reason. Use `BIGINT`, not 32-bit integers, for keys of tables that grow. Keep natural identifiers as separate `UNIQUE` columns (`order_number`, `sku`).

### Column types

- Text: use the database's general text type with a `CHECK` on length where a limit is a real rule. Do not choose `VARCHAR(255)` out of habit.
- Booleans: a real boolean type, `NOT NULL` with a default. A nullable boolean has three states; if you need three, use an explicit status.
- Status values: text with a `CHECK`, or a native enum. A `CHECK` is easier to change in a migration than an enum in several databases.
- Quantities: integers with `CHECK (quantity > 0)`.
- Nullable columns: `NULL` means "unknown or not applicable", not empty string and not zero. Avoid giving `NULL` a business meaning beyond that.

### Relationships

| Relationship | Model | `ON DELETE` guidance |
| --- | --- | --- |
| One-to-many, child is part of the parent (order → order lines) | FK on the child, `NOT NULL` | `CASCADE`: lines have no meaning without the order |
| One-to-many, independent rows (customer → orders) | FK on the "many" side | `RESTRICT` / `NO ACTION`: deleting a customer with orders must be a deliberate business operation |
| Optional reference (order → coupon) | Nullable FK | `SET NULL` only if the row still makes sense without it |
| One-to-one (order → invoice) | FK with a `UNIQUE` constraint on the dependent side | As for one-to-many |
| Many-to-many (product ↔ category) | Join table, composite primary key or `UNIQUE (a_id, b_id)`, plus an index starting with the second column | `CASCADE` from both sides is usual |

When a many-to-many link gains its own data (the date a product was added to a category, a sort position), the join table has become an entity; give it a name from the business.

`CASCADE` is for owned children only. Never cascade from a parent into financial or audit records (payments, invoices).

### Baseline indexes

Every schema has these from the start; further indexes are added for real queries following [query-optimization](./query-optimization.md):

1. Primary keys (automatic).
2. Unique constraints (automatic in most databases).
3. Every foreign key column (DBD-06). Not automatic in PostgreSQL or SQL Server; automatic in MySQL InnoDB.
4. The columns of the main list views' filter and sort, when known at design time (`orders (customer_id, placed_at DESC)`), which also covers the foreign key in item 3.

### Soft delete, history and audit

- **Soft delete** costs: every query must filter `deleted_at IS NULL`; unique constraints must become partial (`UNIQUE (email) WHERE deleted_at IS NULL`, PostgreSQL syntax); foreign keys still point at "deleted" rows; personal-data erasure obligations still apply. Alternatives: a status (`cancelled`, `archived`) when that is what the business means, or moving rows to an archive table.
- **Audit**: who changed what and when for sensitive entities goes in a dedicated append-only table; see [logging](../07-quality-and-maintainability/logging.md) for audit log rules.
- **Optimistic locking**: tables updated concurrently by users get a `version INTEGER NOT NULL DEFAULT 0` column; see [transactions](./transactions.md).

### Multi-tenant data

When rows belong to tenants, every tenant-owned table has a `tenant_id NOT NULL` column, included in unique constraints (`UNIQUE (tenant_id, email)`) and leading the main indexes. Isolation enforcement is an authorisation concern; see [authorization](../08-security/authorization.md).

## 6. Decision Criteria

```text
Is the shape of this data known at design time?
├─ yes → real columns with types and constraints.
└─ no  (varies per row by nature, or is someone else's payload)
       → JSON column; still validate it in the application, and promote any field
         you filter, join or constrain on to a real column.

Should this be denormalised?
├─ Is there a measured read problem that an index or a better query did not fix?
│  ├─ no  → keep it normalised. Stop.
│  └─ yes → copy the value; update it in the same transaction as its source;
│           comment the source of truth.
└─ Is it a historical fact that must not change (price paid, address shipped to)?
   └─ yes → that is a snapshot, not denormalisation. Always copy it. (DBD-07)

Does this table need soft delete?
├─ Must users restore deleted rows, or must removed rows stay referable? → yes, or a status.
└─ otherwise → hard delete, protected by foreign keys.
```

A small project follows all of the MUST rules; they cost almost nothing at creation time. What a small project skips is partitioning, archive tables, audit tables nobody asked for, and denormalisation.

## 7. Recommended Examples

```sql
-- Correct (PostgreSQL)
CREATE TABLE customers (
  id          UUID PRIMARY KEY,
  email       TEXT NOT NULL,
  full_name   TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT customers_email_unique UNIQUE (email)
);

CREATE TABLE orders (
  id            UUID PRIMARY KEY,
  order_number  TEXT NOT NULL,
  customer_id   UUID NOT NULL REFERENCES customers (id) ON DELETE RESTRICT,
  status        TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'paid', 'shipped', 'delivered', 'cancelled')),
  currency      CHAR(3) NOT NULL,
  total_cents   BIGINT NOT NULL CHECK (total_cents >= 0),
  version       INTEGER NOT NULL DEFAULT 0,
  placed_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  shipped_at    TIMESTAMPTZ,
  CONSTRAINT orders_order_number_unique UNIQUE (order_number),
  CONSTRAINT orders_shipped_after_placed CHECK (shipped_at IS NULL OR shipped_at >= placed_at)
);
CREATE INDEX orders_customer_placed_idx ON orders (customer_id, placed_at DESC);

CREATE TABLE order_lines (
  order_id          UUID NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  position          INTEGER NOT NULL,
  product_id        UUID NOT NULL REFERENCES products (id) ON DELETE RESTRICT,
  product_name      TEXT NOT NULL,                 -- snapshot at time of order
  unit_price_cents  BIGINT NOT NULL CHECK (unit_price_cents >= 0),  -- snapshot
  quantity          INTEGER NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (order_id, position)
);
CREATE INDEX order_lines_product_idx ON order_lines (product_id);

CREATE TABLE product_categories (
  product_id   UUID NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  category_id  UUID NOT NULL REFERENCES categories (id) ON DELETE CASCADE,
  PRIMARY KEY (product_id, category_id)
);
CREATE INDEX product_categories_category_idx ON product_categories (category_id);
```

The stored `orders.total_cents` is a deliberate denormalisation: it is written with the lines in the same transaction and never recalculated from current prices. `order_lines.order_id` is covered by the primary key's leading column, so it needs no separate index.

## 8. Anti-Patterns

```sql
-- Incorrect
CREATE TABLE orders (
  id            SERIAL,                 -- no PRIMARY KEY declared; 32-bit
  customer      INTEGER,                -- no foreign key, nullable
  customer_name VARCHAR(255),           -- copy of mutable data with no stated purpose
  status        INTEGER,                -- magic numbers, no constraint
  total         FLOAT,                  -- binary floating point money
  product_ids   TEXT,                   -- "12,15,19"
  created       TIMESTAMP,              -- no time zone
  extra         JSON                    -- holds shipping_address, coupon_code, gift_flag
);
```

Each line breaks a rule: DBD-01, DBD-02 and DBD-03 (`customer`), DBD-04 (`total`), DBD-08 and DBD-09 (`product_ids`), DBD-05 (`created`), DBD-10 (`extra` holds known fields). Nothing prevents an order for a customer that does not exist, with a total of `19.990000000000002`, in a status nobody can name.

Other anti-patterns:

- **One table for everything** (`entities` with a `type` column and fifty nullable columns).
- **A generic `settings`/`attributes` key-value table** used for core business fields (DBD-10).
- **Order lines that join to `products` for name and price** when rendering an old invoice (DBD-07).
- **Cascade delete from `customers` to `orders` to `invoices`**: one mistaken delete removes financial records.
- **Uniqueness checked only in code**: `SELECT` then `INSERT`, two concurrent sign-ups, two customers with one email (DBD-03).
- **Indexes on every column** "to be safe", making each insert maintain a dozen structures.
- **`is_deleted`, `is_archived`, `is_active`, `is_hidden`** booleans whose combinations nobody can define; use one status.

## 9. Exceptions

- **Foreign keys across databases or services** cannot be declared. Store the ID, document the owner of the referenced data, and handle a missing target in code. This is a cost of splitting data, weighed in [microservices](../01-architecture/microservices.md).
- **Very high-volume append-only tables** (event logs, raw telemetry) and partitioned tables may omit some foreign keys for write throughput when the database's support is limited. Record the decision in an ADR.
- **Existing schemas.** Do not restructure a legacy schema as a side effect of a feature. Apply these rules to new tables and columns, and propose fixes to existing ones as separate, safe [migrations](./migrations.md).
- **Analytics / reporting stores** are deliberately denormalised and follow their own modelling rules.

Name the rule ID and the reason when deviating; record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] Every new table has a primary key.
- [ ] Every reference is a foreign key with a chosen `ON DELETE`, and is indexed.
- [ ] Required columns are `NOT NULL`; business-unique values have `UNIQUE` constraints.
- [ ] Money is integer minor units or fixed decimal, with currency where relevant; no floats.
- [ ] Instants are time-zone-aware timestamps in UTC; calendar dates are `DATE`.
- [ ] Restricted values and single-row rules have `CHECK` constraints or equivalents.
- [ ] Event rows snapshot the values that must not change later.
- [ ] No column encodes a list or several facts; many-to-many uses a join table.
- [ ] JSON columns hold only data that is variable by nature.
- [ ] No sensitive value is stored in plain form against the data-protection rules.
- [ ] Soft delete, denormalisation and extra indexes each have a stated reason.
