# Admin page, part 1: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the owner signs in at `https://notify.<domain>`, enters the mail account and the Expo token, tests them, and they work without a restart.

**Architecture:** a third role, `ROLE=admin`, of the same image. It serves plain files (React, built by Vite) and `/admin/api/*`, and checks the login token itself. Settings are kept encrypted in Postgres. The worker reads them before each job, runs the tests, and records whether each channel works.

**Tech Stack:** what the service has (NestJS 12, Drizzle, pg-boss, jose, nodemailer, zod, Vitest). New: `vite` 8.4.6 and `@vitejs/plugin-react` 6.4.0 to build the page, React 19.3.1 in it, `playwright` 1.66.1 and `axe-core` 4.14.1 for its tests.

**Spec:** [2026-12-29-admin-page-design.md](2026-12-29-admin-page-design.md), approved 2026-12-29. Roadmap: A-1 (tasks 1 to 10), A-2 and A-3 (tasks 11 and 12).

## Global Constraints

- Read `.ai/instructions.md` and `.ai/project/profile.md` before each task. Never push to `main`, merge, or mark a pull request ready without the owner's yes. No AI attribution in commits or pull requests.
- `/v1/*` and the packages' exports don't change. Existing tests pass unedited, except the two named in Task 5.
- An installation that uses only the `NOTIFY_SMTP_*` and `NOTIFY_EXPO_ACCESS_TOKEN` variables, without `NOTIFY_SETTINGS_KEY`, works as before.
- Never in an answer, a log or a trace: a password, a token, a person's address, a notification's text, params or link. The exception is the admin's own address, to that admin and in the history.
- One new migration, made with `db:generate`. It only adds. No JSON columns.
- Services throw `NotifyError`. Each table is read and written by its own module only; `retention` prunes all, as today.
- Text on the page: English, plain, no dashes as punctuation. Everything you tap is 44 px high or more.
- CI runs on GitHub's runners only.
- Commit after each task: tests, `npm run lint`, `format:check` and `typecheck` pass first.

## Decided while planning

These go beyond the design's words, or change them a little.

1. **Removing a setting empties its row**, it doesn't delete it. The row's `changed_at` is what tells an old result from a new one, so a slow job that still used the old password can't mark the new one as failing.
2. **A test's result is the job's result in pg-boss**, not a column in `channel_status`. Two admins testing at once each get their own answer. In `admin_log` a test is recorded when it is asked for; rows are never changed.
3. **The Overview starts small:** the headline and the channels. What waits, failed events and failures by code come with part 2.
4. **`ROLE=all` needs `NOTIFY_SETTINGS_KEY` and `NOTIFY_PUBLIC_URL`**, since it runs the page too. It is for development and tests only.
5. **Expo's real answer to a wrong token is `AUTHENTICATION_ERROR`** (asked on 2026-12-29 with a made-up token and no ticket: 401, nothing sent). So the "Check it" button stays. The tests' fake Expo says `UNAUTHORIZED` today and changes to the real code.
6. **Browser tests use Vitest with the `playwright` library**, not a second test runner, so they can start the service with the harness that exists.

7. **`Config.publicUrl` is a field of its own** (built in Task 1): the page needs its address even without the unsubscribe secret, and `mailLinks` is null then.
8. **The worker gets `AdminLog` without `AdminModule`** (Task 7), so that it never serves the history.

9. **The mail password is bound to its server and user** too, not only to its name (Task 4): the api writes to the same database, and must not be able to send the password somewhere else.
10. **No mail or push connection is kept between jobs** (Task 5): nodemailer opens one per mail anyway.

11. **The Overview's buttons lead to their channel's part of Settings** (`/settings#push`): on a phone the token's field was far below the mail account (Task 9).

## Review Focus

1. The password field is left empty but the server, port or user changed: refused with a clear message, nothing saved. (Task 4)
2. A job that began with the old account ends after a new one was saved: the new one stays `untested`. (Task 6)
3. The login ends while the page is open: the page says so and offers to sign in, and what was typed stays. (Task 9)
4. The worker is down when a test is asked for: after 30 seconds the page says that the worker doesn't answer. (Task 9)
5. Email is switched off while a digest waits, then on again: the person still hears the news, once. (Task 5)

## Files

