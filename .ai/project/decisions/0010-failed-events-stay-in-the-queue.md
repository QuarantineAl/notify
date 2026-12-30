# 0010. Failed events stay in pg-boss's queue

- **Status:** Accepted
- **Date:** 2026-12-30
- **Deciders:** project owner, accepted 2026-12-30. Retry from the dead-letter queue is in the designs approved on [2026-12-29](../../../docs/plans/2026-12-29-admin-page-design.md) and [2026-12-30](../../../docs/plans/2026-12-30-customers-design.md); how it is done was decided while planning part 3

## Context

An event goes into the bell through a job in the queue `fan-out`. When all its tries fail, pg-boss moves the job to `fan-out-dead`, which nobody works. The job holds the whole event, with names and texts, and its customer as its group. The page now lists these events and offers *Retry* and *Discard* ([plan](../../../docs/plans/2026-12-30-customers-part-3.md)).

## Problem

Where do events that failed for good live, so that they can be listed, sent again and discarded?

## Decision

We will leave them where they are, in pg-boss's dead-letter queue, and add no table.

- `jobs/jobs.module.ts` reads them from pg-boss's table, because pg-boss can't look for jobs by customer, app or type, or a page at a time.
- A retry holds the jobs (`for update skip locked`), adds them to `fan-out` and deletes the dead ones, in one transaction. Event id and number stay, so nobody gets a line twice, and newer news on the same line stays.
- The queue keeps them 7 days. A queue made by 0.7.0 is changed at start.

## Alternatives considered

- **A table of notify's own for failed events**: not chosen. The events are already in the queue, with all that a retry needs. No record exists that a table was weighed then: this alternative was written down afterwards.

## Advantages

- No migration and no second copy of names and texts.
- A retry is the job going back, in one transaction.

## Disadvantages

- notify reads and, for deletions, changes a table that pg-boss owns. A new pg-boss version can change it.
- Deleting an account and withdrawing a notification have to reach into the jobs too, and the fan-out worker checks who is left before it writes.
- A failed event can't be kept longer than the queue keeps its job.

## Consequences

- Only `jobs/jobs.module.ts` queries pg-boss's table.
- Look at those queries at every pg-boss upgrade.
