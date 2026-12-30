# 0009. The guard keeps customers apart on the page

- **Status:** Accepted
- **Date:** 2026-12-30
- **Deciders:** project owner (design approved 2026-12-30); how it is done was decided while planning part 2

## Context

One notify serves several customers ([0006](0006-customers-inside-one-notify.md)), and their own people now sign in to the page. Most tables name no customer, only the app ([0007](0007-no-customer-column.md)), and each table is read and written by its own module ([0002](0002-postgres-for-data-jobs-and-signals.md)). The design is in [docs/plans/2026-12-30-customers-design.md](../../../docs/plans/2026-12-30-customers-design.md#keeping-customers-apart).

## Problem

What stops a route of the page from showing or changing something of another customer?

## Decision

We will check it in the guard, before any of our code runs.

- The guard turns the login into a `Scope`: all customers, or those it is a member of, with the role. It comes from the token and the table `members`, never from the request. A customer that is being removed is in no member's scope.
- Every route of the page says what it needs with `@Needs`: `see`, `manage` or `own`. A route without it is refused. With `:id` in the address the guard checks that customer. Another one's answers 404, like one that doesn't exist.
- A service takes a `CustomerId`, which a controller gets only from `@CustomerOf()`. A list takes the `Scope` and narrows its query with it.
- A lint rule (`.oxlintrc.json`) forbids `drizzle-orm` and `db/` imports in controllers and in `admin/`, and making a `Scope` there.
- `service/test/page-scope.test.ts` fills two customers with marked values and calls every route as each role. A route that isn't in its list fails it.

## Alternatives considered

- **One class that every query of the page goes through**, adding the scope: what the design wanted first. With each table owned by its module, that class would read everybody's tables.
- **Row-level security**: a second guard in the database, but it needs a setting on every connection, also on those that pg-boss uses ([0007](0007-no-customer-column.md)).
- **A database per customer**, with a notify of its own: data apart by itself, but a database, containers and secrets per customer, and a dashboard with access to all of them ([0006](0006-customers-inside-one-notify.md)).

## Advantages

- A forgotten check is a refused route, not an open one.
- The modules keep their own tables.
- A plain string where a `CustomerId` is needed doesn't compile.

## Disadvantages

- The types can't prove that a query uses the id it was given. The test of every route has to catch that.
- The compiler can't check what a decorator gives, and accepts a cast. No controller may get a `CustomerId` another way.

## Consequences

- A new route of the page needs `@Needs`, its customer as `:id` first in the address, and a line in `page-scope.test.ts`.
- What only a controller can decide, such as that a manager may not change the machine user, it refuses through `Refusals`, so that it is in the history too.
