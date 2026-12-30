# 0006. One notify serves several customers

- **Status:** Accepted
- **Date:** 2026-12-30
- **Deciders:** project owner (design approved 2026-12-30)

## Context

notify was built for the apps of one organization. All apps shared one mail account and one push token. The next app belongs to another organization, which must have its own accounts, see only its own numbers, and never notice that others use the same notify. The owner also wants one view over all of them. The full design is in [docs/plans/2026-12-30-customers-design.md](../../../docs/plans/2026-12-30-customers-design.md).

## Problem

Does every organization get its own copy of notify, or do several share one?

## Decision

We will serve several organizations, called customers, with one notify. Every app belongs to one customer for good, and an app is created on the owner's page before its first start. Every account that something is sent with belongs to one customer, and there is no fallback to another one's. The worker takes one job per customer at a time from each queue that people wait for.

## Alternatives considered

- **One notify per customer, with a dashboard over them**: data apart by itself, but a database, containers and secrets per customer, and a dashboard with access to all of them.
- **One notify, one database schema per customer**: data apart in the database, but every migration runs once per customer, and queries over all of them become hard.

## Advantages

- One thing to run and update, and a new customer takes minutes.
- Numbers over all customers come from one database.
- One customer's broken account stops only that customer's messages.

## Disadvantages

- The code must keep customers apart. A mistake there shows one customer something of another.
- Customers share the worker, so many busy ones can still hold up others.

## Consequences

- An id of another customer answers 404, like one that doesn't exist (AUTHZ-02).
- A job for one of these queues must name its customer. The type of `send` in `service/src/jobs/jobs.module.ts` demands it, and a lint rule forbids the way around it.
- An account that fails rests before it is asked again. How long, and why: [the design](../../../docs/plans/2026-12-30-customers-design.md#one-customer-cant-slow-down-another).
- Who may see which customer comes with people and roles. Until then only the owner may open the page.
- An organization that wants its own copy can still run one.
