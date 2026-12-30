# An admin page for notify: design

Status: **approved by the owner on 2026-12-29.** Part 1 is built
([its plan](2026-12-29-admin-page-part-1.md)) and released as 0.5.0, on dev since 2026-12-30. Since
2026-12-30 [notify for several customers](2026-12-30-customers-design.md)
replaces parts of this text: one mail account for all, the variables beside
the page, the Overview and Settings pages, and the order of what is left.
Failed events, Find a person, Statistics and Alerts are built in 0.8.0
([plan](2026-12-30-customers-part-3.md)); where that differs, this text says so.
The service itself is designed in QuarantineAl/platform
`docs/superpowers/specs/2026-12-26-notify-design.md`.

## Why

notify sends pushes and emails, but nobody can see whether it works.
Its mail password goes into an encrypted file on the server by hand. Failed
sends sit in the database until someone runs a query. "Why didn't I get
it?" has no answer without SQL.

## What we want

- The owner enters the mail account and the Expo token on a page, tests
  them there, and they work without a restart.
- One look says whether the bell, push and email work, and if not, why.
- Numbers per day: what was sent, what failed, what people read.
- An answer for one person: what they were told, how, and what became of it.

**Not in it:** writing or changing notifications (texts live in each app's
code), sending campaigns (Listmonk does), a workflow builder, tracking who
opens emails, pages for the apps' own admins, languages other than English.

**It would be a failure if** the page showed what a notification says, a
saved password, or anything that hints at who reserved a gift. Or if a
fault in the page could stop the bell.

## Who uses it

People with the new Zitadel role `notify:admin`. One role: whoever has it
sees every app on this installation and may change everything here.

## The pages

![Overview, when push is failing](admin-page/overview.png)

![The four pages on a phone](admin-page/phone.png)

[Statistics](admin-page/statistics.png), [Find a person](admin-page/person.png)
and [Settings](admin-page/settings.png) on a wide screen. To click through
them, open [mockup.html](admin-page/mockup.html) in a browser
(`#overview-ok` is the page on a good day). All data in it is made up. The
mockup is a picture: it shows the layout and the words, and no code from it
goes into the product. Where it and this text differ, this text wins.

**The look** follows QuarantineAl's `vpn-ui`: the same colors, corners and
buttons, so the platform's own pages feel like one family.

- The first line says whether something is wrong and what to do about it.
- A state always has an icon and a word, never only a color.
- One list pattern for channels, failures, results and history.
- On a phone the four pages move to a bar at the bottom, and tables become
  cards. Everything you tap is at least 44 px high.
- Every page has a loading, an empty and an error state. A button that is
  working is disabled and says so. *Discard* and *Remove* ask first.
- Times are shown in the reader's own time zone.

### Overview

- Each channel's state:

  | State | Means |
  |---|---|
  | `off` | No mail account or token, neither on the page nor in the variables |
  | `untested` | Nothing was sent or tested since the setting was saved |
  | `working` | The last try worked |
  | `failing` | The last try failed: the code, and since when |
  | `unreadable` | The saved secret can't be opened. Enter it again |

  A test counts as a try, and so does each attempt that will be repeated.
  Saving or removing a setting starts again at `untested` or `off`. One phone
  without the app, or one address that doesn't exist, is not the channel
  failing. The bell is only `working` or `failing`, and fails when the newest
  event failed for good.
- How much waits per channel (for the bell: events), how old the oldest is,
  and when the worker was last seen.
- **Events that failed for good:** app, type, number of people, time, code.
  *Retry* or *Discard*.
- Failures of the last 24 hours, grouped by code, with a sentence that says
  what the code means and what to do. The codes and their sentences live in
  one list in the code, used by the worker, the API and the page.
- What is still being tried is in that list too, marked "trying again". Today
  a push or digest saves only `gave-up` when its attempts run out, up to five
  hours later. It now saves the real code at the first failure and keeps it.

As built, in 0.8.0: failed events are on the page *Activity*, not Overview,
and there is no list of failures by code.

Only events can be retried. Pushes and emails can't: after an hour a push
is old news and notify drops it, and what a failed daily email had to say
goes into the next one by itself.

### Settings

- **Email:** server, port (465, 587 or 2525), user, password, sender
  address. Always encrypted: TLS from the start on 465, STARTTLS on the
  others. *Send me a test* goes only to the confirmed address in the
  signed-in admin's own login, with a fixed text. Without one, the button is
  off and says why.
- **Push:** the Expo access token, and *Check it*.
- **History:** who did what and when, newest first, 20 at a time. Never the
  old or new value.

A saved secret is never shown, only "saved". An empty password field keeps
it. Changing the server, port or user needs the password again, so nobody
can point a saved password at their own server.

