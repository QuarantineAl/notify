import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgSequence,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type { JWK } from 'jose';
import type { ParamsSchema } from '../apps/params-schema.js';
import type { TemplatesByLocale } from '../apps/templates.js';
import type { AppEmail } from '../apps/apps.contract.js';

// The design's *Data* section. Its table for contacts (people without an
// account) comes when an app needs it.

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
};

// An organization that uses notify. Not a tenant: that is a business inside
// one app.
export const customers = pgTable(
  'customers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    // Since when nothing is sent for it. Null: not paused.
    pausedAt: timestamp('paused_at', { withTimezone: true }),
    // Since when it is being removed, with all it has (removal/). Never taken
    // back. Null: it isn't.
    removingSince: timestamp('removing_since', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [uniqueIndex('customers_name').on(sql`lower(${t.name})`)],
);

// The people of a customer who may open the page. Zitadel says who someone is,
// this table whose they are. Read at every request.
export const members = pgTable(
  'members',
  {
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict' }),
    // Zitadel's user id.
    userId: text('user_id').notNull(),
    role: text('role', { enum: ['manager', 'viewer'] }).notNull(),
    // From their last visit. Null: never here yet, or not confirmed.
    email: text('email'),
    // To the hour.
    seenAt: timestamp('seen_at', { withTimezone: true }),
    addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.customerId, t.userId] }), index('members_user').on(t.userId)],
);

// One row per app, added on the admin page before the app's first deploy.
export const apps = pgTable(
  'apps',
  {
    app: text('app').primaryKey(),
    // Whose app it is, for good. No default: every app has a customer.
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict' }),
    // The Zitadel id of the machine user that publishes for it, and for no
    // other app.
    publisherId: text('publisher_id').notNull(),
    defaultLocale: text('default_locale').notNull().default('en'),
    // Public keys of the app's ForwardAuth tokens (PUT /v1/keys).
    publicKeys: jsonb('public_keys').$type<JWK[]>().notNull().default([]),
    // Null for an app that sends no emails.
    email: jsonb('email').$type<AppEmail>(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('apps_publisher').on(t.publisherId),
    // Lets another table name an app together with its customer, so that the
    // database refuses a mix-up.
    uniqueIndex('apps_customer_app').on(t.customerId, t.app),
  ],
);

// The names of apps that were removed. They are never used again: an old
// unsubscribe link carries the name and would act on the new app.
export const retiredApps = pgTable('retired_apps', {
  app: text('app').primaryKey(),
  retiredAt: timestamp('retired_at', { withTimezone: true }).notNull().defaultNow(),
});

// Compared exactly with JavaScript's dates, which have no microseconds.
const inMilliseconds = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });

// What a customer sends with: a mail server, or an account at Expo. The
// secret is kept encrypted (secret-box.ts).
export const accounts = pgTable(
  'accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict' }),
    channel: text('channel', { enum: ['email', 'push'] }).notNull(),
    provider: text('provider', { enum: ['smtp', 'expo'] }).notNull(),
    name: text('name').notNull(),
    // Differs by provider, so providers.ts checks it on every write and read.
    settings: jsonb('settings').$type<Record<string, unknown>>().notNull(),
    secretSealed: text('secret_sealed').notNull(),
    // Says which key sealed the secret.
    keyMark: text('key_mark').notNull(),
    // Whether the server may have a private address: only when it had one as
    // notify's owner saved it.
    privateAllowed: boolean('private_allowed').notNull(),
    // Says which settings a result is of. Always later than the one before.
    changedAt: inMilliseconds('changed_at').notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // For app_accounts. A constraint and not an index: migrations make those
    // too late for a foreign key.
    unique('accounts_customer_channel_id').on(t.customerId, t.channel, t.id),
    uniqueIndex('accounts_name').on(t.customerId, sql`lower(${t.name})`),
    check('accounts_provider', sql`(${t.channel}, ${t.provider}) in (('email', 'smtp'), ('push', 'expo'))`),
  ],
);

