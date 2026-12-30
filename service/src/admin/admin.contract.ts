import { z } from 'zod';

// The page takes its types from this file too, and can't compile the
// service's code: import nothing of ours here (admin.contract.spec.ts).

// In every address of the page, and in jobs and history entries.
export const idSchema = z.uuid();

// GET /admin/api/me: who is signed in.
export interface MeView {
  email: string | null;
}

// GET /admin/api/history: what admins did, newest first, 20 at a time.
export const historyQuerySchema = z
  .object({
    // The `next` of the page before.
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
  email: string | null;
  action: string;
  object: string;
  // Null for what belongs to no customer. By its name today.
  customer: { id: string; name: string } | null;
  // The name of the customer, app or account at that time.
  subject: string | null;
  // Names of the changed fields.
  fields: string[];
}

export interface HistoryPage {
  entries: HistoryEntry[];
  // Null when there is nothing older.
  next: number | null;
}

// GET /admin/api/settings: what is saved here. Never a secret, not even how
// long it is.
export interface SettingsView {
  email: { saved: { host: string; port: number; user: string; from: string; changedAt: string } | null };
  push: { saved: { changedAt: string } | null };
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

// PUT /admin/api/settings/email. Without a password (or an empty one) the
// saved one stays.
export const putEmailSchema = mailAccountSchema.extend({ password: mailPasswordSchema.optional() }).strict();

export type PutEmail = z.infer<typeof putEmailSchema>;

// PUT /admin/api/settings/push.
export const putPushSchema = z.object({ accessToken: expoTokenSchema }).strict();

export type PutPush = z.infer<typeof putPushSchema>;

// POST /admin/api/tests: send me an email, or check the Expo token. The
// worker does it; its answer is at GET /admin/api/tests/<id> for an hour.
export const postTestSchema = z.object({ channel: z.enum(['email', 'push']) }).strict();

export type PostTest = z.infer<typeof postTestSchema>;

export interface TestAsked {
  id: string;
}

// `code`: null when it worked, otherwise one of the failure codes.
export type TestView = { state: 'waiting' } | { state: 'done'; code: string | null };

// GET /admin/api/channels: whether each channel works.
export type Channel = 'bell' | 'push' | 'email';
export type ChannelState = 'off' | 'untested' | 'working' | 'failing' | 'unreadable';

export interface ChannelView {
  channel: Channel;
  state: ChannelState;
  // Where its settings come from. Null for the bell, which has none.
  source: 'page' | 'variables' | null;
  // Whether it goes on with the variables when what is saved is removed.
  hasVariables: boolean;
  // The variable without which it can't be switched on.
  missing: string | null;
  // Only while it fails: the newest code, and since when.
  failure: { code: string; since: string } | null;
  lastSuccessAt: string | null;
}

export interface ChannelsView {
  // Null when no worker ever ran.
  workerSeenAt: string | null;
  channels: ChannelView[];
}

// GET /admin/api/customers: every customer with its apps and accounts, by
// name. Never a secret, not even how long it is.
export interface CustomersView {
  customers: CustomerView[];
}

export interface CustomerView {
  id: string;
  name: string;
  // Since when nothing is sent for it. Null: not paused.
  pausedAt: string | null;
  apps: AppView[];
  accounts: AccountView[];
}

export interface AppView {
  app: string;
  // The Zitadel id of the machine user that publishes for it.
  publisherId: string;
  // Whether it has sent its types.
  registered: boolean;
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
  // Null for Expo, which has only a secret, and when what is saved is damaged.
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

// POST /v1/events takes the same: events.contract.spec.ts keeps it as it is.
export const APP_NAME = /^[a-z][a-z0-9-]{0,62}$/;
export const appNameSchema = z.string().regex(APP_NAME, 'Small letters, digits and dashes, starting with a letter');
const publisherIdSchema = z.string().regex(/^[0-9]{1,30}$/, 'The id of a machine user (digits)');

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

export interface Added {
  id: string;
}
