# Migrations

> Scope: writing schema and data migrations: versioning, safe (expand and contract) changes, operations that lock, backfills, rollback and testing. When migrations run relative to code deployment, and pipeline mechanics, are in deployment and ci-cd.
> Rule ID prefix: `MIGR`
> Related: [deployment](../11-devops-and-delivery/deployment.md), [ci-cd](../11-devops-and-delivery/ci-cd.md), [database-design](./database-design.md), [orm-guidelines](./orm-guidelines.md), [query-optimization](./query-optimization.md), [background-processing](../10-performance-and-reliability/background-processing.md), [api-versioning](../06-api-and-integration/api-versioning.md)

## At a glance

- **MIGR-01, MIGR-02** Every schema change in a shared environment is a versioned migration file applied by the project's tool. No console changes or ORM auto-sync there. Never edit, reorder or delete an applied migration: add a new one.
- **MIGR-03, MIGR-04** Every migration works with the version running in production. Drop, rename, tighten or narrow a type only in a later migration, after a released version stopped using the old shape (expand and contract).
- **MIGR-05** On a large or busy table, check the lock each statement takes in the project's database version and use the online variant (`CREATE INDEX CONCURRENTLY`, `NOT VALID` then `VALIDATE`).
- **MIGR-06** Large backfills run in bounded batches, a commit per batch, outside the schema migration's transaction, and are safe to stop and re-run.
- **MIGR-07** CI runs all migrations from an empty database.
- **MIGR-08** Before a destructive migration, confirm a restorable backup exists and no released code uses the data, and call it out in the change description.
- **MIGR-09, MIGR-10** Migrations never import changing application code (models, services, enums): use SQL or the tool's schema API with literals. No environment-specific data, secrets or real personal data.
- **MIGR-11** Never run schema changes at request time or uncoordinated at every instance start-up in a multi-instance deployment.

## 1. Purpose

A migration changes a live database that holds data you cannot recreate, usually while application code is running against it. A wrong migration can lock a table for minutes, break the running version of the application, or destroy data. This file gives the rules for writing migrations that are repeatable, reviewable and safe to run against production. It applies to every project with a database schema. Locking behaviour is described for PostgreSQL, with notes where other databases differ; check the documentation of the project's database and version before relying on a specific operation being online.

## 2. Core Principles

- **The schema is code.** Every change is a file in version control, reviewed, applied in the same order in every environment by the same tool.
- **Old code and new schema, and new code and old schema, coexist.** During a rolling deployment both versions of the application run at once, and a rollback puts old code on the new schema. Every migration must be compatible with the application version before it and after it.
- **Add first, remove last.** Changes that only add (expand) are safe. Changes that remove or tighten (contract) are safe only once nothing depends on the old shape.
- **Locks are the hidden danger.** Many schema statements take a lock that blocks reads or writes. On a small table nobody notices; on a large, busy one it is an outage.
- **Data loss is irreversible.** A dropped column cannot be rolled back by a down migration. Treat destructive steps as a separate, later, deliberate act.
- **Schema changes and data changes are different jobs.** Schema statements are fast and transactional (in databases that support it); moving data is slow and belongs in batches.

## 3. Mandatory Rules

**MUST**

- **MIGR-01** Every schema change in a shared environment MUST be made by a versioned migration file committed to the repository and applied by the project's migration tool; manual changes through a console and ORM auto-synchronisation MUST NOT be used there, because environments then drift apart and nobody can reproduce or review what changed. See ORM-07 in [orm-guidelines](./orm-guidelines.md).
- **MIGR-03** Every migration MUST be backward compatible with the application version currently running in production, because during a rolling deployment, and after a code rollback, that version runs against the new schema. Breaking changes are split into expand and contract steps released separately (section 5).
- **MIGR-04** Removing or renaming a column or table, tightening a constraint, or changing a type in a way that rejects existing values MUST happen only after a released application version has stopped reading and writing the old shape, in a later migration than the one that introduced the new shape, because otherwise running code fails with "column does not exist" or constraint errors.
- **MIGR-05** Before writing a migration against a table that is large or heavily written, you MUST check which lock each statement takes in the project's database version and use the online variant where one exists, because a blocking `ALTER TABLE` or index build stops every request that touches the table.
- **MIGR-06** Large data changes (backfilling a new column, transforming existing rows) MUST run in bounded batches with a commit per batch, outside the schema migration's transaction, and MUST be safe to stop and re-run, because one statement updating millions of rows holds locks, bloats the transaction log, can exhaust resources, and restarts from zero on failure.
- **MIGR-07** Migrations MUST be run automatically in CI against an empty database (all migrations from the start), because a migration that has never been executed is untested code operating on irreplaceable data.
- **MIGR-08** A destructive migration (dropping a table or column, deleting or overwriting data) MUST be preceded by confirmation that a restorable backup exists and that no released code uses the data, and MUST be called out in the change description, because it cannot be undone by any rollback.

