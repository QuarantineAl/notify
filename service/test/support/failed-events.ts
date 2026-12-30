import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import type { PgBoss } from 'pg-boss';
import type { Database } from '../../src/db/database.js';
import { DATABASE } from '../../src/db/db.module.js';
import { apps, idempotencyKeys } from '../../src/db/schema.js';
import type { FanOutJob } from '../../src/events/fan-out.js';
import { BOSS, FAN_OUT, FAN_OUT_DEAD } from '../../src/jobs/jobs.module.js';
import type { Harness } from './harness.js';

export interface Failed {
  type?: string;
  people?: number;
  // In minutes before now. `sent: null`: so long ago that it was cleaned up.
  sent?: number | null;
  failed?: number;
  channels?: Partial<FanOutJob['channels']>;
}

// Events of an app that failed for good, as the worker leaves them. Returns
// their ids, in the same order.
export async function seedFailed({ app: service }: Harness, app: string, events: Failed[]): Promise<string[]> {
  const { db } = service.get<Database>(DATABASE);
  const [owned] = await db.select().from(apps).where(eq(apps.app, app));
  const group = { id: owned!.customerId };
  const before = (minutes: number) => new Date(Date.now() - minutes * 60_000);
  const rows = events.map(({ type = 'order.ready', people = 1, sent = 20, failed = 5, channels }) => ({
    id: randomUUID(),
    eventId: randomUUID(),
    type,
    people,
    sentAt: sent === null ? null : before(sent),
    failedAt: before(failed),
    channels: { inApp: true, push: true, digest: false, ...channels },
  }));
  const kept = rows.flatMap(({ eventId, type, people, sentAt }) =>
    sentAt ? [{ id: eventId, app, key: eventId, type, recipients: people, createdAt: sentAt }] : [],
  );
  if (kept.length) await db.insert(idempotencyKeys).values(kept);
  await service.get<PgBoss>(BOSS).insert(
    FAN_OUT_DEAD,
    rows.map(({ id, eventId, type, people, channels }) => ({
      id,
      group,
      data: {
        eventId,
        eventSeq: 1,
        app,
        tenant: '',
        type,
        recipients: Array.from({ length: people }, (_, index) => `person-${index}`),
        href: '/SECRET-link',
        params: { who: 'SECRET-name' },
        collapseKey: null,
        once: false,
        channels,
      } satisfies FanOutJob,
    })),
  );
  const times = JSON.stringify(rows.map(({ id, failedAt }) => ({ id, at: failedAt })));
  await db.execute(sql`
    update pgboss.job set created_on = t.at
    from jsonb_to_recordset(${times}::jsonb) as t (id uuid, at timestamptz) where job.id = t.id`);
  return rows.map(({ id }) => id);
}

// What is left of them, and what waits to be sent again.
export async function eventsLeft({ app: service }: Harness): Promise<{ failed: string[]; again: FanOutJob[] }> {
  const { db } = service.get<Database>(DATABASE);
  const { rows } = (await db.execute(
    sql`select name, id, data from pgboss.job where name in (${FAN_OUT_DEAD}, ${FAN_OUT}) order by created_on desc`,
  )) as unknown as { rows: { name: string; id: string; data: FanOutJob }[] };
  return {
    failed: rows.filter(({ name }) => name === FAN_OUT_DEAD).map(({ id }) => id),
    again: rows.filter(({ name }) => name === FAN_OUT).map(({ data }) => data),
  };
}