What is saved here wins over the `NOTIFY_SMTP_*` and
`NOTIFY_EXPO_ACCESS_TOKEN` variables, and the page says which is in use.
*Remove* goes back to the variables. Installations that use them keep
working unchanged.

There is one mail account per installation, as today. Each app already puts
its own name in front of the address. A sender per app comes with the second
app (roadmap T-1), if it needs one.

### Statistics

Choose 7, 30 or 90 days, an app and a type.

| Number | Means |
|---|---|
| Events, people | Events the app sent, and how many people they were for |
| Push: accepted, failed, skipped, no answer | Accepted: Google or Apple took it. Not proof that the phone showed it. No answer: Expo took it, but never said what became of it |
| Email: sent, failed, skipped | Sent: the mail server took it. A bounce that comes back later goes to the sender's mailbox and isn't counted |
| Read in the bell | Lines in the bell from those days, and how many were read |
| Right now | Phones per platform, people with an address, people who turned email or push off |

One chart per channel over the days (accepted or sent, and failed; the rest
is in the table), and a table per type. Emails aren't
split by type, because one email holds several.

As built, in 0.8.0: these numbers are on the *Dashboard* of the newer design,
which has no counts of events and people, and no *Right now* table of phones,
addresses and opt-outs, only what waits now.

No open rate: Apple Mail loads images by itself, so the number is wrong, and
measuring it means tracking people.

### Find a person

Choose the app, then type the person's id or their email address. The answer
covers 30 days, newest first, 50 at a time (a cursor, not page numbers).

- **Never shown:** the text, its params (names), its link, phone tokens,
  ids of events or of other people.
- Showing the type is safe for Wishora: `gift.reserved` goes only to the
  event's organizer, only if they chose to see reservations, and the page
  doesn't say which event it was. A new type whose name alone would tell a
  secret must not be added; that goes into the README's part about types.
- In an app with tenants, each line names its tenant. If an address belongs to
  several people, the page lists their ids and when each was last seen, and
  the admin picks one.
- A line shows what became of its newest event's push, per phone. A push
  that isn't in the bell gets a line of its own.
- "None" for a push means notify made none: no phone, turned off, push was
  off for everyone, or the type has no push. The page shows the phones and choices of today beside it.
- A line that newer news replaced shows once, with the newest time.
- The search is a `POST`, so an address never lands in an access log.
- The history records that an admin looked someone up in an app, not whom.
  As built: once for each search, not for further pages. The position of the
  next page is signed for its search and fits for an hour; one that doesn't
  fit counts as a new search and is written down.

## How it is built

### Approaches

| Way | Good | Bad |
|---|---|---|
| **A. A page in this repository, run as a third role (chosen)** | Same tables, code and version as the service. Login as on `vpn-ui` | Two more small containers: the page and its login proxy |
| B. SigNoz dashboards only | Little to build | No settings, no retry, no person. notify sends no metrics yet |
| C. Replace notify with Novu | The most features | Throws away what works, and is much heavier to run |

The owner chose A on 2026-12-29.

### Where it runs

```
browser ─▶ Traefik ─▶ oauth2-proxy ─▶ notify-admin (ROLE=admin) ─▶ Postgres
           notify.<domain>  Zitadel login                             │
                                            notify-worker ◀───────────┘
                                            sends, tests, counts
```

- `ROLE=admin` starts the page and its API and nothing else. It is its own
  container, so the public process holds no admin code, and a fault in the
  page can't stop the bell.
- `/v1/unsubscribe` on the same host stays public and still goes to
  `notify-api`. Everything else on the host needs the login.
- **The role must be opt-in in code.** Today the code asks
  `role !== 'worker'` and `role !== 'api'` in several places (`app.module.ts`,
  `config.ts`, `jobs.module.ts`, `main.ts`, `events.module.ts`). With a third
  role each of those would switch on the wrong things. They become named
  questions such as `servesApi(role)` first, with a test of what each role
  starts. `all` runs all three.

### Login

- oauth2-proxy signs people in with notify's existing Zitadel client (its
  callback address is already registered) and passes the ID token on in the
  `Authorization` header.
- notify-admin checks that token itself on **every** request: signature
  (Zitadel's published keys), issuer, audience (notify's client id), expiry
  and the role `notify:admin`. It never trusts a header with a name in it:
  other containers share its networks and could send one.
- A new value `admin` for `@Allow`. A route without `@Allow` stays refused.
  Without the role the answer is 403, and the refusal is logged with the
  Zitadel id and the request id.
- The accepted signing algorithm is fixed in the code, and the key comes only
  from the configured Zitadel, never from an address in the token.
- Answers carry `Cache-Control: no-store`.
- Every request that changes something must be JSON and come from the page's
  own origin, so another website can't use the admin's session.
- Taking the role away works at the next login, 12 hours at most, as on the
  platform's other pages. To end every admin session at once, change the
  proxy's cookie secret and restart it.
