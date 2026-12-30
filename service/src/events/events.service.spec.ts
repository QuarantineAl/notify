import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppsService } from '../apps/apps.service.js';
import type { Database } from '../db/database.js';
import { idempotencyKeys } from '../db/schema.js';
import type { Boss } from '../jobs/jobs.module.js';
import { seedCustomer } from '../../test/support/customers.js';
import { pgliteDatabase } from '../testing/pglite.js';
import { postEventSchema } from './events.contract.js';
import { EventsService } from './events.service.js';

describe('EventsService', () => {
  let database: Database & { close(): Promise<void> };
  let apps: AppsService;
  let events: EventsService;

  beforeAll(async () => {
    database = await pgliteDatabase();
    await seedCustomer(database, { name: 'Test', apps: [{ app: 'wishora', publisherId: '1' }] });
    apps = new AppsService(database);
    // Jobs need a real Postgres; only what is saved next to the key matters here.
    const boss = { send: async () => null } as unknown as Boss;
    events = new EventsService(database, boss, apps);
    await apps.putTypes('wishora', {
      defaultLocale: 'en',
      types: [
        {
          type: 'group.chat',
          params: { type: 'object', properties: {} },
          pushParams: [],
          once: false,
          channels: { inApp: true, email: false, push: false },
          templates: { en: { inApp: { title: 'New message' } } },
        },
      ],
    });
  });

  afterAll(async () => {
    await database.close();
  });

  it('keeps the type and how many people an event is for, also when nothing is sent', async () => {
    const publish = (idempotencyKey: string, subs: string[], channels?: { inApp: boolean }) =>
      events.publish(
        'wishora',
        postEventSchema.parse({
          app: 'wishora',
          type: 'group.chat',
          recipients: subs.map((sub) => ({ sub })),
          idempotencyKey,
          href: '/chat',
          channels,
        }),
      );
    await publish('sent', ['ana', 'ben', 'ana']);
    await publish('silent', ['ana'], { inApp: false });

    expect(
      await database.db
        .select({ key: idempotencyKeys.key, type: idempotencyKeys.type, recipients: idempotencyKeys.recipients })
        .from(idempotencyKeys)
        .orderBy(idempotencyKeys.seq),
    ).toEqual([
      { key: 'sent', type: 'group.chat', recipients: 2 },
      { key: 'silent', type: 'group.chat', recipients: 1 },
    ]);
  });

  it('asks to try again when the types arrive just while it looks', async () => {
    vi.spyOn(apps, 'eventType').mockResolvedValueOnce(undefined);
    const event = postEventSchema.parse({
      app: 'wishora',
      type: 'group.chat',
      recipients: [{ sub: 'ana' }],
      idempotencyKey: 'just now',
      href: '/chat',
    });
    await expect(events.publish('wishora', event)).rejects.toMatchObject({ kind: 'not-yet', code: 'no-types-yet' });
    expect(await events.publish('wishora', event)).toMatchObject({ duplicate: false });
  });
});
