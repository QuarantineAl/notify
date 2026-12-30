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
  // address, or their id when it wasn't known. Of a refused request: its
  // method and route.
  subject: string | null;
  // Names of the changed fields.
  fields: string[];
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
export const userIdSchema = z.string().regex(/^[0-9]{1,30}$/, 'The id of a person (digits)');

// POST /admin/api/customers/<id>/people.
export const postPersonSchema = z.object({ id: userIdSchema, role: memberRoleSchema }).strict();

export type PostPerson = z.infer<typeof postPersonSchema>;

// PATCH /admin/api/customers/<id>/people/<person>.
export const patchPersonSchema = z.object({ role: memberRoleSchema }).strict();

export type PatchPerson = z.infer<typeof patchPersonSchema>;

export interface Added {
  id: string;
}
