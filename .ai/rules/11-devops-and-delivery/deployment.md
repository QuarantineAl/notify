# Deployment

> Scope: releasing a built artifact safely: rollout strategies, rollback, ordering database migrations against code with expand/contract, and draining instances; how to write a schema change is owned by the migrations file, and building the artifact by ci-cd.
> Rule ID prefix: `DEPLOY`
> Related: [migrations](../05-data-and-persistence/migrations.md), [ci-cd](./ci-cd.md), [containers](./containers.md), [observability](./observability.md), [configuration-management](./configuration-management.md), [resource-management](../10-performance-and-reliability/resource-management.md), [api-versioning](../06-api-and-integration/api-versioning.md), [background-processing](../10-performance-and-reliability/background-processing.md)

## At a glance

- **DEPLOY-01** Know the rollback path before every production deploy: the previous artifact is retained and redeployable, and the database still works for the previous version.
- **DEPLOY-02, DEPLOY-06** Migrations applied while old code runs are expand-only (add tables, nullable or defaulted columns, indexes). Drops, renames and tightening ship in a later release, after no running version uses the old shape.
- **DEPLOY-03** Run migrations as one explicit, serialised deployment step before new code gets traffic. A failed migration stops the deployment. Never from each instance's start-up.
- **DEPLOY-04** Send traffic to a new instance only after readiness passes. Take a leaving instance out of rotation and let it finish in-flight work before stopping it.
- **DEPLOY-05** After every production deploy, check readiness on all instances, error rate and latency, and one critical journey.
- **DEPLOY-07** Never change messages, job payloads, cache entries or API contracts shared between versions incompatibly in one release. Add fields first, rely on them later.
- **DEPLOY-08** Never change production by hand on the server. Emergency changes go through the pipeline.

## 1. Purpose

Deployment is the moment a change meets real users and real data. This file defines how to release without downtime, how to keep the database and the code compatible while both are changing, and how to get back quickly when a release is bad. It applies to every deployed project. The agent uses it mainly when a change touches the database schema, a job payload, an API contract or the deployment configuration, because those are the changes that break during a rollout.

## 2. Core Principles

- **During a rollout, two versions run at once.** Old and new instances serve traffic side by side for seconds or minutes, against one database. Everything they share (schema, queues, caches, API contracts) must work for both.
- **Rollback is part of the release.** A deployment is only safe if the previous version can be put back quickly and will still work with the database as it is now.
- **Separate deploy from release.** Getting code onto servers and exposing behaviour to users are two steps. Feature flags let the first happen without the second ([configuration-management](./configuration-management.md)).
- **Small, frequent releases are safer than large, rare ones.** Less changes per release, so the cause of a problem is obvious and the rollback is cheap.
- **Schema changes are the hard part.** Code can be rolled back in seconds. Dropped data cannot.

## 3. Mandatory Rules

**MUST**

- **DEPLOY-01** Every production deployment MUST have a rollback path that is known before it starts: the previous artifact is retained and redeployable by the same mechanism, and the database is in a state the previous version can run against. Without it, the only response to a bad release is to debug in production under pressure.
- **DEPLOY-02** A database migration that is applied while the previous code version is still running MUST be backward compatible with that version: it may add tables, nullable or defaulted columns and indexes; it may not remove, rename or tighten anything the old code uses. Old instances keep serving during the rollout and after a rollback, and an incompatible schema makes them fail. This is the *expand* step of expand/contract; the rules for writing the migration itself are in [migrations](../05-data-and-persistence/migrations.md).
- **DEPLOY-03** Migrations MUST run as one explicit, serialised step of the deployment (a pipeline step or a one-off release task), before the new code receives traffic, and a failed migration MUST stop the deployment. Running them from every instance's start-up makes several instances migrate concurrently and lets the application start against a half-migrated schema.
- **DEPLOY-04** A new instance MUST receive traffic only after its readiness check passes, and an instance being removed MUST be taken out of rotation and allowed to finish in-flight work before it is stopped (RSRC-05 in [resource-management](../10-performance-and-reliability/resource-management.md)). Otherwise every deploy produces a burst of failed requests.
- **DEPLOY-05** After every production deployment, someone or something MUST check that it is healthy: readiness green on all instances, error rate and latency at their normal level, and one critical journey working. A deployment that "completed" is not the same as one that works. Signals are defined in [observability](./observability.md).

**MUST NOT**

- **DEPLOY-06** A destructive schema change (dropping or renaming a column or table, adding `NOT NULL` or a constraint the old code violates, changing a type incompatibly) MUST NOT ship in the same release as the code that stops depending on the old shape. It ships in a later release, after no running version uses the old shape. This is the *contract* step, and doing it early breaks old instances and makes rollback impossible.
- **DEPLOY-07** Messages, job payloads, cache entries and API contracts shared between versions MUST NOT change incompatibly in a single release, because old code will read what new code wrote and the reverse. Add fields first, start relying on them in a later release ([api-versioning](../06-api-and-integration/api-versioning.md), [background-processing](../10-performance-and-reliability/background-processing.md)).
- **DEPLOY-08** Production MUST NOT be changed by hand on the server (edited files, manual schema changes, patched containers), because the change is invisible to the repository, absent from the next deployment, and missing from every other instance. Emergency changes go through the pipeline ([ci-cd](./ci-cd.md), CICD-08).

