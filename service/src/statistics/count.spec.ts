import { asc, eq, sql } from 'drizzle-orm';
import { Logger } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Boss } from '../jobs/jobs.module.js';
import { AppsService } from '../apps/apps.service.js';
import { WorkerStatus } from '../channel-status/worker-status.service.js';
import type { Database } from '../db/database.js';
import { dailyCounts, deliveries, digests, idempotencyKeys, notifications } from '../db/schema.js';
import { InboxService } from '../inbox/inbox.service.js';
import { seedCustomer } from '../../test/support/customers.js';
import { pgliteDatabase } from '../testing/pglite.js';
import { countDays } from './count.js';
import { CountWorker } from './count.worker.js';

// Counted are 22 to 29 December.
const TODAY = new Date('2026-12-29T10:07:00Z');

describe('countDays', () => {
  let database: Database & { close(): Promise<void> };

  beforeAll(async () => {
    database = await pgliteDatabase();
    await seedCustomer(database, {
      name: 'Test',
      apps: [
        { app: 'wishora', publisherId: '1' },
        { app: 'termini', publisherId: '2' },
      ],
    });
  });

  afterAll(async () => {
    await database.close();
  });

  beforeEach(async () => {
    for (const table of [dailyCounts, deliveries, digests, idempotencyKeys, notifications]) {
      await database.db.delete(table);
    }
  });

  const count = async (today: Date) => {
    for (const app of ['wishora', 'termini']) await countDays(database.db, today, app);
  };

  async function addEvent(at: string, recipients: number, type = 'chat', app = 'wishora') {
    const [event] = await database.db
      .insert(idempotencyKeys)
      .values({
        app,
        key: crypto.randomUUID(),
        type,
        recipients,
        createdAt: new Date(at),
      })
      .returning({ id: idempotencyKeys.id });
    return event!.id;
  }

  async function addLine(eventId: string, recipient: string, read = false) {
    await database.db.insert(notifications).values({
      eventId,
      eventSeq: 1,
      app: 'wishora',
      recipient,
      type: 'chat',
      href: '/',
      params: {},
      readAt: read ? new Date() : null,
    });
  }

  async function addPush(eventId: string, recipient: string, status: typeof deliveries.$inferInsert.status) {
    await database.db
      .insert(deliveries)
      .values({ eventId, app: 'wishora', recipient, channel: 'push', token: crypto.randomUUID(), status });
  }

  async function addDigest(at: string, status: typeof digests.$inferInsert.status, recipient = 'ana') {
    await database.db
      .insert(digests)
      .values({ app: 'wishora', recipient, afterSeq: 0, uptoSeq: 1, status, createdAt: new Date(at) });
  }

  // As "day app type channel outcome number", in the order of the key.
  async function counted(): Promise<string[]> {
    const { day, app, type, channel, outcome } = dailyCounts;
    const rows = await database.db
      .select()
      .from(dailyCounts)
      .orderBy(asc(day), asc(app), asc(type), asc(channel), asc(outcome));
    return rows.map((row) => [row.day, row.app, row.type || '-', row.channel, row.outcome, row.number].join(' '));
  }

  it('counts an event, its people, its lines in the bell and its pushes', async () => {
    const event = await addEvent('2026-12-29T09:00:00Z', 3);
    await addLine(event, 'ana', true);
    await addLine(event, 'ben', true);
    await addLine(event, 'eva');
    await addPush(event, 'ana', 'delivered');
    await addPush(event, 'ben', 'failed');

    await count(TODAY);

    expect(await counted()).toEqual([
      '2026-12-29 wishora chat bell lines 3',
      '2026-12-29 wishora chat bell read 2',
      '2026-12-29 wishora chat event events 1',
      '2026-12-29 wishora chat event people 3',
      '2026-12-29 wishora chat push delivered 1',
      '2026-12-29 wishora chat push failed 1',
    ]);
  });

  it('adds up the events of a day, per app and type', async () => {
    await addEvent('2026-12-29T08:00:00Z', 3);
    await addEvent('2026-12-29T09:00:00Z', 4);
    await addEvent('2026-12-29T09:00:00Z', 5, 'gift');
    await addEvent('2026-12-29T09:00:00Z', 6, 'chat', 'termini');

    await count(TODAY);

    expect(await counted()).toEqual([
      '2026-12-29 termini chat event events 1',
      '2026-12-29 termini chat event people 6',
      '2026-12-29 wishora chat event events 2',
      '2026-12-29 wishora chat event people 7',
      '2026-12-29 wishora gift event events 1',
      '2026-12-29 wishora gift event people 5',
    ]);
  });

  it('replaces only the numbers of its own app', async () => {
    await addEvent('2026-12-29T08:00:00Z', 3);
    await addEvent('2026-12-29T09:00:00Z', 6, 'chat', 'termini');
    await count(TODAY);
    const both = await counted();
    await countDays(database.db, TODAY, 'wishora');
    expect(await counted()).toEqual(both);
  });

  it('counts each app by itself: one that fails does not stop the others', async () => {
    const warned = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    await addEvent('2026-12-29T08:00:00Z', 3);
    await addEvent('2026-12-29T09:00:00Z', 6, 'chat', 'termini');
    // The first by name, so that another comes after it.
    await database.db.execute(sql`alter table daily_counts add constraint refused check (app <> 'termini')`);
    try {
      const worker = new CountWorker(database, {} as Boss, new AppsService(database), new WorkerStatus(database));
      await expect(worker.count(TODAY)).rejects.toThrow('1 of 2');
      expect(await new WorkerStatus(database).countedAt()).toBeNull();
    } finally {
      await database.db.execute(sql`alter table daily_counts drop constraint refused`);
      vi.restoreAllMocks();
    }
    expect(await counted()).toEqual([
      '2026-12-29 wishora chat event events 1',
      '2026-12-29 wishora chat event people 3',
    ]);
    expect(warned.mock.calls).toEqual([[expect.stringMatching(/termini.*constraint "refused"/s)]]);
  });

  it('counts emails by their own day, without a type', async () => {
    await addDigest('2026-12-28T07:00:00Z', 'sent');
    await addDigest('2026-12-28T07:00:00Z', 'sent');
    await addDigest('2026-12-28T07:00:00Z', 'failed');
    await addDigest('2026-12-29T07:00:00Z', 'skipped');

    await count(TODAY);

    expect(await counted()).toEqual([
      '2026-12-28 wishora - email failed 1',
      '2026-12-28 wishora - email sent 2',
      '2026-12-29 wishora - email skipped 1',
    ]);
  });

  it('leaves out pushes and emails that are still pending', async () => {
    const event = await addEvent('2026-12-29T09:00:00Z', 1);
    await addPush(event, 'ana', 'pending');
    await addPush(event, 'ana', 'skipped');
    await addDigest('2026-12-29T07:00:00Z', 'pending');

    await count(TODAY);

    expect(await counted()).toEqual([
      '2026-12-29 wishora chat event events 1',
      '2026-12-29 wishora chat event people 1',
      '2026-12-29 wishora chat push skipped 1',
    ]);
  });

  // Without them it could not be counted.
  it.each(['type', 'recipients'])('an event is not saved without its %s', async (column) => {
    const values = { app: 'wishora', key: 'k', type: 'chat', recipients: 1, [column]: null };
    await expect(database.db.insert(idempotencyKeys).values(values)).rejects.toMatchObject({
      cause: { code: '23502', column },
    });
  });

  it('gives the same when it counts twice', async () => {
    const event = await addEvent('2026-12-29T09:00:00Z', 1);
    await addLine(event, 'ana', true);
    await addPush(event, 'ana', 'sent');
    await addDigest('2026-12-29T07:00:00Z', 'sent');

    await count(TODAY);
    const first = await counted();
    await count(TODAY);

    expect(first).toHaveLength(6);
    expect(await counted()).toEqual(first);
  });

  it('moves a push from sent to delivered on the day of its event', async () => {
    const event = await addEvent('2026-12-28T09:00:00Z', 1);
    await addPush(event, 'ana', 'sent');
    await count(new Date('2026-12-28T10:07:00Z'));
    expect(await counted()).toContain('2026-12-28 wishora chat push sent 1');

    await database.db.update(deliveries).set({ status: 'delivered' });
    await count(TODAY);

    expect(await counted()).toEqual([
      '2026-12-28 wishora chat event events 1',
      '2026-12-28 wishora chat event people 1',
      '2026-12-28 wishora chat push delivered 1',
    ]);
  });

  it('counts a line for its newest event', async () => {
    const first = await addEvent('2026-12-27T09:00:00Z', 1);
    const second = await addEvent('2026-12-29T09:00:00Z', 1);
    await addLine(first, 'ana');
    await count(TODAY);
    expect(await counted()).toContain('2026-12-27 wishora chat bell lines 1');

    await database.db.update(notifications).set({ eventId: second });
    await count(TODAY);

    expect((await counted()).filter((row) => row.includes('bell'))).toEqual(['2026-12-29 wishora chat bell lines 1']);
  });

  it('counts today and the seven days before, and keeps older days when their rows are gone', async () => {
    const closed = await addEvent('2026-12-20T09:00:00Z', 2);
    await addEvent('2026-12-21T23:59:59.999Z', 3);
    await count(new Date('2026-12-21T23:59:59.999Z'));
    await database.db.delete(idempotencyKeys).where(eq(idempotencyKeys.id, closed));
    // Too late for its day.
    await addEvent('2026-12-21T12:00:00Z', 4);
    await addEvent('2026-12-22T00:00:00Z', 5);
    // Not a day yet.
    await addEvent('2026-12-30T00:00:00Z', 6);

    await count(TODAY);

    expect(await counted()).toEqual([
      '2026-12-20 wishora chat event events 1',
      '2026-12-20 wishora chat event people 2',
      '2026-12-21 wishora chat event events 1',
      '2026-12-21 wishora chat event people 3',
      '2026-12-22 wishora chat event events 1',
      '2026-12-22 wishora chat event people 5',
    ]);
  });

  it.each(['UTC', 'Asia/Tokyo', 'America/Los_Angeles'])(
    'splits days at midnight UTC when the database is in %s',
    async (zone) => {
      await addEvent('2026-12-28T23:59:00Z', 1);
      await addEvent('2026-12-29T00:01:00Z', 2);
      await addDigest('2026-12-28T23:59:00Z', 'sent');
      await addDigest('2026-12-29T00:01:00Z', 'failed');
      await database.db.execute(sql`select set_config('TimeZone', ${zone}, false)`);
      try {
        await count(TODAY);
      } finally {
        await database.db.execute(sql`reset timezone`);
      }

      expect(await counted()).toEqual([
        '2026-12-28 wishora - email sent 1',
        '2026-12-28 wishora chat event events 1',
        '2026-12-28 wishora chat event people 1',
        '2026-12-29 wishora - email failed 1',
        '2026-12-29 wishora chat event events 1',
        '2026-12-29 wishora chat event people 2',
      ]);
    },
  );

  it('forgets the lines, pushes and emails of a deleted account', async () => {
    const event = await addEvent('2026-12-28T09:00:00Z', 2);
    for (const recipient of ['ana', 'ben']) {
      await addLine(event, recipient, true);
      await addPush(event, recipient, 'delivered');
      await addDigest('2026-12-28T10:00:00Z', 'sent', recipient);
    }
    await count(TODAY);
    expect(await counted()).toContain('2026-12-28 wishora chat bell lines 2');

    await new InboxService(database, {} as Boss, new AppsService(database)).forget('wishora', 'ben');
    await count(TODAY);

    // The event itself was for two people and holds no names.
    expect(await counted()).toEqual([
      '2026-12-28 wishora - email sent 1',
      '2026-12-28 wishora chat bell lines 1',
      '2026-12-28 wishora chat bell read 1',
      '2026-12-28 wishora chat event events 1',
      '2026-12-28 wishora chat event people 2',
      '2026-12-28 wishora chat push delivered 1',
    ]);
  });
});
