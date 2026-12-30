# notify for several customers, part 2: people of a customer

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a customer's people sign in to notify's page as manager or viewer and see only their own organization, and the owner can remove a customer with everything that belongs to it.

**Architecture:** Zitadel says who someone is (`notify:admin` or `notify:member`), and the new table `members` says which customers they belong to and as what. The guard turns that into a scope and checks every route against it, before any of our code runs. A job removes a customer in small steps.

**Tech Stack:** what is there: NestJS 12, Drizzle, pg-boss 12.43, zod, nodemailer 10.6, React 19, Vitest, Playwright. Nothing new is installed.

**Spec:** [2026-12-30-customers-design.md](2026-12-30-customers-design.md), approved 2026-12-30: Roles, Keeping customers apart, Accounts (a public mail server), Personal data (removing).

## Global Constraints

- Read `.ai/instructions.md` and `.ai/project/profile.md` before each task. Never push to `main`, merge, or mark a pull request ready. No AI attribution in commits or pull requests.
- `/v1/*` and the packages' exports don't change. The service's tests of `/v1` pass unchanged.
- Dev has data now and keeps it: migrations add, and work on a database of 0.6.0 with rows in every table. New migrations only, made with `db:generate`; 0000 to 0007 are released. Every foreign key states its `on delete`.
- Never in an answer, a log or a trace: a password, a token, a person's address, a notification's text, params or link. The exceptions are the address of the login that asks, and on the page the addresses of a customer's own people and of who changed what. Ids may be logged.
- What someone may see comes from their token and `members`, never from the request. Another customer's thing answers 404 `not-found`, exactly like one that doesn't exist.
- Our own people appear to a customer as "notify's team", without id or address.
- Services throw `NotifyError`. Each table is read and written by its own module only; `retention` prunes and `removal` deletes across all.
- Text on the page: English, plain, no dashes as punctuation. Everything you tap is 44 px high or more.
- Comments: short, for someone new to the code, about why and not what.
- Commit after each task: tests, `npm run lint`, `format:check` and `typecheck` pass first.

## Decided while planning

1. **The guard adds the scope, not one class for all queries.** The design wanted one class that every query goes through. With each table owned by its module (ADR 0002) that class would read everybody's tables. Instead every page route says what it needs (`@Needs`), a route without it is refused, and the guard checks the customer in the address. What reaches the services is a `CustomerId` that only the guard's parameter can make, and lists take a `Scope`. So forgetting it doesn't compile or answers 403. The design's text is changed with it.
2. **A viewer sees names and states, not how an account logs in** (`smtp` is null for them), because it isn't needed to look at numbers.
3. **Refusals in the history** are written at most 10 times an hour per person. The log has all of them.
4. **Whether an account may be at a private address** is kept with it (`private_allowed`): true when the owner last chose its server, false when a manager did.
5. **Names of removed apps** stay in `retired_apps`, and nothing else of a removed customer.
6. **A person who is on no list** sees their own Zitadel id, to send to us. That is the easiest way for us to get it.
7. **Version 0.7.0.** 0.6.0 can be updated to it without losing anything.

## Review Focus

1. Someone holds `notify:admin` **and** is a member: they are the owner everywhere, also in the history. (Task 1)
2. Two managers remove or demote each other at the same moment: one manager is left. (Task 2)
3. A manager's mail server has two addresses, one public and one private, or its name changes after saving: nothing is ever sent to the private one. (Task 3)
4. A customer is removed while its fan-out, push and digest jobs run, and the worker is killed halfway: it goes on, and nothing is left. (Task 4)
5. Someone is taken off the list while their page is open: their next click says so, and an answer with old data doesn't stay on the screen. (Task 5)

## Pull requests

| PR | Tasks | Base |
|---|---|---|
| 1 | 1, 2 | `main` |
| 2 | 3, 4 | PR 1 |
| 3 | 5, 6 | PR 2 |
| 4, in QuarantineAl/platform | 7 | `main`, a draft until notify 0.7.0 is released |

## Shared types

In `service/src/auth/scope.ts`:

