# Project profile: notify

## 1. Standards

|                             |                               |
| --------------------------- | ----------------------------- |
| Standards version installed | 0.3.0 (same as `.ai/VERSION`) |
| Installed on                | 2026-12-27                    |
| Installed by scenario       | new-project                   |
| Rule set                    | standard                      |
| Last updated                | never                         |

## 2. Stack and versions

Versions installed are read from `package-lock.json`.

| Part                | Technology                                                                                                                                                                                                       | Version                                                     | Where it lives                                      |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | --------------------------------------------------- |
| Service             | NestJS on Node.js (ESM, Express)                                                                                                                                                                                 | NestJS 12.7.6, Express 5.3.0, Node 26 (`.nvmrc`)            | `service/`                                          |
| Language            | TypeScript                                                                                                                                                                                                       | 6.0.3 (kept equal to Wishora's; 7.x only as its own change) | all workspaces                                      |
| Database            | PostgreSQL                                                                                                                                                                                                       | 17 (the platform's shared core Postgres)                    | outside this repository                             |
| ORM / data layer    | Drizzle with `pg`                                                                                                                                                                                                | drizzle-orm 0.45.4, drizzle-kit 0.31.11, pg 8.23.1          | `service/src/db/`, migrations in `service/drizzle/` |
| Jobs                | pg-boss (schema `pgboss` in notify's database)                                                                                                                                                                   | 12.43.0                                                     | `service/src/jobs/`                                 |
| Tokens              | `jose` (app tokens, and the ID tokens of admins); Zitadel token introspection (machine users)                                                                                                                    | jose 6.3.1                                                  | `service/src/auth/`                                 |
| Email               | nodemailer (accepted with the design)                                                                                                                                                                            | 10.6.1                                                      | `service/src/email/smtp.ts`                         |
| Input checks        | zod, through Nest's `StandardSchemaValidationPipe` (`@Body({ schema })`)                                                                                                                                         | 4.6.7                                                       | `service/src/**/*.contract.ts`                      |
| Client packages     | `@quarantineal/notify-client` (outbox, relay, typed `enqueue()`, HTTP client; Drizzle as a peer), `@quarantineal/notify-react` (headless hooks; React as a peer only), on GitHub Packages (`npm.pkg.github.com`) | 0.6.0, one version with the service                         | `packages/client/`, `packages/react/`               |
| Admin page          | React, built by Vite into plain files; only those are in the image ([0005](decisions/0005-admin-page-as-a-third-role.md))                                                                                        | React 19.3.1, Vite 8.4.6                                    | `admin/`, served by `service/src/admin/page.ts`     |
| Admin page tests    | Playwright (Chromium) with axe-core, run by Vitest against the whole service                                                                                                                                     | Playwright 1.66.1, axe-core 4.14.1                          | `service/test/browser/`                             |
| React package tests | Testing Library, jsdom                                                                                                                                                                                           | @testing-library/react 16.3.3, jsdom 31.3.0                 | `packages/react/`                                   |
| Test tools          | Vitest; PGlite for unit tests of queries; a real Postgres 17 for tests that start the service                                                                                                                    | Vitest 5.1.2, PGlite 0.6.4                                  | `service/src/**/*.spec.ts`, `service/test/`         |
| Lint and format     | oxlint with type-aware rules (oxlint-tsgolint), Prettier                                                                                                                                                         | oxlint 1.99.0, oxlint-tsgolint 7.1.2000, Prettier 3.10.3    | repository root                                     |
| Package manager     | npm workspaces, one lock file                                                                                                                                                                                    | npm 11                                                      | repository root                                     |
| Image               | `ghcr.io/quarantineal/notify`, one image for `ROLE=api`, `ROLE=worker` and `ROLE=admin`                                                                                                                          | Node 26.15.1 on Alpine 3.25                                 | `service/Dockerfile`                                |
| CI and release      | GitHub Actions on GitHub's runners (`ubuntu-24.04`): `ci.yml` on pull requests, `release.yml` on a `vX.Y.Z` tag                                                                                                  |                                                             | `.github/workflows/`                                |

## 3. Size and architecture

- **Size:** medium. Real rules (idempotency, collapse keys, one-time types, preferences, retention), about eight feature areas by N-5 and four outside systems (Postgres, Zitadel, then Expo push and SMTP), one team, meant to last.
- **Architecture:** modular monolith: one NestJS service, one image, run as `ROLE=api`, `ROLE=worker` or `ROLE=admin` (the owner's page, [0005](decisions/0005-admin-page-as-a-third-role.md)), with a Nest module per area. The two client packages live in the same repository and share its version ([0001](decisions/0001-one-service-modular-monolith.md)).
- **Modules or feature areas:** `auth`, `apps` (types and keys), `events`, `inbox`, `devices`, `channels` (phone push), `email` (the digest), `preferences` (and the unsubscribe page), `stream`, `customers`, `accounts` (the mail servers and Expo tokens of each customer, and which app sends with which), `admin` (the owner's page and its routes), `admin-log` (its history), `channel-status` (whether each account and each app's bell work, and when the worker was last seen), `channel-tests` (the page's test buttons), `statistics` (the counts per day), `retention`, `health`. A module is created when its first code is written.
- **Direction of modules:** `admin` > `accounts` > `customers` > `apps`: each may ask those to its right, never the other way round. `admin-log` asks none of them. From outside `admin/` only `admin.contract.ts` is imported, which imports nothing of ours; `app.module.ts` alone also imports the module.
- **Who touches which table:** `customers`, `accounts` with `app_accounts`, `admin_log`, `bell_status` and `worker_status` belong to their module alone. So do `apps` and `event_types`, but the digest's sweep (`email`) also reads `apps`. `account_status` is written by `channel-status` and read by `accounts`. The tables of what is sent (`idempotency_keys`, `notifications`, `devices`, `deliveries`, `digests`, `email_addresses`, `preferences`) are shared: `events`, `channels` and `email` join them in one query, `inbox` deletes a person from them, `statistics` counts them. `retention` prunes all that grow.
- **Customers:** an app and an account belong to one customer ([0006](decisions/0006-customers-inside-one-notify.md), [0007](decisions/0007-no-customer-column.md)). An id of another customer answers 404.
- **Data access approach:** Drizzle used directly in services; no repositories ([0002](decisions/0002-postgres-for-data-jobs-and-signals.md)).
- **How a request flows:** Traefik → notify-api → `AuthGuard` (each route says who may call it with `@Allow`) → controller → service → Drizzle. Services throw `NotifyError` with a code; `ErrorFilter` turns it into the answer. An event's fan-out goes through a pg-boss job to the worker, which writes the rows and a `pg_notify` signal in one transaction, and for a push also one delivery per phone with the job that sends them. The push job calls Expo outside any transaction and saves each answer; every five minutes another job reads the receipts. Every 15 minutes a sweep makes one digest per person who is due, and a job each sends them over SMTP. Both ask `AccountsService` what the app sends with, and get the account of its own customer or none. Each of these jobs names its customer, and a worker takes one per customer at a time. The owner's page goes login proxy → notify-admin → the same guard, which checks the login's ID token on every request; its tests run as jobs in the worker.
- **Decisions (ADRs):** kept in `.ai/project/decisions/`
  - `0001-one-service-modular-monolith.md` — Accepted
  - `0002-postgres-for-data-jobs-and-signals.md` — Accepted
  - `0003-packages-on-npmjs.md` — Superseded by 0004
  - `0004-packages-on-github-packages.md` — Accepted
  - `0005-admin-page-as-a-third-role.md` — Accepted, one part replaced by 0008
  - `0006-customers-inside-one-notify.md` — Accepted
  - `0007-no-customer-column.md` — Accepted
  - `0008-accounts-only-on-the-page.md` — Accepted
- **Technical-debt register:** `.ai/project/technical-debt.md` (created when the first item is recorded)

## 4. Folder layout in use

```text
service/                 the notify service (npm workspace `notify-service`)
├── src/
│   ├── main.ts          start-up: settings, migrations, listen
│   ├── app.module.ts    root module: which modules run for ROLE api, worker, admin or all
│   ├── app.setup.ts     builds the app, for main.ts and the tests
│   ├── config.ts        every setting, checked at start-up
│   ├── db/              schema.ts (all tables), database.ts (pool, transactions, migrations)
│   ├── jobs/            pg-boss and its queues
│   ├── auth/            @Allow on every route; machine users (Zitadel), app tokens (X-Notify-Token) and admins (ID token)
│   ├── apps/            PUT /v1/types, PUT /v1/keys; params schemas and templates
│   ├── events/          POST /v1/events; the fan-out worker
│   ├── inbox/           /v1/me list, count, read; DELETE /v1/recipients/<sub>
│   ├── devices/         PUT and DELETE /v1/me/devices/<id>: a person's phones
│   ├── channels/        phone push: expo.ts (the only file that knows Expo), its queue and worker
│   ├── email/           the daily digest: smtp.ts (the only file that knows SMTP), public-address.ts (whether a customer's server is on the internet), the sweep, its texts, people's addresses
│   ├── preferences/     GET and PUT /v1/me/preferences; /v1/unsubscribe, the one public page
│   ├── stream/          /v1/me/stream (SSE) and the one LISTEN connection per copy
│   ├── admin/           ROLE=admin: serves the built page; /admin/api/me, customers and history; admin.contract.ts, whose types the page shares
│   ├── admin-log/       who did what on the page
│   ├── customers/       the customers, and the apps added to them
│   ├── accounts/        what customers send with: providers.ts (one entry per provider), secrets encrypted (secret-box.ts)
│   ├── channel-status/  what the worker last saw of each account and each app's bell; how long a failing account rests (rest.ts)
│   ├── channel-tests/   the tests of an account: asked on the page, run by the worker
│   ├── statistics/      counts the last eight days every hour, into daily_counts
│   ├── retention/       nightly pruning
│   ├── health/          GET /v1/health for the container's health check
│   ├── common/          errors, validation, signals (used by three or more modules)
│   └── testing/         PGlite for unit tests; not built into the image
├── drizzle/             migrations; made by `db:generate`, never edited after release
├── test/                tests that start the whole service on Postgres (*.test.ts); browser/ opens the built page in Chromium; support/ has the fake Zitadel, Expo and keys
└── Dockerfile           the one image; built from the repository root
admin/                   the owner's page (npm workspace `notify-admin`): src/customers/, history/, components/; api.ts is the only file that calls the service
packages/
├── client/              @quarantineal/notify-client: src/outbox.ts, relay.ts, client.ts, contract.ts; test/ races on Postgres
└── react/               @quarantineal/notify-react: src/sse.ts (stream over fetch), store.ts, hooks.tsx; src/testing/ a fake notify
docs/                    roadmap and plan
.github/workflows/       ci.yml, release.yml
```

Unit tests sit next to the code as `*.spec.ts`. A module's request and response shapes are in its `*.contract.ts`.

## 5. Commands

Run from the repository root.

| Check                    | Command                                                                                                                                                                                                      |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Install dependencies     | `npm ci`                                                                                                                                                                                                     |
| Run tests                | `npm test` (unit, every workspace), `npm run test:db` (service and client; needs `TEST_DATABASE_URL`, a Postgres 17 where the user may create databases, e.g. `postgres://postgres@localhost:5432/postgres`) |
| Run the browser tests    | `npm run build -w notify-admin`, then `npm run test:browser` (needs `TEST_DATABASE_URL`, and `npx playwright install chromium` once)                                                                         |
| Run one test file        | `npx vitest run src/apps/templates.spec.ts` or `TEST_DATABASE_URL=… npx vitest run test/events.test.ts` in `service/`                                                                                        |
| Lint                     | `npm run lint`                                                                                                                                                                                               |
| Format check             | `npm run format:check` (`npm run format` writes)                                                                                                                                                             |
| Type check               | `npm run typecheck`                                                                                                                                                                                          |
| Build                    | `npm run build`                                                                                                                                                                                              |
| Build the image          | `docker build -f service/Dockerfile .`                                                                                                                                                                       |
| Release                  | bump `version` in `service/`, `admin/`, `packages/client/` and `packages/react/` to the same X.Y.Z, merge, then tag `vX.Y.Z` on main: `release.yml` pushes the image and publishes both packages             |
| Architecture checks      | none                                                                                                                                                                                                         |
| Run locally              | copy `service/.env.example` to `service/.env`, then `npm run dev -w notify-service` (port 3000)                                                                                                              |
| Create / run a migration | `npm run db:generate -w notify-service -- --name <what>`; migrations run at start-up under an advisory lock                                                                                                  |

## 6. Local conventions kept

None.

## 7. Agreed deviations

None.

## 8. Differences not adopted

| Rule ID    | Where                                                                            | What is wrong                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Risk                                                                                                                                                                                                                                            |
| ---------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `INSEC-06` | `service/src/accounts/`, the mail server of an account that notify's owner saved | It may be a private address: an own mail server is often internal. Only the owner can allow it (`private_allowed`), only for a server that has a private address when they save it, and only ports 465, 587 and 2525 are possible. Confirmed by the owner on 2026-12-30. Every other server must be public: checked before each connection, which goes to the checked address (`service/src/email/public-address.ts`), and for a customer's manager also when it is saved. Accounts from before 0.7.0 stay allowed until the owner saves them again. | Someone with the owner's login could make the worker connect to those ports inside the network. So could whoever controls the DNS of a server that is allowed: a name saved as private, or any name from before 0.7.0 that was not saved again. |

## 9. Rule files loaded for this stack

| Folder                                                                                       | Governs                        |
| -------------------------------------------------------------------------------------------- | ------------------------------ |
| `backend/nodejs/` (general, typescript, nestjs; express only where Express is used directly) | `service/`, `packages/client/` |
| `frontend/javascript-and-typescript/`, `frontend/react/`                                     | `packages/react/`, `admin/`    |

Technologies in the project with no rule file: Drizzle, PostgreSQL, pg-boss, PGlite, Vitest, Vite, Playwright, Docker. The universal rules and their official documentation apply. `packages/react/` also runs inside Expo apps but is not one, so `frontend/expo/` is not installed.

## 10. Things an agent must never do here

- Never push to `main`, merge a pull request, or mark a pull request ready without the owner's yes.
- Never add an AI attribution to a commit, pull request or comment.
- Never print or commit a secret. Example settings hold names and fake values only.
- Never add a framework, a monorepo tool or a major dependency without the owner's approval.
- Never change the public contract (`/v1/*`, the packages' exports) without the owner's approval; the design in QuarantineAl/platform `docs/superpowers/specs/2026-12-26-notify-design.md` is the reference.
- Never edit a migration that has been released.
- Never put personal data (names, emails, notification text) in logs or traces.
- Never run CI on the organization's own runners: the repository is public.

## 11. Open questions

- Does `expo/fetch` stream server-sent events on both phone platforms? To be confirmed with `packages/react` in N-2; if not, the app refetches on focus and on push.
- Contacts (recipients without an account) and emails sent at once are refused (`contacts-not-supported`, `immediate-not-supported`) until an app needs them.
