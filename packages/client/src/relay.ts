import { sql } from 'drizzle-orm';
import { NotifyHttpError } from './client.js';
import type { Accepted, NotifyEvent } from './contract.js';
import { type AnyPgDatabase, notifyOutbox } from './outbox.js';

export interface RelayOptions {
  db: AnyPgDatabase;
  publish: (event: NotifyEvent) => Promise<Accepted>;
  batchSize?: number;
  // How long a claimed row stays with this relay before another may take it.
  lockSeconds?: number;
  // The longest wait between two tries of one row.
  maxDelaySeconds?: number;
}

export interface RelayResult {
  claimed: number;
  sent: number;
  retrying: number;
  failed: number;
}

interface Claimed {
  id: number | string;
  event: NotifyEvent;
  attempts: number;
}

// Sends one batch from the outbox. Rows are claimed in a short transaction
// (FOR UPDATE SKIP LOCKED, so two relays never take the same row), then
// sent with no transaction open (TXN-09), oldest first. notify ignores a
// row sent twice (its idempotency key), so a relay that dies after sending
// costs nothing. A row tried again after a newer one replaced it is only
// marked as sent.
export async function relayOnce(options: RelayOptions): Promise<RelayResult> {
  const batchSize = options.batchSize ?? 100;
  const lockSeconds = options.lockSeconds ?? 60;
  const t = notifyOutbox;
  const claimed = rowsOf<Claimed>(
    await options.db.execute(sql`
      update ${t} set locked_until = now() + make_interval(secs => ${lockSeconds}), attempts = attempts + 1
      where ${t.id} in (
        select id from ${t}
        where sent_at is null and failed_at is null and next_attempt_at <= now()
          and (locked_until is null or locked_until < now())
        order by id
        limit ${batchSize}
        for update skip locked)
      returning id, event, attempts`),
  ).sort((a, b) => Number(a.id) - Number(b.id));

  const result: RelayResult = { claimed: claimed.length, sent: 0, retrying: 0, failed: 0 };
  for (const row of claimed) {
    try {
      if (!(await replaced(options.db, row))) await options.publish(row.event);
      await options.db.execute(
        sql`update ${t} set sent_at = now(), locked_until = null, last_error = null where id = ${row.id}`,
      );
      result.sent++;
    } catch (error) {
      const message = describe(error);
      if (error instanceof NotifyHttpError && error.permanent) {
        await options.db.execute(
          sql`update ${t} set failed_at = now(), locked_until = null, last_error = ${message} where id = ${row.id}`,
        );
        result.failed++;
      } else {
        const delay = backoffSeconds(row.attempts, options.maxDelaySeconds ?? 600);
        await options.db.execute(sql`
          update ${t} set next_attempt_at = now() + make_interval(secs => ${delay}), locked_until = null,
            last_error = ${message}
          where id = ${row.id}`);
        result.retrying++;
      }
    }
  }
  return result;
}

// Whether a newer event for the same line (collapse key) of the same people
// was sent while this one waited to be tried again. notify orders events as
// they arrive, so sending this one now would put the old text back on top.
async function replaced(db: AnyPgDatabase, { id, event, attempts }: Claimed): Promise<boolean> {
  if (attempts < 2 || !event.collapseKey) return false;
  const newer = await db.execute(sql`
    select 1 from ${notifyOutbox} as newer, ${notifyOutbox} as this
    where this.id = ${id} and newer.id > this.id and newer.sent_at is not null
      and newer.event->>'collapseKey' = this.event->>'collapseKey'
      and newer.event->>'tenant' is not distinct from this.event->>'tenant'
      and newer.event->'recipients' = this.event->'recipients'
    limit 1`);
  return rowsOf(newer).length > 0;
}

// 1, 2, 4 … seconds up to the maximum, each between half and all of it, so
// relays of many apps don't all come back at the same moment (RESIL-03).
export function backoffSeconds(attempts: number, maxSeconds: number, random = Math.random): number {
  const ceiling = Math.min(2 ** Math.max(attempts - 1, 0), maxSeconds);
  return Math.max(1, Math.round(ceiling * (0.5 + random() / 2)));
}

function describe(error: unknown): string {
  if (error instanceof NotifyHttpError) return `${error.status} ${error.code}: ${error.message}`.slice(0, 500);
  return (error instanceof Error ? error.message : String(error)).slice(0, 500);
}

function rowsOf<T>(result: unknown): T[] {
  return ((result as { rows?: T[] }).rows ?? (result as T[])) as T[];
}

// The parts of pg-boss the relay job uses.
export interface RelayBoss {
  createQueue(name: string, options?: Record<string, unknown>): Promise<unknown>;
  schedule(name: string, cron: string, data?: object | null, options?: Record<string, unknown>): Promise<unknown>;
  work(name: string, options: Record<string, unknown>, handler: () => Promise<unknown>): Promise<unknown>;
  send(name: string, data?: object | null, options?: Record<string, unknown>): Promise<unknown>;
}

export const RELAY_QUEUE = 'notify-relay';

// Runs the relay as a pg-boss job in the app's worker: every minute, and at
// once when wakeRelay is called. One runs at a time; each run sends batch
// after batch until the outbox is empty or a minute is nearly up.
export async function startRelay(boss: RelayBoss, options: RelayOptions): Promise<void> {
  await boss.createQueue(RELAY_QUEUE, { policy: 'singleton', retryLimit: 0, expireInSeconds: 120 });
  await boss.schedule(RELAY_QUEUE, '* * * * *');
  await boss.work(RELAY_QUEUE, { batchSize: 1, pollingIntervalSeconds: 1 }, async () => {
    const until = Date.now() + 50_000;
    for (;;) {
      const result = await relayOnce(options);
      if (result.claimed < (options.batchSize ?? 100) || result.retrying > 0 || Date.now() > until) return;
    }
  });
}

// After a transaction that enqueued events commits: run the relay now
// instead of at the next minute.
export async function wakeRelay(boss: RelayBoss): Promise<void> {
  await boss.send(RELAY_QUEUE, null, { singletonKey: 'wake', singletonSeconds: 1 });
}
