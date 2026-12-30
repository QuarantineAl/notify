# 0008. Mail servers and push tokens are entered only on the page

- **Status:** Accepted
- **Date:** 2026-12-30
- **Deciders:** project owner (design approved 2026-12-30)

## Context

[0005](0005-admin-page-as-a-third-role.md) let the owner enter the mail account and the Expo token on a page, and kept the environment variables for installations that use them. With several customers ([0006](0006-customers-inside-one-notify.md)) there are several accounts, and a variable can't say whose it is.

## Problem

Where are the accounts entered that notify sends with?

## Decision

We will take them only from the owner's page. `NOTIFY_EXPO_ACCESS_TOKEN` and the `NOTIFY_SMTP_*` variables are gone, except `NOTIFY_SMTP_SECURITY=none` for a test mail server on the same machine. Each secret is encrypted as in 0005, and is also bound to its account: copied to another one it doesn't open.

This replaces the last point under *Consequences* in 0005. The rest of 0005 stays.

## Alternatives considered

- **Variables as well, for one customer**: old installations keep working, but there are two places to look, and a rule for which one wins.
- **A file with all accounts**: can be kept with the other settings, but every change needs the server and a restart, and customers could never enter their own.

## Advantages

- One place to look when something isn't sent.
- A change counts at once, and the history says who made it.

## Disadvantages

- Nothing is sent until somebody has set up the page.
- The page's key and database are now needed by every installation that sends.

## Consequences

- The worker doesn't start without `NOTIFY_SETTINGS_KEY`.
- No account means that the channel is off. An account that can't be opened stops only what is sent with it.
