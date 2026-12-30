import { z } from 'zod';

// The page takes its types from this file too, and can't compile the
// service's code: import nothing of ours here (admin.contract.spec.ts).

// In every address of the page, and in jobs and history entries. In small
// letters, as the database writes it, so that ids can be compared.
export const idSchema = z.uuid().toLowerCase();

export type MemberRole = 'manager' | 'viewer';
const memberRoleSchema = z.enum(['manager', 'viewer']);

// GET /admin/api/me: who is signed in, and what they may use.
export interface MeView {
  // Zitadel's user id.
  id: string;
  email: string | null;
  // The owner of notify: everything.
  owner: boolean;
  // Empty for the owner. By name.
  customers: { id: string; name: string; role: MemberRole }[];
}

// GET /admin/api/history: what was done on the page, newest first, 20 at a
// time. A customer's people see what was done to it.
export const historyQuerySchema = z
  .object({
    // The `next` of the page before. It counts the entries of all customers,
    // so it shows a customer at most how much happens in total. Accepted.
    before: z
      .string()
      .regex(/^[1-9][0-9]{0,17}$/)
      .transform(Number)
      .optional(),
    // Only what was done to this customer.
    customer: idSchema.optional(),
  })
  .strict();

export type HistoryQuery = z.infer<typeof historyQuerySchema>;

export interface HistoryEntry {
  // In UTC.
  at: string;
  // `team`: notify's own people. A customer doesn't see their address, so it
  // is null then.
  by: { team: boolean; email: string | null };
  action: string;
  object: string;
  // Null for what belongs to no customer. By its name today.
  customer: { id: string; name: string } | null;
  // The name of the customer, app or account at that time. Of a person: their
  // address, or their id when it wasn't known; when someone was looked up only
  // the app. Of a refused request: its method and route.
  subject: string | null;
  // Names of the changed fields.
  fields: string[];
  // How many events were sent again or discarded. Null for everything else.
  number: number | null;
}

export interface HistoryPage {
  entries: HistoryEntry[];
  // Null when there is nothing older.
  next: number | null;
}

// A mail account, without its password.
export const mailAccountSchema = z.object({
  host: z.union([z.hostname().max(253), z.ipv6()], 'A host name or an IP address is needed'),
  port: z.literal([465, 587, 2525]),
  // Not blank, no control characters, and no half ones (Cs): the database
  // would change those, and the password is bound to the user.
  user: z
    .string()
    .max(320)
    .regex(/^(?=.*\S)[^\p{Cc}\p{Cs}]+$/u, 'A user name is needed'),
  from: z.email().max(320),
});
const mailPasswordSchema = z.string().max(1024);
const expoTokenSchema = z
  .string()
  .trim()
  .min(1)
  .max(500)
  // It is sent in a header, which takes no others.
  .regex(/^[!-~]*$/, 'Only letters, digits and signs, without spaces');

// POST /admin/api/customers/<id>/accounts/<account>/tests: send me an email,
// or check the Expo token. The worker does it; its answer is at
// GET /admin/api/customers/<id>/tests/<test> for an hour.
export interface TestAsked {
  id: string;
}

// `code`: null when it worked, otherwise one of the failure codes.
export type TestView = { state: 'waiting' } | { state: 'done'; code: string | null };

// GET /admin/api/customers: every customer with its apps and accounts, by
// name. Never a secret, not even how long it is.
export interface CustomersView {
  // Null when no worker ever ran.
  workerSeenAt: string | null;
  customers: CustomerView[];
}

export interface CustomerView {
  id: string;
  name: string;
  // Since when nothing is sent for it. Null: not paused.
  pausedAt: string | null;
  // It is being removed with all it has, and takes no change. Only the owner
  // still sees it then.
  removing: boolean;
  apps: AppView[];
  accounts: AccountView[];
  // By address, those without one last.
  people: PersonView[];
}

// Someone who may open the page for this customer.
export interface PersonView {
  // Zitadel's user id.
  id: string;
  // From their last visit. Null: never here yet, or not confirmed.
  email: string | null;
  role: MemberRole;
  // To the hour.
  seenAt: string | null;
}