```ts
export type MemberRole = 'manager' | 'viewer';
// see: anyone of the customer. manage: its managers. own: only notify's owner.
export type Right = 'see' | 'manage' | 'own';
declare const checked: unique symbol;
// A customer that this login may use. Only the guard makes one.
export type CustomerId = string & { readonly [checked]: true };

export class Scope {
  static readonly everything: Scope;
  static of(memberships: { customerId: string; role: MemberRole }[]): Scope;
  readonly isOwner: boolean;
  allows(customerId: string, right: Right): boolean;
  // Null: all of them.
  readonly customerIds: readonly string[] | null;
  // For a query's where. No customers: nothing.
  within(column: PgColumn): SQL | undefined;
}
```

In `service/src/admin/admin.contract.ts` (no imports of ours, as today; each input has a strict zod schema beside it):

```ts
export type MemberRole = 'manager' | 'viewer';
export interface MeView {
  id: string;
  email: string | null;
  // The owner of notify: everything.
  owner: boolean;
  // Empty for the owner. By name.
  customers: { id: string; name: string; role: MemberRole }[];
}
export interface PersonView {
  // Zitadel's user id.
  id: string;
  // From their last visit. Null: never here yet, or not confirmed.
  email: string | null;
  role: MemberRole;
  seenAt: string | null;
}
export interface PostPerson { id: string; role: MemberRole }   // id: /^[0-9]{1,30}$/
export interface PatchPerson { role: MemberRole }
export interface PostRemoval { name: string }
```

`CustomerView` gains `people: PersonView[]` and `removing: boolean`; `AppView.publisherId` becomes `string | null` (null for members). `HistoryEntry.email` becomes `by: { team: true } | { team: false; email: string | null }` for a member, and for the owner `team` is true with the address: `by: { team: boolean; email: string | null }`, where a member's answer has `email: null` whenever `team` is true. It gains `refused: boolean`.

| Route (`/admin/api/…`) | Needs | Body | Answer |
|---|---|---|---|
| `GET me` | a login with either role | | `MeView` |
| `GET customers` | any scope | | `CustomersView`, only what is in the scope |
| `POST customers` | `own` | as today | as today |
| `PATCH customers/:id`, `POST customers/:id/apps` | `own` | as today | as today |
| `PATCH customers/:id/apps/:app` | `manage`; `publisherId` needs `own` | as today | as today |
| `POST`, `PUT`, `DELETE customers/:id/accounts…`, `POST …/tests`, `GET customers/:id/tests/:testId` | `manage` | as today | as today, or `private-address` |
| `POST customers/:id/people` | `own` | `PostPerson` | 204, or `already-there` |
| `PATCH`, `DELETE customers/:id/people/:personId` | `manage` | `PatchPerson` | 204, or `last-manager` (not for the owner) |
| `POST customers/:id/removal` | `own` | `PostRemoval` | 202, or `wrong-name` |
| `GET history?customer=&before=` | any scope | | `HistoryPage`, only what is in the scope |

A customer that is being removed is unknown to everyone but the owner, and takes no change.

---

### Task 1: Who may see what

**Files:**
- Create: `service/src/auth/scope.ts`, `scope.spec.ts`, `service/src/members/members.service.ts`, `members.module.ts`, `service/test/page-scope.test.ts`
- Modify: `auth/access.ts`, `auth/roles.ts`, `auth/auth.guard.ts`, `auth/admin-tokens.ts`, `auth/auth.module.ts`, `db/schema.ts`, every controller under `admin/api`, `customers.service.ts`, `accounts.service.ts`, `apps.service.ts`, `channel-tests.service.ts`, `admin-log.service.ts`, `history.service.ts`, `admin.contract.ts`, `.oxlintrc.json`, the page's `api.ts`, `words.ts` and `history.tsx` as far as the changed types need it
- Generated: `service/drizzle/0008_members.sql`

**Tables:**
- `members`: `customer_id` → `customers` `restrict`, `user_id` text, `role` text enum, `email` text null, `seen_at` timestamptz null, `added_at`; primary key `(customer_id, user_id)`; index `(user_id)`.
- `admin_log`: `by_team` boolean not null. Rows of before are the owner's: added with default true, and the default is dropped in the same migration. `result` gains the value `refused`.

