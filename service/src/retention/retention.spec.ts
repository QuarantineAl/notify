import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../db/database.js';
import {
  adminLog,
  dailyCounts,
  deliveries,
  digests,
  emailAddresses,
  idempotencyKeys,
  notifications,
} from '../db/schema.js';
import { seedCustomer } from '../../test/support/customers.js';
import { pgliteDatabase } from '../testing/pglite.js';
import { prune } from './retention.js';

describe('prune', () => {
  let database: Database & { close(): Promise<void> };

  beforeAll(async () => {
    database = await pgliteDatabase();
    await seedCustomer(database, {
      name: 'Test',
      apps: ['wishora', 'kept', 'old'].map((app) => ({ app, publisherId: app })),
    });
  });

  afterAll(async () => {
    await database.close();
  });

  it('keeps read notifications 90 days, unread ones and unused addresses 180, the rest 30', async () => {
    const daysAgo = (days: number) => sql`now() - make_interval(days => ${days})`;
    const row = (name: string, age: number, read: boolean) => ({
      eventId: crypto.randomUUID(),
      eventSeq: 1,
      app: 'wishora',
      recipient: name,
      type: 't',
      href: '/',
      params: {},
      readAt: read ? daysAgo(age) : null,
      updatedAt: daysAgo(age),
    });
    await database.db
      .insert(notifications)
      .values([
        row('read-new', 30, true),
        row('read-old', 100, true),
        row('unread-mid', 100, false),
        row('unread-old', 200, false),
      ]);
    await database.db.insert(idempotencyKeys).values([
      { app: 'wishora', key: 'new', type: 'chat', recipients: 1, createdAt: daysAgo(10) },
      { app: 'wishora', key: 'old', type: 'chat', recipients: 1, createdAt: daysAgo(40) },
    ]);
    const delivery = (token: string, age: number) => ({
      eventId: crypto.randomUUID(),
      app: 'wishora',
      recipient: 'ana',
      channel: 'push' as const,
      token,
      createdAt: daysAgo(age),
    });
    await database.db.insert(deliveries).values([delivery('new', 10), delivery('old', 40)]);

    const person = (recipient: string) => ({ app: 'wishora', recipient });
    await database.db.insert(digests).values([
      { ...person('new'), afterSeq: 0, uptoSeq: 1, createdAt: daysAgo(10) },
      { ...person('old'), afterSeq: 0, uptoSeq: 1, createdAt: daysAgo(40) },
    ]);
    await database.db.insert(emailAddresses).values([
      { ...person('here'), email: 'a@example.test', digestSeq: 0, lastSeenAt: daysAgo(100) },
      { ...person('left'), email: 'b@example.test', digestSeq: 0, lastSeenAt: daysAgo(200) },
    ]);

    expect(await prune(database.db)).toEqual({
      notifications: 2,
      idempotencyKeys: 1,
      deliveries: 1,
      digests: 1,
      emailAddresses: 1,
      adminLog: 0,
      dailyCounts: 0,
    });
    expect(await database.db.select({ who: emailAddresses.recipient }).from(emailAddresses)).toEqual([{ who: 'here' }]);
    const left = await database.db.select({ recipient: notifications.recipient }).from(notifications);
    expect(left.map((r) => r.recipient).sort()).toEqual(['read-new', 'unread-mid']);
  });

  it('keeps the admin history 365 days and the counts 13 months', async () => {
    const entry = (requestId: string, days: number) => ({
      adminId: 'admin-1',
      byTeam: true,
      action: 'saved',
      object: 'email',
      result: 'ok' as const,
      requestId,
      at: sql`now() - make_interval(days => ${days})`,
    });
    await database.db.insert(adminLog).values([entry('kept', 364), entry('old', 366)]);
    const count = (app: string, months: number) => ({
      day: sql`(now() at time zone 'utc' - make_interval(months => ${months}))::date`,
      app,
      type: 't',
      channel: 'bell' as const,
      outcome: 'sent',
      number: 1,
    });
    await database.db.insert(dailyCounts).values([count('kept', 12), count('old', 14)]);

    expect(await prune(database.db)).toMatchObject({ adminLog: 1, dailyCounts: 1 });
    expect(await database.db.select({ which: adminLog.requestId }).from(adminLog)).toEqual([{ which: 'kept' }]);
    expect(await database.db.select({ which: dailyCounts.app }).from(dailyCounts)).toEqual([{ which: 'kept' }]);
  });
});
