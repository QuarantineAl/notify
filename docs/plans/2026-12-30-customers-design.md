# notify for several customers: design

Status: **approved by the owner on 2026-12-30.** Parts 1 to 3 are built, for
0.6.0 ([plan](2026-12-30-customers-part-1.md)), 0.7.0
([plan](2026-12-30-customers-part-2.md)) and 0.8.0
([plan](2026-12-30-customers-part-3.md)). Where building them changed
something, this text says what was built.

It changes two decisions of the
[service's design](https://github.com/QuarantineAl/platform/blob/main/docs/superpowers/specs/2026-12-26-notify-design.md)
("one copy per organization") and of the
[admin page's design](2026-12-29-admin-page-design.md) ("one mail account per
installation", "one role"). Where they differ, this text wins.

## Why

Today one notify serves the apps of one organization. All apps share one mail
account and one push token, and whoever may open the admin page sees
everything. Next comes MenuQR, an app for another organization, which needs
push, email and SMS. That organization must have its own accounts, see only
its own numbers, and never notice that others use the same notify.

**It worked when**

- MenuQR's organization signs in, sees only its own apps, and enters its own
  mail server, SMS provider and push account. We only add its people and apps.
- We see all customers on one dashboard and can narrow it to one customer,
  app, channel or type.
- A customer's broken mail server stops only that customer's emails.
- Wishora needs no change.

**It failed if** one customer could see or use anything of another: a number,
a name, an account.

**Not in it:** paid plans, invoices and limits (prepared below, built later),
customers signing up by themselves, marketing campaigns, WhatsApp.

## The words

| Word | Means | Example |
|---|---|---|
| **Customer** | An organization that uses notify | Qualitech, MenuQR's organization |
| **App** | One product of a customer. It belongs to one customer for good | `wishora`, `menuqr` |
| **Account** | What a channel sends with: a mail server, a push account, an SMS provider. It belongs to one customer | "Mail server" |
| **Tenant** | Already taken: a business *inside* an app, for example one salon in termini | Unchanged |

So what the owner called a tenant is a **customer** here. Calling both
"tenant" would be the start of a leak between them.

## What people see

![The dashboard, for all customers](customers/dashboard.png)

![One customer: its accounts, apps and people](customers/customer.png)

![On a phone](customers/phone.png)

Also: [adding a Firebase account](customers/connect.png) and
[the dashboard as a customer sees it](customers/own.png). To click through,
open [mockup.html](customers/mockup.html) in a browser; the filters work. All
data in it is made up, and no code from it goes into the product.

- **Dashboard.** One page instead of Overview and Statistics. What is broken
  comes first, with the button that fixes it. Then filters (7, 30 or 90 days,
  customer, app, channel, type), four numbers compared with the period before,
  a chart per channel, and a table. The table goes from customers to apps to
  types as the filters narrow, and clicking a row sets the filter. The filters
  are in the address, so a view can be bookmarked. A daily email holds several
  types, so with a type chosen it isn't counted, and the page says so. As
  built: the comparison leaves today out; on a narrow screen 90 days are drawn
  by week; several problems share one panel. The channel filter is push or
  email, the bell has its own number.
- **Activity.** Events that failed for good, with *Retry* and *Discard*, and
  *Find a person*. Both as already approved, with the same filters. As built,
  the filters there are customer, app and type. Further pages of the same
  look-up leave no new line in the history: the position of the next page is
  signed for that search and fits for an hour, and anything else counts as a
  new look-up and is written down.
- **Customers.** For us only: the list, *Add a customer*, and per customer its
  accounts, apps, people, numbers of this month and history.
- **Settings.** For a customer's own people: the same page about their own
  organization.
- **History.** Who changed what. For us, everyone; a customer sees what was
  done to it, also by us. Our own people appear there as "notify's team",
  without a name or address.

The look stays that of today's page. The new parts are the filter bar, the
number tiles and the table that becomes cards on a phone.

## Roles

| May | Owner of notify | Customer: manager | Customer: viewer |
|---|---|---|---|
| See numbers, states, failed events | All customers | Own | Own |
| Find a person, retry, discard | All | Own | No |
| See how a mail account logs in | All | Own | No |
| Change and test accounts, choose which app uses which | All | Own | No |
| Remove the customer's people, change their role | All | Own, one manager has to stay | No |
| Add people | Yes | No, they ask us | No |
| Add customers and apps, rename, pause or remove a customer, change an app's machine user | Yes | No | No |

- The owner's role stays `notify:admin` in Zitadel.
- A customer's people get the new Zitadel role `notify:member`. **Alone it
  shows nothing**: which customer they belong to, and as what, is in notify's
  own table `members`. So Zitadel says who someone is and notify what they may
  see.
- **We add people, by their Zitadel id.** Without a role Zitadel lets nobody in,
  and giving it is a command only we can run (`quarantine user grant`). So a
  manager can't add people alone yet. The id is safer than the email address:
  an administrator of another organization in Zitadel may be able to mark any
  address as confirmed. The page shows the address from the person's login. A
  person can belong to several customers and then has the customer filter too.
- Taking someone off the list works at their next request, not at their next
  login.
- Someone with the role who is on no list sees their own id, to send to us.
- A person's address shows on a customer's page only after they visited it
  themselves, also when another customer's page has it. Otherwise adding an id
  would tell an address. Our own people show none.
- The builder checks first that a person from another Zitadel organization can
  get the role. If not, that is the first thing to solve, in the platform.

## Accounts

Every customer adds its own. An app picks one account per channel, so two apps
can share a mail server and a third can have its own.

- **No account means the channel is off.** notify never falls back to another
  customer's account or to ours.
- Every account can be tested before an app uses it.
- Saved secrets stay as safe as today: encrypted, never shown, and needed
  again when the server or user changes. New: a secret is also bound to its
  account, so a row copied to another customer can't be opened.
- **A customer's mail server must have a public address.** Today the owner may
  enter a private one (INSEC-06, confirmed 2026-12-30). That stays, for the
  owner only: otherwise a customer could use *Send me a test* to look around
  inside our network. The worker looks the name up, checks the address, and
  connects to exactly that one. Each account keeps whether it may be private:
  yes when its server has a private address as the owner saves it. Accounts from
  before stay allowed until the owner saves them again. Of IPv6 only
  `2000::/3`, and addresses that hold an IPv4 one, can be public.
- The variables `NOTIFY_SMTP_*` and `NOTIFY_EXPO_ACCESS_TOKEN` go away. The
  page becomes the only place. One place is simpler, and variables can't
  belong to a customer. Only `NOTIFY_SMTP_SECURITY=none` stays, for a fake mail
  server on the developer's own machine.

### Push: Expo or Firebase

Both, one per app:

| | Expo | Firebase |
|---|---|---|
| For | Apps built with Expo, like Wishora's | All other apps, and websites |
| The customer enters | An Expo access token | The service account file (JSON) |
| Apple and Google keys | At Expo | The Apple key at Firebase |
| When | Exists today | Its own part, when the first app needs it |

An app built with Expo doesn't need the Firebase file **here**: it is uploaded
at Expo. So Wishora keeps working with the token alone. If MenuQR is a website,
browser push goes through Firebase too.

From the file notify keeps the project, the address and the private key, and
refuses any other kind of file. The address where it asks for access is fixed
in the code and never read from the file.

### SMS

SMS is the only channel where every message costs money and where strangers
have a reason to misuse it. So it gets rules the others don't need:

- Allowed countries per app. Everything else is refused.
- A limit per phone number and per day, and a daily limit per app that must be
  set before SMS can be switched on.
- If the provider's answer is lost, the message is **not** sent again. It
  counts as "no answer". Better one lost than two paid.
- Numbers are kept only as long as deliveries (30 days) and never logged.

The first provider is chosen when that part starts, by its real price to
Albania and whether it can show a name as the sender. Prices found on the web
contradict each other, so we ask for them. The code gets one interface, so a
second provider is one more file.

### Single messages

Today notify sends email only as a daily digest, and only to people with an
account. MenuQR will want "your order is ready" for a guest. `POST /v1/events`
already describes this (`contact`, `immediate`) and refuses it. This part makes
it work for email and SMS, with:

- a new optional `phone` in `contact`, and `sms` in a type's channels and
  texts. Only additions, so today's apps don't change;
- one row in `deliveries` per message. When an answer is lost, a push or an
  email is tried again and can, rarely, arrive more than once. An SMS isn't
  tried again;
- a way to delete a guest: `deliveries` keeps the address or number as the
  recipient, and apps get a call to erase it. That adds to `/v1`, so the exact
  call is shown to the owner before it is built.

## How it is built

### Approaches

| Way | Good | Bad |
|---|---|---|
| **A. One notify, customers inside it (chosen)** | One dashboard over all, one thing to run and update, a new customer in minutes | The code must keep customers apart, so that gets its own rules and tests |
| B. One notify per customer, and a dashboard over them | Data apart by itself | A database, four containers and secrets per customer; the dashboard needs access to all of them; limits and plans live nowhere |
| C. One notify, one database schema per customer | Data apart in the database | Every migration runs once per customer, and queries over all customers become hard |

A fits what was asked for: the aggregated dashboard, and plans later. Whoever
wants a copy of their own can still run one.

### Data

New tables:

| Table | Holds |
|---|---|
| `customers` | id, name, paused since |
| `members` | customer, Zitadel id, the address from the last visit and when that was, `manager` or `viewer` |
| `retired_apps` | The names of removed apps |
| `accounts` | id, customer, channel, provider, name, the provider's settings, the encrypted secret and its key's mark, when it was changed |
| `app_accounts` | app, channel, account |
| `account_status` | How each account is doing |
| `bell_status`, `worker_status` | In place of `channel_status`: how each app's bell is doing, and when the worker was last seen |

Changed:

- `apps` gets `customer_id` (never empty, never changed) and the machine user
  that publishes for it. An app is created on the page, before its first
  deploy. This replaces `NOTIFY_PUBLISHERS`.
- `POST /v1/events` answers 503 `no-types-yet` while an app has sent no types,
  in place of 422 `unknown-type`. An app is now added before it sends them, and
  a client gives up for good after a 422: its waiting events would be lost.
- `admin_log` gets the customer, and whether notify's team did it.
- `accounts` gets `private_allowed`, and `customers` since when it is being
  removed.
- `deliveries` gets the account it went out with. After an app changes its
  account, the old one's results are still asked for with the old token.
- `mail_settings` and `push_settings` go.

Three decisions to know about:

- **The other tables don't get a customer column.** Each row there names its
  app, and an app belongs to one customer for good, so the column would be a
  copy that can be wrong. They get a foreign key to `apps` instead. The
  standards suggest the column in every table, so the reason goes into an ADR.
- **The database itself refuses a mix-up.** `app_accounts` carries the customer
  too, with foreign keys to `apps (customer, app)` and `accounts (customer,
  channel, id)`. An app can't use another customer's account, or an SMS account
  for email, whatever the code does. Each machine user belongs to one app.
- An app's name is never used again, even after its customer is gone. Old
  unsubscribe links carry the name and would act on the new app.

The provider's settings (server and port, or project, or sender name) are a
JSON column, because they differ by provider. Each provider describes its own
with zod, and nothing is saved or read without that check.

### Keeping customers apart

- The guard turns the login into a **scope**: "all customers" or a list of
  customer ids. It comes from the token and `members`, never from the request.
  A filter in the request can only narrow it.
- Every route of the page says what it needs, and one that doesn't is refused.
  The guard checks the customer in the address before any of our code runs.
  Services get a customer id that only this check gives out, and lists take the
  scope. A lint rule keeps queries out of the controllers. The design first
  wanted one class that every query goes through, but each table belongs to one
  module (ADR 0002), and that class would read them all. Why and how:
  [ADR 0009](../../.ai/project/decisions/0009-the-guard-keeps-customers-apart.md).
- Failed events and test results aren't in our tables but in pg-boss's jobs.
  Each job names its customer and account, and the worker checks them again.
  A test's result is read only under its own customer and by who asked for it.
  A failed event of another customer counts as already gone
  ([ADR 0010](../../.ai/project/decisions/0010-failed-events-stay-in-the-queue.md)).
- Something of another customer answers 404, like something that doesn't
  exist. The refusal goes in the history (AUTHZ-09): only the route, without a
  customer, so only the owner sees it, at most 10 an hour for each login. Someone
  on no list is only in the log.
- One test fills two customers with marked values and calls **every** route of
  the page as each of them, also with the other's job ids. A new route without
  an entry in that test fails.

### One customer can't slow down another

- Each queue works **one job per customer at a time**, and four customers side
  by side. pg-boss has this built in. Four places in four queues still fit the
  worker's database connections.
- One customer's mail server that hangs may hold its place for a minute, not
  ten as before.
- An account that keeps failing is asked less and less often. It rests for as
  long as it has been failing, at least 30 seconds. **Mail rests 15 minutes at
  most, push 60 seconds.** A digest is tried for about five hours, so it can
  wait. A push is tried for three to five minutes only: a longer rest would
  use up its tries, and it would be lost although Expo is back. A short rest
  costs the others nothing, since a customer holds one place anyway.
- A worker that is killed can't say so. A running job therefore reports every
  5 seconds, and after 30 seconds of silence it is given to another worker.
- Work that was one job for everybody is split: push results are asked for
  per account, daily emails are looked for only in apps whose email is on, and
  the hourly count runs per app. If one fails, the others go on.
- What this means for whoever runs notify, and its limits:
  [When something fails](../../README.md#when-something-fails).
- Provider limits count the way the provider does: Expo's 600 a second is per
  Expo project, so per app, as today.
- A failing account stops only its own messages.
- A paused customer's events are still accepted and shown in the bell. Push,
  email and SMS are skipped, and the page says so.

### Limits and plans, later

Nothing is built now, but nothing blocks it:

- What a plan would count is already counted per app, day and channel
  (`daily_counts`, kept 13 months), so the page can show "this month" at once.
- Later a counter per customer, month and channel goes up in the same
  transaction that creates a delivery. Over the limit the delivery is saved as
  skipped with the reason `over-limit`, so the customer sees it.
- The bell never counts, so an app keeps working on the free plan.
- To decide then: warn first or stop, and what counts for email. A daily email
  with ten lines is one email.

### Starting clean on dev

notify runs only on dev, and the owner allowed recreating its database there
(2026-12-30). So there is no code that carries old settings over:

- The steps, in this order: stop notify's containers; empty notify's database,
  with pg-boss's tables; deploy; create the customer and the app `wishora` on
  the page; restart Wishora's backend, which sends its types and keys again;
  its accounts last.
  In general: the README's
  [Coming from 0.5.0](../../README.md#coming-from-050).
  Wishora's database stays as it is.
- This leaves out the usual careful steps for changing a live database
  (MIGR-03, MIGR-04, MIGR-08). They protect data that must survive, and here
  none must.
- The one-time copy of old notifications is not run again.
- Going back to 0.5.0 then needs another empty database. On dev that is fine.
  It is also why this comes **before** production.

### Where it runs

One notify in production, on the server where Wishora runs. An app on the same
server publishes as today. An app on **another** server can't yet: publishing
is open only inside the server. That needs keys per app and a public address,
and is the last part, built when the first such app exists.

### Personal data

With customers we hold other companies' personal data for them. Before the
first outside customer goes live the owner needs a data processing agreement
with them, and a customer must be able to get everything deleted. *Remove a
customer* does that: it asks for the name, stops the apps, then a job deletes
their waiting messages, rows and secrets in small steps and can go on after a
restart. One line stays in the history. Backups keep the data until they
expire, and the agreement must say how long that is. Removing comes with
part 2.

What it leaves, besides that line (kept a year) and the backups, is the names of
its apps. It also deletes the refused requests in the history of people who were
only its own, since those carry their address. The worker logs an error when a
removal isn't done after three hours.

### Alerts

Uptime Kuma tells us when the worker, the bell or a queue has a problem. One
customer's wrong password doesn't: it would keep the alert red and hide the next
real fault. It shows on the dashboard, for us and for them.

As built, `GET /health/channels` is red when:

| What is wrong | Red when |
|---|---|
| The worker is gone | Not seen for 5 minutes |
| Events don't reach the bell | One is 10 minutes late |
| An event failed for good | At once, until sent again or discarded |
| Pushes or daily emails stand still | One is 30 minutes late and nothing was heard of the customer's account for 30 minutes |
| notify gave up a push or daily email | For an hour, when no try failed because of the account |
| The secret of an account that an app uses can't be opened | At once |
| The dashboard's numbers are old | Not counted for 3 hours while a worker is there. One that starts after such a break counts at once |
| The database doesn't answer | After 5 seconds |
| The check itself fails | At once |

Late sendings don't count while the account works or fails, so much to send or a
hanging mail server stays green. Expo being down for everybody stays green too:
it is nobody's queue here, and the dashboard shows it. So an outage of Expo is
not told by Uptime Kuma. A customer being removed counts for nothing, and of a
paused one only its events.

### Also to do

- ADRs for: customers inside one notify; no customer column in the app's own
  tables; how customers are kept apart (0009); the page as the only place for
  accounts (replaces that part of ADR 0005).
- In the platform, with part 1: `NOTIFY_PUBLISHERS` and the other variables out
  of the compose file and the guide. With part 2: the role `notify:member`.
  Before that it would let people past the login to a page that refuses them.

## In what order

Each part is useful alone and goes to dev before the next.

| Part | What | Done when |
|---|---|---|
| 1 | Customers, apps and accounts in the database and the worker. The owner's Customers page. Dev starts clean | Wishora works on dev as before, as the app of a customer, and a second test customer with a broken mail server doesn't disturb it |
| 2 | Members, roles and scope, Settings for customers, removing a customer | A test person of one customer sees nothing of the other, on any route |
| 3 | The dashboard with filters, failed events with retry, Find a person, the health check | The numbers match a count by hand, for all and for one customer |
| 4 | **notify and Wishora to production** | As planned in the roadmap (Q-2, Q-3) |
| 5 | Single emails and SMS | A guest without an account gets both on dev |
| 6 | Firebase | A push arrives in an app that isn't built with Expo |
| 7 | Limits and plans; apps on other servers | Each when needed, with a design of its own |

Parts 2 and 3 replace steps A-4 to A-6 of the roadmap. Part 6 can come before
part 5 if MenuQR needs it first.

## Tests that must exist

- The two-customer test above, for every route and both customer roles.
- The database refuses an app with another customer's account.
- A copied secret can't be opened under another account.
- No account: the channel is off, and nothing goes out through another one.
- Two customers with a hanging mail server and a full queue don't delay a
  third's email or push.
- A manager can't remove the last manager. A removed person is refused at the
  next request.
- Someone with `notify:member` who is on no list sees nothing.
- A manager can't save or test a mail server with a private address, also not
  one whose name changes to a private address after the check.
- `/v1` as Wishora uses it: the service's own tests of it pass with only their
  setup changed, and the published 0.5.0 client works against the new service.
- Removing a customer leaves nothing in any table or job, and goes on after
  being stopped halfway.
- SMS: a country that isn't allowed, over each limit, and a lost answer isn't
  sent again.
- The filters by keyboard, at phone width, light and dark, with the automatic
  accessibility check.

## Left to the builder

Names of files and components, small changes to words and layout, and how many
places each queue gets.