**MUST NOT**

- **MIGR-02** A migration that has been applied to any shared environment MUST NOT be edited, reordered or deleted; corrections are made with a new migration, because the tool records migrations as applied by name or checksum, and an edited file either fails or silently leaves environments with different schemas.
- **MIGR-09** A migration MUST NOT depend on application code that will change over time (current model classes, services, enums imported from the application), because the migration must still run identically years later on a fresh database, when that code has a different shape. Use SQL or the migration tool's schema API with literal values.
- **MIGR-10** Migrations MUST NOT contain environment-specific data, secrets or real personal data, because they run everywhere and live in version control. Reference data needed in all environments (countries, order statuses in a lookup table) is allowed; test and demo data belong in seed scripts.
- **MIGR-11** Schema-changing statements MUST NOT be executed by the application at request time or implicitly at every instance start-up in a multi-instance deployment without coordination, because concurrent instances race to apply them. Use the migration tool's locking and the deployment step defined in [deployment](../11-devops-and-delivery/deployment.md).

**SHOULD**

- Migrations SHOULD also be run against a copy or realistic snapshot of the schema before production, because an empty database does not show how a migration behaves on real data volume and real values (MIGR-07 covers the empty-database run).
- Each migration SHOULD do one logical change and be small enough to review in a minute.
- Migrations SHOULD set a lock timeout (and a statement timeout) so that a migration which cannot get its lock quickly fails and can be retried, instead of queuing behind a long transaction and blocking everyone behind it.
- New constraints on large tables SHOULD be added in two steps where the database supports it: add without validating existing rows, then validate separately.
- Migration file names SHOULD carry a sortable timestamp or sequence number and a description (`20260301_1030_add_shipped_at_to_orders`).
- A down migration SHOULD be provided when the project's convention uses them and the change is reversible without data loss; otherwise say in the file that it is irreversible and how to recover (roll forward).

**SHOULD NOT**

- You SHOULD NOT mix a schema change and a large backfill in one migration.
- You SHOULD NOT rely on down migrations as the production rollback plan. The plan is: the previous application version still works on the new schema (MIGR-03), and problems are fixed by rolling forward.
- You SHOULD NOT rename things for tidiness alone on a live system; a rename costs the full expand and contract sequence.

**MAY**

- A project MAY squash old migrations into a baseline once every environment is past them, as a deliberate, announced change.
- A small project with a maintenance window and a single instance MAY apply a breaking change in one step, when the downtime is accepted and recorded (section 9).

## 4. Responsibilities

| Belongs in a migration | Does not belong (and where it goes) |
| --- | --- |
| Creating and altering tables, columns, constraints, indexes | Deciding when it runs relative to the release ([deployment](../11-devops-and-delivery/deployment.md)) |
| Reference data every environment needs | Test, demo or development data (seed scripts; [test-data-management](../09-testing/test-data-management.md)) |
| Small, fast data fixes tied to a schema change | Large backfills (a batched job or script; [background-processing](../10-performance-and-reliability/background-processing.md)) |
| | Business logic; calls to external services |

## 5. Implementation Guidelines

### Expand and contract

Any change that existing code cannot tolerate is delivered as a sequence, each step released and stable before the next:

1. **Expand**: add the new structure next to the old. Nothing breaks, because old code ignores it.
2. **Migrate code and data**: release code that writes both old and new and reads the old; backfill existing rows; release code that reads the new; then code that stops writing the old.
3. **Contract**: remove the old structure, in a separate release, once no running or rollback-target version uses it.

Worked example: renaming `customers.name` to `customers.full_name`.

| Release | Migration | Application code |
| --- | --- | --- |
| 1 | `ADD COLUMN full_name TEXT` (nullable) | Writes both `name` and `full_name`; reads `name` |
| 2 | Backfill `full_name` from `name` in batches | Reads `full_name`; still writes both |
| 3 | Add `NOT NULL` to `full_name` | Writes only `full_name` |
| 4 | `DROP COLUMN name` | No reference to `name` anywhere |

Four releases for a rename is the real cost. That is why SHOULD NOT says not to rename casually.

