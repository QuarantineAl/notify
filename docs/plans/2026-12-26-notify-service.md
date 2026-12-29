# Notify service (QuarantineAl/notify) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

Moved here from QuarantineAl/platform on 2026-12-26, when this
repository was made. Where each step stands: [ROADMAP.md](../ROADMAP.md).

**Goal:** the notify service and its two client packages, roadmap steps N-1, N-2, N-4 and
N-5.

**Spec:** QuarantineAl/platform
`docs/superpowers/specs/2026-12-26-notify-design.md`.

**Tech stack:** Node (the version Wishora pins), NestJS, Drizzle with
`pg`, pg-boss, `jose` for tokens, nodemailer for email, Vitest or Jest (as Wishora), PGlite for
unit tests, Postgres in CI. The same engineering standards as Wishora
(`.ai/`).

## Repository layout

```
notify/
  service/                NestJS app, one image, ROLE=api | worker
    src/events/           POST /v1/events: validate, dedupe, fan out
    src/types/            PUT /v1/types: schemas and templates
    src/inbox/            /v1/me/*: list, count, read, preferences
    src/stream/           /v1/me/stream: SSE, LISTEN, Last-Event-ID
    src/devices/          phone tokens
    src/channels/         email, push adapters (one interface per channel)
    src/digests/          delayed jobs
    src/auth/             machine users (Zitadel introspection),
                          app tokens (JWKS per app)
    src/retention/        nightly pruning
  packages/client/        @quarantineal/notify-client: outbox table for
                          Drizzle, relay job for pg-boss, typed publish()
  packages/react/         @quarantineal/notify-react: headless hooks for
                          web and Expo (useNotifications, useUnreadCount,
                          useNotifyStream, registerDevice)
  docs/
```

Why one image with `ROLE`: the api and the worker share all code and
migrations; two roles of one image deploy together and never skew.

Why the packages sit next to the service: the contract and its clients
change in the same pull request, with one version.

## Tasks

### N-1 and N-2: service skeleton (no channels but in-app)

- [ ] Start the repository on the engineering standards
      (QuarantineAl/engineering-standards, `scenarios/new-project.md`):
      `.ai/`, the project profile, ADR 0001 for the stack above, `CLAUDE.md`
      pointing to `.ai/instructions.md`. The owner confirms stack and size.
- [ ] npm workspaces (`service`, `packages/client`, `packages/react`), the
      way QuarantineAl/toolkit does it; licence Apache-2.0, packages public
      on GitHub Packages (`@quarantineal/*`) so other organizations' builds
      need no token.
- [ ] Schema and first migration (spec, *Data*); migrations at boot under
      `pg_advisory_lock` on a direct connection.
- [ ] `POST /v1/events`: machine-user check, app match, params schema
      check, `ON CONFLICT (app, idempotency_key) DO NOTHING`,
      `collapseKey` upsert, one fan-out job per event, batched inserts.
- [ ] `PUT /v1/types`: validate templates (every language renders with
      sample params) before saving.
- [ ] `PUT /v1/keys`: an app's public keys for its ForwardAuth tokens;
      tokens signed by any current key are accepted (rotation: add, switch,
      drop).
- [ ] Fan-out job: notification rows and `pg_notify` in one transaction,
      so a stream's signal never comes before the rows. `collapseKey` kept
      per recipient; `once` for one-time types.
- [ ] `/v1/me/*` behind the app token (`X-Notify-Token`, 60 s, checked
      against the app's public key in `apps`).
- [ ] SSE: one `LISTEN notify` connection per copy, signals only, ids as
      cursors, heartbeat 25 s, `Last-Event-ID` replay from `notifications`.
- [ ] `packages/client`: outbox table, relay job (`SKIP LOCKED`, batch 100,
      backoff with jitter, timeout 5 s), `publish()` typed from the app's
      own type list.
- [ ] `packages/react`: list, count, stream (EventSource on web;
      `expo/fetch` on phones, else refetch on focus), mark read.
- [ ] Tests: unit on PGlite; races on real Postgres (the same event twice
      at once, two relays at once); a contract test per endpoint.
- [ ] CI: lint, types, tests, image to `ghcr.io/quarantineal/notify`,
      packages to GitHub Packages, both on a tag.

Done when the tests and CI are green and the image and both packages are
published (public). Wishora uses it only later (roadmap D-3, W-B1).

### N-4: phone push

- [x] `devices` endpoints; one row per installation, token replaced on
      change.
- [x] Expo push adapter: batches of 100, timeout, retries on 429 and 5xx
      only, ticket ids saved.
- [x] Receipt job 15 minutes later; `DeviceNotRegistered` deletes the token.
- [x] Rate limit per project (Expo's 600 per second, from settings).
- [x] Second adapter (FCM and APNs directly) is *not* built now; the
      interface makes room for it.

As built: receipts are read by one job every five minutes for all pushes
older than 15 minutes, not by a job per send, so one that has no receipt yet
is simply asked about again. pg-boss counts the attempts, so `deliveries` has
no `attempts` or `next_attempt_at`. `notify-react` has no `registerDevice`:
the first phone app (Wishora) calls the endpoint with its own API client.

### N-5: email, digests, preferences

- [x] One SMTP adapter (nodemailer, as Wishora). The provider is only
      settings: whatever SMTP account an organization has first, SES's SMTP
      later (the design's *Email in detail*).
- [x] Digest job per person and app.
- [ ] Immediate mail for types that ask for it, and contacts without an
      account. Left out until an app needs them; both are refused.
- [x] Preferences endpoints; signed unsubscribe link and
      `List-Unsubscribe-Post`.

Decided by the owner, 2026-12-29: one digest a day at most, on by default,
with what is still unread after four hours. The address comes from the app's
own token (a new optional claim `email`), so notify needs no right to read
accounts in Zitadel. It is deleted with the account, and after 180 days
without a visit.

As built: no delayed job per person. A sweep every 15 minutes finds who is
due and makes one row in `digests` and one job each, so a changed window or
a day without a mail server needs no repair.

### N-3: load test (with Wishora, after W-B4)

k6 against dev: 2,000 open streams, 200 events per second for 10 minutes,
one 5,000-person event. Pass: no 5xx, publish p95 under 100 ms, stream
signal in under 1 s, outbox never older than 30 s. The numbers replace the
estimates in the spec's *Scaling* table.
