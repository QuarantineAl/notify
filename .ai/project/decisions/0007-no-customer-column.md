# 0007. Only apps and accounts name their customer, the other tables don't

- **Status:** Accepted
- **Date:** 2026-12-30
- **Deciders:** project owner (design approved 2026-12-30)

## Context

One notify serves several customers ([0006](0006-customers-inside-one-notify.md)). The standards suggest a tenant column in every table that holds a tenant's data. notify's tables with notifications, phones, deliveries, preferences and counts already name the app in every row, and an app belongs to one customer for good.

## Problem

How does the database know which customer a row belongs to?

## Decision

We will keep the customer in `apps` and `accounts`, and in the two tables that need it for a check or a filter: `app_accounts` and `admin_log`. Every table with an `app` column gets a foreign key to `apps` instead of a column of its own for the customer. `app_accounts` refers to `apps (customer_id, app)` and `accounts (customer_id, channel, id)`, so the database refuses an app with another customer's account.

## Alternatives considered

- **`customer_id` in every table**: filters need no join, but it copies what `apps` says, and a copy can be wrong.
- **Row-level security**: a second guard in the database, but it needs a setting on every connection, also on those that pg-boss uses, and there is nothing to guard until customers sign in.

## Advantages

- A row can't name the wrong customer.
- The tables stay as they were, and so does the code that writes them.
- Mixing up two customers' accounts fails in the database, whatever the code does.

## Disadvantages

- A query for one customer has to go through `apps`.
- An app can't move to another customer.

## Consequences

- A new table with an `app` column needs the foreign key. A test in `service/src/db/schema.spec.ts` looks for it.
- We look at this again if a query for one customer becomes slow because of the join, or if an app ever has to move.