// Which account an app sends with. No row: the channel is off. It names the
// customer and channel too, so that the database refuses another customer's
// account, or a mail account for push.
export const appAccounts = pgTable(
  'app_accounts',
  {
    app: text('app').notNull(),
    customerId: uuid('customer_id').notNull(),
    channel: text('channel', { enum: ['email', 'push'] }).notNull(),
    accountId: uuid('account_id').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.app, t.channel] }),
    foreignKey({
      name: 'app_accounts_app',
      columns: [t.customerId, t.app],
      foreignColumns: [apps.customerId, apps.app],
    }).onDelete('restrict'),
    foreignKey({
      name: 'app_accounts_account',
      columns: [t.customerId, t.channel, t.accountId],
      foreignColumns: [accounts.customerId, accounts.channel, accounts.id],
    }).onDelete('restrict'),
    index('app_accounts_account_id').on(t.accountId),
  ],
);

// How something is doing, as the worker last saw it.
const results = {
  lastSuccessAt: timestamp('last_success_at', { withTimezone: true }),
  lastFailureAt: timestamp('last_failure_at', { withTimezone: true }),
  failureCode: text('failure_code'),
  failingSince: timestamp('failing_since', { withTimezone: true }),
};

export const accountStatus = pgTable('account_status', {
  accountId: uuid('account_id')
    .primaryKey()
    .references(() => accounts.id, { onDelete: 'cascade' }),
  // The account's changed_at when these results were made.
  settingsAt: inMilliseconds('settings_at').notNull(),
  // The changed_at whose secret the worker could not open.
  unreadableOf: inMilliseconds('unreadable_of'),
  ...results,
  // Not asked again before this.
  restUntil: timestamp('rest_until', { withTimezone: true }),
});

// Whether an app's events reach the bell.
export const bellStatus = pgTable('bell_status', {
  app: text('app')
    .primaryKey()
    .references(() => apps.app, { onDelete: 'restrict' }),
  ...results,
});

// When a worker last said that it runs, and last counted: one row.
export const workerStatus = pgTable(
  'worker_status',
  {
    id: integer('id').primaryKey().default(1),
    seenAt: timestamp('seen_at', { withTimezone: true }).notNull(),
    // When all apps were last counted for the statistics. Null: never yet.
    countedAt: timestamp('counted_at', { withTimezone: true }),
  },
  (t) => [check('worker_status_one_row', sql`${t.id} = 1`)],
);

// The app a row belongs to. Such a row has no customer of its own: an app
// belongs to one for good.
const ofApp = () =>
  text('app')
    .notNull()
    .references(() => apps.app, { onDelete: 'restrict' });

export interface TypeChannels {
  inApp: boolean;
  email: false | 'immediate' | 'digest';
  push: boolean;
}

export const eventTypes = pgTable(
  'event_types',
  {
    app: ofApp(),
    type: text('type').notNull(),
    paramsSchema: jsonb('params_schema').$type<ParamsSchema>().notNull(),
    templates: jsonb('templates').$type<TemplatesByLocale>().notNull(),
    channels: jsonb('channels').$type<TypeChannels>().notNull(),
    // Params a push may show: push text is on the lock screen (design,
    // Phones in detail).
    pushParams: jsonb('push_params').$type<string[]>().notNull().default([]),
    // With a collapse key, a recipient gets the key once, for as long as the
    // line is kept (90 or 180 days, or until the account is deleted).
    once: boolean('once').notNull().default(false),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.app, t.type] })],
);

// The same event never lands twice: unique per app. Its id is the event's
// id on every notification it makes, and its seq says which of two events
// came later. Pruned after 30 days.
export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    seq: bigint('seq', { mode: 'number' }).notNull().generatedAlwaysAsIdentity(),
    app: ofApp(),
    key: text('key').notNull(),
    // The event's type, and how many people it is for.
    type: text('type').notNull(),
    recipients: integer('recipients').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('idempotency_keys_app_key').on(t.app, t.key),
    index('idempotency_keys_created_at').on(t.createdAt),
  ],
);

