import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import type { PgBoss } from 'pg-boss';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { AccountsService } from '../src/accounts/accounts.service.js';
import type { MeView, PostAccount } from '../src/admin/admin.contract.js';
import type { By } from '../src/admin-log/admin-log.service.js';
import { AppsService } from '../src/apps/apps.service.js';
import { type CustomerId, type MemberRole, type Right, Scope } from '../src/auth/scope.js';
import { CustomersService } from '../src/customers/customers.service.js';
import type { Database } from '../src/db/database.js';
import { DATABASE } from '../src/db/db.module.js';
import { adminLog, members } from '../src/db/schema.js';
import { MembersService } from '../src/members/members.service.js';
import { BOSS, FAN_OUT_DEAD } from '../src/jobs/jobs.module.js';
import { seedCustomer } from './support/customers.js';
import { adminRoutes, call, type Harness, PUBLIC_URL, routesAllowing, startService } from './support/harness.js';

const API = '/admin/api';

const mail = (word: string) =>
  ({
    provider: 'smtp',
    name: `${word} mail`,
    host: `smtp.${word}.test`,
    port: 587,
    user: `${word} user`,
    from: `from@${word}.test`,
    password: `${word} password`,
  }) as const satisfies PostAccount;

// What stands in for :id, :app, :type, :accountId, :personId and :testId.
interface Ids {
  id: string;
  app: string;
  type: string;
  accountId: string;
  personId: string;
  testId: string;
  // Only in a body.
  failedId: string;
}

interface Route {
  method: string;
  path: string;
  needs: Right;
  // Valid, so that a refusal is about who asks.
  body?: (ids: Ids) => unknown;
  // With parameters, beside the plain address.
  queries?: string[];
}

// Every route of the page. A new one needs its line here.
const ROUTES: Route[] = [
  { method: 'GET', path: '/me', needs: 'see' },
  {
    method: 'GET',
    path: '/history',
    needs: 'see',
    queries: ['?customer=:id', '?before=1000', '?customer=:id&before=1000'],
  },
  {
    method: 'GET',
    path: '/dashboard',
    needs: 'see',
    queries: [
      '?customer=:id',
      '?app=:app',
      '?app=:app&type=:type',
      '?customer=:id&app=:app&type=:type&channel=push&days=90',
      '?channel=email&days=7',
    ],
  },
  {
    method: 'GET',
    path: '/failed-events',
    needs: 'see',
    queries: ['?customer=:id', '?app=:app', '?customer=:id&app=:app&type=:type'],
  },
  {
    method: 'POST',
    path: '/customers/:id/failed-events',
    needs: 'manage',
    body: ({ failedId }) => ({ action: 'retry', ids: [failedId] }),
  },
  {
    method: 'POST',
    path: '/customers/:id/apps/:app/lookups',
    needs: 'manage',
    body: ({ app }) => ({ person: `person-${app}` }),
  },
  { method: 'GET', path: '/customers', needs: 'see' },
  { method: 'POST', path: '/customers', needs: 'own', body: () => ({ name: 'New' }) },
  { method: 'PATCH', path: '/customers/:id', needs: 'own', body: () => ({ name: 'Renamed', paused: true }) },
  { method: 'POST', path: '/customers/:id/removal', needs: 'own', body: () => ({ name: 'alpha company' }) },
  { method: 'POST', path: '/customers/:id/apps', needs: 'own', body: () => ({ app: 'new', publisherId: '999' }) },
  {
    method: 'PATCH',
    path: '/customers/:id/apps/:app',
    needs: 'manage',
    body: ({ accountId }) => ({ accounts: { email: accountId } }),
  },
  { method: 'POST', path: '/customers/:id/accounts', needs: 'manage', body: () => ({ ...mail('new') }) },
  { method: 'PUT', path: '/customers/:id/accounts/:accountId', needs: 'manage', body: () => ({ ...mail('changed') }) },
  { method: 'DELETE', path: '/customers/:id/accounts/:accountId', needs: 'manage' },
  { method: 'POST', path: '/customers/:id/accounts/:accountId/tests', needs: 'manage' },
  { method: 'GET', path: '/customers/:id/tests/:testId', needs: 'manage' },
  { method: 'POST', path: '/customers/:id/people', needs: 'own', body: () => ({ id: '999', role: 'viewer' }) },
  { method: 'PATCH', path: '/customers/:id/people/:personId', needs: 'manage', body: () => ({ role: 'manager' }) },
  { method: 'DELETE', path: '/customers/:id/people/:personId', needs: 'manage' },
];
const nameOf = ({ method, path }: Route) => `${method} ${API}${path}`;
const OF_ONE_CUSTOMER = ROUTES.filter(({ path }) => path.includes(':id'));
const WITH_ANOTHER_ID = OF_ONE_CUSTOMER.filter(({ path }) => /:(?!id\b)/.test(path));
const byName = (routes: Route[]) => routes.map((route) => [nameOf(route), route] as const);