export interface AppView {
  app: string;
  // The Zitadel id of the machine user that publishes for it. Null for a
  // customer's people.
  publisherId: string | null;
  // Whether it has sent its types.
  registered: boolean;
  // Whether its events reach the bell. `failure`: the newest code, and since
  // when.
  bell: { state: 'working' | 'failing'; failure: { code: string; since: string } | null };
  // The id of the account it sends with. Null: the channel is off.
  accounts: Record<AccountChannel, string | null>;
}

export type AccountChannel = 'email' | 'push';
export type AccountProvider = 'smtp' | 'expo';
export type AccountState = 'untested' | 'working' | 'failing' | 'unreadable';

export interface AccountView {
  id: string;
  channel: AccountChannel;
  provider: AccountProvider;
  name: string;
  // Null for Expo, which has only a secret, when what is saved is damaged, and
  // for a viewer, who doesn't need to know how an account logs in.
  smtp: { host: string; port: number; user: string; from: string } | null;
  changedAt: string;
  state: AccountState;
  // Only while it fails: the newest code, and since when.
  failure: { code: string; since: string } | null;
  lastSuccessAt: string | null;
  // The names of the apps that send with it, sorted.
  usedBy: string[];
}

// Of a customer or an account. The database takes no NUL and changes half
// characters.
const nameSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[^\p{Cc}\p{Cs}]*$/u, 'No control characters');

// POST /admin/api/customers.
export const postCustomerSchema = z.object({ name: nameSchema }).strict();

export type PostCustomer = z.infer<typeof postCustomerSchema>;

// PATCH /admin/api/customers/<id>.
export const patchCustomerSchema = z.object({ name: nameSchema.optional(), paused: z.boolean().optional() }).strict();

export type PatchCustomer = z.infer<typeof patchCustomerSchema>;

// POST /admin/api/customers/<id>/removal: removes the customer with all it has,
// for good. `name`: its exact name, so that nobody removes the wrong one.
export const postRemovalSchema = z.object({ name: z.string().max(200) }).strict();

export type PostRemoval = z.infer<typeof postRemovalSchema>;

// POST /v1/events takes the same: events.contract.spec.ts keeps it as it is.
export const APP_NAME = /^[a-z][a-z0-9-]{0,62}$/;
export const appNameSchema = z.string().regex(APP_NAME, 'Small letters, digits and dashes, starting with a letter');
const publisherIdSchema = z.string().regex(/^[0-9]{1,30}$/, 'The id of a machine user (digits)');

// PUT /v1/types takes the same.
export const TYPE_NAME = /^[a-z0-9]+([._-][a-z0-9]+)*$/;
const typeNameSchema = z.string().max(100).regex(TYPE_NAME, 'Not the name of a type');

export type Channel = 'push' | 'email';

// GET /admin/api/dashboard: the numbers of these days, today included. Days are
// in UTC.
export const dashboardQuerySchema = z
  .object({
    days: z
      .enum(['7', '30', '90'])
      .default('30')
      .transform((days) => Number(days) as 7 | 30 | 90),
    customer: idSchema.optional(),
    app: appNameSchema.optional(),
    channel: z.enum(['push', 'email']).optional(),
    // Only together with its app: two apps can have a type of the same name.
    type: typeNameSchema.optional(),
  })
  .strict()
  .refine(({ app, type }) => !type || app, { path: ['type'], message: 'A type needs its app' });

export type DashboardQuery = z.infer<typeof dashboardQuerySchema>;

// `sent`: Google, Apple or the mail server took it. `unanswered`: pushes that
// Expo took and has not answered for, so neither sent nor failed. `skipped`: no
// longer wanted when its turn came.
export interface Counts {
  sent: number;
  failed: number;
  skipped: number;
  unanswered: number;
}

