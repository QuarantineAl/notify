# 0002. Postgres for data, jobs and live signals, through Drizzle and pg-boss

- **Status:** Accepted
- **Date:** 2026-12-27
- **Deciders:** project owner (design approved 2026-12-26; libraries approved 2026-12-27)

## Context

notify stores notifications, deliveries, types, keys and preferences; it needs a job queue (fan-out, later digests and push receipts) and a signal from the worker to every api copy holding open streams. The platform already runs, backs up and watches a shared Postgres 17 and gives each catalog app a database (`needs_db`). The design rules out Redis and a broker at the start and names the measured triggers for adding them.

## Problem

Where do data, jobs and live signals live, and how does the code reach the database?

## Decision

We will keep everything in notify's own Postgres database. Tables are defined with Drizzle (`drizzle-orm` with the `pg` driver) and used directly from services, without repositories. Migrations come from `drizzle-kit generate` and run at start-up under `pg_advisory_lock` on a direct connection, so two copies never migrate at once. Jobs run on pg-boss in the same database: one fan-out job per event, created in the same transaction as the event. The worker writes notification rows and calls `pg_notify('notify', …)` in one transaction; each api copy holds one `LISTEN` connection. Unit tests run on PGlite; tests of jobs and races run on a real Postgres 17.

## Alternatives considered

- **Repositories over Drizzle** — they would only forward to the ORM (DACC-06); nothing needs to hide the database yet.
- **Redis or Valkey for jobs and signals** — a new stateful service to run and back up for a load Postgres handles; the design's S3 trigger brings Valkey in when it is needed.
- **A broker (NATS, RabbitMQ, Kafka)** — the same, with the design's S4 trigger.
- **Another ORM (Prisma, TypeORM)** — Wishora uses Drizzle; one ORM across apps keeps one set of habits.

## Advantages

- Notifications, their job and their signal are written atomically: a stream never hears about rows that are not there.
- Nothing new to run: backups and point-in-time recovery come from the platform (C5).
- One ORM and one test approach with Wishora.

## Disadvantages

- `NOTIFY` takes a cluster-wide lock at commit, which limits signal throughput (the design's S2 trigger).
- notify's load shares the core Postgres with other apps until S2.
- PGlite cannot run pg-boss, so job tests need a real Postgres in CI.

## Consequences

- TXN-01/TXN-02 apply: an event, its idempotency check and its job are one transaction.
- MIGR rules apply to `service/drizzle/`; released migrations are never edited.
- Revisit at the design's scaling triggers: connections over 80 % of the role's limit (PgBouncer), slow commits from `NOTIFY` (own server, then Valkey).
