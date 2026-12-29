import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  index,
  jsonb,
  pgSequence,
  pgTable,
  primaryKey,
  text,
  timestamp,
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

// One row per app, created the first time it registers types or keys.
export const apps = pgTable('apps', {
  app: text('app').primaryKey(),
  defaultLocale: text('default_locale').notNull().default('en'),
  // Public keys of the app's ForwardAuth tokens (PUT /v1/keys).
  publicKeys: jsonb('public_keys').$type<JWK[]>().notNull().default([]),
  // Null for an app that sends no emails.
  email: jsonb('email').$type<AppEmail>(),
  ...timestamps,
});

export interface TypeChannels {
  inApp: boolean;
  email: false | 'immediate' | 'digest';
  push: boolean;
}

export const eventTypes = pgTable(
  'event_types',
  {
    app: text('app').notNull(),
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
    app: text('app').notNull(),
    key: text('key').notNull(),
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
    app: text('app').notNull(),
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
    app: text('app').notNull(),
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
    app: text('app').notNull(),
    recipient: text('recipient').notNull(),
    channel: text('channel', { enum: ['push'] }).notNull(),
    token: text('token').notNull(),
    // sent: Expo took it. delivered: Google or Apple took it. skipped: no
    // longer wanted when its turn came, or the type has no push text.
    status: text('status', { enum: ['pending', 'sent', 'delivered', 'failed', 'skipped'] })
      .notNull()
      .default('pending'),
    error: text('error'),
    // Expo's ticket, to ask for the receipt.
    providerId: text('provider_id'),
    ...timestamps,
  },
  (t) => [
    // An event reaches a phone once.
    uniqueIndex('deliveries_event_token').on(t.eventId, t.channel, t.token),
    // Those whose receipt is still to be read.
    index('deliveries_sent')
      .on(t.id)
      .where(sql`${t.status} = 'sent'`),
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
    app: text('app').notNull(),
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
    app: text('app').notNull(),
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
    app: text('app').notNull(),
    tenant: text('tenant').notNull().default(''),
    recipient: text('recipient').notNull(),
    afterSeq: bigint('after_seq', { mode: 'number' }).notNull(),
    uptoSeq: bigint('upto_seq', { mode: 'number' }).notNull(),
    // skipped: nothing was left to say when its turn came.
    status: text('status', { enum: ['pending', 'sent', 'failed', 'skipped'] })
      .notNull()
      .default('pending'),
    error: text('error'),
    ...timestamps,
  },
  (t) => [index('digests_created_at').on(t.createdAt), index('digests_recipient').on(t.app, t.recipient)],
);

export const schema = {
  apps,
  eventTypes,
  idempotencyKeys,
  notificationSeq,
  notifications,
  devices,
  deliveries,
  emailAddresses,
  preferences,
  digests,
};