```text
service/src/
  config.ts                 + servesApi, works, servesAdmin; settings key; mail links apart from the mail account
  auth/roles.ts             hasRole(): one check of Zitadel's role claims (moved out of publishers.ts)
  auth/admin-tokens.ts      the login token -> Admin
  auth/auth.module.ts       forRole(): which kinds of caller this process knows
  common/failures.ts        every failure code and its sentence; no imports, the page uses it too
  settings/                 secret-box.ts, settings.service.ts, settings.controller.ts, settings.module.ts
  channel-status/           channel-state.ts (pure), channel-status.service.ts, heartbeat.worker.ts, controller, module
  channel-tests/            channel-tests.service.ts, .worker.ts, .controller.ts, module
  admin/                    admin.contract.ts (zod, all of /admin/api), admin-log.service.ts, history + me controllers, page.ts (files, headers), module
  statistics/               count.ts, count.worker.ts
admin/                      the page: index.html, vite.config.ts, src/{main,app,api}.tsx, src/ui/*, src/pages/{overview,settings}.tsx, src/styles.css
service/test/               admin-login, settings, channel-status, counts (*.test.ts); browser/admin-page.test.ts
```

## Pull requests

| PR | Tasks | After it |
|---|---|---|
| 1 | 1 to 3 | The admin role starts and lets the right people in. Nothing to see yet |
| 2 | 4 to 7 | Settings work over the API; the worker uses them |
| 3 | 8 | Counting begins |
| 4 | 9, 10 | The page, and release 0.5.0 |
| 5, 6 | 11, 12 | Platform release, then dev |

Each is a draft against `main`, stacked on the one before.

---

### Task 1: Roles are asked by name

**Files:** Modify `service/src/config.ts`, `main.ts`, `app.module.ts`, `jobs/jobs.module.ts`, `events/events.module.ts`, `config.spec.ts`, `.env.example`, `test/support/harness.ts`; Test `service/test/roles.test.ts`

**Interfaces — Produces:**

```ts
export type Role = 'api' | 'worker' | 'admin' | 'all';
export const servesApi: (role: Role) => boolean; // api, all
export const works: (role: Role) => boolean; // worker, all
export const servesAdmin: (role: Role) => boolean; // admin, all

// Config, changed fields:
settingsKeys: { current: string; previous: string | null } | null;
mailLinks: { publicUrl: string; unsubscribeSecret: string } | null; // null when either is missing
email: EmailConfig | null; // loses publicUrl
```

- [x] **Step 1: Write the failing tests.** In `config.spec.ts`: `it.each` over the four roles with the three answers above; `ROLE=admin` without `NOTIFY_SETTINGS_KEY` throws `/NOTIFY_SETTINGS_KEY/`, without `NOTIFY_PUBLIC_URL` throws `/NOTIFY_PUBLIC_URL/`, without the `OIDC_*` throws; `ROLE=worker` without the key gives `settingsKeys: null`; `NOTIFY_SMTP_HOST` set without `NOTIFY_PUBLIC_URL` still throws, as today. In `roles.test.ts`, start `admin` beside the others on one database:

```ts
it('the admin role serves its health check and nothing else of /v1', async () => {
  expect((await call(admin.url, 'GET', '/v1/health')).status).toBe(200);
  expect((await call(admin.url, 'GET', '/v1/me/count')).status).toBe(404);
  expect((await call(admin.url, 'POST', '/v1/events', { body: {} })).status).toBe(404);
});
it('the admin role works no jobs', async () => {
  // publish through the api while only the admin role runs beside it
  expect(await jobState(eventId)).toBe('created');
});
```

- [x] **Step 2: Run them.** `npx vitest run --project unit src/config.spec.ts` and `TEST_DATABASE_URL=… npx vitest run --project db test/roles.test.ts` (in `service/`). Expected: FAIL, `Invalid settings: ROLE`.
- [x] **Step 3: Implement.** `NOTIFY_SETTINGS_KEY` and `NOTIFY_SETTINGS_KEY_PREVIOUS`: `z.string().min(32).optional()`. Replace every `role === …` and `role !== …` in `service/src` with the three functions (`grep -rn "role [!=]== '" src` finds none afterwards). `.env.example` lists the two variables with fake values. The harness gives every role a random key and its own URL as `publicUrl`.
- [x] **Step 4: Run all of `npm test` and `npm run test:db`.** Expected: PASS.
- [x] **Step 5: Commit** `Ask what a role does instead of which role it isn't`.

### Task 2: The login is checked

**Files:** Create `service/src/auth/roles.ts`, `auth/admin-tokens.ts`; Modify `auth/access.ts`, `auth/auth.guard.ts`, `auth/auth.module.ts`, `auth/publishers.ts`, `app.module.ts`; Create `admin/admin.module.ts`, `admin/me.controller.ts`, `admin/admin.contract.ts`; Test `service/test/admin-login.test.ts`

