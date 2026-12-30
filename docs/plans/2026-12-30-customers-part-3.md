# notify for several customers, part 3: dashboard and activity

**Goal:** we see on one page how all customers are doing and can narrow it down, customers see the same about themselves, failed events can be sent again, and Uptime Kuma tells us when notify itself has a problem.

**Architecture:** the numbers come from `daily_counts`, which the worker already fills every hour, and what waits comes from the live tables and queues. Failed events stay where they are, in pg-boss's dead-letter queue, and are read through `jobs.module.ts`. Every route goes through the scope of part 2.

**Tech Stack:** what is there: NestJS 12, Drizzle, pg-boss 12.43, zod, React 19, plain CSS, Vitest, Playwright. Charts are our own SVG. Nothing new is installed.

**Spec:** [2026-12-30-customers-design.md](2026-12-30-customers-design.md) (What people see, Roles, Alerts) and, for what it calls "as already approved", [2026-12-29-admin-page-design.md](2026-12-29-admin-page-design.md) (Overview, Statistics, Find a person, Retry, Alerts). Where they differ, the newer one wins.

## Global Constraints

- Everything under Global Constraints in [part 2](2026-12-30-customers-part-2.md) holds here too: `/v1/*` unchanged, migrations only add, no personal data in answers, logs or traces, 404 for another customer's things, 44 px, plain English without dashes as punctuation, short comments.
- Never in an answer of this part, also not to the owner: a notification's text, params or link, a phone's token, an event's idempotency key, a person's email address, a job's saved error. Codes only: a known one or `unknown`.
- Days are days in UTC, and the page says so once.
- Only `jobs.module.ts` reads pg-boss's tables directly, and only where pg-boss has no function for it.
- A type's name may be shown. A type whose name alone tells a secret must not be registered; the README says so.
- No SMS anywhere on the page: it comes with CU-6.

## Decided while planning

1. **One question for the whole dashboard.** `GET dashboard` answers tiles, charts and table together, so they can't disagree.
2. **The comparison leaves today out.** Today isn't over, so it would always look like a fall. The page compares the period's full days with as many before them, and says "Nothing to compare with yet" while there are no counts that far back.
3. **What "sent" means.** Push: Google or Apple took it (`delivered`). Email: the mail server took it (`sent`). Pushes that Expo took and never answered for are neither sent nor failed; the page names their number when there are any. The share of failed ones is failed / (sent + failed).
4. **When it was counted** is kept in `worker_status.counted_at`, so the page can say so, and says when it is more than two hours ago.
5. **Failed events keep the monitor red** until someone retries or discards them, or they are 7 days old. That is wanted: people are missing news until then.
6. **Retry and Discard are for one event or for all that the filters show**, at most 500 at a time. After an outage nobody clicks 80 times.
7. **A daily email in Find a person** is a line of its own: when, and what became of it.
8. **Version 0.8.0.**

## Review Focus

1. Two people click Retry on the same event, or Retry and Discard, at the same moment: it goes out once or not at all, and both get an answer that is true. (Task 2)
2. Someone deletes their account while an event with them has failed: a retry a day later writes nothing for them. (Task 2)
3. The address holds a customer, app or type that doesn't exist, isn't theirs, or is gone: the page says so and offers all, and doesn't show zeros as if they were numbers. (Tasks 1, 5)
4. A new customer without a single event, and a day without any: no `NaN%`, no broken chart. (Tasks 1, 5)
5. One customer's mail server hangs for days: the dashboard shows it, the monitor stays green, and a real fault still turns it red. (Task 4)

## Pull requests

| PR | Tasks | Base |
|---|---|---|
| 1 | 1, 2 | the last one of part 2 |
| 2 | 3, 4 | PR 1 |
| 3 | 5, 6, 7 | PR 2 |
| 4, in QuarantineAl/platform | 8 | `feat/notify-member`, a draft until notify 0.8.0 is released |

## Shared types

In `service/src/admin/admin.contract.ts`, each input with a strict zod schema beside it:

```ts
export type Channel = 'push' | 'email';
export interface DashboardQuery {
  days: 7 | 30 | 90;            // default 30
  customer?: string;            // a uuid
  app?: string;
  channel?: Channel | 'bell';
  type?: string;                // only together with app
}
export interface Counts { sent: number; failed: number; skipped: number; unanswered: number }
export interface DashboardView {
  countedAt: string | null;     // null: never yet
  // For the filters. Only what is in the scope.
  choices: { customers: { id: string; name: string }[]; apps: { app: string; customerId: string }[]; types: string[] };
  problems: Problem[];
  totals: {
    sent: number; failed: number; unanswered: number;
    lines: number; read: number;
    // The full days of the period and as many before them. Null: no counts that far back.
    compared: { sent: [now: number, before: number]; lines: [number, number]; read: [number, number] } | null;
    waiting: { number: number; oldestSince: string | null };
  };
  // One entry for each day of the period, also for those with nothing. Without a channel the filters leave out.
  charts: { channel: Channel; days: { day: string; sent: number; failed: number }[] }[];
  // Null when a type is chosen or the channel isn't email: a daily email holds several types.
  emailCounted: boolean;
  table: {
    by: 'customer' | 'app' | 'type';
    rows: { key: string; name: string; push: Counts; email: Counts | null; failing: (Channel | 'bell')[] }[];
  };
}
export type Problem =
  | { kind: 'worker'; seenAt: string | null }
  | { kind: 'account'; customerId: string; customerName: string; accountId: string; accountName: string; channel: Channel; code: string; since: string; apps: string[] }
  | { kind: 'events'; customerId: string; customerName: string; number: number; since: string };

export interface FailedEvent {
  id: string;                   // the job's
  customerId: string; app: string; type: string;
  people: number; publishedAt: string; failedAt: string; code: string;
  // no-push: older than an hour, so phones stay quiet. no: push only and too old.
  retry: 'yes' | 'no-push' | 'no';
}
export interface FailedEventsPage { events: FailedEvent[]; total: number; next: string | null }  // 50 at a time
export interface PostFailedEvents { action: 'retry' | 'discard'; ids: string[] }                 // 1 to 500
export interface FailedEventsDone { done: number; gone: number; tooOld: number }

export interface PostLookup { person: string; tenant?: string; before?: string }   // an id or an address, up to 320 characters
export type LookupView =
  | { found: 'none' }
  | { found: 'several'; people: { id: string; tenant: string; seenAt: string }[] }
  | { found: 'one'; id: string; hasAddress: boolean;
      phones: { platform: 'android' | 'ios'; seenAt: string }[];
      turnedOff: { tenant: string; type: string; channel: Channel }[];
      lines: PersonLine[]; next: string | null };
export type PersonLine =
  | { kind: 'news'; at: string; tenant: string; type: string; bell: 'read' | 'unread' | null; pushes: { outcome: string; code: string | null }[] }
  | { kind: 'email'; at: string; tenant: string; outcome: string; code: string | null };
```

| Route (`/admin/api/…`) | Needs | Answer |
|---|---|---|
| `GET dashboard?days=&customer=&app=&channel=&type=` | any scope | `DashboardView`, only what is in the scope |
| `GET failed-events?customer=&app=&type=&before=` | any scope | `FailedEventsPage`, only what is in the scope |
| `POST customers/:id/failed-events` | `manage` | `FailedEventsDone` |
| `POST customers/:id/apps/:app/lookups` | `manage` | `LookupView` |

`GET /health/channels` on `ROLE=admin`: no login, 200 or 503, `{ "status": "ok" }` or `{ "status": "failing" }`.

A filter that names something outside the scope answers 404 `not-found`, like something that doesn't exist. `customer` and `app` that don't belong together too.

---

### Task 1: The numbers