**SHOULD**

- Deployments SHOULD be zero-downtime for anything users depend on during business hours.
- Risky behaviour SHOULD be released behind a flag and enabled gradually, separately from the deployment.
- Large data backfills SHOULD run as a separate, resumable, batched job, not inside the schema migration, so the migration stays fast and does not hold locks.
- Migrations SHOULD be rehearsed against production-like data volume in staging when they touch large tables, to learn how long they take and what they lock.
- A deployment SHOULD be stopped and rolled back automatically when health checks fail or the error rate rises during the rollout, where the platform supports it.
- Rolling forward with a fix SHOULD be preferred over rolling back only when the fix is small, understood and faster than the rollback.
- Each deployment SHOULD be recorded (who, what artifact, when) and marked on dashboards.

**SHOULD NOT**

- Releases SHOULD NOT be scheduled just before nobody is available to watch them.
- Down migrations SHOULD NOT be the rollback plan for production. Roll back the code; the expand-only schema still works for it.
- A small project SHOULD NOT build canary analysis or blue-green infrastructure it does not need (section 6).

**MAY**

- A project MAY accept a short planned downtime for a deployment or migration when the cost of avoiding it is out of proportion and the users are told. Record the decision.

## 4. Responsibilities

| Belongs here | Does not belong here (and where it goes instead) |
| --- | --- |
| Rollout strategy and rollback | Writing a migration: naming, reversibility, locking, data safety → [migrations](../05-data-and-persistence/migrations.md) |
| Ordering migration versus code across releases | Building and promoting the artifact → [ci-cd](./ci-cd.md) |
| Draining and readiness gating during rollout | What readiness and liveness check → [observability](./observability.md) |
| Post-deploy verification | In-process shutdown sequence → [resource-management](../10-performance-and-reliability/resource-management.md) |
| Compatibility of shared contracts across versions | Feature flag mechanics → [configuration-management](./configuration-management.md) |

## 5. Implementation Guidelines

**Rollout strategies**

| Strategy | How it works | Good for | Cost |
| --- | --- | --- | --- |
| Recreate | Stop old, start new | Internal tools where brief downtime is accepted | Downtime |
| Rolling | Replace instances a few at a time behind the load balancer | The default for most applications | Two versions overlap; needs compatible schema |
| Blue-green | Bring up a full new set, switch traffic at once, keep the old set for instant rollback | Fast, clean rollback; risky releases | Double capacity during release; still one shared database |
| Canary | Send a small share of traffic to the new version, watch, then widen | High-traffic systems where a bad release is costly | Needs traffic splitting and good metrics |

All of them share one database, so all of them need DEPLOY-02 and DEPLOY-06.

**Order of a normal deployment**

1. Pipeline has produced a tested artifact ([ci-cd](./ci-cd.md)).
2. Run backward-compatible migrations (expand). Stop on failure.
3. Start new instances; wait for readiness.
4. Shift traffic; drain and stop old instances.
5. Verify (DEPLOY-05). Roll back the code if unhealthy; the schema stays.
6. In a later release: contract.

**Expand/contract, step by step.** Example: rename `orders.customer_note` to `orders.note`.

| Release | Schema | Code | Safe to roll back to previous? |
| --- | --- | --- | --- |
| 1 Expand | Add nullable `note` | Write to both columns; read `customer_note` | Yes: old code ignores `note` |
| 2 Backfill | Batched job copies `customer_note` → `note` where `note` is null | unchanged | Yes |
| 3 Switch reads | none | Read `note`; still write both | Yes: both columns are current |
| 4 Stop old writes | none | Write only `note` | Yes, to release 3 only |
| 5 Contract | Drop `customer_note` | unchanged | Yes: nothing uses it |

Releases can be combined when the application can tolerate it (1 with 2; 3 with 4 if rollback to before 3 is not needed), but 5 is always separate and always last. The same sequence applies to splitting a column, changing a type, moving data to another table, and making a column `NOT NULL` (add nullable → backfill → enforce in code → add the constraint).

**Which order: migration or code first?**

- Adding something (table, column, index): **migration first**, then the code that uses it.
- Removing something: **code first** (stop using it, release), then the migration that removes it in a later release.
- Changing something: never in place. Add the new shape, move over, remove the old shape.

**Rollback.** Keep at least the last few artifacts. Roll back by redeploying the previous artifact through the same pipeline. Before a release, ask: "if we redeploy the previous version in ten minutes, does it work with the database as this release leaves it?" If the answer is no, the release needs splitting.