const NOT_FOUND = { statusCode: 404, code: 'not-found' };
const NOT_ALLOWED = { status: 403, body: { statusCode: 403, code: 'not-allowed' } };

// Alpha and Beta hold their own name in every value.
describe('who may see what on the page', () => {
  let service: Harness;
  let database: Database;
  let alpha: Ids;
  let beta: Ids;
  let warned: MockInstance;

  const OWNER = { id: '1', email: 'owner@team.test' };
  // Of nobody, but in the right form.
  const nobody: Ids = {
    id: randomUUID(),
    app: 'app-nobody',
    type: 'type-nobody',
    accountId: randomUUID(),
    personId: '404',
    testId: randomUUID(),
    failedId: randomUUID(),
  };

  const loginOf = (id: string, email?: string, roles = ['notify:member']) =>
    service.zitadel.loginToken(id, { roles, email });
  const owner = () => loginOf(OWNER.id, OWNER.email, ['notify:admin']);
  const manager = (word = 'alpha') => loginOf(`${word}-manager`, `manager@${word}.test`);
  const viewer = (word = 'alpha') => loginOf(`${word}-viewer`, `viewer@${word}.test`);
  const addMember = async (customerId: string, userId: string, role: MemberRole) => {
    await database.db.insert(members).values({ customerId, userId, role });
  };
  const fill = (text: string, ids: Ids) => text.replace(/:(\w+)/g, (_param, name: keyof Ids) => ids[name]);
  const send = (method: string, path: string, bearer: string, body: unknown = {}) =>
    call(service.url, method, `${API}${path}`, {
      bearer,
      origin: PUBLIC_URL,
      body: method === 'GET' ? undefined : body,
    });
  const ask = ({ method, path, body }: Route, ids: Ids, bearer: string) =>
    send(method, fill(path, ids), bearer, body?.(ids));

  // Everything of one customer, with its jobs. A refusal is of no customer.
  async function rowsOf({ id }: Ids): Promise<Record<string, unknown[]>> {
    const read = async (query: ReturnType<typeof sql>) =>
      ((await database.db.execute(query)) as unknown as { rows: unknown[] }).rows;
    const tables = (await read(
      sql`select table_name as name from information_schema.columns
          where table_schema = 'public' and column_name = 'customer_id' order by 1`,
    )) as { name: string }[];
    const found: Record<string, unknown[]> = {
      customers: await read(sql`select t::text from customers t where id = ${id}`),
      jobs: await read(
        sql`select id, name, state from pgboss.job where data->>'customerId' = ${id} or group_id = ${id} order by id`,
      ),
    };
    for (const { name } of tables) {
      found[name] = await read(sql`select t::text from ${sql.identifier(name)} t where customer_id = ${id} order by 1`);
    }
    return found;
  }

  // Numbers that say whose they are, something that waits and an account that
  // fails.
  async function fillDashboard(id: string, app: string, type: string, accountId: string, number: number) {
    const { db } = database;
    await db.execute(sql`
      insert into event_types (app, type, params_schema, templates, channels) values (${app}, ${type}, '{}', '{}', '{}')`);
    await db.execute(sql`
      insert into daily_counts (day, app, type, channel, outcome, number)
      select current_date - back, ${app}, case channel when 'email' then '' else ${type} end, channel, outcome,
        ${number}::int + back
      from unnest(array[0, 40, 200]) as back
      cross join (values ('push', 'delivered'), ('push', 'failed'), ('push', 'sent'), ('email', 'sent'),
        ('email', 'failed'), ('bell', 'lines'), ('bell', 'read')) as part (channel, outcome)`);
    await db.execute(sql`
      insert into digests (app, recipient, after_seq, upto_seq, created_at)
      select ${app}, 'someone', 0, 1, make_timestamptz(${number / 100}, 1, 1, 0, 0, 0)
      from generate_series(1, 7)`);
    await db.execute(sql`
      insert into digests (app, recipient, after_seq, upto_seq, status) values (${app}, ${`person-${app}`}, 0, 1, 'sent')`);
    await db.execute(sql`
      insert into account_status (account_id, settings_at, last_failure_at, failure_code, failing_since)
      select id, changed_at, now(), 'mail-refused', now() from accounts where id = ${accountId}`);
    await db.execute(sql`
      insert into bell_status (app, last_failure_at, failure_code, failing_since)
      values (${app}, now(), 'event-failed', now())`);
  }

  // One that failed for good.
  async function addFailedEvent(id: string, app: string, type: string): Promise<string> {
    const { rows } = (await database.db.execute(sql`
      insert into idempotency_keys (app, key, type, recipients) values (${app}, ${app}, ${type}, 1) returning id`)) as unknown as {
      rows: { id: string }[];
    };
    const job = {
      eventId: rows[0]!.id,
      app,
      type,
      recipients: [`person of ${app}`],
      href: `/${app}`,
      params: { app },
      channels: { inApp: true, push: true, digest: false },
    };
    const failedId = await service.app.get<PgBoss>(BOSS).send(FAN_OUT_DEAD, job, { group: { id } });
    return failedId!;
  }

  async function fillCustomer(word: string, publisherId: string): Promise<Ids> {
    const app = `app-${word}`;
    const id = await seedCustomer(database, { name: `${word} company`, apps: [{ app, publisherId }] });
    await addMember(id, `${word}-manager`, 'manager');
    await addMember(id, `${word}-viewer`, 'viewer');
    // Over HTTP, so that its history is of its own manager.
    const bearer = await manager(word);
    const added = await send('POST', `/customers/${id}/accounts`, bearer, mail(word));
    expect(added.status).toBe(201);
    const accountId = added.body.id as string;
    const chosen = await send('PATCH', `/customers/${id}/apps/${app}`, bearer, { accounts: { email: accountId } });
    expect(chosen.status).toBe(204);
    // No worker runs here, so its job stays.
    const asked = await send('POST', `/customers/${id}/accounts/${accountId}/tests`, bearer);
    expect(asked.status).toBe(202);
    // Zitadel's ids are numbers.
    const personId = `${publisherId}1`;
    await database.db
      .insert(members)
      .values({ customerId: id, userId: personId, role: 'viewer', email: `p@${word}.test` });
    const type = `type-${word}`;
    await fillDashboard(id, app, type, accountId, word === 'alpha' ? 100_000 : 700_000);
    return { id, app, type, accountId, personId, testId: asked.body.id, failedId: await addFailedEvent(id, app, type) };
  }

  beforeAll(async () => {
    service = await startService('admin');
    database = service.app.get<Database>(DATABASE);
    alpha = await fillCustomer('alpha', '100');
    beta = await fillCustomer('beta', '200');
  });

  beforeEach(() => {
    // The guard warns about each refusal.
    warned = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await service?.close();
  });

  it('every route of the page is in ROUTES', () => {
    expect(ROUTES.map(nameOf).sort()).toEqual(adminRoutes(service));
  });

  // The guard checks the customer by this name. One called :customerId would
  // pass it unseen.
  it('every route of the page with a parameter names the customer first, as :id', () => {
    const withParameter = adminRoutes(service).filter((route) => route.includes(':'));
    expect(withParameter).not.toEqual([]);
    for (const route of withParameter) expect(route).toMatch(/^[A-Z]+ \/admin\/api\/customers\/:id(\/|$)/);
  });

  // Or else the tests here would not know of it.
  it('a login for the page opens its own routes and no others', async () => {
    const all = await startService('all');
    try {
      expect(routesAllowing(all, 'admin')).toEqual(adminRoutes(all));
      // It does find those of others.
      expect(routesAllowing(all, 'publisher')).toContain('POST /v1/events');
    } finally {
      await all.close();
    }
  });

  describe.each([
    ['manager', manager],
    ['viewer', viewer],
  ] as const)('as Alpha’s %s', (role, login) => {
    const may = (needs: Right) => needs === 'see' || (role === 'manager' && needs === 'manage');

    it.each(byName(OF_ONE_CUSTOMER))(
      '%s: Beta is as unknown as a customer that does not exist',
      async (_name, route) => {
        const bearer = await login();
        const before = await rowsOf(beta);
        const answer = await ask(route, beta, bearer);
        expect(answer).toMatchObject({ status: 404, body: NOT_FOUND });
        expect(answer).toStrictEqual(await ask(route, nobody, bearer));
        expect(answer).toStrictEqual(await ask(route, { ...nobody, id: 'not-an-id' }, bearer));
        expect(await rowsOf(beta)).toEqual(before);
      },
    );

    it.each(byName(WITH_ANOTHER_ID))('%s: something of Beta under Alpha’s own address', async (_name, route) => {
      const bearer = await login();
      const before = [await rowsOf(alpha), await rowsOf(beta)];
      const answer = await ask(route, { ...beta, id: alpha.id }, bearer);
      expect(answer).toMatchObject(may(route.needs) ? { status: 404, body: NOT_FOUND } : NOT_ALLOWED);
      expect(answer).toStrictEqual(await ask(route, { ...nobody, id: alpha.id }, bearer));
      expect([await rowsOf(alpha), await rowsOf(beta)]).toEqual(before);
    });

    it.each(byName(ROUTES.filter(({ needs }) => !may(needs))))('%s: not allowed', async (_name, route) => {
      const before = await rowsOf(alpha);
      expect(await ask(route, alpha, await login())).toMatchObject(NOT_ALLOWED);
      expect(await rowsOf(alpha)).toEqual(before);
    });

    it('no answer to Alpha contains BETA', async () => {
      const bearer = await login();
      const texts: string[] = [];
      for (const route of ROUTES.filter(({ method }) => method === 'GET')) {
        for (const query of ['', ...(route.queries ?? [])]) {
          const own = await send('GET', fill(route.path + query, alpha), bearer);
          expect(own.status, route.path + query).toBe(may(route.needs) ? 200 : 403);
          texts.push(JSON.stringify(own.body));
          // Also not when it is asked for Beta.
          texts.push(JSON.stringify((await send('GET', fill(route.path + query, beta), bearer)).body));
        }
      }
      const all = texts.join('\n').toLowerCase();
      // Or else there would be nothing to find.
      for (const theirs of ['alpha company', 'app-alpha', 'type-alpha', 'alpha mail', 'manager@alpha.test', '100000'])
        expect(all).toContain(theirs);
      for (const theirs of [
        'beta',
        beta.id,
        beta.accountId,
        beta.testId,
        beta.failedId,
        '200"',
        `"${beta.personId}"`,
        '700000',
        '700040',
        '1400000',
        '7000-01-01',
      ])
        expect(all).not.toContain(theirs);
    });

    it('the history of Beta is as unknown as that of a customer that does not exist', async () => {
      const bearer = await login();
      const answer = await send('GET', `/history?customer=${beta.id}`, bearer);
      expect(answer).toMatchObject({ status: 404, body: NOT_FOUND });
      expect(answer).toStrictEqual(await send('GET', `/history?customer=${nobody.id}`, bearer));
    });
  });

  // The sums of all customers would be of Alpha and Beta together.
  it('the dashboard counts only what is in the scope', async () => {
    const sentFor = async (bearer: string) => (await send('GET', '/dashboard', bearer)).body.totals.sent;
    expect(await sentFor(await viewer())).toBe(200_000);
    expect(await sentFor(await viewer('beta'))).toBe(1_400_000);
    expect(await sentFor(await owner())).toBe(1_600_000);
    const { waiting } = (await send('GET', '/dashboard', await viewer())).body.totals;
    expect(waiting).toEqual({ number: 7, oldestSince: expect.stringContaining('1000-') });
  });

  // POST: the answer is 200 also for one that isn't theirs, and nothing happens.
  it('a failed event of Beta is gone for Alpha, like one that never was', async () => {
    const before = await rowsOf(beta);
    const bearer = await manager();
    const act = (action: string, id: string) =>
      send('POST', `/customers/${alpha.id}/failed-events`, bearer, { action, ids: [id] });
    for (const action of ['retry', 'discard']) {
      const answer = await act(action, beta.failedId);
      expect(answer).toStrictEqual({ status: 200, body: { done: 0, quiet: 0, gone: 1, tooOld: 0 } });
      expect(answer).toStrictEqual(await act(action, nobody.failedId));
    }
    expect(await rowsOf(beta)).toEqual(before);
  });

  // POST too. Nobody learns that Beta knows someone, not even in an app of the
  // same people.
  it('a person of Beta is found by Beta only', async () => {
    const find = (one: Ids, bearer: string, person: string) =>
      send('POST', `/customers/${one.id}/apps/${one.app}/lookups`, bearer, { person });
    const theirs = `person-${beta.app}`;
    expect((await find(beta, await manager('beta'), theirs)).body).toMatchObject({ found: 'one', id: theirs });
    const answer = await find(alpha, await manager(), theirs);
    expect(answer).toStrictEqual({ status: 200, body: { found: 'none' } });
    expect(answer).toStrictEqual(await find(alpha, await manager(), 'person-nobody'));
  });

  it.each(['app=:app', 'customer=:own&app=:app'])(
    'the failed events with Beta’s %s are as unknown as with one that does not exist',
    async (query) => {
      const bearer = await viewer();
      const path = `/failed-events?${query}`.replace(':own', alpha.id);
      const answer = await send('GET', fill(path, beta), bearer);
      expect(answer).toMatchObject({ status: 404, body: NOT_FOUND });
      expect(answer).toStrictEqual(await send('GET', fill(path, nobody), bearer));
    },
  );

  it.each(['app=:app', 'app=:app&type=:type', 'customer=:own&app=:app', 'app=:mine&type=:type'])(
    'the dashboard with Beta’s %s is as unknown as with one that does not exist',
    async (query) => {
      const bearer = await viewer();
      const path = `/dashboard?${query}`.replace(':own', alpha.id).replace(':mine', alpha.app);
      const answer = await send('GET', fill(path, beta), bearer);
      expect(answer).toMatchObject({ status: 404, body: NOT_FOUND });
      expect(answer).toStrictEqual(await send('GET', fill(path, nobody), bearer));
    },
  );

  it('a manager may use each route that needs no more', async () => {
    const bearer = await manager();
    const by: By = { admin: { ...OWNER, isOwner: true }, requestId: 'r' };
    for (const route of ROUTES.filter(({ needs }) => needs !== 'own')) {
      // One of its own for each, since some change or remove it.
      const spare = { ...mail('alpha'), name: `alpha ${nameOf(route)}` };
      const { id: accountId } = await service.app.get(AccountsService).add(by, alpha.id as CustomerId, spare);
      const personId = `7${ROUTES.indexOf(route)}`;
      await addMember(alpha.id, personId, 'viewer');
      const answer = await ask(route, { ...alpha, accountId, personId }, bearer);
      expect(answer.status, nameOf(route)).toBeLessThan(300);
    }
    const back = { accounts: { email: alpha.accountId } };
    expect((await send('PATCH', `/customers/${alpha.id}/apps/${alpha.app}`, bearer, back)).status).toBe(204);
  });

  it('a manager can not give their own app an account of Beta', async () => {
    const bearer = await manager();
    const before = [await rowsOf(alpha), await rowsOf(beta)];
    const choose = (accountId: string) =>
      send('PATCH', `/customers/${alpha.id}/apps/${alpha.app}`, bearer, { accounts: { email: accountId } });
    const answer = await choose(beta.accountId);
    expect(answer).toMatchObject({ status: 404, body: NOT_FOUND });
    expect(answer).toStrictEqual(await choose(nobody.accountId));
    expect([await rowsOf(alpha), await rowsOf(beta)]).toEqual(before);
  });

  it('a manager may not change the machine user, and then nothing of the request happens', async () => {
    const before = await rowsOf(alpha);
    const path = `/customers/${alpha.id}/apps/${alpha.app}`;
    const body = { publisherId: '999', accounts: { email: null } };
    expect(await send('PATCH', path, await manager(), body)).toMatchObject(NOT_ALLOWED);
    expect(await rowsOf(alpha)).toEqual(before);
  });

  it('a manager sees how an account logs in, a viewer does not, and neither sees the machine user', async () => {
    const seenBy = async (bearer: string) => {
      const { customers } = (await send('GET', '/customers', bearer)).body;
      expect(customers).toHaveLength(1);
      const account = customers[0].accounts.find(({ id }: { id: string }) => id === alpha.accountId);
      return { publisherId: customers[0].apps[0].publisherId, smtp: account.smtp, name: account.name };
    };
    const { host, port, user, from, name } = mail('alpha');
    expect(await seenBy(await manager())).toEqual({ publisherId: null, smtp: { host, port, user, from }, name });
    expect(await seenBy(await viewer())).toEqual({ publisherId: null, smtp: null, name });
  });

  it('only who asked for a test sees its result', async () => {
    await addMember(alpha.id, 'alpha-second', 'manager');
    const second = await loginOf('alpha-second', 'second@alpha.test');
    const path = `/customers/${alpha.id}/tests/${alpha.testId}`;
    expect(await send('GET', path, second)).toMatchObject({ status: 404, body: NOT_FOUND });
    expect((await send('GET', path, await manager())).status).toBe(200);
  });

  it('a test is found only at its own customer, also by someone of both', async () => {
    await addMember(alpha.id, 'of-both', 'manager');
    await addMember(beta.id, 'of-both', 'manager');
    const bearer = await loginOf('of-both', 'both@example.test');
    const asked = await send('POST', `/customers/${beta.id}/accounts/${beta.accountId}/tests`, bearer);
    expect((await send('GET', `/customers/${beta.id}/tests/${asked.body.id}`, bearer)).status).toBe(200);
    expect(await send('GET', `/customers/${alpha.id}/tests/${asked.body.id}`, bearer)).toMatchObject({
      status: 404,
      body: NOT_FOUND,
    });
    await database.db.delete(members).where(eq(members.userId, 'of-both'));
  });

  // The page puts these together, and would leave out what is of nobody it
  // shows. So each is asked by itself.
  it('each list gives only what is in the scope', async () => {
    const scope = Scope.of([{ customerId: alpha.id, role: 'viewer' }]);
    for (const list of [CustomersService, AppsService, AccountsService].map((one) => service.app.get(one))) {
      const text = JSON.stringify(await list.list(scope));
      expect(text).toContain(alpha.id);
      expect(text).not.toContain('beta');
      expect(await list.list(Scope.of([]))).toEqual([]);
      expect(JSON.stringify(await list.list(Scope.everything))).toContain('beta');
    }
    const people = service.app.get(MembersService);
    expect(new Set((await people.listFor(scope)).map(({ customerId }) => customerId))).toEqual(new Set([alpha.id]));
    expect(await people.listFor(Scope.of([]))).toEqual([]);
    expect(JSON.stringify(await people.listFor(Scope.everything))).toContain(beta.id);
  });

  describe('GET me', () => {
    const me = async (bearer: string) => (await send('GET', '/me', bearer)).body as MeView;
    const kept = (userId: string) => database.db.select().from(members).where(eq(members.userId, userId));

    it('says who someone is and what of which customer, by name', async () => {
      await addMember(beta.id, 'in-both', 'manager');
      await addMember(alpha.id, 'in-both', 'viewer');
      expect(await me(await loginOf('in-both', 'both@example.test'))).toStrictEqual({
        id: 'in-both',
        email: 'both@example.test',
        owner: false,
        customers: [
          { id: alpha.id, name: 'alpha company', role: 'viewer' },
          { id: beta.id, name: 'beta company', role: 'manager' },
        ],
      });
      await database.db.delete(members).where(eq(members.userId, 'in-both'));
    });

    it('keeps the address and the hour of the last visit, for every customer of theirs', async () => {
      await addMember(alpha.id, 'visitor', 'viewer');
      await addMember(beta.id, 'visitor', 'viewer');
      expect(await kept('visitor')).toMatchObject(Array(2).fill({ email: null, seenAt: null }));
      await me(await loginOf('visitor', 'first@example.test'));
      const rows = await kept('visitor');
      expect(rows).toMatchObject(Array(2).fill({ email: 'first@example.test' }));
      const seenAt = rows[0]!.seenAt!;
      expect(Date.now() - seenAt.getTime()).toBeLessThan(61 * 60_000);
      expect(seenAt.getTime() % 3_600_000).toBe(0);

      await me(await loginOf('visitor', 'second@example.test'));
      expect(await kept('visitor')).toMatchObject(Array(2).fill({ email: 'second@example.test' }));
      // No longer confirmed.
      await me(await loginOf('visitor'));
      expect(await kept('visitor')).toMatchObject(Array(2).fill({ email: null }));
      await database.db.delete(members).where(eq(members.userId, 'visitor'));
    });
  });

  it('someone with notify:member on no list gets an empty list and no history', async () => {
    const bearer = await loginOf('stranger', 'stranger@example.test');
    expect((await send('GET', '/me', bearer)).body).toStrictEqual({
      id: 'stranger',
      email: 'stranger@example.test',
      owner: false,
      customers: [],
    });
    expect(await send('GET', '/customers', bearer)).toMatchObject({ status: 200, body: { customers: [] } });
    expect(await send('GET', '/history', bearer)).toStrictEqual({ status: 200, body: { entries: [], next: null } });
    expect(await send('GET', `/history?customer=${alpha.id}`, bearer)).toMatchObject({ status: 404, body: NOT_FOUND });
  });

  it('without either role: 403 role-needed on every route, which only the log keeps', async () => {
    // Also when they are on the list.
    await addMember(alpha.id, 'roleless', 'manager');
    const bearer = await loginOf('roleless', 'roleless@example.test', ['notify:publish']);
    const before = await database.db.$count(adminLog);
    for (const route of ROUTES) {
      const answer = await ask(route, alpha, bearer);
      expect(answer, nameOf(route)).toMatchObject({ status: 403, body: { code: 'role-needed' } });
    }
    expect(await database.db.$count(adminLog)).toBe(before);
    const lines = warned.mock.calls.map(String);
    expect(lines).toHaveLength(ROUTES.length);
    for (const line of lines) expect(line).toMatch(/^Refused roleless: .*role-needed \(request /);
    expect(lines.join()).not.toContain('@');
    await database.db.delete(members).where(eq(members.userId, 'roleless'));
  });

  it('an id in capitals is the same customer, and no way around the scope', async () => {
    const [own, theirs] = [alpha.id.toUpperCase(), beta.id.toUpperCase()];
    expect(own).not.toBe(alpha.id);
    for (const bearer of [await owner(), await manager()]) {
      const history = await send('GET', `/history?customer=${own}`, bearer);
      expect(history).toStrictEqual(await send('GET', `/history?customer=${alpha.id}`, bearer));
      expect(history.body.entries).not.toEqual([]);
      expect((await send('PATCH', `/customers/${own}/apps/${alpha.app}`, bearer, {})).status).toBe(204);
    }
    const bearer = await manager();
    const unknown = { status: 404, body: NOT_FOUND };
    expect(await send('GET', `/history?customer=${theirs}`, bearer)).toMatchObject(unknown);
    expect(await send('PATCH', `/customers/${theirs}/apps/${beta.app}`, bearer, {})).toMatchObject(unknown);
  });

  it('notify:admin wins when someone is a member too', async () => {
    await addMember(alpha.id, 'both-roles', 'viewer');
    const bearer = await loginOf('both-roles', 'both@team.test', ['notify:member', 'notify:admin']);
    expect((await send('GET', '/me', bearer)).body).toMatchObject({ owner: true, customers: [] });
    expect((await send('GET', '/customers', bearer)).body.customers).toMatchObject(
      expect.arrayContaining([
        expect.objectContaining({ id: alpha.id, apps: [expect.objectContaining({ publisherId: '100' })] }),
        expect.objectContaining({ id: beta.id }),
      ]),
    );
    for (const paused of [true, false]) {
      expect((await send('PATCH', `/customers/${alpha.id}`, bearer, { paused })).status).toBe(204);
    }
    // They are the team here too, and their address isn't kept for Alpha.
    const { entries } = (await send('GET', `/history?customer=${alpha.id}`, await viewer())).body;
    expect(entries[0]).toMatchObject({ action: 'resumed', by: { team: true, email: null } });
    const [row] = await database.db.select().from(members).where(eq(members.userId, 'both-roles'));
    expect(row).toMatchObject({ email: null, seenAt: null });
    await database.db.delete(members).where(eq(members.userId, 'both-roles'));
  });

  it('a person taken off the list is refused at the next request', async () => {
    await addMember(alpha.id, 'leaver', 'manager');
    const bearer = await loginOf('leaver', 'leaver@example.test');
    const path = `/customers/${alpha.id}/apps/${alpha.app}`;
    expect((await send('PATCH', path, bearer, {})).status).toBe(204);
    await database.db.update(members).set({ role: 'viewer' }).where(eq(members.userId, 'leaver'));
    expect(await send('PATCH', path, bearer, {})).toMatchObject(NOT_ALLOWED);
    await database.db.delete(members).where(eq(members.userId, 'leaver'));
    expect(await send('PATCH', path, bearer, {})).toMatchObject({ status: 404, body: NOT_FOUND });
    expect((await send('GET', '/customers', bearer)).body.customers).toEqual([]);
  });

  it('a customer sees what the owner did as the team, without id or address', async () => {
    const path = `/customers/${alpha.id}/apps/${alpha.app}`;
    expect((await send('PATCH', path, await owner(), { publisherId: '101' })).status).toBe(204);
    expect((await send('PATCH', path, await owner(), { publisherId: '100' })).status).toBe(204);
    const history = async (bearer: string) => (await send('GET', `/history?customer=${alpha.id}`, bearer)).body;
    const changed = { action: 'changed', object: 'app', fields: ['publisherId'] };

    expect((await history(await owner())).entries[0]).toMatchObject({
      ...changed,
      by: { team: true, email: OWNER.email },
    });
    for (const bearer of [await manager(), await viewer()]) {
      const seen = await history(bearer);
      expect(seen.entries[0]).toStrictEqual({
        ...changed,
        at: expect.any(String),
        customer: { id: alpha.id, name: 'alpha company' },
        subject: alpha.app,
        by: { team: true, email: null },
        number: null,
      });
      expect(JSON.stringify(seen)).not.toContain('team.test');
    }
    // Their own people have their address there.
    const all = JSON.stringify(await history(await viewer()));
    expect(all).toContain('{"team":false,"email":"manager@alpha.test"}');
  });

  it('a filter that names an app of others is kept like a customer of others', async () => {
    await addMember(alpha.id, 'curious', 'viewer');
    const bearer = await loginOf('curious', 'curious@example.test');
    const mine = eq(adminLog.adminId, 'curious');
    await send('GET', `/failed-events?app=${beta.app}`, bearer);
    for (const query of [`app=${alpha.app}`, `app=${beta.app}`, 'app=nothing', `customer=${beta.id}`]) {
      await send('GET', `/dashboard?${query}`, bearer);
    }
    const kept = await database.db.select().from(adminLog).where(mine);
    expect(kept).toHaveLength(4);
    // Not which one, and nobody but the owner sees it.
    for (const row of kept)
      expect(row).toMatchObject({
        subject: expect.stringMatching(/^GET \/admin\/api\/(dashboard|failed-events)$/),
        customerId: null,
      });
    expect(warned.mock.calls.map(String).join('\n')).not.toMatch(/app-beta|nothing/);
    await Promise.all(Array.from({ length: 12 }, () => send('GET', `/dashboard?app=${beta.app}`, bearer)));
    expect(await database.db.$count(adminLog, mine)).toBe(10);
    // The owner may see all of them, so that is only a wrong address.
    const before = await database.db.$count(adminLog);
    expect((await send('GET', '/dashboard?app=nothing', await owner())).status).toBe(404);
    expect(await database.db.$count(adminLog)).toBe(before);
  });

  it('a refusal is in the history, at most 10 an hour', async () => {
    await addMember(alpha.id, 'prober', 'viewer');
    const bearer = await loginOf('prober', 'prober@example.test');
    const mine = eq(adminLog.adminId, 'prober');
    const refusedAt = [`/customers/${beta.id}`, `/customers/${alpha.id}`];
    await send('GET', `/history?customer=${beta.id}`, bearer);
    // At once, so that several of them count the same rows.
    await Promise.all(Array.from({ length: 12 }, (_, n) => send('PATCH', refusedAt[n % 2]!, bearer)));
    expect(await database.db.$count(adminLog, mine)).toBe(10);
    // The log has all of them, and never an address.
    const lines = warned.mock.calls.map(String);
    expect(lines).toHaveLength(13);
    for (const line of lines) expect(line).toContain('Refused prober');
    expect(lines.join()).not.toContain('@');

    // The owner sees them, and no customer does: not even whose they are.
    const { entries } = (await send('GET', '/history', await owner())).body;
    expect(entries.slice(0, 10)).toStrictEqual(
      Array(10).fill({
        at: expect.any(String),
        by: { team: false, email: 'prober@example.test' },
        action: 'refused',
        object: 'request',
        customer: null,
        subject: expect.stringMatching(/^(PATCH \/admin\/api\/customers\/:id|GET \/admin\/api\/history)$/),
        fields: [],
        number: null,
      }),
    );
    for (const login of [bearer, await manager(), await manager('beta')]) {
      expect(JSON.stringify((await send('GET', '/history', login)).body)).not.toContain('refused');
    }
    const [row] = await database.db.select().from(adminLog).where(mine).limit(1);
    expect(row).toMatchObject({ result: 'refused', byTeam: false, customerId: null });

    await database.db
      .update(adminLog)
      .set({ at: sql`now() - interval '61 minutes'` })
      .where(mine);
    await send('PATCH', refusedAt[0]!, bearer);
    expect(await database.db.$count(adminLog, mine)).toBe(11);
  });
});