**Files:**
- Create: `service/src/statistics/dashboard.service.ts`, `period.ts`, `period.spec.ts`, `statistics.module.ts`, `service/src/admin/dashboard.controller.ts`, `service/test/dashboard.test.ts`
- Modify: `admin.contract.ts`, `statistics/count.worker.ts`, `channel-status/worker-status.service.ts`, `db/schema.ts`, `jobs/jobs.module.ts`, `test/page-scope.test.ts`
- Generated: `service/drizzle/0011_counted_at.sql`

**Interfaces:**
- Produces: `period(days: 7 | 30 | 90, now: Date): { from: string; to: string; fullDays: number; beforeFrom: string }`, days as `YYYY-MM-DD` in UTC.
- Produces: `DashboardService.view(scope: Scope, query: DashboardQuery, now?: Date): Promise<DashboardView>`; `WorkerStatus.counted(): Promise<void>`; in `jobs.module.ts` `waitingEvents(sql, customerIds: readonly string[] | null, filter: { app?: string; type?: string }): Promise<{ number: number; oldestSince: Date | null }>`.
- Each module still reads only its own tables: `statistics` owns `daily_counts` and asks the others for names, states and what waits.

- [ ] **Step 1: Failing tests.** `period.spec.ts`: 7 days at 00:00:01 UTC and at 23:59:59, over a new year and a leap day. `dashboard.test.ts` publishes real events for two customers, three apps and four types, lets the worker send with the fake Expo and mail server (some fail, one is skipped, one never gets a receipt), runs the count, and then counts every expected number **from the source tables in the test itself**, with queries of its own:
  - `'the numbers match a count by hand'`, for everything, and for each single filter and each pair of filters
  - `'tiles, charts and table add up to the same'`, also for 7 and 90 days
  - `'the table goes from customers to apps to types'`; a member of one customer starts at apps, a member of two at customers
  - `'a chosen type leaves the daily email out'`: no email chart, `email: null` in the table, and the tile without it
  - `'the comparison leaves today out'`, and `null` when the first counted day is later than `beforeFrom`
  - `'nothing yet'`: a customer without apps, an app without events, before the first count
  - `'waiting'`: pushes, daily emails and events that wait, with the oldest; not those of a paused customer's future, but theirs count as waiting
  - `'problems'`: a dead worker first, then failing accounts by how long, then failed events; a member sees no other customer's
  - 404 for each filter outside the scope; 400 `invalid` for `days=8` and for a type without an app
- [ ] **Step 2: Run them, see them fail** (`npm run test:db -- dashboard`).
- [ ] **Step 3: Implement.** One query over `daily_counts` for both periods, grouped by day, app, type, channel and outcome is enough: the rest is adding up in code. Look at its plan with 13 months for 50 apps with 20 types (about 2 million rows) and add an index only if it takes over 100 ms; the numbers go in the report.
- [ ] **Step 4: Entries in `ROUTES`** of `page-scope.test.ts`, with marked values in every new answer.
- [ ] **Step 5: All tests, lint, format, types. Commit** `The numbers for the dashboard`.

### Task 2: Failed events

**Files:**
- Create: `service/src/events/failed-events.service.ts`, `service/src/admin/failed-events.controller.ts`, `service/test/failed-events.test.ts`
- Modify: `jobs/jobs.module.ts`, the services behind `DELETE /v1/recipients/:sub` and the withdrawal of notifications, `admin.contract.ts`, `admin-log` (the actions `retried` and `discarded`, with app and number), `test/page-scope.test.ts`