**Interfaces — Produces:**

```ts
export const ADMIN_ROLE = 'notify:admin';
export interface Admin { id: string; email: string | null } // email only when email_verified is true
export function hasRole(claims: Record<string, unknown>, projectId: string, role: string): boolean;
export class AdminTokens { verify(token: string): Promise<{ admin: Admin; allowed: boolean } | null> }
export type Access = 'publisher' | 'person' | 'admin' | 'public';
export const CurrentAdmin: ParameterDecorator; // the Admin
// GET /admin/api/me -> { email: string | null }
```

`AuthModule.forRole(role)` provides only the checks this process needs. A route whose check isn't there is refused.

- [x] **Step 1: Give `FakeZitadel` signing keys.** It answers `GET /oauth/v2/keys`, and `loginToken(id, { roles, email, emailVerified, audience, expiresIn, key })` signs an RS256 token with `iss`, `aud: [clientId, projectId]`, `azp: clientId`.
- [x] **Step 2: Write the failing tests** against `GET /admin/api/me`:

| Token | Answer |
|---|---|
| none; garbage; expired; another `aud`; another issuer; signed with an unknown key; `alg: none`; HS256 signed with the public key; `azp` of another client | 401 `unauthorized` |
| valid, without the role; a machine user with `notify:publish` | 403 `admin-role-needed` |
| valid, with `notify:admin` | 200, `{ email }`, `Cache-Control: no-store` |
| the same, only in `X-Forwarded-Email` or `X-Notify-Token` | 401 |

And for a changing request, with a probe route in the test: another `Origin`, no `Origin`, or a body that isn't JSON gives 403 `wrong-origin`; the page's own origin and JSON passes. A 403 for a missing role logs the Zitadel id and the request id, and no address.

- [x] **Step 3: Run them.** `npx vitest run --project db test/admin-login.test.ts`. Expected: FAIL, 404.
- [x] **Step 4: Implement.** `jwtVerify` with `createRemoteJWKSet` on `${issuer}/oauth/v2/keys` (timeout 5 s), `algorithms: ['RS256']`, `issuer`, `audience: clientId`, `requiredClaims: ['sub', 'exp', 'iat']`, `clockTolerance: '30s'`; `azp`, when present, must be `clientId`. If the keys can't be fetched the request is refused and an error logged. The origin rule sits in the guard, for `admin` routes and every method but GET and HEAD; the allowed origin is that of `mailLinks.publicUrl`. The request id is `X-Request-Id` when it matches `/^[\w-]{1,64}$/`, otherwise a new UUID.
- [x] **Step 5: Run `npm run test:db`.** Expected: PASS, the publisher tests included.
- [x] **Step 6: Commit** `Let people with notify:admin in`.

### Task 3: Tables and the history

**Files:** Modify `service/src/db/schema.ts`, `events/events.service.ts`, `retention/retention.ts` and its spec; Create `service/drizzle/0003_admin_page.sql` (generated), `service/src/admin/admin-log.service.ts`, `admin/history.controller.ts`; Test `service/src/admin/admin-log.service.spec.ts`

**Interfaces — Produces:** the tables

| Table | Columns |
|---|---|
| `mail_settings` | `id` (always 1, checked), `host`, `port`, `login_user`, `from_address`, `password_sealed`, `key_mark`, `changed_at` not null. The first six are all null or all set (checked) |
| `push_settings` | `id` (always 1, checked), `token_sealed`, `key_mark` (both or neither), `changed_at` not null |
| `channel_status` | `channel` key (`bell`, `push`, `email`), `seen_at`, `variables` boolean, `missing` text, `unreadable` boolean, `settings_at` not null, `last_success_at`, `last_failure_at`, `failure_code`, `failing_since` |
| `admin_log` | `id` uuid, `seq` identity, `at`, `admin_id`, `admin_email`, `action`, `object`, `fields` text[], `result`, `request_id`; index on (`admin_id`, `at`) |
| `daily_counts` | `day` date, `app`, `type` (`''` for email), `channel` (`event`, `bell`, `push`, `email`), `outcome`, `number`; key on the first five |
| `idempotency_keys` | + `type` text null, `recipients` integer null |

