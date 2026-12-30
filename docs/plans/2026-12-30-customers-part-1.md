# Customers, part 1: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** every app belongs to a customer, each customer sends with its own mail and push accounts, and one customer's trouble never delays another's messages.

**Architecture:** new tables `customers`, `accounts` and `app_accounts`; the app's machine user moves from a variable into `apps`. The worker asks "what does this app send with?" for every job and works one job per customer at a time. The owner's page gets Customers in place of Overview and Settings.

**Tech Stack:** what is there: NestJS 12, Drizzle, pg-boss 12.43 (`group` on a job, `groupConcurrency` on a worker), zod, React 19, Vitest, Playwright. Nothing new is installed.

**Spec:** [2026-12-30-customers-design.md](2026-12-30-customers-design.md), approved 2026-12-30.

## Global Constraints

- Read `.ai/instructions.md` and `.ai/project/profile.md` before each task. Never push to `main`, merge, or mark a pull request ready. No AI attribution in commits or pull requests.
- `/v1/*` and the packages' exports don't change. The service's tests of `/v1` pass with only their setup changed.
- No code carries old settings over: dev's database is emptied once. `customer_id` has no default, so the migration stops on a database that still has apps.
- New migrations only, made with `db:generate`. 0000 to 0003 are released and stay as they are. Every foreign key states its `on delete`.
- Never in an answer, a log or a trace: a password, a token, a person's address, a notification's text, params or link. The exception is the admin's own address, to that admin and in the history. Customer, app and account ids may be logged.
- No fallback to another customer's account, ever. No account: the channel is off.
- Services throw `NotifyError`. Each table is read and written by its own module only; `retention` prunes all, as today.
- Text on the page: English, plain, no dashes as punctuation. Everything you tap is 44 px high or more.
- Comments: short, for someone new to the code, about why and not what.
- Commit after each task: tests, `npm run lint`, `format:check` and `typecheck` pass first.

## Decided while planning

1. **`channel_status` becomes `bell_status` (one row per app) and `worker_status` (one row).** The design kept one table for both, but the two share no column.
2. **The worker needs `NOTIFY_PUBLIC_URL`, `NOTIFY_UNSUBSCRIBE_SECRET` and `NOTIFY_SETTINGS_KEY` to start.** The platform always sets them. So "can't be switched on, a variable is missing" goes away.
3. **A resting account.** After a failure of the whole request the account isn't asked again for as long as it has been failing, at least 30 seconds and at most 15 minutes for mail and 60 seconds for push ([why](2026-12-30-customers-design.md#one-customer-cant-slow-down-another)). Jobs that come up meanwhile fail at once and are retried by pg-boss. *Send me a test* always asks.
4. **`/` shows Customers** until the dashboard exists (part 3). What is broken is on top of it.
5. **The check for private mail servers comes with part 2**, with the first people it applies to. In part 1 only the owner can add an account.
6. **An app can't be removed or renamed** in part 1. The page says so before it is added.
7. **Between PR 2 and PR 3 the page is only a frame.** The old Settings page can't work once accounts send, and the new one is a change of its own. Nothing is released in between.
8. **`notify:member` comes with part 2**, not in this platform change: until then it would let people past the login to a page that refuses them.

## Review Focus

1. An app is moved to another account while a push waits for its receipt: the receipt is asked for with the old token. (Task 3)
2. A secret is copied in the database from one account to another: it doesn't open. (Task 2)
3. Two customers' mail servers hang and their queues are full: a third customer's email and push go out within seconds. (Task 4)
4. The iPhone key is missing at Expo: the account shows as failing, but Android pushes keep going out without a rest. (Task 4)
5. An app's first `PUT /v1/types` comes before the app is added on the page: 401, and it works within a minute of adding it, without a restart of notify. (Task 1)

## Pull requests

| PR | Tasks | Base |
|---|---|---|
| 1 | 1, 2 | `docs/customers-design` |
| 2 | 3, 4 | PR 1 |
| 3 | 5, 6 | PR 2 |
| 4, in QuarantineAl/platform | 7 | `main`, a draft until notify 0.6.0 is released |