// Only of what the reader may see, and nothing of a customer that is being
// removed.
export interface DashboardView {
  // When all apps were last counted. Null: never yet.
  countedAt: string | null;
  // For the filters, by name. `types`: of the chosen app, empty without one.
  choices: {
    customers: { id: string; name: string }[];
    apps: { app: string; customerId: string }[];
    types: string[];
  };
  // The worst first. They follow the filters. An account has no type, so the
  // type counts for events only.
  problems: Problem[];
  totals: {
    sent: number;
    failed: number;
    unanswered: number;
    // In the bell, whatever the channel.
    lines: number;
    read: number;
    // The full days of the period and as many before them. Null: no counts
    // that far back.
    compared: { sent: [now: number, before: number]; lines: [number, number]; read: [number, number] } | null;
    // Now, not in the period.
    waiting: { number: number; oldestSince: string | null };
  };
  // One entry for each day of the period, also for those with nothing. Without
  // the channels that the filters leave out.
  charts: { channel: Channel; days: { day: string; sent: number; failed: number }[] }[];
  // False when a type is chosen: a daily email holds several.
  emailCounted: boolean;
  // Most sent first. A channel that the filters leave out is all 0.
  table: {
    by: 'customer' | 'app' | 'type';
    rows: {
      // The customer's id, or the name of the app or type.
      key: string;
      name: string;
      push: Counts;
      // Null by type: a daily email holds several.
      email: Counts | null;
      // Of the chosen channels, and always the bell. Never by type: a type has
      // no account.
      failing: (Channel | 'bell')[];
    }[];
  };
}

export type Problem =
  // Null: no worker ever ran.
  | { kind: 'worker'; seenAt: string | null }
  | {
      kind: 'account';
      customerId: string;
      customerName: string;
      accountId: string;
      accountName: string;
      channel: Channel;
      // One of common/failures.ts, or `unknown`.
      code: string;
      since: string;
      // Those that send with it.
      apps: string[];
    }
  // Events that failed for good, and since when there is one.
  | { kind: 'events'; customerId: string; customerName: string; number: number; since: string };

// Where a page of a list ended: a time and an id (common/place.ts).
const PLACE = '[0-9]{1,18}_[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const placeSchema = z.string().regex(new RegExp(`^${PLACE}$`));
// With when its search began, and signed for it (lookups/signed-place.ts).
const signedPlaceSchema = z.string().regex(new RegExp(`^${PLACE}\\.[0-9]{1,15}\\.[\\w-]{43}$`));

// GET /admin/api/failed-events: events that could not be put in the bell,
// although it was tried for a while. The newest first, 50 at a time. They are
// kept 7 days.
export const failedEventsQuerySchema = z
  .object({
    customer: idSchema.optional(),
    app: appNameSchema.optional(),
    // Only together with its app, as on the dashboard.
    type: typeNameSchema.optional(),
    // The `next` of the page before.
    before: placeSchema.optional(),
  })
  .strict()
  .refine(({ app, type }) => !type || app, { path: ['type'], message: 'A type needs its app' });

export type FailedEventsQuery = z.infer<typeof failedEventsQuerySchema>;

// no-push: phones stay quiet, the bell and the daily email get it as usual.
// no: it was only for phones and is too old, so it can only be discarded.
export type Retry = 'yes' | 'no-push' | 'no';

export interface FailedEvent {
  // Of this failure. If it is sent again and fails again, it has another.
  id: string;
  customerId: string;
  app: string;
  type: string;
  people: number;
  publishedAt: string;
  failedAt: string;
  // One of common/failures.ts, never the saved error: that can hold names.
  code: string;
  // What a retry would do now, and once the event is more than an hour old
  // (common/retry.ts).
  retry: Retry;
  retryOnceOld: Retry;
}

export interface FailedEventsPage {
  events: FailedEvent[];
  // With these filters, on all pages.
  total: number;
  // Null when there is nothing older.
  next: string | null;
}

// POST /admin/api/customers/<id>/failed-events: sends them again, or deletes
// them for good. They may be of several apps of the customer.
export const postFailedEventsSchema = z
  .object({ action: z.enum(['retry', 'discard']), ids: z.array(idSchema).min(1).max(500) })
  .strict();

export type PostFailedEvents = z.infer<typeof postFailedEventsSchema>;

export interface FailedEventsDone {
  done: number;
  // Of those, for how many phones stay quiet, since they were too old.
  quiet: number;
  // Not there any more, never there, or something else is working on it at this
  // moment, and then it can still be there: the list shows which.
  gone: number;
  // They could not be sent again (`retry: 'no'`), and are still there.
  tooOld: number;
}

// The database takes no NUL and changes half characters.
const storedText = (max: number) =>
  z
    .string()
    .max(max)
    .regex(/^[^\p{Cc}\p{Cs}]*$/u, 'No control characters');