```ts
export type AdminAction = 'saved' | 'removed' | 'tested';
export class AdminLog {
  add(db: Db, entry: { admin: Admin; action: AdminAction; object: 'email' | 'push'; fields?: string[]; requestId: string }): Promise<{ id: string }>;
  list(before: number | null): Promise<HistoryPage>; // 20 at a time
  testsSince(db: Db, adminId: string, minutes: number): Promise<number>;
  adminEmail(id: string): Promise<string | null>; // for the test job
}
// GET /admin/api/history?before=<seq> -> { entries: { at, email, action, object, fields }[], next: number | null }
```

`result` is `ok` in part 1; part 2 adds other actions and results.

- [x] **Step 1: Write the failing tests** (PGlite): 25 entries come as 20 and 5, newest first, no gap or repeat when one is added between the two requests; `prune` removes a log row of 366 days and a count of 14 months, and keeps 364 days and 12 months; a published event stores its `type` and the number of distinct recipients.
- [x] **Step 2: Run them.** `npm test -w notify-service`. Expected: FAIL.
- [x] **Step 3: Implement**, then `npm run db:generate -w notify-service -- --name admin_page`. Read the SQL: only `CREATE` and `ADD COLUMN`.
- [x] **Step 4: Run `npm test` and `npm run test:db`.** Expected: PASS.
- [x] **Step 5: Commit** `Tables for the admin page, and its history`.

### Task 4: Settings are saved, encrypted

**Files:** Create `service/src/settings/{secret-box,settings.service,settings.controller,settings.module}.ts`; Modify `admin/admin.contract.ts`; Test `settings/secret-box.spec.ts`, `service/test/settings.test.ts`

**Interfaces — Consumes:** `AdminLog.add`, `CurrentAdmin`. **Produces:**

```ts
export class SecretBox {
  constructor(keys: Config['settingsKeys']);
  seal(name: 'mail-password' | 'expo-token', plain: string): { sealed: string; keyMark: string };
  open(name: 'mail-password' | 'expo-token', sealed: string, keyMark: string): string | null;
  isCurrent(keyMark: string): boolean;
}
export type Effective<T> = { settingsAt: Date } & (
  | { state: 'on'; source: 'page' | 'variables'; value: T }
  | { state: 'off'; missing: string | null }
  | { state: 'unreadable' }
);
export class SettingsService {
  mail(db?: Db): Promise<Effective<EmailConfig>>; // `db`: inside a transaction, that transaction's
  push(db?: Db): Promise<Effective<PushConfig>>;
  resealAll(): Promise<void>; // at the worker's start
}
```

`settingsAt` is the row's `changed_at`, or 1970-01-01 without a row. A saved mail account without `mailLinks` is `off`, with `missing: 'NOTIFY_PUBLIC_URL'` or `'NOTIFY_UNSUBSCRIBE_SECRET'`.

| Request | Body | Answer |
|---|---|---|
| `GET /admin/api/settings` | | `{ email: { saved: { host, port, user, from, changedAt } \| null }, push: { saved: { changedAt } \| null } }` |
| `PUT /admin/api/settings/email` | `{ host, port: 465 \| 587 \| 2525, user, from, password? }`, strict | 204 |
| `PUT /admin/api/settings/push` | `{ accessToken }`, strict | 204 |
| `DELETE /admin/api/settings/email` and `/push` | `{}` | 204 |

- [x] **Step 1: Write the failing tests.** `secret-box.spec.ts`: opens what it sealed; two seals of one text differ; null for another key, a changed byte, or the other name; opens with the previous key and says it isn't current. `settings.test.ts`:

```ts
it.each(['host', 'port', 'user'])('wants the password again when the %s changes', async (field) => {
  expect(await put({ ...saved, [field]: other[field] })).toMatchObject({ status: 422, body: { code: 'password-needed' } });
  expect(await get()).toEqual(before);
});
```

  And: saving without a password the first time is `password-needed`; changing only `from` keeps the password; port 25 is 400; a saved password is in no answer, no log line and not in the table as text; the history names the changed fields and no values; removing gives `saved: null` and keeps the row; after a key change with `NOTIFY_SETTINGS_KEY_PREVIOUS` the worker's start seals again and the old key can go; without any fitting key `mail()` is `unreadable`, also when variables are set.

- [x] **Step 2: Run them.** Expected: FAIL.
- [x] **Step 3: Implement.** AES-256-GCM, key by HKDF-SHA-256 from the variable (info `notify settings`), 12 random bytes as nonce, the name as additional data, stored as `base64url(nonce + tag + text)`. The key's mark: the first 8 hex characters of the SHA-256 of the variable. Saving: one transaction, the row locked, the change and its history row together. An unreadable password counts as missing, so it is asked for.
- [x] **Step 4: Run them.** Expected: PASS.
- [x] **Step 5: Commit** `Save the mail account and the Expo token, encrypted`.

