import { and, count, eq, gte, inArray, isNull, lt, min, sql } from 'drizzle-orm';
import type { Channel } from '../admin/admin.contract.js';
import { GAVE_UP } from '../common/failures.js';
import type { Db } from '../db/database.js';
import { deliveries, digests, idempotencyKeys } from '../db/schema.js';
import { nextTries } from '../jobs/jobs.module.js';
import { WAITING } from './outcomes.js';

// The pushes and daily emails that nobody has sent yet or that notify gave up,
// for the dashboard, the health check and the nightly clean-up. Events that
// wait are only in the queue (waitingEvents).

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

// Since when notify has given up any, from `from` on, or null.
export async function givenUpSince(db: Db, channel: Channel, apps: string[], from: Date): Promise<Date | null> {
  const table = TABLES[channel];
  const [found] = await db
    .select({ since: min(table.updatedAt) })
    .from(table)
    .where(
      and(inArray(table.app, apps), eq(table.status, 'failed'), eq(table.error, GAVE_UP), gte(table.updatedAt, from)),
    );
  return found?.since ?? null;
}

const LOST_AT_ONCE = 1_000;

// Some of those that have waited for more than a day and have no job: nobody
// would ever send or end them.
export async function lostOnes(db: Db, channel: Channel): Promise<string[]> {
  const table = TABLES[channel];
  const tries = nextTries(channel).as('tries');
  const rows = await db
    .select({ id: table.id })
    .from(table)
    .leftJoin(tries, eq(tries.id, table.id))
    .where(and(eq(table.status, WAITING), lt(table.createdAt, sql`now() - interval '1 day'`), isNull(tries.id)))
    .limit(LOST_AT_ONCE);
  return rows.map(({ id }) => id);
}