**Interfaces:**
- Produces: `Scope`, `CustomerId`, `Needs(right: Right)`, the parameter decorator `CustomerOf()` (the checked `:id`), `CurrentScope()`; `Admin` gains `isOwner: boolean`.
- Produces: `MembersService.membershipsOf(userId: string): Promise<{ customerId: string; role: MemberRole }[]>`, `visited(admin: Admin): Promise<void>` (keeps the address and `seen_at` to the hour, called by `GET me`).
- Every service method that serves the page takes a `CustomerId` or a `Scope` in place of a `string`. What the worker and `/v1` call keeps its string and says in its comment that it isn't for the page.

- [x] **Step 1: Write the failing tests.** `scope.spec.ts`: `'the owner may do everything'`, `'a manager may see and manage their own customer and nothing else'`, `'a viewer may only see'`, `'no memberships: within() matches no row'`. `page-scope.test.ts` seeds two customers whose every value (names, app names, account names, host, user, from, people, history) contains `ALPHA` or `BETA`, and drives every route from one table `ROUTES: { method, path, body, needs }[]`:
  - `'every route of the page is in ROUTES'`: compares it with the routes Nest registered under `/admin/api`, so a new one without an entry fails.
  - For each route, as Alpha's manager and as Alpha's viewer with **Beta's** ids (customer, account, app, person, test): 404 with the same body as for an id that doesn't exist, apart from the request id, and Beta's rows are unchanged.
  - For each route, as Alpha's viewer with Alpha's ids: 403 `not-allowed` where it needs more than `see`; as Alpha's manager: 403 where it needs `own`.
  - `'no answer to Alpha contains BETA'`, over all `GET`s, with and without query parameters.
  - `'someone with notify:member on no list gets an empty list and no history'`, `'without either role: 403 role-needed'`, `'notify:admin wins when someone is a member too'`, `'a person taken off the list is refused at the next request'`, `'a customer sees what the owner did as the team, without id or address'`, `'a refusal is in the history, at most 10 an hour'`.
- [x] **Step 2: Run them, see them fail.**
- [x] **Step 3: Schema and migration.** `npm run db:generate -w notify-service -- --name members`. Check it on a database of 0.6.0 with a history: `old-database.test.ts` gets a case that 0.6.0's database is taken over with its rows.
- [x] **Step 4: Implement.** `@Allow('admin')` stays for "a login for the page". The guard: verify the token; `notify:admin` gives `Scope.everything`, `notify:member` gives `Scope.of(memberships)`, neither is 403 `role-needed`. Then the route's `@Needs`: none is 403; with `:id` in the path the scope must allow it (`see` missing → 404, more missing → 403 `not-allowed`); without `:id`, `own` needs the owner, and `see` leaves the narrowing to the `Scope` the service takes. The lint rule: no `drizzle-orm` and no `db/` import in `service/src/**/*.controller.ts` and `service/src/admin/`.
- [x] **Step 5: Run all tests.** Expected: all pass; tests of `/v1` unchanged.
- [x] **Step 6: Commit** `A customer's people see only their own organization`.

### Task 2: People of a customer

**Files:**
- Create: `service/src/admin/people.controller.ts`, `service/test/people.test.ts`
- Modify: `members.service.ts`, `customers.controller.ts` (the view), `admin-log.service.ts` (`object: 'person'`), `admin.contract.ts`, `page-scope.test.ts` (`ROUTES`)

**Interfaces:**
- Produces: `MembersService.add(by, customerId, { id, role })`, `changeRole(by, customerId, userId, role)`, `remove(by, customerId, userId)`, `listFor(scope: Scope): Promise<(PersonView & { customerId: string })[]>`.

- [x] **Step 1: Write the failing tests** in `people.test.ts`: `'the owner adds a person, who then sees the customer at the next request'`, `'refuses a person who is there already'`, `'a manager can not add people'`, `'a manager changes a role and removes a person'`, `'a manager can not remove or demote the last manager, also not themselves'`, `'the owner can remove the last manager'`, `'two managers who remove each other at once: one stays'` (two real transactions, one held open), `'a person of two customers sees both, each with its own role'`, `'the address appears after the first visit'`, `'each change is in the history, with the person’s address or id as its subject'`.
- [x] **Step 2: Run them, see them fail.**
- [x] **Step 3: Implement.** Lock the customer's row (`for update`) before counting managers.
- [x] **Step 4: Run all tests. Step 5: Commit** `The owner adds people to a customer, and its managers look after them`.

