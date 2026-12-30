import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../db/database.js';
import { eventTypes } from '../db/schema.js';
import { seedCustomer } from '../../test/support/customers.js';
import { pgliteDatabase } from '../testing/pglite.js';
import type { PutTypes } from './apps.contract.js';
import { AppsService } from './apps.service.js';

const missing = { kind: 'not-found', message: 'There is no such app' };
const type = {
  type: 'news',
  params: { type: 'object', properties: {} },
  pushParams: [],
  once: false,
  channels: { inApp: true, email: false, push: false },
  templates: { en: { inApp: { title: 'News' } } },
} satisfies PutTypes['types'][number];

describe('AppsService', () => {
  let database: Database & { close(): Promise<void> };
  let service: AppsService;

  beforeAll(async () => {
    database = await pgliteDatabase();
    service = new AppsService(database);
  });

  afterAll(async () => {
    await database.close();
  });

  it('says whose app it is', async () => {
    const customerId = await seedCustomer(database, { name: 'One', apps: [{ app: 'wishora', publisherId: '111' }] });
    expect(await service.customerIdOf('wishora')).toBe(customerId);
    await expect(service.customerIdOf('nobody')).rejects.toMatchObject(missing);
  });

  it.each([
    ['with types', [type]],
    ['without types', []],
  ])('refuses the types of an app that does not exist, %s', async (_what, types) => {
    await expect(service.putTypes('nobody', { defaultLocale: 'en', types })).rejects.toMatchObject(missing);
    expect(await database.db.$count(eventTypes)).toBe(0);
  });

  it('refuses the keys of an app that does not exist', async () => {
    await expect(service.putKeys('nobody', { keys: [] })).rejects.toMatchObject(missing);
  });
});
