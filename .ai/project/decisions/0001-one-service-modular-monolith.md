# 0001. One NestJS service with two roles, and its client packages beside it

- **Status:** Accepted
- **Date:** 2026-12-27
- **Deciders:** project owner (stack, size and architecture approved on 2026-12-27)

## Context

notify is one notification service for every app on the Quarantine platform: apps publish events with a Zitadel machine user, and people read their bell, unread count and live stream through their app's own domain. Each organization runs its own copy as a catalog app of the platform. The design is QuarantineAl/platform `docs/superpowers/specs/2026-12-26-notify-design.md` (approved 2026-12-26). Size: medium (real rules such as idempotency and collapse keys, about eight areas by N-5, four outside systems, one team). The platform runs it as two containers, `notify-api` and `notify-worker`, from one image. Wishora and beaumora already use NestJS with the same standards.

## Problem

How should the service and its two client packages be split into deployables and code, so that the API, the worker and the clients never drift apart?

## Decision

We will build one NestJS service (Node 26, ESM, Express) in `service/`, shipped as one image that runs as `ROLE=api` or `ROLE=worker`. Inside, one Nest module per feature area (`events`, `types`, `inbox`, `stream`, …), each exporting only what other modules call. The two packages, `@quarantineal/notify-client` and `@quarantineal/notify-react`, live in `packages/` of the same repository, as npm workspaces, and are released with the service under one version.

## Alternatives considered

- **Separate api and worker services** — they share every table, migration and rule; two codebases would deploy out of step and duplicate the schema.
- **Microservices per channel (email, push)** — independent scaling we do not need at S0; adds network calls and deployments for one team.
- **Client packages in their own repository** — the contract and its clients would change in different pull requests with different versions.
- **Another language or framework** — adds nothing over what Wishora already runs and tests.

## Advantages

- The api and the worker always run the same code and migrations.
- A contract change and its client changes are one pull request and one version.
- The same framework, tests and standards as Wishora.

## Disadvantages

- Module boundaries inside the service are held by review, not by the network.
- The api and the worker scale as one image (each role can still run more copies).
- A release of the packages also tags the image, even when only one changed.

## Consequences

- MODMON and NEST-01/NEST-13 apply: a module imports another module's exported providers only.
- `ROLE` chooses what starts; the worker serves no HTTP routes apart from health.
- Revisit if one role needs a different release rhythm, or a channel needs to scale on its own (see the design's *Scaling*).