- A second factor for admins is set in Zitadel, not here. The guide tells the
  owner to turn it on for whoever gets the role.

### Saving a secret

- Encrypted with AES-256-GCM, with the setting's name bound in so that one
  can't be swapped for another. The mail password is also bound to its server
  and user: changed in the database, they make it `unreadable`. Wishora encrypts
  its mail password the same way, bound to the name.
- The key comes from a new variable `NOTIFY_SETTINGS_KEY`, made by the
  platform. It is not in the database, so a database backup alone can't open
  a password. `notify-admin` and `notify-worker` have it, `notify-api` not.
- Each saved secret notes which key it was encrypted with (the first 8
  characters of the key's SHA-256).
- **Changing the key:** put the old one in `NOTIFY_SETTINGS_KEY_PREVIOUS` and
  the new one in `NOTIFY_SETTINGS_KEY`, then restart. The worker encrypts the
  saved secrets again at start, and then the old one can go.
- Without the key, `notify-admin` doesn't start and says which variable is
  missing. The worker does start, so an installation that uses only the
  variables needs no key. `.env.example` lists it with a fake value.
- If no key fits, or the worker has none, the channel shows `unreadable` and stops. It does
  **not** quietly fall back to the variables.

### The worker uses the settings

Today the worker reads the mail account and the token once, at start. Now it
reads the saved row whenever it needs one (once per job or batch, by primary
key) and builds a new mail connection for each job. So a change counts from the
next job on, with no restart and no cache to clear.

This also means:

- The queues are always worked, also while a channel is off. `unreadable`
  counts as off for sending.
- While push is off no pushes are made, as today. One that was already
  waiting ends as `skipped`.
- While email is off no digests are made, so nobody's mark moves. One that
  was already waiting ends as `skipped` and gives back both the person's mark
  and their 24 hours (`digest_at` becomes empty). Once email is on again, they
  hear everything that is still unread and not older than today's limit.
- `NOTIFY_PUBLIC_URL` and `NOTIFY_UNSUBSCRIBE_SECRET` stay variables. Without
  them the page says that email can't be switched on, and which is missing.

**Tests run in the worker**, through a small job that carries only the
id of the test's row in `admin_log` (the admin's address is in that row),
because the worker is what
really sends: its network, its key. The page asks for the result for up to
60 seconds, and otherwise says that the worker doesn't answer. Five tests per
admin in ten minutes. *Check it* for push must not send anything: it asks
Expo about a ticket that doesn't exist. The builder first confirms that Expo
refuses a wrong token there; if it doesn't, the button is left out.

### Retry

- Moves the event's job from `fan-out-dead` back to `fan-out`. Doing it twice
  is harmless: an event reaches each person's bell once.
- **An event older than one hour is retried without push.** Otherwise phones
  would ring for old news, since the push's own age starts at the retry.
- Failed events are kept 7 days. `createQueue` doesn't change a queue that
  exists, so the existing one needs `updateQueue`. Events that failed before
  0.8.0 keep their 14 days.
- **Deleted accounts:** `DELETE /v1/recipients/<sub>` must also take the
  person out of waiting and failed jobs. Otherwise a retry days later would
  write lines for someone who is gone.
- **Withdrawn notifications:** when an app deletes notifications by link, key
  or params, waiting and failed events that match go too, by the same rule.
- An event that is push only and older than an hour can only be discarded.
- Codes only: a job's saved error can quote names (Drizzle puts a query's
  values in its message). The page shows a known code or `unknown`, never the
  saved error.

### Tables

One new migration. It only adds, so the version before it keeps running. No
JSON columns: every field here is known. Each table belongs to one module, and
other modules ask that module instead of reading its table.

| Table | Holds |
|---|---|
| `mail_settings` | One row: server, port, user, sender address, the encrypted password and its key's mark, when it was changed |
| `push_settings` | One row: the encrypted Expo token and its key's mark, when it was changed |
| `channel_status` | Per channel: which source is in use (page, variables, none), last success, last failure and its code, failing since when, last test and its result. Written by the worker, at most once a minute unless the state changes. Also the worker's own "last seen" |
| `admin_log` | When (UTC), who (Zitadel id and email), what (saved, removed, tested, retried, discarded, looked up), on what (channel, field names, or the app), result, request id. The code can only add rows, and a yearly clean-up removes those older than a year |
| `daily_counts` | Day (UTC), app, type, channel, outcome, number. No people. Kept 13 months |
| `idempotency_keys` | Two new columns: `type` and the number of recipients |

The only new personal data is the admin's own id and email in `admin_log`.
The email is there because an id alone tells the reader nothing.

### Counting

Every hour a job counts the last eight days again from the tables and
replaces those days in `daily_counts`, in one transaction. Nothing is added
to the sending itself, a missed hour repairs itself, and running it twice
changes nothing.

