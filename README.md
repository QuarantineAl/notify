# notify

One notification service for every app on the Quarantine platform: the
bell and its unread count, live updates in the browser and the phone app,
phone push, and email, with read state shared across web and phone.

Apps decide *who* is told *what*; notify stores, delivers, retries and
tracks. It runs next to the apps, as a catalog app of
[the platform](https://github.com/QuarantineAl/platform). One copy can serve
several organizations, its *customers*: each has its own apps, its own
accounts to send with, and its own people who look after them.

Version 0.7.0 runs on dev, and production doesn't run notify yet. New here?
Start with [setting it up](#setting-it-up). Also:

- [docs/ROADMAP.md](docs/ROADMAP.md): every step across all repositories,
  in order, with what is done.
- [docs/plans/2026-12-26-notify-service.md](docs/plans/2026-12-26-notify-service.md):
  how this repository is built.
- [docs/plans/2026-12-30-customers-design.md](docs/plans/2026-12-30-customers-design.md):
  customers, their accounts, and what comes later.
- The design of the service: QuarantineAl/platform
  `docs/superpowers/specs/2026-12-26-notify-design.md`.

## Development

Node 26 (`.nvmrc`) and npm workspaces:

| Folder | What |
|---|---|
| `service/` | The notify service: one image, run as `ROLE=api`, `worker` or `admin` |
| `admin/` | The owner's page: React, built into plain files that `ROLE=admin` serves |
| `packages/client/` | [`@quarantineal/notify-client`](packages/client/README.md): outbox, relay and typed events for an app's back end |
| `packages/react/` | [`@quarantineal/notify-react`](packages/react/README.md): headless hooks for the bell on web and Expo |

```sh
npm ci
npm test                                     # unit tests, every workspace
TEST_DATABASE_URL=postgres://postgres@localhost:5432/postgres npm run test:db   # on a real Postgres 17
npm run lint && npm run typecheck && npm run build
cp service/.env.example service/.env && npm run dev -w notify-service   # http://localhost:3000/v1/health
```

The owner's page is tested in a real browser. That needs the built page, and
Chromium once:

```sh
npx playwright install chromium
npm run build -w notify-admin
TEST_DATABASE_URL=postgres://postgres@localhost:5432/postgres npm run test:browser
```

## Running it

One image, started once per role:

| `ROLE` | What it does |
|---|---|
| `api` | Takes events from apps, and serves people's bell and the public page `/v1/unsubscribe` |
| `worker` | Writes the bell's lines, sends pushes and emails, counts, cleans up and removes customers. Serves only its health check |
| `admin` | Serves [the owner's page](#the-owners-page) and [the check for Uptime Kuma](#the-check-for-uptime-kuma), and nothing of `/v1` but the health check |
| `all` | All three in one process, for development and tests |

Every role answers `GET /v1/health`, and brings the database up to date when
it starts.

The variables, with an example of each in
[`service/.env.example`](service/.env.example). `all` needs what the three
roles need.

| Variable | Needed by | What |
|---|---|---|
| `DATABASE_HOST`, `DATABASE_NAME`, `DATABASE_USER`, `DATABASE_PASSWORD` | every role | The Postgres database. Optional: `DATABASE_PORT` (5432), `DATABASE_POOL_MAX` (10) |
| `PORT` | optional, every role | Where it listens (3000) |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_PROJECT_ID` | `api`, `admin` | notify's own client and project in Zitadel, to check who is asking |
| `NOTIFY_PUBLIC_URL` | `admin`, `worker` | The address people open notify at |
| `NOTIFY_UNSUBSCRIBE_SECRET` | `worker`; `api`, or the links in emails don't work | Signs the unsubscribe links. The same for both, at least 32 characters |
| `NOTIFY_SETTINGS_KEY` | `admin`, `worker` | Encrypts the passwords and tokens entered on the page. The same for both, at least 32 characters |
| `NOTIFY_SETTINGS_KEY_PREVIOUS` | `admin` and `worker`, only while [changing the key](#changing-the-key) | The old key |
| `NOTIFY_EXPO_PER_SECOND` | optional, `worker` | How many pushes a second one app may send (600, Expo's limit). With several workers, divide it by them |
| `NOTIFY_SMTP_SECURITY` | only for tests, `worker` | `none`: a mail server on the same machine is reached without encryption. It takes no other value |

What notify sends with is not a variable: mail servers and Expo tokens are
entered on [the owner's page](#the-owners-page).

## Setting it up

Everything here is done on the owner's page, by someone with the role
`notify:admin`. The page needs [a login proxy](#the-login-proxy-it-needs) first.

1. Under *Customers*, **add a customer**: the organization the apps belong to.
2. Open it and choose **Add an app**. Best before the app starts for the first
   time.
   - *App* is the name the app itself uses. It can't be changed later. Under
     another name its types and keys still arrive, but its events are refused
     (403 `app-mismatch`) and given up. If that happened, give the wrong app
     another machine user's id, since each belongs to one app only. Then add the
     right name, and restart the back end.
   - *Machine user* is the id of the login the app sends with. On the platform,
     `quarantine machine list --json` shows it. That login needs the role
     `notify:publish` in notify's project in Zitadel.
3. Start the app's back end, or restart it if it runs already. It then sends
   its types and keys, and *Not connected yet* goes away. Events it sent earlier
   have [waited](packages/client/README.md#what-notify-answers).
4. **Add an account**: a *Mail server* for emails, or *Expo* for pushes to
   apps built with Expo. Each customer has its own.
5. Test it with **Send me a test** or **Check it**. The test email goes only to
   the confirmed address in your own login.
6. **Edit** the app and choose the account under *Push* and *Email*. *Off*
   means that nothing is sent there.

A mail server must be on the internet: see
[a mail server's address](#a-mail-servers-address).

Any order works. But events that have waited go out as soon as an account is
chosen. If phones shouldn't ring for old news, choose the push account about ten
minutes after the app's start. News nobody has read can still be in the daily
email.

Without accounts an app still has its bell. notify never sends with another
customer's account instead.

## A customer's people

A customer can look after its own part of the page. Its people see only their
own organization. There are three kinds of people:

| May | notify's team (`notify:admin`) | *Can change settings* | *Can only look* |
|---|---|---|---|
| See the dashboard, failed events, apps, accounts, their states, people and history | Every customer | Their own | Their own |
| Retry and discard failed events, and find a person | Yes | Yes | No |
| See how a mail account logs in: server, port, user, sender | Yes | Yes | No |
| Add, test, change and remove accounts, and choose which one each app sends with | Yes | Yes | No |
| Change what a person can do, and remove them | Yes | Yes, but one who can change settings has to stay | No |
| Add customers, apps and people | Yes | No | No |
| Rename, pause and remove a customer, change an app's machine user | Yes | No | No |

In the history a customer's people read "notify's team" for us, without a name
or address.

### Give someone access

1. **We give their login the role** `notify:member` in notify's project in
   Zitadel. On the platform:

   ```sh
   quarantine user grant eva@example.com notify notify:member
   ```

   Their address has to be confirmed. The role alone shows nothing.
2. **They sign in once.** The page says *You are not on any customer's list*
   and shows their id, with a *Copy* button. They send us the id.
3. **We add them.** Open the customer under *Customers*, press *Add* next to *People*, enter the
   id as *Their Zitadel user id*, choose *Can change settings* or *Can only
   look*, and press *Add*.

Their page opens by itself within half a minute. A person can be on several
customers' lists, and do something else on each.

The page shows a person by their address once they have visited after being
added. Until then it shows their id and *Not signed in yet*.

### Take access away

Under *People*, press *Edit* next to them, then *Remove*. It counts at their
next request. Then take the role away, unless they are on another list:

```sh
quarantine user revoke eva@example.com notify notify:member
```

## Removing a customer

Only notify's team can do it. Open the customer, press *Remove this customer*,
enter its name and press *Remove for good*. **It can't be undone.**

**At once**

- notify refuses what its apps send, and what their people ask for. Open
  streams end within seconds.
- No push or email goes out for it any more, also none that was waiting.
- Its people no longer see it on the page, and nobody can change it.
- Unsubscribe links of old emails still say that they worked.

**Then the worker deletes** its apps, accounts with their passwords and tokens,
people, notifications, phones, addresses, preferences, waiting jobs, numbers
and history, in small steps. A worker that is stopped goes on later. The list
of customers says *Being removed* until it is done. If it isn't done after
three hours, the worker logs an error every hour.

**What stays**

- One line in the history that says who removed it, for a year. Only notify's
  team sees it.
- The names of its apps. No app can use one again.
- Backups made before, until they expire.

## A mail server's address

A mail server has to have a public address. Otherwise a customer could use
*Send me a test* to look around inside our network. notify looks the name up
before each connection and connects to exactly the address it checked. The page
also refuses to save a private one for a customer's people.

One exception, for a mail server of our own: a server with a private address at
the moment notify's team saves it is allowed to have one. Accounts saved before
0.7.0 are allowed too, until notify's team saves them again.

## Coming from 0.7.0

Start 0.8.0. It updates the database by itself with three new columns, and
nothing is lost.

- An event that failed under 0.7.0 is still kept 14 days, not 7. While one is
  there, [the check](#the-check-for-uptime-kuma) is red, until someone presses
  *Retry* or *Discard* under [*Activity*](#activity).
- 0.7.0 didn't take a deleted person or a withdrawn notification out of events
  that had failed or were waiting, and *Retry* sends a failed event as it is.
  So press *Discard* for events that failed under 0.7.0, unless you know that
  no person was deleted and no notification withdrawn since.
- A push from before 0.8.0 that isn't in the bell shows without a tenant in
  *Find a person*, for at most 30 days.

Going back to 0.7.0 works on the same database. But 0.7.0 has no check, and
when an app deletes a person or withdraws a notification, it doesn't take them
out of events that failed or are waiting. Back on 0.8.0, press *Discard*, not
*Retry*, for the events that were waiting under *Activity* at that time.

## Coming from 0.6.0

Start 0.7.0. It updates the database by itself, and nothing is lost. For a
customer's people the role `notify:member` is needed in Zitadel.

Going back to 0.6.0 works on the same database, and only the owner can open its
page then. But 0.6.0 doesn't know about:

- removals: a customer that is being removed would send again, and nothing goes
  on deleting it;
- the names of removed apps: it lets one be used again;
- the check for public addresses: it connects to any server, also to one that a
  customer's people saved and that turned private since.

## Coming from 0.5.0

0.6.0 and newer can't take over a database that 0.5.0 has used. Every app now needs a
customer, and the job queues have new settings that an existing one doesn't get.
So notify doesn't start on it: it says why and changes nothing, and 0.5.0 still
runs on that database. It has to be emptied first:

1. Stop all of notify's containers.
2. Empty its database. Run this in it as an administrator, with notify's own
   database user (`DATABASE_USER`) in the last line. Without `authorization`
   notify may not create its tables:

   ```sql
   drop schema if exists public, pgboss, drizzle cascade;
   create schema public authorization "<notify's user>";
   ```

3. Start the new version, with [the variables](#running-it) the worker needs now. Remove
   `NOTIFY_PUBLISHERS`, `NOTIFY_EXPO_ACCESS_TOKEN` and the `NOTIFY_SMTP_*` ones:
   nobody reads them, and another value than `none` in `NOTIFY_SMTP_SECURITY`
   stops notify.
4. [Set it up](#setting-it-up) again, with every app that was there before.

**What is lost:** all notifications in the bell, what was waiting to be sent,
who turned push or email off, the mail account and the Expo token, the numbers
per day and the history. Phones and email addresses are lost too, but come back
by themselves when people open the app. Going back to 0.5.0 needs an empty
database again.

What apps send meanwhile waits in the outbox of `@quarantineal/notify-client`,
until notify is back, the app is added and it has sent its types. Then it goes
out by itself, within about ten minutes. An app that calls the API directly must
[send it again](packages/client/README.md#what-notify-answers) itself.

## The owner's page

The page has four parts:

- [*Dashboard*](#the-dashboard), where you start: what is broken and how sending
  goes.
- [*Activity*](#activity): events that failed, and *Find a person*.
- *Customers*: the organizations that use notify. A customer's page has its
  accounts, its apps, its people and its history. There you can also *pause
  sending*: pushes and emails stop, and the bell goes on.
- *History*: who changed what.

[A customer's people](#a-customers-people) open the same page and see only their
own organization. For them *Customers* is called *Settings*.

- A change counts from the next email or push on, without a restart.
- Mail passwords and tokens are encrypted in the database, and the page never
  shows them again.
- The states come from the worker. An account is *Untested* until something was
  sent or tested with it since it was saved.

### The dashboard

What is broken is on top: a worker that doesn't answer, an account that fails,
events that failed. Where you may repair it, a button leads there.

Below are the filters: 7, 30 or 90 days, then customer, app, channel and type. A
filter shows up when there is something to choose, *Type* once an app is chosen.
They are in the address, so a view can be bookmarked. Then come the numbers
(sent, failed, read in the bell, waiting now), a chart for push and one for
email, and a table that goes from customers to apps to types. Click a row to
narrow down.

- The numbers are counted every hour, and when the worker starts after more than
  an hour without a count. Days are days in UTC. *Waiting now* is as of this
  moment. The comparison with the days before leaves today out.
- *Accepted* means that Google or Apple took a push, *sent* that the mail server
  took an email. Neither proves that it arrived.
- A daily email holds several types, so with a type chosen emails aren't
  counted.

### Activity

**Failed events** are events that could not be put in the bell after all tries,
so people are missing news. They are kept 7 days, and you can narrow them to a
customer, app or type.

- *Retry* sends the event again, and nobody gets it twice. If it is more than an
  hour old, phones stay quiet; the bell and the daily email get it as usual.
  One that was only meant for phones can then only be discarded.
- *Discard* deletes it, and asks first. The people who don't have it yet never
  get it.
- *Retry all* and *Discard all* do the same for everything the filters show.
  If you leave the page or change the filters meanwhile, it stops after the step
  under way.

**Find a person** answers "why didn't I get it?". Choose the *App*, enter the
*Email address or person id*, and press *Find*. You see their phones, whether
notify has an address, what they turned off, and what they were sent in the last
30 days and what became of it. It never shows a text, a link or a phone's token.
The history keeps that you looked someone up in that app, not whom.

Someone who [can only look](#a-customers-people) sees the failed events without
buttons, and has no *Find a person*.

### The login proxy it needs

The page has no login form. Put a login proxy, such as oauth2-proxy, in front
of `ROLE=admin`, and give no other way in from outside. The proxy must:

1. Sign people in at Zitadel with notify's own client, the one in
   `OIDC_CLIENT_ID`.
2. Send their ID token with every request, as `Authorization: Bearer <token>`,
   and strip any `Authorization` header the browser sent itself.
3. Pass on `Origin` and `Content-Type` as they are. Changes are only taken
   from the address in `NOTIFY_PUBLIC_URL`, so that must be the page's address.
4. Answer the two addresses the page links to. oauth2-proxy has them already:
   `/oauth2/start?rd=<path>` signs in and comes back to that path, and
   `/oauth2/sign_out` signs out.

`/v1/unsubscribe` on the same address must go to `ROLE=api` instead, without a
login: people open it from an email.

In Zitadel, the people who may use the page need a role in notify's project:
`notify:admin` for notify's team, `notify:member` for a customer's people. The
proxy has to let both in. The ID token must hold their roles, and their
confirmed email address: *Send me a test* goes only there, and it is how a
customer's page names its people. Taking a role away counts once the person's ID
token runs out or they sign in again, so let ID tokens live 12 hours at most.
Taking someone off a customer's list counts at their next request.

notify checks the token itself on every request, with Zitadel's public keys,
so `ROLE=admin` must be able to reach `OIDC_ISSUER`. It ignores headers that
only name a person, such as `X-Forwarded-Email`: anyone on the same network
could send one.

### Changing the key

1. Make a new key, for example with `openssl rand -hex 32`. For both `admin`
   and `worker`, put it in `NOTIFY_SETTINGS_KEY` and the old one in
   `NOTIFY_SETTINGS_KEY_PREVIOUS`. Keep a copy of the old key until you are done.
2. Stop `admin` and every worker first, then start them all with the new
   values. A worker that still has the old key can't read what another one has
   encrypted with the new key: it treats those accounts as off, and their pushes
   are lost. Only restarting a container keeps its old variables: it has to be
   made anew. The worker then encrypts every password and token again, with the
   new key.
3. Look at what the worker logged at its starts since step 2. If an account has
   a password or token, one start must say `Encrypted 3 secret(s) of accounts
   again, with the current key`. If none does, the worker doesn't have the new
   key: go back to step 2. A later start without a line is fine: nothing was
   left to do. Two others mean that the old key must stay:
   - `Account <id> can not be read`: no key opens it, and the page shows it as
     *Unreadable*. If it worked before, `PREVIOUS` is wrong or missing: correct
     it and go back to step 2. Otherwise enter its password or token again.
   - `could not be encrypted with the new key`: solve what the line says and
     start the worker again.
4. Only when the last start logged neither of the two, and no account is
   *Unreadable*, remove `NOTIFY_SETTINGS_KEY_PREVIOUS`. Start both again with
   the new values. If no account is *Unreadable* a minute later, delete the copy.

If the old key goes too early, the accounts that still need it become
*Unreadable* and stop sending. Put it back as `PREVIOUS` and start again at
step 2, or enter their passwords and tokens again. If the key is lost, only
entering them again helps.

### Naming a type

**A type's name alone must never tell a secret.** notify doesn't treat it as
one: it keeps the name in its counts per day, and shows it on the dashboard,
with failed events and in *Find a person*, which lists the types one person was
sent, though never the text. `gift.reserved` is fine if it only goes to people
who chose to know. `surprise-party.planned`, sent to the person it is for, is
not.

## The check for Uptime Kuma

`GET /health/channels` on `ROLE=admin` (and `all`) says whether notify itself
does its work. It needs no login: it answers `200` with `{"status":"ok"}`, or
`503` with `{"status":"failing"}`, and nothing else. Ask the admin container
directly, from the same server, not through the login proxy.

```sh
curl -i http://localhost:3000/health/channels   # as in Development
```

It is red when notify has a problem, and also while an event that failed for
good is left. A customer's own trouble, such as a wrong password or a mail
server that hangs, keeps it green: the dashboard shows that. What is wrong is in
the log of `notify-admin`. How to add the check, and what each line of the log
means, is in
[the platform's guide](https://github.com/QuarantineAl/platform/blob/main/docs/site/guides/apps/notifications.md#get-told-when-notify-has-a-problem).

`GET /v1/health` stays the container's own health check.

## When something fails

**One customer's trouble stays with that customer.** For each kind of work
(filling the bell, pushes, emails, tests) a worker takes one job per customer
at a time, and serves four customers side by side.

**An account rests after a failure** when its mail server can't be reached or
refuses the login, or when Expo doesn't answer or is too busy. The longer it has
been failing, the longer it rests: at least 30 seconds, and at most 60 seconds
for Expo and 15 minutes for a mail server
([why](docs/plans/2026-12-30-customers-design.md#one-customer-cant-slow-down-another)).
Messages wait meanwhile. A push is given up after three to five minutes, an
email after about five hours, and its news goes into a later one. A test on the
page always asks, and ends the rest if it works.

**"Did not confirm it in time"** (`mail-unconfirmed`): the mail server had the
whole email, but didn't say that it took it. It may have arrived. notify tries
once more and then stops: one copy too many is better than a lost email, ten
are not. Two gaps are known:

- If the worker stops after handing over the first try and before notify noted
  that nobody confirmed it, the email can go out three times.
- A server that lets notify send (`354`) and then takes nothing loses that day's
  email after two tries. The news stays in the bell.

**A worker that is killed** leaves its jobs unfinished. Its customer goes on
after about a minute, and the email it was sending is tried again after a few.
A worker that is stopped normally has 20 seconds to finish its jobs.

**When the database is away** for more than about 20 seconds during a push, the
push can arrive twice: a job that can't report counts as dead, and is started
again. Right after a push or an email was sent, a short failure is enough:
notify can't note that it went out, and sends it once more.

**An event that can't be put in the bell** is tried eight more times, for 20 to
30 minutes, and then given up. It waits under [*Activity*](#activity) for 7
days. The app under *Customers* says *The bell is failing* until the app's next
event works, or no failed event is left.

### Known limits

- Four customers with long queues hold up a fifth. A second worker adds four
  places.
- The rest counts from the first failure since the last success. So an account
  that failed long ago, and sent nothing since, rests at full length at its next
  failure.
- One short failure at Expo delays that customer's pushes by at least 30
  seconds.
- When two admins save the same account at once, the last one wins, and nobody
  is told.
- After you correct the machine user of an app, restart the back ends of both
  apps. The keys and types that came in under the wrong app stay there until the
  right back end sends its own.
- When an account is removed, notify no longer asks what became of the pushes
  it sent.
- An app can't be renamed, and is only removed with its customer.

What comes later is in the [roadmap](docs/ROADMAP.md#customers).

## What is kept, and how long

A night's clean-up deletes what is older. Jobs, also those of failed events,
are removed by the job queue (pg-boss) itself.

| What | Kept |
|---|---|
| A line in the bell | 90 days after its newest news once read, 180 days unread |
| An event's type and number of people, and what became of each push and daily email | 30 days |
| The email address of a person who no longer comes | 180 days |
| An event's job, which holds names and texts | An hour after it is done |
| An event that failed for good | 7 days (14 if it failed under 0.7.0), or until *Retry* or *Discard* |
| The numbers per day, without people | 13 months |
| The history | A year |

## Releasing

The image and both packages share one version. Bump `version` in `service/package.json`,
`admin/package.json`, `packages/client/package.json` and `packages/react/package.json`, and in
the lock file, merge, then push a tag
`vX.Y.Z` on `main`. `.github/workflows/release.yml` pushes `ghcr.io/quarantineal/notify:X.Y.Z`
(and `:X.Y`) and publishes both packages to GitHub Packages with the workflow's own token
(ADR 0004). Nothing to set up.

To install the packages, point the scope at GitHub Packages and give npm a token that may read
packages (`GITHUB_TOKEN` with `packages: read` in Actions, a personal token with `read:packages`
elsewhere):

```ini
# .npmrc
@quarantineal:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}
```

Coding agents and people follow the engineering standards in `.ai/`
(start with `.ai/instructions.md`); this project's stack, commands and
decisions are in `.ai/project/profile.md`.