// Gives each new or collapsed notification a place in its recipient's list.
// The list's cursor and the stream's event ids are this number.
export const notificationSeq = pgSequence('notification_seq');

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    seq: bigint('seq', { mode: 'number' })
      .notNull()
      .default(sql`nextval('notification_seq')`),
    eventId: uuid('event_id').notNull(),
    // The event's seq: a collapse key's line only ever moves to a newer
    // event, whatever order the jobs run in.
    eventSeq: bigint('event_seq', { mode: 'number' }).notNull(),
    app: ofApp(),
    // '' for apps without tenants, so the unique keys below need no
    // expression for null.
    tenant: text('tenant').notNull().default(''),
    recipient: text('recipient').notNull(),
    type: text('type').notNull(),
    href: text('href').notNull(),
    params: jsonb('params').$type<Record<string, unknown>>().notNull(),
    collapseKey: text('collapse_key'),
    // Goes in the email digest while it is unread.
    digest: boolean('digest').notNull().default(false),
    readAt: timestamp('read_at', { withTimezone: true }),
    // Unlike updated_at, stays when more news joins an unread line.
    unreadSince: timestamp('unread_since', { withTimezone: true }).notNull().defaultNow(),
    ...timestamps,
  },
  (t) => [
    // A retried fan-out batch adds nothing.
    uniqueIndex('notifications_event_recipient').on(t.eventId, t.recipient),
    // One line per recipient and collapse key.
    uniqueIndex('notifications_collapse')
      .on(t.app, t.tenant, t.recipient, t.collapseKey)
      .where(sql`${t.collapseKey} is not null`),
    uniqueIndex('notifications_seq').on(t.seq),
    // The list, newest first, and the stream's "after this id".
    index('notifications_list').on(t.app, t.tenant, t.recipient, t.seq),
    // The unread count.
    index('notifications_unread')
      .on(t.app, t.tenant, t.recipient)
      .where(sql`${t.readAt} is null`),
    // What a digest may still have to say.
    index('notifications_digest')
      .on(t.app, t.tenant, t.recipient, t.seq)
      .where(sql`${t.digest} and ${t.readAt} is null`),
    // Account deletion.
    index('notifications_recipient').on(t.app, t.recipient),
  ],
);

// A person's phones, one row per installation of an app.
export const devices = pgTable(
  'devices',
  {
    app: ofApp(),
    // Made by the app when it is installed.
    id: uuid('id').notNull(),
    recipient: text('recipient').notNull(),
    // Expo's push token.
    token: text('token').notNull(),
    platform: text('platform', { enum: ['android', 'ios'] }).notNull(),
    locale: text('locale'),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.app, t.id] }),
    uniqueIndex('devices_token').on(t.app, t.token),
    index('devices_recipient').on(t.app, t.recipient),
  ],
);

// One event to one phone, and what became of it. pg-boss counts the
// attempts. Kept 30 days.
export const deliveries = pgTable(
  'deliveries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    eventId: uuid('event_id').notNull(),
    // Null when the event isn't in the bell.
    notificationId: uuid('notification_id'),
    app: ofApp(),
    // The event's. Null: not known, from before 0.8.0.
    tenant: text('tenant'),
    recipient: text('recipient').notNull(),
    channel: text('channel', { enum: ['push'] }).notNull(),
    token: text('token').notNull(),
    // sent: Expo took it. delivered: Google or Apple took it. skipped: no
    // longer wanted when its turn came, pushes were off by then, or the type
    // has no push text.
    status: text('status', { enum: ['pending', 'sent', 'delivered', 'failed', 'skipped'] })
      .notNull()
      .default('pending'),
    error: text('error'),
    // Expo's ticket, to ask for the receipt, and the account it was sent
    // with: only that one can ask. Null until then, and once it is removed.
    providerId: text('provider_id'),
    accountId: uuid('account_id').references(() => accounts.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (t) => [
    // An event reaches a phone once.
    uniqueIndex('deliveries_event_token').on(t.eventId, t.channel, t.token),
    // Those whose receipt is still to be read, by account.
    index('deliveries_sent')
      .on(t.accountId, t.id)
      .where(sql`${t.status} = 'sent'`),
    // All of an account, for when it is removed.
    index('deliveries_account')
      .on(t.accountId)
      .where(sql`${t.accountId} is not null`),
    index('deliveries_created_at').on(t.createdAt),
    // Account deletion.
    index('deliveries_recipient').on(t.app, t.recipient),
  ],
);

// Where a person's emails go: the confirmed address and the language of
// their last visit, from their app's token. One row per person and tenant.
export const emailAddresses = pgTable(
  'email_addresses',
  {
    app: ofApp(),
    tenant: text('tenant').notNull().default(''),
    recipient: text('recipient').notNull(),
    email: text('email').notNull(),
    locale: text('locale'),
    // The last digest, and the newest notification it covered. It starts at
    // the newest one there was, so nobody is sent old news.
    digestAt: timestamp('digest_at', { withTimezone: true }),
    digestSeq: bigint('digest_seq', { mode: 'number' }).notNull(),
    // To the day: an address nobody used for half a year is deleted.
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.app, t.tenant, t.recipient] })],
);

