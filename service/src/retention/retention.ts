import { sql } from 'drizzle-orm';
import type { Db } from '../db/database.js';

// How long notify keeps things (design, Data). Tuned with real use.
export const KEEP = {
  readDays: 90,
  unreadDays: 180,
  idempotencyDays: 30,
  deliveryDays: 30,
  addressDays: 180,
  adminLogDays: 365,
  countMonths: 13,
} as const;
const CHUNK = 5_000;

export interface Pruned {
  notifications: number;
  idempotencyKeys: number;
  deliveries: number;
  digests: number;
  emailAddresses: number;
  adminLog: number;
  dailyCounts: number;
}

// Deletes in small chunks, so no statement holds locks for long.
export async function prune(db: Db): Promise<Pruned> {
  const notifications = await inChunks(
    db,
    sql`delete from notifications where id in (
      select id from notifications
      where (read_at is not null and updated_at < now() - make_interval(days => ${KEEP.readDays}))
         or updated_at < now() - make_interval(days => ${KEEP.unreadDays})
      limit ${CHUNK})`,
  );
  const idempotencyKeys = await inChunks(
    db,
    sql`delete from idempotency_keys where id in (
      select id from idempotency_keys
      where created_at < now() - make_interval(days => ${KEEP.idempotencyDays})
      limit ${CHUNK})`,
  );
  const deliveries = await inChunks(
    db,
    sql`delete from deliveries where id in (
      select id from deliveries
      where created_at < now() - make_interval(days => ${KEEP.deliveryDays})
      limit ${CHUNK})`,
  );
  const digests = await inChunks(
    db,
    sql`delete from digests where id in (
      select id from digests
      where created_at < now() - make_interval(days => ${KEEP.deliveryDays})
      limit ${CHUNK})`,
  );
  // Of people who no longer come; it is learned again when they do.
  const emailAddresses = await inChunks(
    db,
    sql`delete from email_addresses where ctid in (
      select ctid from email_addresses
      where last_seen_at < now() - make_interval(days => ${KEEP.addressDays})
      limit ${CHUNK})`,
  );
  const adminLog = await inChunks(
    db,
    sql`delete from admin_log where id in (
      select id from admin_log
      where at < now() - make_interval(days => ${KEEP.adminLogDays})
      limit ${CHUNK})`,
  );
  // By the day counted, which is a day in UTC.
  const dailyCounts = await inChunks(
    db,
    sql`delete from daily_counts where ctid in (
      select ctid from daily_counts
      where day < (now() at time zone 'utc' - make_interval(months => ${KEEP.countMonths}))::date
      limit ${CHUNK})`,
  );
  return { notifications, idempotencyKeys, deliveries, digests, emailAddresses, adminLog, dailyCounts };
}

async function inChunks(db: Db, statement: ReturnType<typeof sql>): Promise<number> {
  let total = 0;
  for (;;) {
    const result = (await db.execute(statement)) as { rowCount?: number | null; affectedRows?: number };
    const deleted = result.rowCount ?? result.affectedRows ?? 0;
    total += deleted;
    if (deleted < CHUNK) return total;
  }
}
