import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../db/database.js';
import { deliveries, idempotencyKeys, notifications } from '../db/schema.js';
import { pgliteDatabase } from '../testing/pglite.js';
import { prune } from './retention.js';

describe('prune', () => {
  let database: Database & { close(): Promise<void> };

  beforeAll(async () => {
    database = await pgliteDatabase();
  });

  afterAll(async () => {
    await database.close();
  });

  it('keeps read notifications 90 days, unread 180, idempotency keys and deliveries 30', async () => {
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
      { app: 'wishora', key: 'new', createdAt: daysAgo(10) },
      { app: 'wishora', key: 'old', createdAt: daysAgo(40) },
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

    expect(await prune(database.db)).toEqual({ notifications: 2, idempotencyKeys: 1, deliveries: 1 });
    const left = await database.db.select({ recipient: notifications.recipient }).from(notifications);
    expect(left.map((r) => r.recipient).sort()).toEqual(['read-new', 'unread-mid']);
  });
});
