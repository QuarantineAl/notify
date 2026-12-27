# Project profile: notify

## 1. Standards

| | |
| --- | --- |
| Standards version installed | 0.3.0 (same as `.ai/VERSION`) |
| Installed on | 2026-12-27 |
| Installed by scenario | new-project |
| Rule set | standard |
| Last updated | never |

## 2. Stack and versions

Versions installed are read from `package-lock.json`. Rows marked *N-2* were approved by the owner on 2026-12-27 and are added with the code that first uses them.

| Part | Technology | Version | Where it lives |
| --- | --- | --- | --- |
| Service | NestJS on Node.js (ESM, Express) | NestJS 12.7.6, Express 5.3.0, Node 26 (`.nvmrc`) | `service/` |
| Language | TypeScript | 6.0.3 (kept equal to Wishora's; 7.x only as its own change) | all workspaces |
| Database | PostgreSQL | 17 (the platform's shared core Postgres) | outside this repository |
| ORM / data layer | Drizzle with `pg` | *N-2* | `service/` |
| Jobs | pg-boss | *N-2* | `service/` |
| Tokens | `jose` (app tokens); Zitadel token introspection (machine users) | *N-2* | `service/` |
| Input checks | zod | *N-2* | `service/` |
| Client packages | `@quarantineal/notify-client` (outbox, relay, `publish()`), `@quarantineal/notify-react` (headless hooks; React as a peer dependency only) | *N-2* | `packages/client/`, `packages/react/` |
| Test tools | Vitest, supertest; PGlite for unit tests and Postgres 17 for job and race tests (*N-2*) | Vitest 5.1.2, supertest 7.3.2 | `service/` |
| Lint and format | oxlint with type-aware rules (oxlint-tsgolint), Prettier | oxlint 1.99.0, oxlint-tsgolint 7.1.2000, Prettier 3.10.3 | repository root |
| Package manager | npm workspaces, one lock file | npm 11 | repository root |
| Image | `ghcr.io/quarantineal/notify`, one image for `ROLE=api` and `ROLE=worker` | Node 26.15.1 on Alpine 3.25 | `service/Dockerfile` |
| CI | GitHub Actions on GitHub's runners (`ubuntu-24.04`) | | `.github/workflows/` |

## 3. Size and architecture

- **Size:** medium. Real rules (idempotency, collapse keys, one-time types, preferences, retention), about eight feature areas by N-5 and four outside systems (Postgres, Zitadel, then Expo push and SMTP), one team, meant to last.
- **Architecture:** modular monolith: one NestJS service, one image, run as `ROLE=api` or `ROLE=worker`, with a Nest module per area. The two client packages live in the same repository and share its version ([0001](decisions/0001-one-service-modular-monolith.md)).
- **Modules or feature areas:** today `health`. Planned in `docs/plans/2026-12-26-notify-service.md`: `events`, `types`, `keys`, `recipients`, `inbox`, `stream`, `auth`, then `devices`, `channels`, `digests`, `retention`. A module is created when its first code is written.
- **Data access approach:** Drizzle used directly in services; no repositories ([0002](decisions/0002-postgres-for-data-jobs-and-signals.md)).
- **How a request flows:** Traefik → notify-api → guard (machine user or app token) → controller → service → Drizzle. Work that fans out goes through a pg-boss job to the worker.
- **Decisions (ADRs):** kept in `.ai/project/decisions/`
  - `0001-one-service-modular-monolith.md` — Accepted
  - `0002-postgres-for-data-jobs-and-signals.md` — Accepted
  - `0003-packages-on-npmjs.md` — Accepted
- **Technical-debt register:** `.ai/project/technical-debt.md` (created when the first item is recorded)

## 4. Folder layout in use

```text
service/                 the notify service (npm workspace `notify-service`)
├── src/
│   ├── main.ts          start-up: settings, app, listen
│   ├── app.module.ts    root module, imports the feature modules
│   ├── config.ts        every setting, checked at start-up
│   └── health/          GET /v1/health for the container's health check
├── test/                tests that start the whole app (*.test.ts)
└── Dockerfile           the one image; built from the repository root
docs/                    roadmap and plan
.github/workflows/       CI
```

Unit tests sit next to the code as `*.spec.ts`.

## 5. Commands

Run from the repository root.

| Check | Command |
| --- | --- |
| Install dependencies | `npm ci` |
| Run tests | `npm test` |
| Run one test file | `npm test -w notify-service -- test/health.test.ts` |
| Lint | `npm run lint` |
| Format check | `npm run format:check` (`npm run format` writes) |
| Type check | `npm run typecheck` |
| Build | `npm run build` |
| Build the image | `docker build -f service/Dockerfile .` |
| Architecture checks | none |
| Run locally | `npm run dev -w notify-service` (port 3000; `PORT` changes it) |
| Create / run a migration | none yet (N-2: `drizzle-kit generate`; migrations run at start-up) |

## 6. Local conventions kept

None.

## 7. Agreed deviations

None.

## 8. Differences not adopted

None.

## 9. Rule files loaded for this stack

| Folder | Governs |
| --- | --- |
| `backend/nodejs/` (general, typescript, nestjs; express only where Express is used directly) | `service/`, `packages/client/` |
| `frontend/javascript-and-typescript/`, `frontend/react/` | `packages/react/` |

Technologies in the project with no rule file: Drizzle, PostgreSQL, pg-boss, PGlite, Vitest, Docker. The universal rules and their official documentation apply. `packages/react/` also runs inside Expo apps but is not one, so `frontend/expo/` is not installed.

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

- **Owner:** create the npm organization `quarantineal` on npmjs.org and set up publishing for the two packages (ADR 0003). Until then the packages cannot be published.
- Does `expo/fetch` stream server-sent events on both phone platforms? To be confirmed with `packages/react` in N-2; if not, the app refetches on focus and on push.