## Shared types

`bell` and `workerSeenAt` are added in Task 3, with the tables they come from. So are the two routes for tests.

In `service/src/admin/admin.contract.ts` (no imports of ours, as today). Each input has a strict zod schema beside it.

```ts
type AccountChannel = 'email' | 'push';
type AccountState = 'untested' | 'working' | 'failing' | 'unreadable';
interface AccountView {
  id: string; channel: AccountChannel; provider: 'smtp' | 'expo'; name: string;
  // Null for Expo, which has only a secret.
  smtp: { host: string; port: number; user: string; from: string } | null;
  changedAt: string; state: AccountState;
  failure: { code: string; since: string } | null; lastSuccessAt: string | null;
  usedBy: string[];                    // names of apps, sorted
}
interface AppView {
  app: string; publisherId: string; registered: boolean;   // it has sent its types
  bell: { state: 'working' | 'failing'; failure: { code: string; since: string } | null };
  accounts: Record<AccountChannel, string | null>;         // account ids
}
interface CustomerView { id: string; name: string; pausedAt: string | null; apps: AppView[]; accounts: AccountView[] }
// GET /customers
interface CustomersView { workerSeenAt: string | null; customers: CustomerView[] }
```

Routes, all `@Allow('admin')`, under `/admin/api`. An id that belongs to another customer answers 404.

| Route | Body | Answer |
|---|---|---|
| `GET customers` | | `CustomersView`, by name |
| `POST customers` | `{ name }` (1 to 80 characters, trimmed, unique ignoring case) | 201 `{ id }` |
| `PATCH customers/:id` | `{ name?, paused?: boolean }` | 204 |
| `POST customers/:id/apps` | `{ app, publisherId }` (`APP_NAME`; digits, 1 to 30) | 204 |
| `PATCH customers/:id/apps/:app` | `{ publisherId?, accounts?: { email?: id \| null, push?: id \| null } }` | 204 |
| `POST customers/:id/accounts` | `{ provider: 'smtp', name, host, port, user, from, password }` or `{ provider: 'expo', name, accessToken }` | 201 `{ id }` |
| `PUT customers/:id/accounts/:accountId` | the same; the secret may be left out when it still fits (as today) | 204 |
| `DELETE customers/:id/accounts/:accountId` | | 204, or `account-in-use` |
| `POST customers/:id/accounts/:accountId/tests` | | 202 `{ id }` |
| `GET customers/:id/tests/:testId` | | `TestView` |
| `GET history?customer=<id>&before=` | | `HistoryPage` |

Refusals (`NotifyError('invalid', …)`): `name-taken`, `app-taken`, `publisher-taken`, `account-in-use`, `password-needed`, `wrong-channel`.

---

### Task 1: Customers and apps

**Files:**
- Create: `service/src/customers/customers.service.ts`, `customers.module.ts`, `customers.service.spec.ts`, `service/test/customers.test.ts`, `service/test/support/customers.ts`
- Modify: `service/src/db/schema.ts`, `service/src/apps/apps.service.ts`, `service/src/auth/publishers.ts`, `service/src/config.ts`, `service/src/admin/admin-log.service.ts`, `service/test/support/harness.ts`, unit tests that insert rows without an app, `service/.env.example`
- Generated: `service/drizzle/0004_customers.sql`