### Task 3: A customer's mail server must be public

**Files:**
- Create: `service/src/email/public-address.ts`, `public-address.spec.ts`
- Modify: `smtp.ts`, `accounts.service.ts`, `providers.ts`, `config.ts` (`EmailConfig`), `failures.ts`, `schema.ts`, `.ai/project/profile.md` (section 8, INSEC-06), `test/accounts.test.ts`, `test/channel-tests.test.ts`
- Generated: `service/drizzle/0009_private_addresses.sql`

**Interfaces:**
- Produces: `publicAddressOf(host: string, lookup?: Lookup): Promise<{ address: string; family: 4 | 6 }>`; throws `PrivateAddress` when **any** address of the name isn't public. `isPublic(address: string): boolean`.
- `EmailConfig` gains `privateAllowed: boolean`. `accounts` gains `private_allowed` boolean not null: true for the rows of today, and no default afterwards.
- Failure code `mail-address-private`: the account is down, and the page says what to do.

- [x] **Step 1: Write the failing tests.** `public-address.spec.ts`: a table of addresses that aren't public: 0.0.0.0, 10/8, 100.64/10, 127/8, 169.254/16, 172.16/12, 192.0.0/24, 192.0.2/24, 192.168/16, 198.18/15, 198.51.100/24, 203.0.113/24, 224/4, 240/4, 255.255.255.255, `::`, `::1`, `fc00::/7`, `fe80::/10`, `ff00::/8`, `2001:db8::/32`, and the same IPv4 ones inside `::ffff:`, `64:ff9b::/96`, `2002::/16`; and public ones, among them the first and last address next to each range. `'a name with one public and one private address is refused'`. In the service's tests: `'a manager can not save a mail server with a private address, by number or by name'` (400 `private-address` at `host`), `'the owner can'`, `'a manager who changes only the password keeps the owner’s private server'`, `'a manager who changes its server makes it public only'`, `'a name that turns private after saving is not connected to'` (a fake server that counts connections stays at 0), `'the certificate is checked against the name, not the number'`.
- [x] **Step 2: Run them, see them fail.**
- [x] **Step 3: Implement.** Use Node's `net.BlockList` with IANA's special-purpose registries. `Smtp` looks the name up once, checks it, and gives nodemailer that address as `host` with `tls.servername` set to the name (left out for a number). On saving, a name that can't be looked up is allowed: the worker checks again before each connection. `NOTIFY_SMTP_SECURITY=none` keeps working for the developer's own machine, with the owner's accounts.
- [x] **Step 4: Run all tests. Step 5: Commit** `A customer's own mail server must have a public address`.

### Task 4: Removing a customer

**Files:**
- Create: `service/src/removal/removal.service.ts`, `removal.worker.ts`, `removal.module.ts`, `service/test/removal.test.ts`
- Modify: `schema.ts`, `jobs.module.ts` (queue `remove-customer`), `customers.service.ts`, `customers.controller.ts`, `apps.service.ts`, `auth/publishers.ts`, `auth/app-tokens.ts`, `accounts.service.ts` (`isPaused`), `admin-log.service.ts`, `page-scope.test.ts`
- Generated: `service/drizzle/0010_removal.sql`

**Tables:**
- `customers`: `removing_since` timestamptz null.
- `retired_apps`: `app` text primary key, `retired_at`.

**Interfaces:**
- Produces: `CustomersService.askRemoval(by, id: CustomerId, name: string): Promise<void>`; `Removal.step(customerId: string): Promise<boolean>` (true while something is left).

