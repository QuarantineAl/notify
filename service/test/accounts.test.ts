import { Logger } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountsService } from '../src/accounts/accounts.service.js';
import type { CustomersView, CustomerView } from '../src/admin/admin.contract.js';
import { AdminLog } from '../src/admin-log/admin-log.service.js';
import { AppsService } from '../src/apps/apps.service.js';
import type { Config } from '../src/config.js';
import { CustomersService } from '../src/customers/customers.service.js';
import type { Database, Db } from '../src/db/database.js';
import { CONFIG, DATABASE } from '../src/db/db.module.js';
import { accounts, adminLog, appAccounts, apps, customers, members } from '../src/db/schema.js';
import { seedCustomer } from './support/customers.js';
import {
  adminRoutes,
  call,
  eventually,
  type Harness,
  PUBLIC_URL,
  startService,
  WISHORA_TYPES,
} from './support/harness.js';
import { type FakeNetwork, fakeNetwork } from './support/network.js';

const CUSTOMERS = '/admin/api/customers';
const HISTORY = '/admin/api/history';
const NOBODY = '00000000-0000-4000-8000-000000000000';
const PASSWORD = 'fake-mail-password';
const TOKEN = 'fake-expo-token';

const saved = {
  provider: 'smtp',
  name: 'Mail server',
  host: 'smtp.example.test',
  port: 587,
  user: 'mailer',
  from: 'mail@example.test',
};
const MAIL = { ...saved, password: PASSWORD };
const EXPO = { provider: 'expo', name: 'Expo', accessToken: TOKEN };

