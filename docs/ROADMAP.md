# Roadmap: Postgres for Wishora, then notify for every app

The one list of steps across all repositories, in order. Tick a box and add
the pull request when a step is merged. Started 2026-12-26.

Why and how:

| What | Where |
|---|---|
| Notify's design, scaling, costs | QuarantineAl/platform `docs/superpowers/specs/2026-12-26-notify-design.md` |
| What the core platform needs | QuarantineAl/platform `docs/superpowers/plans/2026-12-26-notify-platform.md` |
| Building notify | [plans/2026-12-26-notify-service.md](plans/2026-12-26-notify-service.md) |
| Wishora's steps (A1–A10, B1–B8) | QualitechAl/wishora `docs/NOTIFY.md`; the Postgres reasoning in `docs/SCALING.md` |
| Dev server (Wishora's dev and previews) | QuarantineAl/platform-quarantine `docs/superpowers/plans/2026-12-26-wishora-postgres-and-notify-dev.md` |
| Prod server (thewishora.com) | QualitechAl/platform `docs/NOTIFY-AND-POSTGRES-PLAN.md` |

## Where the decisions are

Each decision is written once, where it is explained; this list only
points there. All were taken by the owner on 2026-12-26.

- notify itself, the repository being public, email over SMTP, and
  Firebase and the Apple account after the Postgres move: the design's
  *Decided* section.
- Postgres before notify, and Postgres-only parts off on SQLite: Wishora
  `docs/NOTIFY.md`, *Why this order*.
- Notifications through notify; Next.js for the website and Expo for
  phones: Wishora ADRs 0002 and 0003.
- The two push packages: Wishora `docs/MOBILE.md`, owner decision 7.

## How to pick up the next step

1. Take the first unticked step whose "Needs" are all ticked. Steps in
   different stages with no link between them can run side by side (one
   agent each).
2. Work in that step's repository, following its `CLAUDE.md` and `.ai/`
   rules (they say how to branch and open pull requests).
3. When the step's pull request is merged, tick the box here (a small
   pull request to this repository) with its link.
4. Things only a person can do (secrets, server commands, accounts) are
   marked **Owner**. An agent writes down exactly what is needed and stops.

## Stage 0: plans

- [x] P-1 Plans merged: QuarantineAl/platform#89, QuarantineAl/platform-quarantine#242, QualitechAl/platform#37, QualitechAl/wishora#330, and this repository's first pull request (#1), 2026-12-26
- [x] P-2 Website preview and app build only on request: QualitechAl/wishora#331 and the fix #332; `/preview-web` on #330 (preview up, then removed when it merged), the button built `develop`, 2026-12-26. `/build-app` reached the build and reported on the PR; that APK build was killed for memory while a preview and a deploy ran at the same time on dev-vm

## Stage 1: Wishora on Postgres