### Task 5: The worker uses the settings

**Files:** Modify `service/src/email/digest.worker.ts`, `email/smtp.ts`, `channels/push.worker.ts`, `channels/push-queue.ts`, `channels/expo.ts`; Create `common/failures.ts`; Test `service/test/{digest,push,settings}.test.ts`

**Interfaces — Consumes:** `SettingsService`. **Produces:**

```ts
// common/failures.ts, the one list
export const FAILURES: Record<string, { meaning: string; channelDown: boolean }>;
export function failureMeaning(code: string): string; // a sentence for unknown codes too
// email/smtp.ts
export class SmtpError extends Error { readonly code: string } // a code of FAILURES
export class Smtp { constructor(config: EmailConfig, publicUrl: string, answerTimeoutMs?: number) } // default 600_000
// Email.unsubscribeUrl becomes optional: a test has none
```

The codes and their sentences:

| Code | Channel down | Meaning |
|---|---|---|
| `mail-login-refused` | yes | The mail server refused the user or the password. Enter them again. |
| `mail-unreachable` | yes | The mail server can't be reached. Check its name and port. |
| `mail-refused` | yes | The mail server refused the email. Check the sender address and the account's limits. |
| `no-such-address` | no | The mail server says this address does not exist. |
| `AUTHENTICATION_ERROR`, `UNAUTHORIZED` | yes | Expo refused the access token. Enter a new one. |
| `InvalidCredentials`, `MismatchSenderId` | yes | Expo can't reach Google or Apple for this app. Check the app's keys at Expo. |
| `DeviceNotRegistered` | no | The app was removed from the phone. notify has forgotten the phone, nothing to do. |
| `MessageTooBig`, `MessageRateExceeded` | no | Too long; too many to one phone. |
| `unreachable`, `http-5xx` | yes | Expo doesn't answer. notify tries again by itself. |
| `gave-up` | no | It was tried until the attempts ran out. |

An unknown code gets "notify does not know this code. Look it up in the worker's log." The column "Channel down" decides for one phone's or one address's result. When Expo or the mail server refuses the whole request, the channel is down whatever the code.

nodemailer's codes: `EAUTH` is `mail-login-refused`; `EPROTOCOL`, `ECONNECTION`, `ESOCKET`, `ETIMEDOUT`, `EDNS` and `ETLS` are `mail-unreachable`; the rest `mail-refused`.

- [x] **Step 1: Write the failing tests.**
  - An account saved on the page while the worker runs is used by the next digest, with no restart. The same for the token and the next push. The page's account wins over the variables.
  - Email off: a sweep makes no digest and moves no mark. A digest that waits when it is switched off ends `skipped`, with `digest_seq` as before and `digest_at` null. Switched on again, the person gets one email with that news.
  - Push off: an event makes no delivery; one that waits ends `skipped`.
  - The first failed attempt saves its code while the row is still `pending`, and the code stays when the attempts run out.
  - A changed row counts from the next job on.
- [x] **Step 2: Run them.** Expected: FAIL.
- [x] **Step 3: Implement.** Both workers always register their queues and schedules. Each job asks `SettingsService` once. `PushQueue.add` asks with the transaction's own `db`: a second connection inside a transaction could use up the pool. `giveUp` keeps a code that is there and writes `gave-up` only when there is none. Switching off reuses `giveUp`'s way of giving the mark back, with `digest_at` null.
- [x] **Step 4: Change two existing tests to the real code**, since each has one refused attempt before it gives up: `push.test.ts` "says so when the retries run out" expects `DOWN`, `digest.test.ts` "says it the next day" expects `mail-refused`. `FakeExpo` answers a wrong token with `AUTHENTICATION_ERROR`.
- [x] **Step 5: Run `npm run test:db`.** Expected: PASS.
- [x] **Step 6: Commit** `Use the settings from the page, without a restart`.

### Task 6: Whether each channel works

**Files:** Create `service/src/channel-status/*`; Modify both workers, `events/fan-out.worker.ts`; Test `channel-status/channel-state.spec.ts`, `service/test/channel-status.test.ts`

**Interfaces — Produces:**

