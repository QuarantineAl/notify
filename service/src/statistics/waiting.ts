import { and, count, eq, inArray, lt, min, sql } from 'drizzle-orm';
import type { Channel } from '../admin/admin.contract.js';
import type { Db } from '../db/database.js';
import { deliveries, digests, idempotencyKeys } from '../db/schema.js';
import { nextTries } from '../jobs/jobs.module.js';
import { WAITING } from './outcomes.js';

// The pushes and daily emails that nobody has sent yet, for the dashboard and
// the health check. Events that wait are only in the queue (waitingEvents).

const TABLES = { push: deliveries, email: digests } as const;

const waitsIn = (channel: Channel, apps: string[]) =>
  and(inArray(TABLES[channel].app, apps), eq(TABLES[channel].status, WAITING));

export interface Waiting {
  number: number;
  oldestSince: Date | null;
}

// `type`: only for pushes, since a daily email holds several.
export async function waitingIn(db: Db, channel: Channel, apps: string[], type?: string): Promise<Waiting> {
  const table = TABLES[channel];
  const found = db
    .select({ number: count(), oldestSince: min(table.createdAt) })
    .from(table)
    .where(waitsIn(channel, apps))
    .$dynamic();
  // Only the event knows its type.
  const ofType = and(eq(idempotencyKeys.id, deliveries.eventId), eq(idempotencyKeys.type, type ?? ''));
  const [waiting] = await (type ? found.innerJoin(idempotencyKeys, ofType) : found);
  return waiting!;
}

// Since when one has been waiting that was due before `limit`, or null when
// there is none. It is due when its job is tried next. Without a job nobody
// tries it any more, so then it was due when it was made.
export async function overdueSince(db: Db, channel: Channel, apps: string[], limit: Date): Promise<Date | null> {
  const table = TABLES[channel];
  const tries = nextTries(channel).as('tries');
  const due = sql`coalesce(${tries.at}, ${table.createdAt})`;
  const [late] = await db
    .select({ since: min(due).mapWith(table.createdAt) })
    .from(table)
    .leftJoin(tries, eq(tries.id, table.id))
    .where(and(waitsIn(channel, apps), lt(table.createdAt, limit), sql`${due} < ${limit.toISOString()}`));
  return late?.since ?? null;
}
