import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AccountsService } from '../src/accounts/accounts.service.js';
import { type CustomerId, Scope } from '../src/auth/scope.js';
import { CustomersService } from '../src/customers/customers.service.js';
import type { Database } from '../src/db/database.js';
import { DATABASE } from '../src/db/db.module.js';
import { adminLog, apps, eventTypes, idempotencyKeys, notifications } from '../src/db/schema.js';
import { seedCustomer } from './support/customers.js';
import { AppKey, call, type Harness, PUBLISHERS, startService, WISHORA_TYPES } from './support/harness.js';

const by = { admin: { id: 'admin-1', email: 'owner@example.test', isOwner: true }, requestId: 'request-1' };

describe('customers and their apps', () => {
  let service: Harness;
  let database: Database;

  beforeAll(async () => {
    service = await startService();
    database = service.app.get<Database>(DATABASE);
  });

  afterAll(async () => {
    await service?.close();
  });

  const putTypes = (bearer: string, body: unknown = WISHORA_TYPES) =>
    call(service.url, 'PUT', '/v1/types', { bearer, body });
  const oneType = (type: string) => ({
    defaultLocale: 'en',
    types: [{ type, params: { type: 'object', properties: {} }, templates: { en: { inApp: { title: 'News' } } } }],
  });

  it('an app nobody added is refused, and works soon after it is added', async () => {
    const customers = service.app.get(CustomersService);
    const { id } = await customers.create(by, { name: 'Late' });
    const bearer = service.zitadel.machineToken('314159');
    const warned = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const refused = await putTypes(bearer);
    const warnings = warned.mock.calls.map(([message]) => message);
    warned.mockRestore();
    expect(refused).toMatchObject({ status: 401, body: { code: 'unauthorized' } });
    expect(warnings).toContain(
      'Machine user 314159 has notify:publish, but no app here is its. Add the app on the admin page',
    );

    await customers.addApp(by, id as CustomerId, { app: 'late', publisherId: '314159' });
    expect((await putTypes(bearer)).status).toBe(200);
  });

  it('a machine user publishes only as its own app', async () => {
    expect((await putTypes(service.publisher('wishora'), oneType('only.wishora'))).status).toBe(200);
    expect((await putTypes(service.publisher('termini'), oneType('only.termini'))).status).toBe(200);
    const registered = await database.db
      .select({ app: eventTypes.app, type: eventTypes.type })
      .from(eventTypes)
      .where(eq(eventTypes.type, 'only.termini'));
    expect(registered).toEqual([{ app: 'termini', type: 'only.termini' }]);

    const publish = (publisher: keyof typeof PUBLISHERS) =>
      call(service.url, 'POST', '/v1/events', {
        bearer: service.publisher(publisher),
        body: {
          app: 'termini',
          type: 'only.termini',
          recipients: [{ sub: 'ana' }],
          idempotencyKey: 'own-app',
          href: '/',
        },
      });
    expect((await publish('wishora')).status).toBe(403);
    expect((await publish('termini')).status).toBe(202);
  });

  // Keys that land in the wrong app let the other customer sign in its people.
  it('a machine user moved to another customer’s app works for that one at once, and no longer for the first', async () => {
    const first = await seedCustomer(database, { name: 'From', apps: [{ app: 'from', publisherId: '700' }] });
    const second = await seedCustomer(database, { name: 'To', apps: [{ app: 'to', publisherId: '701' }] });
    const bearer = service.zitadel.machineToken('700');
    const putKeys = (key: AppKey) => call(service.url, 'PUT', '/v1/keys', { bearer, body: { keys: [key.publicJwk] } });
    const publish = (app: string, idempotencyKey: string) =>
      call(service.url, 'POST', '/v1/events', {
        bearer,
        body: { app, type: `only.${app}`, recipients: [{ sub: 'ana' }], idempotencyKey, href: '/' },
      });
    const give = (customerId: CustomerId, app: string, publisherId: string) =>
      service.app.get(AccountsService).changeApp(by, customerId, app, { publisherId });
    const stored = async (app: string) => ({
      app: await database.db.select().from(apps).where(eq(apps.app, app)),
      types: await database.db.select().from(eventTypes).where(eq(eventTypes.app, app)),
      events: await database.db.$count(idempotencyKeys, eq(idempotencyKeys.app, app)),
    });
    const [oldKey, newKey] = await Promise.all([AppKey.create(), AppKey.create()]);
    const asked = service.zitadel.calls;
    expect((await putTypes(bearer, oneType('only.from'))).status).toBe(200);
    expect((await putKeys(oldKey)).status).toBe(200);
    expect((await publish('from', 'before')).status).toBe(202);

    await give(first, 'from', '702');
    const left = await stored('from');
    // Nobody's for a moment: the token is still good, but for no app.
    const warned = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const refused = await putKeys(newKey);
    warned.mockRestore();
    expect(refused).toMatchObject({ status: 401, body: { code: 'unauthorized' } });

    await give(second, 'to', '700');
    expect((await putKeys(newKey)).status).toBe(200);
    expect((await putTypes(bearer, oneType('only.to'))).status).toBe(200);
    expect((await publish('to', 'after')).status).toBe(202);
    expect(await publish('from', 'after')).toMatchObject({ status: 403, body: { code: 'app-mismatch' } });
    expect(await stored('to')).toMatchObject({
      app: [{ publicKeys: [{ kid: newKey.kid }] }],
      types: [{ type: 'only.to' }],
      events: 1,
    });
    expect(await stored('from')).toEqual(left);
    expect(service.zitadel.calls - asked).toBe(1);
  });

  it('an app that is registered again keeps its customer', async () => {
    const customerId = await seedCustomer(database, {
      name: 'Second',
      apps: [{ app: 'menuqr', publisherId: '271828' }],
    });
    const bearer = service.zitadel.machineToken('271828');
    const key = await AppKey.create();
    for (let deploy = 0; deploy < 2; deploy++) {
      expect((await putTypes(bearer)).status).toBe(200);
      const keys = { bearer, body: { keys: [key.publicJwk] } };
      expect((await call(service.url, 'PUT', '/v1/keys', keys)).status).toBe(200);
    }
    const [row] = await database.db.select().from(apps).where(eq(apps.app, 'menuqr'));
    expect(row).toMatchObject({ customerId, publisherId: '271828', publicKeys: [{ kid: key.kid }] });
  });

  // Each looks free to all of them: only the database can tell who was first.
  it('several admins add the same at once: one succeeds, the others are told what is taken', async () => {
    const customers = service.app.get(CustomersService);
    const atOnce = async (code: string, add: (n: number) => Promise<unknown>) => {
      const results = await Promise.allSettled([1, 2, 3, 4, 5].map(add));
      const refusals = results.flatMap((result) => (result.status === 'rejected' ? [result.reason] : []));
      expect(refusals, code).toMatchObject(Array(4).fill({ kind: 'invalid', code }));
    };
    await atOnce('name-taken', (n) => customers.create(by, { name: n % 2 ? 'Busy' : 'BUSY' }));
    const { id } = (await customers.list(Scope.everything)).find(({ name }) => name.toLowerCase() === 'busy')!;
    await atOnce('app-taken', (n) => customers.addApp(by, id as CustomerId, { app: 'busy', publisherId: `500${n}` }));
    await atOnce('publisher-taken', (n) =>
      customers.addApp(by, id as CustomerId, { app: `busy-${n}`, publisherId: '600' }),
    );
    expect(await database.db.$count(apps, eq(apps.customerId, id))).toBe(2);
    // One customer and two apps, and no row for what was refused.
    expect(await database.db.$count(adminLog, eq(adminLog.customerId, id))).toBe(3);
  });

  it('the database refuses a notification for an app that does not exist', async () => {
    const line = { eventId: randomUUID(), eventSeq: 1, recipient: 'ana', type: 't', href: '/', params: {} };
    await expect(database.db.insert(notifications).values({ ...line, app: 'nobody' })).rejects.toMatchObject({
      cause: { constraint: 'notifications_app_apps_app_fk' },
    });
  });
});