// What a person turned off (or on again). No row: on.
export const preferences = pgTable(
  'preferences',
  {
    app: ofApp(),
    tenant: text('tenant').notNull().default(''),
    recipient: text('recipient').notNull(),
    // '' for all types.
    type: text('type').notNull().default(''),
    channel: text('channel', { enum: ['email', 'push'] }).notNull(),
    enabled: boolean('enabled').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.app, t.tenant, t.recipient, t.type, t.channel] })],
);

// One email to one person: the unread ones after `after_seq`, up to
// `upto_seq`. Kept 30 days.
export const digests = pgTable(
  'digests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    app: ofApp(),
    tenant: text('tenant').notNull().default(''),
    recipient: text('recipient').notNull(),
    afterSeq: bigint('after_seq', { mode: 'number' }).notNull(),
    uptoSeq: bigint('upto_seq', { mode: 'number' }).notNull(),
    // skipped: nothing was left to say when its turn came, or emails were
    // off by then.
    status: text('status', { enum: ['pending', 'sent', 'failed', 'skipped'] })
      .notNull()
      .default('pending'),
    error: text('error'),
    ...timestamps,
  },
  (t) => [index('digests_created_at').on(t.createdAt), index('digests_recipient').on(t.app, t.recipient)],
);

// The history of what was done on the page, and refused there. Rows are only
// added, and deleted after a year.
export const adminLog = pgTable(
  'admin_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // The order of the history, and its cursor.
    seq: bigint('seq', { mode: 'number' }).notNull().generatedAlwaysAsIdentity(),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
    // Zitadel's user id.
    adminId: text('admin_id').notNull(),
    adminEmail: text('admin_email'),
    // Whether it was one of notify's own people. A customer sees those as the
    // team, without the id or address.
    byTeam: boolean('by_team').notNull(),
    action: text('action').notNull(),
    object: text('object').notNull(),
    // Null for what belongs to no customer.
    customerId: uuid('customer_id').references(() => customers.id, { onDelete: 'restrict' }),
    // The name of the customer, app or account at that time; of a person, their
    // address or id; of events, and when someone was looked up, the app.
    subject: text('subject'),
    // Names of the changed fields, never their values.
    fields: text('fields').array().notNull().default([]),
    // How many events were sent again or discarded. Null for everything else.
    number: integer('number'),
    result: text('result', { enum: ['ok', 'refused'] }).notNull(),
    requestId: text('request_id').notNull(),
  },
  (t) => [index('admin_log_admin').on(t.adminId, t.at), index('admin_log_customer').on(t.customerId, t.seq)],
);

// Numbers per day (UTC), with no people in them. Kept 13 months.
export const dailyCounts = pgTable(
  'daily_counts',
  {
    day: date('day').notNull(),
    app: ofApp(),
    // '' for email: a digest holds several types.
    type: text('type').notNull(),
    channel: text('channel', { enum: ['event', 'bell', 'push', 'email'] }).notNull(),
    outcome: text('outcome').notNull(),
    number: integer('number').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.day, t.app, t.type, t.channel, t.outcome] }),
    // The primary key starts with the day, so it doesn't help to find an app.
    index('daily_counts_app').on(t.app, t.day),
  ],
);

export const schema = {
  customers,
  members,
  apps,
  retiredApps,
  accounts,
  appAccounts,
  accountStatus,
  bellStatus,
  workerStatus,
  eventTypes,
  idempotencyKeys,
  notificationSeq,
  notifications,
  devices,
  deliveries,
  emailAddresses,
  preferences,
  digests,
  adminLog,
  dailyCounts,
};