```ts
export type Channel = 'bell' | 'push' | 'email';
export type ChannelState = 'off' | 'untested' | 'working' | 'failing' | 'unreadable';
export function channelState(row: StatusRow | null, saved: { changedAt: Date; present: boolean } | null): ChannelState; // pure
export class ChannelStatus {
  worked(channel: Channel, settingsAt: Date): Promise<void>;
  failed(channel: Channel, settingsAt: Date, code: string): Promise<void>; // the caller asks FAILURES first, see Task 5
  beat(): Promise<void>; // every minute: seen_at, variables, missing, unreadable
}
// GET /admin/api/channels -> { workerSeenAt: string | null, channels: { channel, state, source: 'page' | 'variables' | null,
//   missing: string | null, failure: { code, since } | null, lastSuccessAt: string | null }[] }
```

- [x] **Step 1: Write the failing tests.** `channelState`, a table of cases: no row and nothing saved is `off`; saved a moment ago with an older status is `untested`; success then failure is `failing` since the first failure of the row; failure then success is `working`; removed with variables set is `untested`; `unreadable` wins. In `channel-status.test.ts`: a refused login makes email `failing` with `mail-login-refused`, and two more failures don't move `since`; saving again makes it `untested`; **a result that comes with an older `settingsAt` changes nothing**; one dead phone doesn't make push `failing`; ten successes in a minute write the row once; a fan-out that fails for the last time makes the bell `failing`, and the next event `working`.
- [x] **Step 2: Run them.** Expected: FAIL.
- [x] **Step 3: Implement.** One upsert each, with the rule in its `where`: ignore an older `settings_at`; a newer one starts afresh; a success writes only if the last is a minute old or the channel was failing. The fan-out worker asks pg-boss for `includeMetadata` and reports a failure only at `retryCount >= retryLimit`. The bell's `settingsAt` is always 1970-01-01. The heartbeat is a timer in the worker (60 s, and once at start), stopped on shutdown. A status that can't be written is logged and never fails the job.
- [x] **Step 4: Run them.** Expected: PASS.
- [x] **Step 5: Commit** `Know whether the bell, push and email work`.

### Task 7: Tests from the page

**Files:** Create `service/src/channel-tests/*`; Modify `jobs/jobs.module.ts`, `channels/expo.ts`; Test `service/test/settings.test.ts`

**Interfaces — Produces:**

```ts
export const CHANNEL_TEST = 'channel-test'; // retryLimit 0, expireInSeconds 60, notify true
interface TestJob { logId: string; channel: 'email' | 'push' }
export class ExpoPush { check(): Promise<void> } // getReceipts for one made-up id; throws ExpoError
// POST /admin/api/tests { channel } -> 202 { id }
// GET  /admin/api/tests/<id>        -> { state: 'waiting' } | { state: 'done', code: string | null }
```