### Operations: safe and unsafe

PostgreSQL behaviour; verify for the project's database and version.

| Change | Risk | Safe way |
| --- | --- | --- |
| Add a nullable column | Safe | Directly |
| Add a column with a constant default | Safe in PostgreSQL 11+, MySQL 8 (instant), SQL Server (metadata-only in many cases); rewrites the table in older versions | Check version; otherwise add nullable, backfill, then set default |
| Add a `NOT NULL` column to a populated table | Fails without a default; breaks old code that inserts without it | Add nullable (or with default) → backfill → add `NOT NULL` after code writes it |
| Set `NOT NULL` on an existing column | Scans the table under a strong lock | Add `CHECK (col IS NOT NULL) NOT VALID`, `VALIDATE CONSTRAINT`, then `SET NOT NULL` (PostgreSQL 12+ uses the validated check) |
| Add an index | Plain `CREATE INDEX` blocks writes | `CREATE INDEX CONCURRENTLY` (cannot run inside a transaction; mark the migration non-transactional). MySQL InnoDB and SQL Server Enterprise have online index builds. |
| Add a foreign key | Validates all rows under lock | `ADD CONSTRAINT … NOT VALID`, then `VALIDATE CONSTRAINT` |
| Add a unique constraint | Builds an index under lock | Build the unique index concurrently, then attach it as the constraint |
| Drop a column / table | Breaks code still using it; data loss | Contract step only (MIGR-04, MIGR-08) |
| Rename a column / table | Breaks old code immediately | Expand and contract; never a bare `RENAME` on a live system |
| Change a column type | Often rewrites the table under an exclusive lock; may reject values | New column of the new type → dual write → backfill → switch → drop old |
| Add a value to a native enum | Usually safe; removal is not | Deploy the schema change before code that writes the value |
| Remove an allowed value / tighten a `CHECK` | Old code may still write it | After code stops writing it and existing rows are fixed |

Order with respect to code, in short: additive schema changes go out before the code that needs them; removals go out after the code that stops using them. The deployment mechanics are in [deployment](../11-devops-and-delivery/deployment.md).

### Backfills

- Iterate by primary key range, a few hundred to a few thousand rows per batch, commit per batch, with a short pause if the database is under load.
- Make each batch idempotent (`WHERE full_name IS NULL`) so the job can be stopped and restarted.
- Run it as a script or background job with progress logging, not inside the migration transaction.
- The code released before the backfill must already write the new column for new rows, or the backfill never finishes.

### Transactions and timeouts in migrations

Where the database supports transactional DDL (PostgreSQL, SQL Server), each migration runs in a transaction and either applies fully or not at all. MySQL and Oracle commit implicitly on DDL: a failed migration can be half-applied, so keep to one statement per migration there. Start migrations that alter busy tables with a short lock timeout (PostgreSQL: `SET lock_timeout = '5s'`) and retry on failure.

### Location and naming

One migrations directory per deployable (or per module in a modular monolith when modules own separate schemas; see [modular-monolith](../01-architecture/modular-monolith.md)), in the place the framework's tool expects. One sequence, no branches left unresolved: when two branches add migrations, re-timestamp or merge so the order is defined before merging.

## 6. Decision Criteria

```text
Does the change only ADD something old code can ignore
(new table, nullable column, new index, new nullable FK)?
├─ yes → one migration. On a large table, use the online variant. Deploy before the code.
└─ no  → Will the currently running application version break on the new schema?
         ├─ no  (e.g. dropping something already unused for a full release)
         │      → one migration, as a contract step, with backup confirmed.
         └─ yes → expand and contract across releases.

Does existing data need to change?
├─ a few thousand rows, fast → in the migration.
└─ more, or slow            → batched, restartable backfill outside the migration.
```

How much of this applies depends on the system:

- **Small project, single instance, downtime acceptable**: MIGR-01, -02, -07, -08, -09, -10 always. Expand and contract may be collapsed under the exception in section 9.
- **Anything deployed without downtime or with more than one instance**: all rules.

## 7. Recommended Examples

```sql
-- Correct: expand step. Additive, old code unaffected. (PostgreSQL)
-- 20260301_1030_add_shipped_at_to_orders.sql
SET lock_timeout = '5s';
ALTER TABLE orders ADD COLUMN shipped_at TIMESTAMPTZ;
```

