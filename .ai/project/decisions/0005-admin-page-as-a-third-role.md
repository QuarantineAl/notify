# 0005. The admin page is a third role, and secrets entered there are kept encrypted in Postgres

- **Status:** Accepted. Its last consequence, that the variables keep working, is replaced by [0008](0008-accounts-only-on-the-page.md)
- **Date:** 2026-12-29
- **Deciders:** project owner

## Context

notify sends pushes and emails, but nobody can see whether it works, and its mail password is put into an encrypted file on the server by hand. The owner asked for a page for settings and statistics. The full design is in [docs/plans/2026-12-29-admin-page-design.md](../../../docs/plans/2026-12-29-admin-page-design.md).

## Problem

Where does the page run, and where are the secrets kept that are entered on it?

## Decision

We will add `ROLE=admin` to the same image, run as its own container behind the platform's login proxy. It checks the login token itself on every request. The mail password and the Expo token are kept in notify's database, encrypted with AES-256-GCM. The key is an environment variable (`NOTIFY_SETTINGS_KEY`) that only the page and the worker have. The page is built with React and Vite into plain files.

## Alternatives considered

- **SigNoz dashboards only**: little to build, but no settings, no retry, no lookup.
- **Replacing notify with Novu**: the most features, but it throws away what works and is much heavier to run.
- **Admin routes in the public API process**: one container fewer, but a fault or a hole there would reach the bell.
- **Secrets only in environment variables, as today**: nothing in the database, but every change needs the server and a restart.

## Advantages

- A new mail account works at once, without a deploy.
- A fault in the page can't stop the bell.
- A database backup alone can't open a password.

## Disadvantages

- Two more small containers, and one more secret to look after.
- Vite is a new build tool.
- Whoever has both the database and the key can read the secrets.

## Consequences

- Code that asks which role it runs as must name the thing it needs, not "everything but the worker".
- Losing the key means entering the password and the token again.
- The environment variables keep working for installations that use them.