**Graceful shutdown during rollout.** The platform sends the termination signal; the instance reports not ready, finishes in-flight requests and jobs, and exits before the platform's kill timeout. Set the platform's grace period longer than the longest normal request, and make the load balancer's deregistration delay shorter than or equal to that period.

## 6. Decision Criteria

```text
Which rollout strategy?
├─ Can users tolerate a minute of downtime, and is that recorded? (internal tool, small)
│   └─ yes → recreate or simple rolling restart. Stop.
├─ Default → rolling update with readiness gating.
├─ Is instant rollback worth double capacity for the release window?
│   └─ yes → blue-green.
└─ Is traffic high enough that 5% of it gives a meaningful signal in minutes,
   and are error and latency metrics in place?
    ├─ yes → canary.
    └─ no  → stay with rolling; canary without metrics is theatre.

Does this change need expand/contract?
├─ Only adds tables, nullable or defaulted columns, or indexes → no. One release.
├─ Removes, renames, retypes or tightens something existing code uses → yes.
└─ Is the application deployed with planned downtime (recreate), with that recorded?
    └─ then a single release with migration and code together is acceptable;
       still take a backup and know how to restore it.
```

## 7. Recommended Examples

```ts
// Correct: release 1 of the rename. The code works before and after the migration,
// and the previous version keeps working after it.
class OrderRepository {
  async saveNote(orderId: string, note: string): Promise<void> {
    await this.db.execute(
      `UPDATE orders SET customer_note = $2, note = $2 WHERE id = $1`, // dual write
      [orderId, note],
    );
  }

  async getNote(orderId: string): Promise<string | null> {
    const row = await this.db.queryOne(`SELECT customer_note FROM orders WHERE id = $1`, [orderId]);
    return row?.customer_note ?? null; // still reading the old column
  }
}
```

```sql
-- Correct: the expand migration for release 1. Additive, fast, no rewrite of the table.
ALTER TABLE orders ADD COLUMN note text NULL;
```

```text
# Correct: a release note that shows the plan.
Release 2026.12.3
- Migration: add orders.note (nullable). Backward compatible.
- Code: dual-write customer_note and note.
- Rollback: redeploy 2026.12.2; no schema action needed.
- Follow-up: backfill job (2026.12.4), switch reads (2026.12.5), drop customer_note (after 2026.12.6 is stable).
```

## 8. Anti-Patterns

```sql
-- Incorrect: rename in one step, shipped with the code that uses the new name.
ALTER TABLE orders RENAME COLUMN customer_note TO note;
```

Violates DEPLOY-02 and DEPLOY-06. From the moment the migration runs until the last old instance stops, every old instance fails on `customer_note`. If the release is rolled back, the previous version cannot run at all.

```dockerfile
# Incorrect: every replica migrates on start.
CMD ["sh", "-c", "npm run migrate && node dist/main.js"]
```

Violates DEPLOY-03 (the same anti-pattern is listed in [containers](./containers.md)). Three replicas start three concurrent migrations, and a failed migration puts the replicas into a restart loop.

Other anti-patterns:

- **A migration that backfills ten million rows in one transaction**, locking `orders` for the duration of the deploy.
- **"We will fix forward"** as the only plan, with no retained previous artifact (DEPLOY-01).
- **Changing a job payload's field names** while old jobs are still queued (DEPLOY-07).
- **Editing a file on the production server** to fix a typo (DEPLOY-08).
- **Declaring success when the pipeline turns green** without looking at error rates (DEPLOY-05).
- **A big-bang release** that carries three weeks of changes, a schema rewrite and a new payment provider at once.
- **Canary and blue-green tooling for an app with ten users**, when a rolling restart is enough.

## 9. Exceptions

- A brand-new table or a brand-new application with no previous version has nothing to stay compatible with.
- Planned-downtime deployments recorded in `.ai/project/profile.md` may combine expand and contract in one release (see section 6).
- A security fix that must remove something immediately (for example dropping a column that exposes data) may break old instances on purpose; do it with a fast rollout and say so in the release note.
- Platforms that manage rollout themselves (serverless, managed app platforms) cover DEPLOY-04 for you. DEPLOY-02, DEPLOY-06 and DEPLOY-07 still apply, because old and new versions still overlap.

## 10. Verification Checklist

- [ ] Every migration in the change is additive, or its destructive part is deferred to a later release.
- [ ] The previous version of the code would still work against the schema after this change's migrations.
- [ ] The new code works both before and after the migration runs, where the order cannot be guaranteed.
- [ ] Migrations run as one serialised deployment step, not at instance start-up.
- [ ] Backfills on large tables are batched and separate from the schema change.
- [ ] Job payloads, messages, cache entries and API contracts stay readable by the previous version.
- [ ] The rollback path is stated in the change description.
- [ ] Readiness gating and graceful shutdown are in place for the deployed process.
- [ ] The change description lists what to watch after deploying.