describe('customers and their accounts on the admin page', () => {
  let service: Harness;
  let login: string;
  let database: Database;
  // Two customers with one app each.
  let one: string;
  let two: string;

  beforeAll(async () => {
    service = await startService('admin');
    login = await service.zitadel.loginToken('admin-1', { roles: ['notify:admin'], email: 'owner@example.test' });
    database = service.app.get<Database>(DATABASE);
  });

  afterAll(async () => {
    await service?.close();
  });

  beforeEach(async () => {
    for (const table of [appAccounts, accounts, adminLog, apps, customers]) await database.db.delete(table);
    one = await seedCustomer(database, { name: 'One', apps: [{ app: 'wishora', publisherId: '111' }] });
    two = await seedCustomer(database, { name: 'Two', apps: [{ app: 'menuqr', publisherId: '222' }] });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const send = (method: string, path: string, body: unknown = {}, bearer = login, origin = PUBLIC_URL) =>
    call(service.url, method, path, { bearer, origin, body: method === 'GET' ? undefined : body });
  const post = (customer: string, body: unknown) => send('POST', `${CUSTOMERS}/${customer}/accounts`, body);
  const add = async (customer: string, body: unknown): Promise<string> => (await post(customer, body)).body.id;
  const patchApp = (customer: string, app: string, body: unknown) =>
    send('PATCH', `${CUSTOMERS}/${customer}/apps/${app}`, body);
  const list = async () => ((await send('GET', CUSTOMERS)).body as CustomersView).customers;

  const someoneWaits = () =>
    eventually(async () => {
      const { rows } = (await database.db.execute(
        sql`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`,
      )) as unknown as { rows: unknown[] };
      return rows.length > 0;
    });

  it('add a customer, its app and its accounts, and choose them', async () => {
    const created = await send('POST', CUSTOMERS, { name: ' MenuQR ' });
    expect(created).toStrictEqual({ status: 201, body: { id: expect.any(String) } });
    const id = created.body.id as string;
    const done = { status: 204, body: null };
    expect(await send('POST', `${CUSTOMERS}/${id}/apps`, { app: 'menu', publisherId: '333' })).toEqual(done);
    expect(await post(id, MAIL)).toStrictEqual({ status: 201, body: { id: expect.any(String) } });
    const push = await add(id, EXPO);
    expect(await patchApp(id, 'menu', { publisherId: '444', accounts: { push } })).toEqual(done);
    expect(await send('PATCH', `${CUSTOMERS}/${id}`, { name: 'Menu', paused: true })).toEqual(done);

    const customers = await list();
    expect(customers.map(({ name }) => name)).toEqual(['Menu', 'One', 'Two']);
    const changedAt = expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/);
    const untested = { changedAt, state: 'untested' as const, failure: null, lastSuccessAt: null };
    const { host, port, user, from } = saved;
    expect(customers[0]).toStrictEqual({
      id,
      name: 'Menu',
      pausedAt: changedAt,
      removing: false,
      apps: [
        {
          app: 'menu',
          publisherId: '444',
          registered: false,
          bell: { state: 'working', failure: null },
          accounts: { email: null, push },
        },
      ],
      accounts: [
        { id: push, channel: 'push', provider: 'expo', name: 'Expo', smtp: null, usedBy: ['menu'], ...untested },
        {
          id: expect.any(String),
          channel: 'email',
          provider: 'smtp',
          name: 'Mail server',
          smtp: { host, port, user, from },
          usedBy: [],
          ...untested,
        },
      ],
      people: [],
    } satisfies CustomerView);
    expect((await send('GET', `${HISTORY}?customer=${id}`)).body.entries).toHaveLength(8);
  });

  it('change and remove an account', async () => {
    const id = await add(one, MAIL);
    const path = `${CUSTOMERS}/${one}/accounts/${id}`;
    expect((await send('PUT', path, { ...saved, name: 'Renamed', password: '' })).status).toBe(204);
    expect((await list())[0]!.accounts).toMatchObject([{ name: 'Renamed' }]);
    expect(await send('PUT', path, { ...saved, host: 'smtp.other.test' })).toMatchObject({
      status: 422,
      body: { code: 'password-needed', errors: [{ path: 'password' }] },
    });
    await patchApp(one, 'wishora', { accounts: { email: id } });
    expect(await send('DELETE', path)).toMatchObject({ status: 422, body: { code: 'account-in-use' } });
    await patchApp(one, 'wishora', { accounts: { email: null } });
    expect((await send('DELETE', path)).status).toBe(204);
    expect((await list())[0]!.accounts).toEqual([]);
  });

  describe('the database itself', () => {
    const refusedBy = (constraint: string) => ({ cause: { constraint } });
    const use = (values: typeof appAccounts.$inferInsert) => database.db.insert(appAccounts).values(values);

    it('refuses an app with another customer’s account, also with plain SQL', async () => {
      const theirs = await add(two, MAIL);
      const row = { app: 'wishora', channel: 'email', accountId: theirs } as const;
      await expect(use({ ...row, customerId: one })).rejects.toMatchObject(refusedBy('app_accounts_account'));
      await expect(use({ ...row, customerId: two })).rejects.toMatchObject(refusedBy('app_accounts_app'));
    });

    it('refuses a mail account for push, also with plain SQL', async () => {
      const mail = await add(one, MAIL);
      const row = { app: 'wishora', customerId: one, accountId: mail } as const;
      await expect(use({ ...row, channel: 'push' })).rejects.toMatchObject(refusedBy('app_accounts_account'));
      await expect(database.db.update(accounts).set({ channel: 'push' })).rejects.toMatchObject(
        refusedBy('accounts_provider'),
      );
      await use({ ...row, channel: 'email' });
    });

    it('keeps an account in use, and an app that uses one', async () => {
      await patchApp(one, 'wishora', { accounts: { email: await add(one, MAIL) } });
      await expect(database.db.delete(accounts)).rejects.toMatchObject(refusedBy('app_accounts_account'));
      await expect(database.db.delete(apps)).rejects.toMatchObject(refusedBy('app_accounts_app'));
    });
  });

  // The message tells it from a route that doesn't exist.
  it('every route answers 404 for an account or app of another customer', async () => {
    const [own, theirs] = [await add(one, MAIL), await add(two, MAIL)];
    const app = { app: 'new', publisherId: '333' };
    const requests: [route: string, path: string, body?: unknown][] = [
      ['PATCH /:id', `/${NOBODY}`, { paused: true }],
      ['POST /:id/removal', `/${NOBODY}/removal`, { name: 'One' }],
      ['POST /:id/apps', `/${NOBODY}/apps`, app],
      ['POST /:id/failed-events', `/${NOBODY}/failed-events`, { action: 'retry', ids: [NOBODY] }],
      ['POST /:id/accounts', `/${NOBODY}/accounts`, EXPO],
      ['PATCH /:id/apps/:app', `/${one}/apps/menuqr`, { publisherId: '333' }],
      ['PATCH /:id/apps/:app', `/${one}/apps/menuqr`, { accounts: { email: own } }],
      ['PATCH /:id/apps/:app', `/${one}/apps/menuqr`, { accounts: { email: null } }],
      ['PATCH /:id/apps/:app', `/${one}/apps/menuqr`, {}],
      ['PATCH /:id/apps/:app', `/${one}/apps/wishora`, { accounts: { email: theirs } }],
      ['POST /:id/apps/:app/lookups', `/${one}/apps/menuqr/lookups`, { person: 'ana' }],
      ['PUT /:id/accounts/:accountId', `/${one}/accounts/${theirs}`, MAIL],
      ['DELETE /:id/accounts/:accountId', `/${one}/accounts/${theirs}`],
      ['POST /:id/accounts/:accountId/tests', `/${one}/accounts/${theirs}/tests`],
      ['GET /:id/tests/:testId', `/${one}/tests/${NOBODY}`],
      ['POST /:id/people', `/${NOBODY}/people`, { id: '404', role: 'viewer' }],
      ['PATCH /:id/people/:personId', `/${one}/people/404`, { role: 'viewer' }],
      ['DELETE /:id/people/:personId', `/${one}/people/404`],
    ];
    const withId = adminRoutes(service).filter((route) => route.includes(`${CUSTOMERS}/`));
    expect([...new Set(requests.map(([route]) => route.replace('/', `${CUSTOMERS}/`)))].sort()).toEqual(withId);

    const before = [await list(), await database.db.$count(adminLog)];
    for (const [route, path, body] of requests) {
      const answer = await send(route.split(' ')[0]!, `${CUSTOMERS}${path}`, body);
      expect(answer, `${route} ${JSON.stringify(body)}`).toMatchObject({
        status: 404,
        body: { code: 'not-found', message: expect.stringContaining('There is no such') },
      });
    }
    expect(await send('GET', `${HISTORY}?customer=${NOBODY}`)).toMatchObject({
      status: 404,
      body: { message: 'There is no such customer' },
    });
    expect([await list(), await database.db.$count(adminLog)]).toEqual(before);
  });

  it('no answer holds a secret', async () => {
    await patchApp(one, 'wishora', { accounts: { email: await add(one, MAIL), push: await add(one, EXPO) } });
    const gets = adminRoutes(service).filter((route) => route.startsWith('GET'));
    expect(gets).toContain(`GET ${CUSTOMERS}`);
    const sealed = (await database.db.select().from(accounts)).flatMap((row) => [row.secretSealed, row.keyMark]);
    expect(sealed).toHaveLength(4);
    for (const route of gets) {
      const text = JSON.stringify(
        (await send('GET', route.slice(4).replace(':id', one).replace(':testId', NOBODY))).body,
      );
      for (const secret of [PASSWORD, TOKEN, ...sealed]) expect(text, route).not.toContain(secret);
    }
  });

  it('refuses every route without a role and every change from another origin', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const person = await service.zitadel.loginToken('person-1');
    const routes = adminRoutes(service).filter((route) => route.includes(CUSTOMERS) || route.includes(HISTORY));
    expect(routes).toEqual([
      `DELETE ${CUSTOMERS}/:id/accounts/:accountId`,
      `DELETE ${CUSTOMERS}/:id/people/:personId`,
      `GET ${CUSTOMERS}`,
      `GET ${CUSTOMERS}/:id/tests/:testId`,
      `GET ${HISTORY}`,
      `PATCH ${CUSTOMERS}/:id`,
      `PATCH ${CUSTOMERS}/:id/apps/:app`,
      `PATCH ${CUSTOMERS}/:id/people/:personId`,
      `POST ${CUSTOMERS}`,
      `POST ${CUSTOMERS}/:id/accounts`,
      `POST ${CUSTOMERS}/:id/accounts/:accountId/tests`,
      `POST ${CUSTOMERS}/:id/apps`,
      `POST ${CUSTOMERS}/:id/apps/:app/lookups`,
      `POST ${CUSTOMERS}/:id/failed-events`,
      `POST ${CUSTOMERS}/:id/people`,
      `POST ${CUSTOMERS}/:id/removal`,
      `PUT ${CUSTOMERS}/:id/accounts/:accountId`,
    ]);
    for (const route of routes) {
      const [method, path] = route.split(' ') as [string, string];
      const at = path
        .replace(':id', one)
        .replace(':app', 'wishora')
        .replace(':accountId', NOBODY)
        .replace(':personId', '404')
        .replace(':testId', NOBODY);
      expect((await send(method, at, {}, '')).status, route).toBe(401);
      expect(await send(method, at, {}, person), route).toMatchObject({ body: { code: 'role-needed' } });
      if (method === 'GET') continue;
      const foreign = await send(method, at, {}, login, 'https://evil.example.test');
      expect(foreign, route).toMatchObject({ status: 403, body: { code: 'wrong-origin' } });
    }
  });

  describe('what is entered', () => {
    const invalid = { status: 400, body: { code: 'invalid-request' } };

    it.each([
      ['port 25', { port: 25 }, 'port'],
      ['a port as text', { port: '587' }, 'port'],
      ['a scheme', { host: 'smtp://smtp.example.test' }, 'host'],
      ['a space in the host', { host: 'smtp.example.test ' }, 'host'],
      ['a port in the host', { host: 'smtp.example.test:587' }, 'host'],
      ['an empty host', { host: '' }, 'host'],
      ['a long host', { host: `${'a.'.repeat(126)}aa` }, 'host'],
      ['a blank user', { user: '  ' }, 'user'],
      ['a long user', { user: 'u'.repeat(321) }, 'user'],
      ['a user with a control character', { user: 'mail\u0000er' }, 'user'],
      ['a user with half a character', { user: 'mailer\ud800' }, 'user'],
      ['no password', { password: undefined }, 'password'],
      ['an empty password', { password: '' }, 'password'],
      ['a long password', { password: 'p'.repeat(1025) }, 'password'],
      ['a sender with a name', { from: 'Mail <mail@example.test>' }, 'from'],
      ['a missing sender', { from: undefined }, 'from'],
      ['a blank name', { name: ' ' }, 'name'],
      ['a long name', { name: 'n'.repeat(81) }, 'name'],
      ['a name with a control character', { name: 'a\u0000b' }, 'name'],
      ['another provider', { provider: 'pigeon' }, 'provider'],
      ['an unknown field', { security: 'none' }, ''],
      ['a field of the other provider', { accessToken: TOKEN }, ''],
    ])('a mail server: refuses %s', async (_what, wrong, path) => {
      expect(await post(one, { ...MAIL, ...wrong })).toMatchObject({
        ...invalid,
        body: { ...invalid.body, errors: [{ path }] },
      });
      expect(await database.db.$count(accounts)).toBe(0);
    });

    it.each(['127.0.0.1', '::1', 'localhost', 'smtp-1.example.test'])(
      'a mail server: takes the host %s',
      async (host) => {
        expect((await post(one, { ...MAIL, host })).status).toBe(201);
      },
    );

    it.each([
      ['nothing', undefined],
      ['an empty one', ' '],
      ['a space in it', 'fake token'],
      ['one that fits in no header', 'fake…token'],
      ['a long one', 't'.repeat(501)],
    ])('an Expo token: refuses %s', async (_what, accessToken) => {
      expect(await post(one, { ...EXPO, accessToken })).toMatchObject(invalid);
    });

    it('an Expo token is trimmed', async () => {
      const id = await add(one, { ...EXPO, accessToken: ` ${TOKEN}\n` });
      expect(await service.app.get(AccountsService).pushOf(id)).toMatchObject({
        sender: { value: { accessToken: TOKEN } },
      });
    });

    it.each<[string, string, string, unknown]>([
      ['a customer without a name', 'POST', '', {}],
      ['a customer with a blank name', 'POST', '', { name: ' ' }],
      ['a customer with a long name', 'POST', '', { name: 'n'.repeat(81) }],
      ['a customer with a control character', 'POST', '', { name: 'a\u0000b' }],
      ['an unknown field of a customer', 'PATCH', '/:one', { pausedAt: null }],
      ['paused as text', 'PATCH', '/:one', { paused: 'yes' }],
      ['a customer’s id that is none', 'PATCH', '/one', { paused: true }],
      ['an app with a capital', 'POST', '/:one/apps', { app: 'Menu', publisherId: '333' }],
      ['an app with a long name', 'POST', '/:one/apps', { app: 'a'.repeat(64), publisherId: '333' }],
      ['a machine user that is no number', 'POST', '/:one/apps', { app: 'menu', publisherId: 'machine' }],
      ['a machine user with a long number', 'POST', '/:one/apps', { app: 'menu', publisherId: '3'.repeat(31) }],
      ['no machine user', 'PATCH', '/:one/apps/wishora', { publisherId: null }],
      ['a new name for an app', 'PATCH', '/:one/apps/wishora', { app: 'other' }],
      ['an app’s address that is none', 'PATCH', '/:one/apps/Wishora!', {}],
      ['an unknown channel', 'PATCH', '/:one/apps/wishora', { accounts: { sms: null } }],
      ['an account’s id that is none', 'PATCH', '/:one/apps/wishora', { accounts: { email: 'one' } }],
      ['an account’s address that is none', 'DELETE', '/:one/accounts/one', {}],
    ])('refuses %s', async (_what, method, path, body) => {
      expect(await send(method, `${CUSTOMERS}${path.replace(':one', one)}`, body)).toMatchObject(invalid);
      expect(await database.db.$count(adminLog)).toBe(0);
    });
  });

  it('says whether an app has sent its types', async () => {
    const api = await startService('api', service.database);
    try {
      const bearer = api.zitadel.machineToken('111');
      expect((await call(api.url, 'PUT', '/v1/types', { bearer, body: WISHORA_TYPES })).status).toBe(200);
      const registered = (await list()).flatMap((customer) => customer.apps.map((app) => [app.app, app.registered]));
      expect(registered).toEqual([
        ['wishora', true],
        ['menuqr', false],
      ]);
    } finally {
      await database.db.execute(sql`delete from event_types`);
      await api.close();
    }
  });

  // What a customer could reach inside our own network with a server of theirs.
  describe('a mail server with a private address', () => {
    const MANAGER = '77';
    let network: FakeNetwork;
    let manager: string;
    const path = (id: string) => `${CUSTOMERS}/${one}/accounts/${id}`;
    const row = async (id: string) => (await database.db.select().from(accounts).where(eq(accounts.id, id)))[0]!;
    const addAs = (bearer: string, host: string) =>
      send('POST', `${CUSTOMERS}/${one}/accounts`, { ...MAIL, host }, bearer);
    const refused = {
      status: 422,
      body: {
        statusCode: 422,
        code: 'private-address',
        message: 'The mail server has a private address',
        errors: [
          {
            path: 'host',
            message: 'This server has a private address. Enter one that can be reached from the internet.',
          },
        ],
      },
    };

    beforeEach(async () => {
      network = fakeNetwork({
        'smtp.example.test': ['8.8.8.8'],
        'inside.example.test': ['8.8.8.8', '10.0.0.7'],
        // What the system makes of other ways to write 127.0.0.1.
        '127.1': ['127.0.0.1'],
        '2130706433': ['127.0.0.1'],
        '127.0.0.1.': ['127.0.0.1'],
      });
      await database.db.insert(members).values({ customerId: one, userId: MANAGER, role: 'manager' });
      manager = await service.zitadel.loginToken(MANAGER, { roles: ['notify:member'], email: 'ana@one.test' });
    });

    afterEach(async () => {
      await database.db.delete(members);
    });

    it.each([
      '10.0.0.7',
      '127.0.0.1',
      '::1',
      '::ffff:10.0.0.7',
      '127.1',
      '2130706433',
      '127.0.0.1.',
      'inside.example.test',
    ])('a manager can not save a mail server with a private address, by number or by name (%s)', async (host) => {
      expect(await addAs(manager, host)).toStrictEqual(refused);
      expect(await database.db.$count(accounts)).toBe(0);
      const id = (await addAs(manager, saved.host)).body.id as string;
      const before = [await row(id), await database.db.$count(adminLog)];
      expect(await send('PUT', path(id), { ...MAIL, host }, manager)).toStrictEqual(refused);
      // It is said also before the password is asked for again.
      expect(await send('PUT', path(id), { ...saved, host }, manager)).toStrictEqual(refused);
      expect([await row(id), await database.db.$count(adminLog)]).toEqual(before);
    });

    it.each(['10.0.0.7', 'inside.example.test'])('the owner can (%s)', async (host) => {
      const { status, body } = await addAs(login, host);
      expect(status).toBe(201);
      expect(await row(body.id)).toMatchObject({ privateAllowed: true, settings: { host } });
    });

    // Or else its name could be pointed into our network later.
    it.each(['smtp.example.test', '8.8.8.8', 'smtp.unknown.test'])(
      'the owner’s own is allowed no private address when it has none now (%s)',
      async (host) => {
        const { body } = await addAs(login, host);
        expect(await row(body.id)).toMatchObject({ privateAllowed: false });
      },
    );

    it('the owner allows one by saving it again, and that is in the history', async () => {
      const { id } = (await addAs(manager, saved.host)).body;
      const before = await row(id);
      await database.db.delete(adminLog);
      network.names[saved.host] = ['10.0.0.7'];
      // Not by the manager.
      expect((await send('PUT', path(id), saved, manager)).status).toBe(204);
      expect(await row(id)).toEqual(before);
      expect((await send('PUT', path(id), saved)).status).toBe(204);
      const after = await row(id);
      expect(after).toMatchObject({ privateAllowed: true, settings: before.settings });
      // So the worker asks it again at once.
      expect(after.changedAt.getTime()).toBeGreaterThan(before.changedAt.getTime());
      expect(await database.db.select().from(adminLog)).toMatchObject([{ action: 'changed', fields: ['host'] }]);
    });

    // As the rows of before 0.7.0 are.
    it('the owner’s next save takes it back from a public server, and how it is doing still counts', async () => {
      const { id } = (await addAs(login, saved.host)).body;
      await database.db.update(accounts).set({ privateAllowed: true });
      const before = await row(id);
      expect((await send('PUT', path(id), saved)).status).toBe(204);
      expect(await row(id)).toEqual({ ...before, privateAllowed: false });
      expect(await database.db.$count(adminLog)).toBe(1);
    });

    it('an Expo account has no server to allow', async () => {
      const id = await add(one, EXPO);
      await database.db.update(accounts).set({ privateAllowed: true });
      const before = await row(id);
      expect((await send('PUT', path(id), { ...EXPO, accessToken: undefined })).status).toBe(204);
      expect(await row(id)).toEqual(before);
    });

    it('a manager can save a name that can not be looked up: the worker checks it again', async () => {
      const { status, body } = await addAs(manager, 'smtp.unknown.test');
      expect(status).toBe(201);
      expect(await row(body.id)).toMatchObject({ privateAllowed: false });
      expect(network.lookups).toEqual(['smtp.unknown.test']);
    });

    it('a manager who changes only the password keeps the owner’s private server', async () => {
      const host = 'inside.example.test';
      const { id } = (await addAs(login, host)).body;
      for (const change of [
        { password: 'fake-new-password' },
        { name: 'Renamed' },
        { from: 'other@example.test' },
        { user: 'someone', password: 'fake-other-password' },
      ]) {
        expect(await send('PUT', path(id), { ...saved, host, ...change }, manager)).toMatchObject({ status: 204 });
        expect(await row(id), JSON.stringify(change)).toMatchObject({ privateAllowed: true, settings: { host } });
        // Back to what it was, as the owner.
        expect((await send('PUT', path(id), { ...MAIL, host })).status).toBe(204);
      }
    });

    it.each([
      ['another host', { host: 'smtp.example.test' }],
      ['another port', { host: '8.8.8.8', port: 465 }],
    ])('a manager who changes its server makes it public only (%s)', async (_what, change) => {
      const { id } = (await addAs(login, '10.0.0.7')).body;
      expect((await send('PUT', path(id), { ...MAIL, ...change }, manager)).status).toBe(204);
      expect(await row(id)).toMatchObject({ privateAllowed: false });
      // The owner's new password is no new server.
      expect((await send('PUT', path(id), { ...MAIL, ...change, password: 'fake-new-password' })).status).toBe(204);
      expect(await row(id)).toMatchObject({ privateAllowed: false });
      expect((await send('PUT', path(id), { ...MAIL, host: '10.0.0.7' })).status).toBe(204);
      expect(await row(id)).toMatchObject({ privateAllowed: true });
    });

    it('a manager can not take over the owner’s private server with another port', async () => {
      const { id } = (await addAs(login, '10.0.0.7')).body;
      expect(await send('PUT', path(id), { ...MAIL, host: '10.0.0.7', port: 465 }, manager)).toStrictEqual(refused);
      expect(await row(id)).toMatchObject({ privateAllowed: true, settings: { port: 587 } });
    });

    it('the page does not say who chose the server', async () => {
      await addAs(manager, saved.host);
      expect(JSON.stringify(await list())).not.toMatch(/private/i);
    });
  });

  describe('two admins at once', () => {
    it('add the same name: one succeeds', async () => {
      const answers = await Promise.all([1, 2, 3, 4].map(() => post(one, MAIL)));
      expect(answers.map(({ status }) => status).sort((a, b) => a - b)).toEqual([201, 422, 422, 422]);
      expect(answers.filter(({ body }) => body.code === 'name-taken')).toHaveLength(3);
    });

    // Otherwise the kept password would go to the other admin's server.
    it('looks at what is saved only once the other is done', async () => {
      const id = await add(one, MAIL);
      let second: ReturnType<typeof send> | undefined;
      await database.transaction(async ({ db }) => {
        const [row] = await db.select().from(accounts).where(eq(accounts.id, id)).for('update');
        second = send('PUT', `${CUSTOMERS}/${one}/accounts/${id}`, { ...saved, from: 'other@example.test' });
        await someoneWaits();
        await db.update(accounts).set({ settings: { ...row!.settings, host: 'smtp.other.test' } });
      });
      expect(await second).toMatchObject({ status: 422, body: { code: 'password-needed' } });
      expect((await list())[0]!.accounts).toMatchObject([{ smtp: { host: 'smtp.other.test', from: saved.from } }]);
    });

    it('one chooses an account that the other is removing: it is gone', async () => {
      const id = await add(one, MAIL);
      let chosen: ReturnType<typeof send> | undefined;
      await database.transaction(async ({ db }) => {
        await db.delete(accounts);
        chosen = patchApp(one, 'wishora', { accounts: { email: id } });
        await someoneWaits();
      });
      expect(await chosen).toMatchObject({ status: 404, body: { message: 'There is no such account' } });
    });

    it('one removes an account that the other is choosing: it is in use', async () => {
      const id = await add(one, MAIL);
      let removed: ReturnType<typeof send> | undefined;
      await database.transaction(async ({ db }) => {
        await db.insert(appAccounts).values({ app: 'wishora', customerId: one, channel: 'email', accountId: id });
        removed = send('DELETE', `${CUSTOMERS}/${one}/accounts/${id}`);
        await someoneWaits();
      });
      expect(await removed).toMatchObject({ status: 422, body: { code: 'account-in-use' } });
    });
  });

  // It locked every account at once, and changing an app locks two.
  it('encrypting again does not get stuck with an admin who needs two accounts', async () => {
    const [first, second] = [await add(one, MAIL), await add(one, EXPO)].sort() as [string, string];
    const { current: previous } = service.app.get<Config>(CONFIG).settingsKeys!;
    const config = { ...service.app.get<Config>(CONFIG), settingsKeys: { current: 'o'.repeat(32), previous } };
    const worker = new AccountsService(
      config,
      database,
      service.app.get(CustomersService),
      service.app.get(AppsService),
      service.app.get(AdminLog),
    );
    const lock = (db: Db, id: string) => db.select().from(accounts).where(eq(accounts.id, id)).for('key share');
    let resealed: Promise<void> | undefined;
    await database.transaction(async ({ db }) => {
      await lock(db, second);
      resealed = worker.resealAll();
      resealed.catch(() => {});
      await someoneWaits();
      await lock(db, first);
    });
    await resealed;
    const marks = await database.db.selectDistinct({ mark: accounts.keyMark }).from(accounts);
    expect(marks).toHaveLength(1);
    expect(
      await worker.mailOf((await list())[0]!.accounts.find(({ channel }) => channel === 'email')!.id),
    ).toMatchObject({ state: 'on' });
  });

  it('one damaged account does not break the page, and can be repaired on it', async () => {
    const [id, good] = [await add(one, MAIL), await add(two, MAIL)];
    await database.db
      .update(accounts)
      .set({ settings: { host: 1 } })
      .where(eq(accounts.id, id));
    const both = (await list()).map((customer) => customer.accounts[0]);
    expect(both).toMatchObject([
      { id, state: 'unreadable', smtp: null },
      { id: good, state: 'untested', smtp: { host: saved.host } },
    ]);
    expect((await send('PUT', `${CUSTOMERS}/${one}/accounts/${id}`, MAIL)).status).toBe(204);
    expect((await list())[0]!.accounts).toMatchObject([{ state: 'untested', smtp: { host: saved.host } }]);
  });

  it('the worker’s start encrypts again after the key changed, and it serves none of this', async () => {
    const id = await add(one, MAIL);
    const { current: previous } = service.app.get<Config>(CONFIG).settingsKeys!;
    const settingsKeys = { current: 'o'.repeat(32), previous };
    const worker = await startService('worker', service.database, undefined, undefined, { settingsKeys });
    try {
      expect((await call(worker.url, 'GET', CUSTOMERS, { bearer: login })).status).toBe(404);
      expect(await worker.app.get(AccountsService).mailOf(id)).toMatchObject({ state: 'on' });
    } finally {
      await worker.close();
    }
    // The page still has the old key alone.
    expect(await service.app.get(AccountsService).mailOf(id)).toEqual({ state: 'unreadable' });
  });
});