- [x] **Step 1: Write the failing tests.** The email test goes to the admin's own confirmed address and nobody else, says `This is a test from notify.`, and gives `code: null`; a wrong password gives `mail-login-refused`; an admin without a confirmed address gets 422 `no-confirmed-address`; the push check sends no message (`FakeExpo.requests` stays empty) and gives `AUTHENTICATION_ERROR` for a wrong token; a channel that is off gives 422 `channel-off`; the sixth test within ten minutes gives 422 `too-many-tests`, also when six are asked for at once; another admin's test id gives 404; the job's data holds no address; a test that works makes the channel `working`.
- [x] **Step 2: Run them.** Expected: FAIL.
- [x] **Step 3: Implement.** Asking writes the history row and sends the job in one transaction, after `pg_advisory_xact_lock` on the admin's id for the limit. The job's id is the history row's id; the handler returns `{ code }` and never throws for a refused test, so `getJobById` holds the answer. The mail connection for a test waits 20 s at most.
- [x] **Step 4: Run them.** Expected: PASS.
- [x] **Step 5: Write the test over all answers.** Fill every table with marked values (`SECRET-…` for password, token, text, param, link, another person's address), call every `/admin/api` route, and expect no answer or log line to contain `SECRET-`. Expected: PASS.
- [x] **Step 6: Commit** `Test the mail account and the Expo token from the page`.

### Task 8: Counting

**Files:** Create `service/src/statistics/{count,count.worker}.ts`; Modify `jobs/jobs.module.ts`, `app.module.ts`; Test `statistics/count.spec.ts`

**Interfaces — Produces:** `export async function countDays(db: Db, today: Date): Promise<void>`, run in one transaction by the job `count-days` (`7 * * * *`, UTC).

What is counted, for the events of the last eight days (today and the seven before, UTC):

| `channel` | `outcome` | From |
|---|---|---|
| `event` | `events`, `people` | `idempotency_keys`: rows, sum of `recipients` |
| `bell` | `lines`, `read` | `notifications`, by their event's day |
| `push` | `delivered`, `failed`, `skipped`, `sent` | `deliveries`, by their event's day |
| `email` | `sent`, `failed`, `skipped` | `digests`, by their own day, `type` `''` |

A push has no type of its own: it comes from `idempotency_keys`, whose id is the event's id. Rows that are `pending` aren't counted. Events from before this release have no `type` and are left out.

- [x] **Step 1: Write the failing tests** (PGlite), with exact expected rows: one event for three people, two read, two phones of which one failed; counting twice gives the same; a delivery that arrives a day later moves from `sent` to `delivered`; a day nine days back stays as it was, even when its rows are gone; an event at 23:59 and one at 00:01 UTC fall on two days; a deleted account leaves the last eight days.
- [x] **Step 2: Run them.** Expected: FAIL.
- [x] **Step 3: Implement**: delete those days, then one `insert … select` per row of the table above.
- [x] **Step 4: Run them.** Expected: PASS.
- [x] **Step 5: Commit** `Count each day before its rows are deleted`.

### Task 9: The page

**Files:** Create the workspace `admin/`; Create `service/src/admin/page.ts`; Modify root `package.json` (workspaces), `app.setup.ts`, `.github/workflows/ci.yml`; Test `service/test/browser/admin-page.test.ts`, `service/vitest.config.ts` (project `browser`; the `db` project must exclude `test/browser/`), `service/package.json` and root (`test:browser`), `admin/src/api.spec.ts`

**Interfaces — Consumes:** the types of `service/src/admin/admin.contract.ts` (as `import type`, so no zod reaches the browser) and `service/src/common/failures.ts`. **Produces:** `admin/dist`, served at `/` by `ROLE=admin`.

- [x] **Step 1: Do the dependency check** (`.ai/rules/08-security/dependency-security.md`) for `vite`, `@vitejs/plugin-react`, `playwright` (MIT, MIT, Apache-2.0) and `axe-core` (MPL-2.0, tests only) and write the result in the pull request. All are `devDependencies`.
- [x] **Step 2: Write the failing browser tests**, at 375 px and 1280 px, light and dark, signed in through an `Authorization` header set by the test:
  - Settings: fill the form with the keyboard only, save, see "Saved", ask for a test, see "The test email was sent to …", and the history shows both.
  - Changing the server without the password shows the message at the password field and moves the focus there.
  - The worker isn't running: after 30 s (a shorter limit in the test) "The worker does not answer. The test may still arrive."
  - The API answers 401: "Your login has ended" with a link to `/oauth2/start?rd=/settings`; the typed values are still there.
  - Overview: "Everything is working", "Push is failing" with its sentence and the button "Replace the token", and "The worker does not answer" when it wasn't seen for 5 minutes.
  - *Remove* asks first. A working button is disabled and says so. Both pages have a loading, an empty and an error state. Times are in the reader's time zone.
  - Without a confirmed address in the login, the test button is off and says why.
  - On every page and state: `axe-core` finds nothing, no sideways scrolling, every control 44 px high, nothing in the console, and no request leaves the page's own origin.
- [x] **Step 3: Run them.** `npm run build -w notify-admin && npx vitest run --project browser`. Expected: FAIL.
- [x] **Step 4: Implement the page** after the [mockups](admin-page/mockup.html): their colors, sizes and words, but none of their code. Components: `Button`, `Field`, `List`, `State`, `Notice`, `Icon` (Tabler paths, with its license text beside them). Addresses `/` and `/settings`, by the browser's history, without a router package. The menu shows only the pages that exist. Password and token fields: `type="password"`, `autocomplete="new-password"`, emptied after saving. "Sign out" goes to `/oauth2/sign_out`.
- [x] **Step 5: Implement `page.ts`.** Files under `/assets` are cached for a year, `index.html` is `no-cache`, `/admin/api` is `no-store`. Headers on every answer: `Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`. `ROLE=api` and `worker` serve none of it (a line in `roles.test.ts`).
- [x] **Step 6: Add a CI job** `browser` beside `checks`, so the two run at the same time: Postgres, `npx playwright install --with-deps chromium`, build, `test:browser`.
- [x] **Step 7: Run them, then look at the pages** beside the mockups at 320, 375, 768 and 1280 px. Expected: PASS.
- [x] **Step 8: Commit** `The admin page: overview and settings`.

### Task 10: Image, documents, release 0.5.0

**Files:** Modify `service/Dockerfile`, `.dockerignore`, `README.md`, `docs/ROADMAP.md`, `.ai/project/profile.md`, the three `package.json` versions, `.github/workflows/ci.yml`

- [x] **Step 1: Build the page in the image's `build` stage** (its `package.json` is needed before `npm ci`, and `--workspace notify-admin`) and copy only `admin/dist` to `/app/admin/dist`. In CI, start the image as `admin` too and expect 200 from `/v1/health` and from `/`, and no `vite` or `react` folder in its `node_modules`.
- [x] **Step 2: Write the README part**: the role, its variables, the login proxy it needs, changing the key, and the design's rule that a type's name alone must never tell a secret. Update the profile: stack, folders, commands, ADR 0005.
- [x] **Step 3: Run everything** (`npm test`, `test:db`, `test:browser`, lint, format, typecheck, image build). Expected: PASS.
- [x] **Step 4: Commit** `Release 0.5.0`. The tag comes after the owner's merge.

### Task 11: The platform (QuarantineAl/platform, own pull request)

**Files:** `apps/third-party/notify/compose.yaml`, `catalog.yaml`, `tests/test_notify.sh`, `docs/site/guides/apps/notifications.md`

- [x] **Step 1: Extend `tests/test_notify.sh`**, failing first: `notify-admin` has no Traefik labels and no ports; only `notify-admin` and `notify-worker` get `NOTIFY_SETTINGS_KEY`; the proxy's router doesn't take `/v1/unsubscribe`; `notify-api` still has no `edge` route besides that one.
- [x] **Step 2: Add `notify-admin`**: `ROLE=admin`, `DATABASE_POOL_MAX: 3`, `OIDC_*`, `NOTIFY_PUBLIC_URL`, the key, `mem_limit: 256m`, networks `edge` (to reach Zitadel's keys) and `db`, hardened like the worker.
- [x] **Step 3: Add `oauth2-proxy-notify`** like `oauth2-proxy-vpn-ui`, with `OAUTH2_PROXY_PASS_AUTHORIZATION_HEADER: "true"` (the login token as `Authorization: Bearer`), `OAUTH2_PROXY_COOKIE_EXPIRE: 12h`, its own `NOTIFY_COOKIE_SECRET` (the other pages share one, and changing that would sign everyone out everywhere), upstream `http://notify-admin:3000`, router ``Host(`notify.${DOMAIN}`)`` with a lower priority than `notify-unsubscribe`.
- [x] **Step 4: Catalog:** role `notify:admin`; generated secrets `settings_key` / `NOTIFY_SETTINGS_KEY` (`hex32`) and `cookie_secret` / `NOTIFY_COOKIE_SECRET` (`alnum32`, as oauth2-proxy takes 16, 24 or 32 bytes); `db_connection_limit: 38` with the sum in its comment (the page adds its pool of 3 and pg-boss's 3); notify 0.5.0. Check first what is left of `max_connections` on dev and prod. (Checked on dev only: 41 of 200 used. Prod is to be checked before notify goes there.)
- [x] **Step 5: The guide:** giving the role (`quarantine user grant <email> notify notify:admin`), a second factor in Zitadel for those people, entering the mail account, changing the key, ending all sessions.
- [x] **Step 6: Run the platform's tests; open the pull request.** Merge and release only on the owner's yes.

### Task 12: On dev (QuarantineAl/platform-quarantine)

- [x] **Step 1: Check notify's Zitadel application on dev** has "User Info inside ID Token" and roles in the ID token on. The platform sets them only when it creates an application, not later. Check too that an ID token lives 12 hours there: a shorter one ends the login on the page earlier than the proxy's.
- [x] **Step 2: Take the core release** by a pin pull request, deploy on the owner's yes. The first start leaves the new generated secret in `secrets.sops.yaml` on the host: commit it by a pull request, never on the host.
- [x] **Step 3: The owner** gives themself the role, signs in, enters the mail account and presses *Send me a test*. Nobody else types the password.
- [ ] **Step 4: Check what "done" means:** the test email arrives; a daily email goes out with no restart; the bell and push work as before; `/v1/unsubscribe` opens without a login; `/` without a login goes to Zitadel; someone without the role is refused; the day's counts match a count by hand. (2026-12-30: all seen but two. No daily email has gone out yet, and push was refused with `InvalidCredentials` for an iPhone simulator, because Expo has no Apple keys for the app.)
- [ ] **Step 5: Move the Expo token to the page**, then take it out of `environments/dev/apps/notify.sops.env` by a pull request, so it is in one place.
- [x] **Step 6: Tick A-1 to A-3 in the roadmap.**