- Eight days, because a push's result takes up to a day and people read the
  bell days later. After that a day's numbers stay as they are.
- A day is the day of the event. A line in the bell counts for its newest
  event, so a busy chat is one line.
- A busy line that gets news after its day was closed counts again on the new
  day. Over 30 or 90 days the bell's numbers can so be a little high.
- If an account is deleted, its rows vanish from the last eight days' numbers
  too. That is fine.
- **This is in the first part**, before there is a page for it. Push and email
  results are deleted after 30 days and can't be counted later.

### The page itself

- A new workspace `admin/`: React and TypeScript, built by Vite into plain
  files that `notify-admin` serves. The image gets the built files only.
- React is already used in `packages/react`. **Vite is new**, used only for
  building, and needs the owner's approval with this design. The builder does
  the standards' dependency check first (license, upkeep, size, known holes).
- Its API is `/admin/api/*`, only in `ROLE=admin`. `/v1/*` and the packages
  don't change. Its requests and answers are described once, with zod, and
  the page takes its types from there.
- QuarantineAl's `toolkit` is private and this repository is public, so the
  page has its own small set of components: button, field, list, state,
  notice, chart. Icons come from Tabler (MIT), copied in, not drawn by hand.
  Charts are plain SVG. The two chart colors were checked for color blindness
  in light and dark, and the table under them holds the same numbers.
- Works on a phone, with a keyboard, in light and dark.
- A strict content security policy: own scripts only, not in a frame.

### Alerts

`GET /health/channels` on `notify-admin` answers 200 or 503 and nothing else.
It isn't reachable from outside; Uptime Kuma asks it from the same server and
tells the owner by Telegram, which also works when email is what broke. 503
when, for example:

- the worker wasn't seen for 5 minutes,
- push or email has been failing for 30 minutes,
- an event failed for good, or waits longer than 10 minutes.

The message in Uptime Kuma says to open the Overview first: it names the
channel and what to do.

As built, in 0.8.0: a customer's own failing account doesn't turn it red. The
table of what does is in the
[newer design](2026-12-30-customers-design.md#alerts), and the guide says to
open the dashboard first and then the log of `notify-admin`.

## What the platform needs

In QuarantineAl/platform, one release:

- `notify-admin` (on the `edge` and `db` networks, no public route of its own)
  and its oauth2-proxy, as for `vpn-ui`.
- The role `notify:admin`, a cookie secret, and the generated
  `NOTIFY_SETTINGS_KEY` for the page and the worker.
- About five more database connections: `db_connection_limit` from 32 to 38,
  after checking what is left on each server.
- The guide: how to give someone the role, set up email on the page, and add
  the Uptime Kuma check.

## In what order

Each part is one or more pull requests, and useful on its own.

| Part | What | Done when |
|---|---|---|
| 1 | Roles in code, login, Settings with tests and history, the channel states, hourly counting | On dev, the owner enters a mail account on the page, gets the test email, and the daily email goes out without a restart |
| 2 | Failed events with retry, failures by code, Find a person | A failed event on dev is retried from the page, and a person's lines match the database |
| 3 | Statistics | The numbers match a count by hand for one week |
| 4 | `/health/channels` and the Uptime Kuma check | A wrong mail password on dev sends a Telegram message |

Part 1 comes before notify goes to prod (Q-3), so prod's mail password is
entered on the page. The move to Postgres on prod (Q-2) doesn't wait for it.

## Tests that must exist

- What each role starts; `/admin/api` is not in `ROLE=api`, and
  `ROLE=admin` has nothing of `/v1` but `/v1/health`, which the image's own
  health check asks in every role.
- Refused: no token, wrong audience, expired, without the role, a machine
  user with `notify:publish`, a changing request from another origin.
- No answer of the admin API holds a password, token, text, param or link:
  one test that fills the tables with marked values and searches every
  answer for them.
- A new server without the password is refused. A changed key gives
  `unreadable`. A saved change is used by the next job.
- Retry: twice makes one line; older than an hour rings no phone; a deleted
  person gets nothing, and a withdrawn notification doesn't come back.
- Off and on again: no digest is lost, none is marked as failed.
- Counting twice gives the same numbers.
- Changing the key: old secrets still open, and are encrypted again.
- In a browser: each page, by keyboard, at phone width, in light and dark,
  with an automatic accessibility check.

## Left to the builder

Names of files, components and codes, small changes to words and layout, and
how the jobs are read (pg-boss's own functions where they do it).

## What the owner approved with this

1. The mail password and the Expo token may be kept in notify's database,
   encrypted, with the key outside it.
2. Vite as a new build tool.
3. The new tables and the two columns.
4. The order: part 1 before notify on prod.
5. The look in the mockups.

The first two are also written down as
[ADR 0005](../../.ai/project/decisions/0005-admin-page-as-a-third-role.md).