| Step | Repository | What | Needs |
|---|---|---|---|
| [x] W-A1 | wishora | Async services and transactions, one PR per module: shared + auth, events, gifts and reservations, occasions, account, metrics, admin. QualitechAl/wishora#336, #337, #338, #339, #340, #341, #342, 2026-12-27 | — |
| [x] W-A2 | wishora | Neutral SQL: no `rowid`, `.changes`, SQLite error parsing, case-sensitive `LIKE`. QualitechAl/wishora#343, 2026-12-27 | W-A1 for the modules it touches |
| [x] W-A3 | wishora | `ROLE=api\|worker\|all`, `JobRunner`, rate-limit and settings-cache interfaces, pending uploads tracked in the database. In-memory versions for now (pg-boss, the shared rate limits and the settings signal come in W-A10); pending gift, wish and board photos in `pending_item_images`. QualitechAl/wishora#351, #352, #353, #354, 2026-12-28 | — |
| [x] W-A4 | wishora | A constraint or lock and a test for every check-then-write rule. Locks for now (`FOR UPDATE` and transaction advisory locks on Postgres); the unique indexes go into the Postgres baseline in W-A5. QualitechAl/wishora#344, #345, #346, #347, #348, #349, 2026-12-27 | W-A1 |
| [x] C-1 | platform | C4 Postgres safety settings; fix the `DATABASE_URL_<APP>` comment; the preview comment's rebuild text as an input (Task 4b); release. QuarantineAl/platform#91, released in v1.18.0 (#93), 2026-12-27 | — |
| [x] C-2 | platform | C6 a database per PR sandbox, `sandbox gc`; release. QuarantineAl/platform#94 (opt-in with `sandbox_db: own`; the app's compose file passes `DATABASE_NAME_<APP>`), released in v1.19.0 (#95), 2026-12-27 | — |
| [x] C-3 | platform | C5 point-in-time recovery off the server, per-database dumps, `backup drill`; release. QuarantineAl/platform#96 (pgBackRest image built on the server from its own Postgres image; opt-in with `backup pitr-init`), released in v1.20.0 (#97), 2026-12-27 | — |
| [x] W-A5 | wishora | `pg-core` schema, baseline migration, `pg` driver, advisory-locked migrations, PGlite unit tests (previews get their own database from C-2, so no schema per preview was built); still runs on SQLite without `DATABASE_HOST`. QualitechAl/wishora#356, #357, #358, #359, 2026-12-28 | W-A1–A4 |
| [x] W-A6 | wishora | Postgres in CI for e2e and race tests. QualitechAl/wishora#361, 2026-12-28 | W-A5 |
| [x] D-1 | platform-quarantine | Take the core release with C-1 (and C-2 when out); Wishora `needs_db`, `db_password`, backend on `quarantine-db`; no database settings yet. QuarantineAl/platform-quarantine#248, #250, 2026-12-28 | C-1, W-A5 released to dev |
| [x] W-A7 | wishora | Move script (SQLite to Postgres, counts and checksums). QualitechAl/wishora#360, #363, 2026-12-28 | W-A5 |
| [x] D-2 | platform-quarantine + wishora | Dev moved to Postgres: settings and data in one step; previews on their own database or schema. QuarantineAl/platform-quarantine#251, #254, 2026-12-28 | D-1, W-A7 |
| [x] Q-1 | QualitechAl/platform | Take the core release with C-1 and C-3; one restore drill passes; timed rehearsal of the move on the prod server (prod's data never leaves it). Core 1.20.1 and the drill on 2026-12-27; Wishora's database created (QualitechAl/platform#40, #43); rehearsal 2026-12-28: 1,680 rows, all the same, copy 0.7 s, move 2.8 s (#42). Point-in-time recovery still to switch on (SFTP on the homelab), before Q-2 | C-1, C-3, D-2 |
| [ ] Q-2 | QualitechAl/platform + wishora | **Owner** picks the maintenance window; prod cutover (W-A9), database settings added inside the window | Q-1 |
| [ ] W-A10 | wishora | pg-boss, `wishora-worker`, schedules as jobs, shared rate limits, settings signal | D-2 (on by itself only where `DATABASE_HOST` is set) |

## Stage 2: notify, with the bell on web and phone

| Step | Repository | What | Needs |
|---|---|---|---|
| [x] N-1 | notify | Start on the engineering standards; workspaces; CI. QuarantineAl/notify#9, 2026-12-27 | — |
| [x] N-2 | notify | Service skeleton: events, types, keys, list, count, read, SSE; `notify-client` and `notify-react`; tests and CI green; image and packages published (public). QuarantineAl/notify#10, #11, released as v0.1.0 (`ghcr.io/quarantineal/notify:0.1.0`, public), 2026-12-27. The packages moved to GitHub Packages (ADR 0004, #18) and were published as 0.1.1, public, 2026-12-28; installing them needs a token with `read:packages` | N-1 |
| [x] C-4 | platform | C9 machine users delivered to the caller; C8 SSE through Traefik, measured. QuarantineAl/platform#92 (with `QUARANTINE_PREVIEW`, so previews never load delivered credentials), released in v1.18.0 (#93), 2026-12-27 | — |
| [x] C-5 | platform | `notify` in the catalog, `/api/notify` ForwardAuth snippet, dashboard; release. QuarantineAl/platform#102 (`NOTIFY_PUBLISHERS` in `settings.env`; the snippet checked on Traefik v3.8.3), released in v1.21.0 (#103), 2026-12-27. The dashboard is not done: notify exports no metrics yet, and that needs OpenTelemetry in notify (a new dependency, for the owner to approve) | N-2, C-4 |
| [ ] D-3 | platform-quarantine | notify on dev; **Owner** runs `machine onboard ... --deliver-to wishora` and makes Wishora's signing key; `env_file` for the persistent copy only (previews never reach notify); `/api/notify` labels; `wishora-worker`. Done except `wishora-worker` (waits for W-A10): QuarantineAl/platform-quarantine#249, #255, 2026-12-28 | C-5, W-A10 |
| [ ] W-B1 | wishora | Outbox, relay, type registration; dual write next to today's table | D-2, D-3 |
| [x] W-B2 | wishora | `/api/auth/notify-token` for ForwardAuth (cookie and bearer), public key sent to notify; 401 without a key (previews). QualitechAl/wishora#364, 2026-12-28 | D-3 |
| [ ] W-B3 | wishora | Backfill unread notifications | W-B1 |
| [ ] W-B4 | wishora | Website bell and list from notify, SSE instead of the 30 s poll | W-B2, W-B3 |
| [ ] W-B5 | wishora | Phone app bell and list from notify | W-B4 |
| [ ] N-3 | notify | Load test with Wishora on dev; replace the design's estimates with numbers | W-B4 |

## Stage 3: push, email, prod

| Step | Repository | What | Needs |
|---|---|---|---|
| [ ] O-1 | — | **Owner**: Firebase project for Wishora; Apple developer account; both keys uploaded to Expo | Stage 1 done |
| [x] N-4 | notify | Phone push: devices, Expo sender, receipts. Released in 0.3.0. To send anything it needs an Expo account on the owner's page (since 0.6.0), and the worker on the `edge` network (QuarantineAl/platform's compose) | N-2 |
| [ ] W-B6 | wishora | Phone app push: add `expo-notifications` and `expo-device`, permission, device registration, open `href` on tap | N-4, O-1, W-B5 |
| [x] N-5 | notify | Email: one digest a day over SMTP, preferences, unsubscribe. Released in 0.4.0. To send anything it needs a mail server on the owner's page (since 0.6.0) | N-2 |
| [ ] W-B7 | wishora | Notification emails through notify; preferences on web and phone | N-5, W-B4 |
| [ ] Q-3 | QualitechAl/platform | notify on prod; **Owner** runs `machine onboard` and [sets up](../README.md#setting-it-up) the customer, its app and accounts; W-B1–B7 switched on in prod one at a time, each after a week on dev | Q-2, CU-5, W-B4 at least |
| [ ] W-B8 | wishora | Stop writing the old notifications table; drop it one release later | Q-3 |
| [ ] T-1 | termini | The second app on notify | Q-3 |

## Admin page

The [design](plans/2026-12-29-admin-page-design.md) was approved on
2026-12-29. A-1 to A-3 are planned in
[part 1](plans/2026-12-29-admin-page-part-1.md). They are done: the page is in
version 0.5.0 and runs on dev. Still to be seen there: a real daily email.

| Step | Repository | What | Needs |
|---|---|---|---|
| [x] A-1 | notify | Roles, login, Overview with the channel states, Settings with tests and history, hourly counting. QuarantineAl/notify#25, #26, #27 and #28, released in 0.5.0, 2026-12-30 | N-5 |
| [x] A-2 | platform | The page's container and login proxy, the role `notify:admin`, the settings key. QuarantineAl/platform#110, released in v1.25.0, 2026-12-30 | A-1 |
| [x] A-3 | platform-quarantine | The page on dev; **Owner** enters the mail account there. QuarantineAl/platform-quarantine#261 and #262; test email arrived 2026-12-30 | A-2 |

What was planned as A-4 to A-6 is now part of CU-5.

## Customers

One notify for several organizations, each with its own apps, accounts and
people. The [design](plans/2026-12-30-customers-design.md) was approved on
2026-12-30, and each part goes to dev before the next one starts.

| Step | Repository | What | Needs |
|---|---|---|---|
| [x] CU-1 | notify | Customers, their apps and accounts, and the owner's Customers page ([plan](plans/2026-12-30-customers-part-1.md)). QuarantineAl/notify#31, #32 and #33, released in 0.6.0, 2026-12-30 | A-1 |
| [x] CU-2 | platform | The new variables of the worker, the old ones gone, the guide. QuarantineAl/platform#112, released in v1.26.0, 2026-12-30 | CU-1 |
| [x] CU-3 | platform-quarantine | 0.6.0 on dev, with [an empty database](../README.md#coming-from-050); **Owner** set up the customer, its app and accounts. QuarantineAl/platform-quarantine#263; bell and push seen on a real phone, 2026-12-30 | CU-2, A-3 |
| [x] CU-4 | notify, platform | ([plan](plans/2026-12-30-customers-part-2.md)) People of a customer, as manager or viewer, who see only their own; the role `notify:member`; removing a customer. With it the check that a customer's mail server has a public address. QuarantineAl/notify#34, #35 and #36, released in 0.7.0; QuarantineAl/platform#114, released in v1.28.0; on dev with QuarantineAl/platform-quarantine#268, 2026-12-30 | CU-3 |
| [ ] CU-5 | notify, platform | ([plan](plans/2026-12-30-customers-part-3.md)) The dashboard with filters, failed events with retry, Find a person, `/health/channels` and the Uptime Kuma check. Built as version 0.8.0, not on dev yet | CU-4 |
| [ ] CU-6 | notify | SMS, and single emails to people without an account | Q-3 |
| [ ] CU-7 | notify | Pushes without Expo, straight to Google and Apple through Firebase. Before CU-6 if an app needs it first | Q-3 |
| [ ] CU-8 | notify, platform | Limits and plans; apps on other servers. Each when needed, with a design of its own | Q-3 |

In a release after 0.7.0, once nobody goes back to 0.6.0, drop the defaults of
`admin_log.by_team` and `accounts.private_allowed`. They are only there for
0.6.0.

Production (Q-3) comes after CU-5, and never before CU-1: 0.6.0 needs an empty
database.

## Later, only when the design's triggers are hit

Replicas and rolling deploys (C1, C2), PgBouncer (C3), notify's own
Postgres server, Valkey (C7), NATS JetStream. See the design's *Scaling*.