**Tables:**
- `customers`: `id` uuid, `name` (unique on `lower(name)`), `paused_at`, timestamps.
- `apps`: `customer_id` uuid not null → `customers` `restrict`; `publisher_id` text not null unique; unique `(customer_id, app)`.
- `event_types`, `idempotency_keys`, `notifications`, `devices`, `deliveries`, `email_addresses`, `preferences`, `digests`, `daily_counts`: `app` → `apps.app` `restrict`.
- `admin_log`: `customer_id` uuid null → `customers` `restrict`, `subject` text null (the customer's, app's or account's name at that time), index `(customer_id, seq)`.

**Interfaces:**
- Produces: `CustomersService` with `create(by: By, { name }): Promise<{ id: string }>`, `change(by, id, { name?, paused? }): Promise<void>`, `addApp(by, id, { app, publisherId }): Promise<void>`, `changePublisher(by, id, app, publisherId): Promise<void>`, `list(): Promise<{ id; name; pausedAt: Date | null }[]>`, `require(id, db?): Promise<Customer>` (404 when there is none).
- Produces: `AppsService.appOfPublisher(publisherId: string): Promise<string | null>` and `AppsService.customerOf(app: string, db?): Promise<{ id: string; pausedAt: Date | null }>`.
- Produces: `AdminLog.add` takes `customerId: string | null` and `subject: string | null`; `action` gains `'added' | 'changed' | 'paused' | 'resumed'`, `object` gains `'customer' | 'app' | 'account'`; `list({ before, customer })`.
- Produces for tests: `seedCustomer(database, { name, apps: { app, publisherId }[] }): Promise<string>`; `startService` seeds customer `Test` with the apps of `PUBLISHERS`, once per database.
- `Config.publishers` and `NOTIFY_PUBLISHERS` go.

- [x] **Step 1: Write the failing tests.** In `customers.service.spec.ts` (PGlite): `'refuses a second customer with the same name, whatever the case'`, `'refuses an app name or a machine user that is taken, also by another customer'`, `'writes each change to the history, with the names of the fields only'`. In `test/customers.test.ts`: `'an app nobody added is refused, and works soon after it is added'` (401 with code `unauthorized`, then add, then 200 without a restart), `'a machine user publishes only as its own app'`, `'an app that is registered again keeps its customer'`, `'the database refuses a notification for an app that does not exist'`.
- [x] **Step 2: Run them, see them fail** for missing tables.
- [x] **Step 3: Schema and migration.** `npm run db:generate -w notify-service -- --name customers`.
- [x] **Step 4: Implement.** `Publishers.appFor` asks `appOfPublisher` and caches only a found app, for 60 seconds; its warning for an unknown one says `Machine user <id> has notify:publish, but no app here is its. Add the app on the admin page`. `putTypes` and `putKeys` update the row instead of inserting it.
- [x] **Step 5: Run all of `npm test` and `npm run test:db`.** Expected: all pass; the tests of `/v1` changed only in their setup.
- [x] **Step 6: Commit** `Every app belongs to a customer`.

### Task 2: Accounts

Adds them beside today's settings, which still send. Task 3 switches over.

**Files:**
- Create: `service/src/accounts/providers.ts` (one entry per provider: channel, zod schema of its settings, what its secret is bound to), `accounts.service.ts`, `accounts.module.ts`, `accounts.service.spec.ts`; `service/src/customers/customers.controller.ts`; `service/test/accounts.test.ts`
- Move: `service/src/settings/secret-box.ts` (and spec) → `service/src/accounts/`
- Modify: `schema.ts`, `admin.contract.ts`, `history.controller.ts`, `app.module.ts`
- Generated: `service/drizzle/0005_accounts.sql`

**Tables:**
- `accounts`: `id`, `customer_id` → `customers` `restrict`, `channel` (`email`, `push`), `provider` (`smtp`, `expo`), `name`, `settings` jsonb, `secret_sealed`, `key_mark`, `changed_at`, `created_at`; unique `(customer_id, channel, id)` and `(customer_id, lower(name))`; a check that provider and channel fit.
- `app_accounts`: `app`, `customer_id`, `channel`, `account_id`; primary key `(app, channel)`; `(customer_id, app)` → `apps` `restrict`; `(customer_id, channel, account_id)` → `accounts` `restrict`.
- `account_status`: `account_id` primary key → `accounts` `cascade`, `settings_at`, `unreadable_of` (the `changed_at` the worker couldn't open), `last_success_at`, `last_failure_at`, `failure_code`, `failing_since`, `rest_until`.

**Interfaces:**
- Consumes: Task 1's services, `By`, `NEVER`.
- Produces:

```ts
export type Sender<T> = { accountId: string; customerId: string; settingsAt: Date; value: T };
export type SenderState<T> = { state: 'on'; sender: Sender<T> } | { state: 'off' | 'paused' | 'unreadable' };
class AccountsService {
  mailFor(app: string, db?: Db): Promise<SenderState<EmailConfig>>;
  pushFor(app: string, db?: Db): Promise<SenderState<PushConfig>>;
  mailOf(accountId: string): Promise<SenderState<EmailConfig>>;   // for tests: never 'paused'
  pushOf(accountId: string): Promise<SenderState<PushConfig>>;    // for tests and receipts: never 'paused'
  add(by: By, customerId: string, body: PostAccount): Promise<{ id: string }>;
  change(by: By, customerId: string, id: string, body: PutAccount): Promise<void>;
  remove(by: By, customerId: string, id: string): Promise<void>;
  use(by: By, customerId: string, app: string, channel: AccountChannel, accountId: string | null): Promise<void>;
  resealAll(): Promise<void>;
}
```

- `Secret` becomes `{ name: 'mail-password'; account: string; host: string; user: string } | { name: 'expo-token'; account: string }`.
- `changed_at` is whole milliseconds and always later than the one before, so a `Date` compares exactly.

- [x] **Step 1: Write the failing tests.** Unit: `'a secret copied to another account does not open'`, `'keeps the password only for the same server, port and user'` (carry over every case of today's settings tests), `'a new Expo token needs no old one'`, `'the previous key still opens, and resealAll uses the new one'`, `'no account: off'`, `'a paused customer: paused, but a test still works'`. Database: `'refuses an app with another customer’s account, also with plain SQL'`, `'refuses a mail account for push, also with plain SQL'`, `'an account in use can not be removed'`, `'every route answers 404 for an account or app of another customer'` (loop over a table of routes; Task 3 adds those for tests), `'no answer holds a secret'` (search the bodies of all GET routes for the password and the token), `'refuses every route without notify:admin and every change from another origin'`.
- [x] **Step 2: Run them, see them fail.**
- [x] **Step 3: Implement** service, routes and history filter. State of an account: `unreadable` when `unreadable_of = changed_at`; results older than `changed_at` don't count (keep `resultsCount`'s rule).
- [x] **Step 4: Run all checks. Commit** `Accounts that belong to a customer`.

### Task 3: Send with the app's account

**Files:**
- Modify: `channels/push-queue.ts`, `channels/push.worker.ts`, `email/digest.worker.ts`, `events/fan-out.worker.ts`, `channel-tests/*`, `statistics/count.ts`, `count.worker.ts`, `schema.ts` (`deliveries.account_id` uuid null → `accounts` `set null`; `bell_status`: `app` primary key → `apps` `restrict`, the result columns; `worker_status`: `id` = 1, `seen_at`), harness
- Create: `service/src/channel-status/account-status.service.ts`, `bell-status.service.ts`, `worker-status.service.ts` (with the shared upsert in one place)
- Remove: `service/src/settings/`, `channel-status/channel-status.service.ts`, `channels.controller.ts`, `POST /admin/api/tests` and what only they use; tables `mail_settings`, `push_settings`, `channel_status`; `Config.push`, `Config.email`; the variables `NOTIFY_SMTP_HOST`, `_PORT`, `_USER`, `_PASSWORD`, `_FROM` and `NOTIFY_EXPO_ACCESS_TOKEN`. `NOTIFY_SMTP_SECURITY` accepts only `none`. In `admin/`: `overview/`, `settings/` and their browser tests; `App` keeps the header, the login handling and an empty Customers page
- Generated: `service/drizzle/0006_send_per_account.sql`
- Test: `push.test.ts`, `digest.test.ts`, `channel-status.test.ts`, `count.spec.ts`, `accounts.test.ts`

**Interfaces:**
- Produces: `AccountStatus.worked(accountId, settingsAt)`, `.failed(accountId, settingsAt, code)`, `.checkSecrets()` (sets or clears `unreadable_of`, once a minute with the heartbeat); `BellStatus.worked(app)`, `.failed(app, code)`; `WorkerStatus.beat()`, `.seenAt()`.
- `TestJob` becomes `{ logId: string; customerId: string; accountId: string }`. The worker looks the account up again and answers `channel-off` when it is gone or not that customer's.
- `startService(role, shared, expo, smtp, …)` keeps its parameters: with a fake Expo or mail server it adds an account to customer `Test` and both apps use it.

- [x] **Step 1: Write the failing tests:** `'two customers: each one’s push goes out with its own token, and each email through its own server'`; `'no account: nothing goes out through the other customer’s'`; `'a push sent before the app changed its account has its receipt asked for with the old token'`; `'one account with a refused token does not stop the other accounts’ receipts'`; `'the sweep marks nobody in an app without a working mail account, and they get their news once there is one'`; `'a paused customer: the bell fills, nothing is sent, and after resuming a digest still says it'`; `'counts each app by itself: one that fails does not stop the others'`; `'an old job’s result does not speak for a changed account'` (from today's tests); `'every test route answers 404 for another customer’s test'`; in `config.spec.ts` `'the worker does not start without its key, its address or the unsubscribe secret'`, naming all that are missing at once.
- [x] **Step 2: Run them, see them fail.**
- [x] **Step 3: Implement.** The account id is saved with each push when it is sent, and receipts are read per account. An account whose secret can't be opened is left out, and its receipts are asked again next time. `sweep()` goes app by app over those with email on. `countDays(db, today, app)` runs per app in its own transaction. Each of the three loops catches, logs and goes on, and fails its job at the end if any part failed.
- [x] **Step 4: Remove the old way.** Move the tests that say what a channel sends with to accounts, and keep what they check. Then search the repository for every removed name: only plans, ADRs, old migrations and texts that Task 6 changes may still have them.
- [x] **Step 5: Run all checks. Commit** `Each app sends with its customer's account`.

### Task 4: One customer can't slow down another

**Files:**
- Modify: `jobs/jobs.module.ts`, every `boss.send` and `boss.work` of `FAN_OUT`, `PUSH`, `DIGEST`, `CHANNEL_TEST`; `email/smtp.ts`; `account-status.service.ts`
- Create: `service/test/fairness.test.ts`

**Interfaces:**
- `ONE_BY_ONE` becomes `ONE_PER_CUSTOMER`: `batchSize: 1, localConcurrency: 4, groupConcurrency: 1`, the rest as today. Every job of these queues is sent with `group: { id: customerId }`.
- `Smtp` takes `{ answerMs, totalMs }`: 45 and 60 seconds for a digest, 20 and 25 for a test (the page waits 60). `within()` moves into it. Over the time: `mail-unreachable`, and the connection is closed.
- `AccountStatus.failed(accountId, settingsAt, code, { restAtMostSeconds?: number })` sets `rest_until = now() + least(restAtMostSeconds, greatest(30 s, now() - failing_since))`: 15 minutes for mail, 60 seconds for push. `worked()` and a changed account clear it. `AccountStatus.restReason(accountId, settingsAt): Promise<string | null>`, the failure's code while it rests.
- A rest only for an `SmtpError` with `mail-unreachable` or `mail-login-refused`, and an `ExpoError` with `retry`. Never for what Expo says of single messages.

- [x] **Step 1: Write the failing tests:** `'two customers with hanging mail servers and full queues: a third’s email and push arrive within 5 seconds'`; `'one customer never has two jobs of a queue at once, also with two workers'`; `'a resting account is not asked, and is asked again after the rest'` (move `rest_until` back in the database, don't wait); `'a test asks a resting account, and success ends the rest'`; `'a missing iPhone key does not rest the account: Android goes on'`; `'a mail server that never answers is given up after the total time'` (a short time in the test).
- [x] **Step 2: Run them, see them fail.**
- [x] **Step 3: Implement. A resting account's job throws** an error of its own that is logged as a warning without a stack.
- [x] **Step 4: Count the connections.** With four queues of four places plus the dead ones, a worker must stay within `DATABASE_POOL_MAX` 10 and pg-boss's 5: no code may wait for a second connection while it holds one. State in the report how this was checked.
- [x] **Step 5: Run all checks. Commit** `One customer's trouble stays with that customer`.

### Task 5: The Customers page

Look and layout: [mockup.html](customers/mockup.html), views `#customers`, `#customer` and `#connect`, without what later parts bring (numbers, people, Firebase, SMS). Reuse today's components and form logic; `ChannelForm`'s save, test, remove and focus behaviour stays.

**Files:**
- Create: `admin/src/customers/customers.tsx` (list, with what is broken on top), `customer.tsx` (accounts, apps, history), `account-form.tsx`, `smtp-fields.tsx`, `expo-fields.tsx`, `app-form.tsx`, `name-form.tsx`
- Modify: `admin/src/app.tsx`, `address.ts` (`/`, `/customers/<id>`, `/history`), `api.ts`, `words.ts`, `service/src/admin/page.ts` if it lists paths, `service/test/browser/admin-page.test.ts`
- Task 3 removed `admin/src/overview/`, `admin/src/settings/` and their browser tests. Take what is reused from `git show docs/customers-design:<path>`.

- [x] **Step 1: Write the failing browser tests:** `'add a customer, an app and a mail account, send a test, and choose the account for the app'`; `'a failing account is on top of the list, with its customer and what to do'`; `'a wrong field is marked and gets the focus, and what was typed stays'`; `'the login ends while a form is open: it stays, and signing in is offered'`; `'an account in use can not be removed, and the page says which apps use it'`; `'pausing asks first and says what stops'`; `'the worker does not answer a test: said after 60 seconds'`; `'the back button and a bookmarked customer work'`; `'no customers yet: says what to do first'`; axe and no sideways scrolling on every view at 390 and 1280 px, light and dark; everything by keyboard.
- [x] **Step 2: Run them, see them fail.**
- [x] **Step 3: Implement.** Before an app is added the page says that its name can't be changed later, and where the machine user's id comes from (`quarantine machine list --json`).
- [x] **Step 4: Compare each view with the mockup** at both widths with screenshots, and fix what differs without a reason.
- [x] **Step 5: Run all checks. Commit** `The Customers page`.

### Task 6: Documents and version 0.6.0

**Files:**
- Modify: `README.md`, `docs/ROADMAP.md` (the parts of the design replace A-4 to A-6), `.ai/project/profile.md` (sections 2, 3, 4 and 8), `service/.env.example`, the version in the four `package.json` files and the lock file
- Create: ADRs `0006-customers-inside-one-notify.md`, `0007-no-customer-column.md`, `0008-accounts-only-on-the-page.md` (replaces that part of 0005, which gets a line that says so)

- [x] **Step 1: Write them.** The README's set-up steps start with adding a customer.
- [x] **Step 2: The published client.** Build `packages/client` from tag `v0.5.0` in a folder outside the repository and run it against the new service: register types and keys, publish, publish again with the same key, delete a recipient. Write the commands and the answers in the report.
- [x] **Step 3: Run all checks and build the image. Commit** `Version 0.6.0`.

### Task 7: The platform

In QuarantineAl/platform, a worktree of its own from `main`.

**Files:** `apps/third-party/notify/compose.yaml`, `catalog.yaml` if it names a variable, `docs/site/guides/apps/notifications.md`, `tests/test_notify.sh`

- [ ] **Step 1: Write the failing assertions** in `tests/test_notify.sh`: no container gets `NOTIFY_PUBLISHERS`; the worker no longer reads `notify.env`; the pinned version is `0.6.0`.
- [ ] **Step 2: Implement.** The guide says: add a customer, add the app with its machine user's id, add its accounts. It has the steps for an installation that ran 0.5.0: stop notify's containers, empty its database, deploy, set up the page, restart the app's backend. "Change the key" still works with the worker's log lines.
- [ ] **Step 3: Run the repository's tests** (Homebrew's bash 5 first in `PATH`). **Commit** and open a draft that says it waits for the image.

## Not in this part

People and roles, the dashboard, retry, removing a customer (parts 2 and 3); the reset of dev and the release, which wait for the owner's yes.