```sql
-- Correct: index on a large live table, non-transactional migration. (PostgreSQL)
-- 20260301_1045_index_orders_customer_placed.sql
CREATE INDEX CONCURRENTLY IF NOT EXISTS orders_customer_placed_idx
    ON orders (customer_id, placed_at DESC);
```

```sql
-- Correct: foreign key added without a long lock, in two migrations. (PostgreSQL)
ALTER TABLE shipments
  ADD CONSTRAINT shipments_order_fk FOREIGN KEY (order_id) REFERENCES orders (id) NOT VALID;
-- next migration
ALTER TABLE shipments VALIDATE CONSTRAINT shipments_order_fk;
```

```ts
// Correct: batched, idempotent, restartable backfill run as a job, not in the migration.
export async function backfillCustomerFullName(db: Database, batchSize = 1000): Promise<void> {
  for (;;) {
    const result = await db.execute(
      `UPDATE customers SET full_name = name
        WHERE id IN (SELECT id FROM customers WHERE full_name IS NULL ORDER BY id LIMIT $1)`,
      [batchSize],
    );
    if (result.rowCount === 0) return;
    logger.info('backfill customers.full_name', { updated: result.rowCount });
    await sleep(100);
  }
}
```

## 8. Anti-Patterns

```sql
-- Incorrect: one migration, shipped together with the code that uses the new name.
ALTER TABLE customers RENAME COLUMN name TO full_name;
ALTER TABLE orders ALTER COLUMN total TYPE NUMERIC(12,2);
CREATE INDEX orders_status_idx ON orders (status);
UPDATE orders SET status = 'paid' WHERE status = 'PAID';     -- 40 million rows, one statement
ALTER TABLE orders DROP COLUMN legacy_notes;
```

The rename breaks every running instance of the old version until the deployment finishes, and makes rollback impossible (MIGR-03, MIGR-04). The type change rewrites `orders` under an exclusive lock, and the plain index build blocks writes (MIGR-05). The update is an unbatched backfill inside the migration transaction (MIGR-06). The drop destroys data in the same step that might need rolling back (MIGR-08).

```ts
// Incorrect: a migration that imports application code.
import { OrderStatus } from '../src/orders/domain/order-status';
import { OrderModel } from '../src/orders/infrastructure/order-model';

export async function up() {
  for (const order of await OrderModel.findAll()) {          // today's model, whole table
    order.status = OrderStatus.fromLegacy(order.status);
    await order.save();
  }
}
```

When `OrderModel` gains a column in a later migration, this one fails on a fresh database, because the model selects a column that does not exist yet at this point in history (MIGR-09). It is also an unbounded row-by-row loop (MIGR-06).

**Other forms:**

- Editing last week's migration to fix a typo after it ran on staging (MIGR-02).
- A hotfix `ALTER TABLE` typed into the production console and never written down (MIGR-01).
- Auto-sync at application start-up in production; five instances start at once (MIGR-11).
- A down migration that drops the new column and is described as "the rollback plan" for a release that has already written data into it.
- A migration that inserts an admin user with a password (MIGR-10).
- Adding `NOT NULL` without default in the same release as the code that starts writing the column, while old instances still insert without it.
- Never running migrations from zero, so the chain is broken for every new developer and CI.

## 9. Exceptions

- **Accepted downtime.** A project with a single instance and an agreed maintenance window may stop the application, apply a breaking migration and start the new version. MIGR-03 and MIGR-04 are then met by there being no running old code. Record this as the project's deployment model in `.ai/project/profile.md`; take a backup first.
- **Pre-production projects.** Before the first production release, migrations may be edited or squashed freely, as long as the whole team resets their databases.
- **Small tables.** Online variants (MIGR-05) are unnecessary for tables that are and will remain small; say so in the migration.
- **Emergency fixes** applied manually in production must be followed at once by a migration that produces the same state idempotently (`IF NOT EXISTS`), so that other environments and the history match.

Name the rule ID and the reason when deviating; record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] The change is a new migration file; no applied migration was edited.
- [ ] The currently deployed application version works on the schema after this migration.
- [ ] Nothing is dropped, renamed or tightened unless a released version already stopped using it, and a backup is confirmed.
- [ ] For large or busy tables, I checked the lock each statement takes and used the online variant, with a lock timeout.
- [ ] Backfills are batched, idempotent and outside the schema migration.
- [ ] The migration uses SQL or the tool's schema API and imports no application code.
- [ ] No secrets, personal data or environment-specific values are in the migration.
- [ ] All migrations run from an empty database in CI, and this one was executed at least once locally.
- [ ] The change description states the expand/contract step this is and what the next step will be.