**Interfaces:**
- Produces: `FailedEvents.list(scope: Scope, filter): Promise<FailedEventsPage>`, `act(customer: CustomerId, input: PostFailedEvents, admin: Admin): Promise<FailedEventsDone>`, `summary(scope): Promise<{ customerId: string; number: number; since: Date }[]>` (Task 1's problems use it from here on).
- Produces in `jobs.module.ts`: finding, taking and deleting dead events of a customer, and `forgetRecipient(sql, app, recipient)` and `forgetEvents(sql, app, matches)` over `FAN_OUT` and `FAN_OUT_DEAD`.

- [ ] **Step 1: Failing tests**, with a fan-out that really fails for good:
  - `'a retried event reaches everyone once'`, also when half of them had it already
  - `'two clicks at once'`: retry and retry, retry and discard; once in the bell, and `gone: 1` for the second
  - `'older than an hour: no phone rings'`; push only and older: `tooOld`, and it stays
  - `'someone who deleted their account gets nothing from a retry'`; the same for an event that is still waiting; an event for nobody else goes away
  - `'a withdrawn notification doesn't come back'`, by link, by key and by params
  - `'only this customer's'`: another customer's job id counts as `gone`, exactly like one that never was
  - `'kept 7 days'`, also in a database whose queue was made by 0.7.0 (`updateQueue`)
  - `'no saved error, text or person in an answer'`
  - a customer being removed: 404 or `being-removed`, and removal still empties both queues
- [ ] **Step 2: See them fail.**
- [ ] **Step 3: Implement.** Retry takes the dead jobs `for update skip locked`, deletes them and sends them to `FAN_OUT` with their group in one transaction. An event that a worker is just working on when someone deletes their account: the deletion takes them out after that job, or the job writes nothing for them. Choose the way with the least locking, and say in the report why it holds.
- [ ] **Step 4: Entries in `ROUTES`; all tests, lint, format, types. Commit** `Failed events can be sent again or discarded`.

### Task 3: Find a person

**Files:**
- Create: `service/src/lookups/lookups.service.ts`, `lookups.module.ts`, `service/src/admin/lookups.controller.ts`, `service/test/lookups.test.ts`
- Modify: `admin.contract.ts`, `admin-log` (the action `looked-up`, with the app and nothing else), `test/page-scope.test.ts`

- [ ] **Step 1: Failing tests**: by id and by address in any case; an address of several people; tenants; 30 days, newest first, 50 at a time without a gap or a repeat while new lines come in; a push that isn't in the bell has its own line; a line that newer news replaced shows once; several phones; nothing found; nothing of another app or customer; the answer holds no text, params, link, token, address or id of an event or of somebody else; the history says that someone was looked up in this app and not whom, once per search and not per page; the request's body is in no log.
- [ ] **Step 2: See them fail. Step 3: Implement**, each table through its own module. The cursor is the time and the row's id.
- [ ] **Step 4: Entries in `ROUTES`; all tests, lint, format, types. Commit** `Find a person`.

### Task 4: The check for Uptime Kuma

**Files:**
- Create: `service/src/health/channels-health.service.ts`, `channels-health.controller.ts`, `service/test/channels-health.test.ts`
- Modify: `health` module, `test/roles.test.ts`

503 when one of these is true, and the log then says which one, once per change:

| Problem | Limit |
|---|---|
| No worker was seen | 5 minutes |
| An event waits to be put in the bell | 10 minutes past when it was due |
| An event failed for good and nobody retried or discarded it | at once |
| A push or daily email waits, its customer isn't paused and its account isn't failing | 30 minutes past when it was due |
| The database doesn't answer | 5 seconds |

- [ ] **Step 1: Failing tests**, one for each row just before and just after its limit; `'one customer's wrong password keeps it green'`; `'a hanging mail server of one customer keeps it green, and a stuck queue beside it turns it red'`; `'a customer that is being removed or paused doesn't count'`; the body tells nothing else; only `ROLE=admin` and `ROLE=all` have it; ten requests at once ask the database once (kept for 10 seconds).
- [ ] **Step 2: See them fail. Step 3: Implement. Step 4: All tests, lint, format, types. Commit** `A health check for the channels`.

### Task 5: The dashboard

Read the skill `dataviz` before the first chart, and `ui-skills:craft-review` with `floor` before the first line of UI. Mockups: `customers/dashboard.png`, `own.png`, `phone.png`; without SMS.

**Files:**
- Create: `admin/src/dashboard/` (page, filters, tiles, chart, table, problems), `admin/src/filters.ts` with `filters.spec.ts`, `service/test/browser/dashboard.test.ts`
- Modify: `app.tsx`, `words.ts`, `styles.css`, `icon.tsx`

- `/` is the dashboard for everyone; the owner's list moves to `/customers`, and a member's Settings to `/settings`. Navigation: Dashboard, Activity, Customers, History for us; Dashboard, Activity, Settings, History for a customer's people. Old addresses still lead somewhere sensible.
- The filters are in the address (`?days=7&customer=…&app=…&channel=…&type=…`). Back and forward work. Choosing a customer drops an app of another. With only one customer in the scope there is no customer filter, with one app no app filter.
- Problems first, each with one button that leads to where it is fixed. Someone who can only look gets no button and reads who can fix it.
- A chart per channel: bars per day, sent and failed stacked, our own SVG. By keyboard and by touch each day says its numbers. The same numbers are there as a table for screen readers. Failed ones differ by more than colour. Both schemes pass the skill's validator.
- While new numbers load, the old ones stay, dimmed; a late answer never replaces a newer one. The page asks again when it comes back into view and is older than 5 minutes.
- On a phone the table becomes cards and the filters fold into one button that says how many are set.

- [ ] **Step 1: Failing tests**: `filters.spec.ts` for reading and writing the address, with nonsense in it; browser tests for the owner, a manager, a viewer and someone with two customers, at 1280 and 375 px, light and dark, with the accessibility check: filtering by keyboard, a click on a row, back, a bookmarked address, an address of something that is gone, no numbers yet, a type and the missing email, each kind of problem and its button.
- [ ] **Step 2: See them fail. Step 3: Build it. Step 4: Screenshots of all of these, looked at one by one. Step 5: All tests, lint, format, types. Commit** `The dashboard`.

### Task 6: Activity

**Files:**
- Create: `admin/src/activity/` (page, failed events, find a person), `service/test/browser/activity.test.ts`
- Modify: `app.tsx`, `words.ts`, `styles.css`

- The same filters, in the address. Failed events: app, type, people, when, why in one sentence, *Retry* and *Discard*. *Retry all* and *Discard all* act on what the filters show and name the number. Discard asks first and says that the people will never get this news. Retry says before the click when phones will stay quiet.
- After an action the page says what happened, also when somebody else was faster, and the focus goes to the next event.
- Find a person: choose the app, enter an id or an address. The result as in `admin-page/person.png`. What was entered never gets into the address bar.
- Someone who can only look sees the failed events without buttons and no Find a person.

- [ ] **Step 1: Failing browser tests** for each sentence above, with the same sizes, schemes and check as Task 5. **Step 2: See them fail. Step 3: Build it. Step 4: Screenshots, looked at. Step 5: All tests, lint, format, types. Commit** `Activity: failed events and finding a person`.

### Task 7: Documents and version

- Modify: `README.md` (dashboard, activity, the check, types whose name tells a secret), `docs/ROADMAP.md` (CU-5), `.ai/project/profile.md`, the designs where this plan differs, both `package.json` versions to 0.8.0 the way 0.7.0 did it, `CHANGELOG` if there is one
- Create: an ADR on failed events staying in pg-boss's queue
- [ ] Every command and button name in the README tried against the running service. **Commit** `notify 0.8.0`.

### Task 8: The platform's guide

In QuarantineAl/platform, on top of `feat/notify-member`:

- Modify: `apps/third-party/notify/compose.yaml` (default version 0.8.0 and its comments), `docs/site/guides/apps/notifications.md`: adding the check in Uptime Kuma (HTTP, `http://quarantine-notify-admin:3000/health/channels`, every minute, three tries, Telegram), what to do when it turns red, the dashboard and Activity in one paragraph each
- First look whether Uptime Kuma's container is on a network that reaches `quarantine-notify-admin`, and that the address isn't reachable from outside without a login. If it can't reach it, stop and report.
- [ ] `tests/test_notify.sh` covers what changed; the repository's checks pass. **Commit** `notify 0.8.0: the check for Uptime Kuma`.