- [x] **Step 1: Write the failing tests:** `'needs the exact name'`; `'from that moment its apps are refused'` (`/v1/events` 401, `/v1/me/*` 401, an unsubscribe link still says it worked, no push or email goes out, also for jobs that already waited); `'nothing is left in any table or job'`: the test asks the database's catalog for every table with a customer, an app or a job of ours, so that a new table is covered without a change here, and searches each for the marked values; `'the other customer has every row as before'`; `'goes on after the worker was killed halfway'`; `'a job that runs meanwhile can not bring rows back'`; `'one line stays in the history, and only the owner sees it'`; `'its apps’ names can not be used again'` (`app-taken`), `'its name and machine user can'`; `'10,000 notifications go in steps of 1,000, and another customer’s push goes out meanwhile'`.
- [x] **Step 2: Run them, see them fail.**
- [x] **Step 3: Implement.** The request sets `removing_since`, writes the history line and sends the job, in one transaction. The worker first deletes the customer's waiting jobs in every queue, waits for running ones, then deletes in steps of 1,000 rows per transaction, children first, and last the apps (their names go into `retired_apps`), the members, the accounts, the customer's history except that one line (now with no customer), and the customer. The job retries, and the worker looks once an hour for customers whose removal isn't done.
- [x] **Step 4: Run all tests. Step 5: Commit** `The owner can remove a customer with everything it has`.

### Task 5: The page for a customer's people

**Files:**
- Create: `admin/src/customers/people.tsx`, `person-form.tsx`, `remove-customer.tsx`, `admin/src/me.ts`
- Modify: `app.tsx`, `address.ts`, `api.ts`, `words.ts`, `customers.tsx`, `customer.tsx`, `account-form.tsx`, `app-form.tsx`, `history.tsx`, `styles.css`, `service/test/browser/admin-page.test.ts`, `service/test/support/page/`

Look: [customer.png](customers/customer.png), People on the right above History. [own.png](customers/own.png) for the frame of a customer's person, without Dashboard and Activity (part 3).

What each login sees:

| | Owner | Manager | Viewer |
|---|---|---|---|
| Navigation | Customers, History | Settings, History | Settings, History |
| `/` | All customers | Their customer. With several: a list to choose from | As a manager |
| Top right | address | customer's name, address | as a manager |
| Accounts, apps | everything | add, edit, test, choose; no *Add an app*, no machine user | names and states, no buttons |
| People | *Add*, change, remove | change, remove; below: "To add someone, write to notify's team." | the list |
| Name, pause, remove | yes | paused is said, no buttons | as a manager |

- [x] **Step 1: Write the failing browser tests,** each at 1280 and 375 px, light and dark, with the accessibility check: a manager's whole visit; a viewer's page has no button that changes something; a person of two customers changes between them; someone on no list reads "You are not on any customer's list yet" with their id and *Copy*; a person who is taken off the list while the page is open sees that at the next action, and the old content goes; the owner adds a person by id, with a hint where the id is; removing a customer asks for its name, says what is lost and that it can't be undone, and the list then says "Being removed"; the last manager's *Remove* isn't offered to a manager, with the reason.
- [x] **Step 2: Run them, see them fail. Step 3: Implement.** What may be done comes from `me`; the service refuses it anyway. **Step 4: Run all tests. Step 5: Commit** `Settings for a customer's own people`.

### Task 6: Documents and version

- [x] README: Roles, Adding people, Removing a customer (what stays: one line, and backups until they expire), the public mail server. `docs/ROADMAP.md`: CU-1 to CU-3 done, CU-4 built. The design: decision 1 above and what building changed. ADR 0009 for how customers are kept apart (guard, `@Needs`, `CustomerId`, lint rule, the route test). `.ai/project/profile.md`: new folders, INSEC-06.
- [x] Version 0.7.0 in all four packages. `npm run lint`, `format:check`, `typecheck`, all tests, the image. Commit `Documents and version 0.7.0`.

### Task 7: The platform (QuarantineAl/platform)

- [x] `catalog.yaml`: notify's version and the role `notify:member`. The guide `docs/site/guides/apps/notifications.md`: give a customer's person access (create them, verify the address, second factor, `quarantine user grant <email> notify notify:member`, their id from `quarantine user show <email> --json`, add them on the page), take it away (on the page at once; then the role), remove a customer. Its tests. A draft until 0.7.0 is released.