// POST /admin/api/customers/<id>/apps/<app>/lookups: what someone was sent in
// the last 30 days, the newest first, 50 at a time.
export const postLookupSchema = z
  .object({
    // Their id, or their email address in any case.
    person: storedText(320).min(1),
    // Only what is of this tenant, and '' what is of none. Phones have no
    // tenant. A push outside the bell from before 0.8.0 is then missing, since
    // its tenant was not kept.
    tenant: storedText(200).optional(),
    // The `next` of the page before. Without it, with one of another search, or
    // an hour after the first page, it is a new search, which the history
    // keeps, but not for whom.
    before: signedPlaceSchema.optional(),
  })
  .strict();

export type PostLookup = z.infer<typeof postLookupSchema>;

// What became of a push or an email, in the same words as Counts. `waiting`:
// it was not sent yet, and its code says why the last tries failed.
export type Outcome = keyof Counts | 'waiting';

export type LookupView =
  // notify holds nothing about them in this app.
  | { found: 'none' }
  // The address belongs to more than one. The last seen first, each once for
  // each tenant. At most 100, and then tenants are left out before people.
  | { found: 'several'; people: { id: string; tenant: string; seenAt: string }[] }
  | {
      found: 'one';
      id: string;
      // Whether notify knows where to send their emails.
      hasAddress: boolean;
      // As they are today, not when something was sent.
      phones: { platform: 'android' | 'ios'; seenAt: string }[];
      // Type '': all types.
      turnedOff: { tenant: string; type: string; channel: Channel }[];
      lines: PersonLine[];
      // Null when there is nothing older.
      next: string | null;
    };

// `code`: one of common/failures.ts, or `unknown`. Null: nothing failed.
export type PersonLine =
  | {
      kind: 'news';
      // Of the newest event on this line.
      at: string;
      // '': none, or a push outside the bell from before 0.8.0, when it was not
      // kept.
      tenant: string;
      type: string;
      // Null: it is not in the bell. It was a push only, or it was withdrawn.
      bell: 'read' | 'unread' | null;
      // One per phone. Empty: notify made none.
      pushes: { outcome: Outcome; code: string | null }[];
    }
  // A daily email.
  | { kind: 'email'; at: string; tenant: string; outcome: Outcome; code: string | null };

// POST /admin/api/customers/<id>/apps.
export const postAppSchema = z.object({ app: appNameSchema, publisherId: publisherIdSchema }).strict();

export type PostApp = z.infer<typeof postAppSchema>;

// PATCH /admin/api/customers/<id>/apps/<app>. An account's id chooses it,
// null switches the channel off.
export const patchAppSchema = z
  .object({
    publisherId: publisherIdSchema.optional(),
    accounts: z
      .object({ email: idSchema.nullable().optional(), push: idSchema.nullable().optional() })
      .strict()
      .optional(),
  })
  .strict();

export type PatchApp = z.infer<typeof patchAppSchema>;

const smtpAccountSchema = mailAccountSchema.extend({ provider: z.literal('smtp'), name: nameSchema });
const expoAccountSchema = z.object({ provider: z.literal('expo'), name: nameSchema });

// POST /admin/api/customers/<id>/accounts.
export const postAccountSchema = z.discriminatedUnion('provider', [
  smtpAccountSchema.extend({ password: mailPasswordSchema.min(1, 'The password is needed') }).strict(),
  expoAccountSchema.extend({ accessToken: expoTokenSchema }).strict(),
]);

export type PostAccount = z.infer<typeof postAccountSchema>;

// PUT /admin/api/customers/<id>/accounts/<account>. Without a secret (or
// with an empty password) the saved one stays, if it still fits.
export const putAccountSchema = z.discriminatedUnion('provider', [
  smtpAccountSchema.extend({ password: mailPasswordSchema.optional() }).strict(),
  expoAccountSchema.extend({ accessToken: expoTokenSchema.optional() }).strict(),
]);

export type PutAccount = z.infer<typeof putAccountSchema>;

// A person's id at Zitadel.
export const userIdSchema = z.string().regex(/^[0-9]{1,30}$/, 'An id has only digits');

// POST /admin/api/customers/<id>/people.
export const postPersonSchema = z.object({ id: userIdSchema, role: memberRoleSchema }).strict();

export type PostPerson = z.infer<typeof postPersonSchema>;

// PATCH /admin/api/customers/<id>/people/<person>.
export const patchPersonSchema = z.object({ role: memberRoleSchema }).strict();

export type PatchPerson = z.infer<typeof patchPersonSchema>;

export interface Added {
  id: string;
}
