import { sql } from 'drizzle-orm';
import {
  bigserial,
  index,
  integer,
  jsonb,
  type PgDatabase,
  type PgQueryResultHKT,
  pgTable,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import type { Channels, NotifyEvent, Recipient, TypeMap } from './contract.js';

// The app's outbox: add this table to the app's Drizzle schema and generate
// a migration for it. Events are written in the same transaction as the
// change that caused them, so none is lost when notify is down, and the
// app's action never fails because of a notification (design, Outbox).
export const notifyOutbox = pgTable(
  'notify_outbox',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    event: jsonb('event').$type<NotifyEvent>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
    // Set while a relay is sending the row, so two relays never send it at
    // the same time; a relay that dies leaves it to the next after this.
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    // notify refused it for good (a bad type or params): kept for a person
    // to look at, never sent again.
    failedAt: timestamp('failed_at', { withTimezone: true }),
    lastError: text('last_error'),
  },
  (t) => [
    index('notify_outbox_pending')
      .on(t.nextAttemptAt)
      .where(sql`${t.sentAt} is null and ${t.failedAt} is null`),
  ],
);

// Any Drizzle Postgres database or transaction.
export type AnyPgDatabase = PgDatabase<PgQueryResultHKT, Record<string, unknown>>;

export interface EventInput<Types extends TypeMap, Type extends keyof Types & string> {
  type: Type;
  params: Types[Type];
  recipients: Recipient[];
  idempotencyKey: string;
  collapseKey?: string;
  href: string;
  tenant?: string | null;
  channels?: Channels;
  traceparent?: string;
}

export interface Outbox<Types extends TypeMap> {
  // Call inside the transaction that makes the change. The same key twice
  // is written once.
  enqueue<Type extends keyof Types & string>(db: AnyPgDatabase, event: EventInput<Types, Type>): Promise<void>;
}

// A typed outbox for one app: `type` and `params` are checked against the
// app's own list of types at compile time.
export function createOutbox<Types extends TypeMap>(options: { app: string }): Outbox<Types> {
  return {
    async enqueue(db, input) {
      const event: NotifyEvent = { app: options.app, ...input };
      await db
        .insert(notifyOutbox)
        .values({ idempotencyKey: input.idempotencyKey, event })
        .onConflictDoNothing({ target: notifyOutbox.idempotencyKey });
    },
  };
}
