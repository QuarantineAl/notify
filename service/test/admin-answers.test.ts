import { randomUUID } from 'node:crypto';
import { eq, is, sql } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import type { PgBoss } from 'pg-boss';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Config } from '../src/config.js';
import type { Database } from '../src/db/database.js';
import { CONFIG, DATABASE } from '../src/db/db.module.js';
import { accounts, schema } from '../src/db/schema.js';
import { BOSS, FAN_OUT_DEAD } from '../src/jobs/jobs.module.js';
import {
  adminRoutes,
  eventually,
  FakeExpo,
  FakeSmtp,
  type Harness,
  PUBLIC_URL,
  startService,
} from './support/harness.js';
import { breakBellOf } from './support/customers.js';
import { captureLogs } from './support/logs.js';

// Every table holds values marked SECRET-, and every route is called.
describe('all answers of /admin/api', () => {
  const PATH = '/admin/api';
  let service: Harness;
  let expo: FakeExpo;
  let smtp: FakeSmtp;
  let database: Database;

  beforeAll(async () => {
    expo = await new FakeExpo().start();
    smtp = await new FakeSmtp().start();
    service = await startService('all', undefined, expo, smtp);
    database = service.app.get<Database>(DATABASE);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await service?.close();
    await smtp?.stop();
    await expo?.stop();
  });

  async function fillTables(): Promise<void> {
    const { db } = database;
    const app = 'wishora';
    const recipient = 'SECRET-person';
    const type = 'gift.reserved';
    const eventId = randomUUID();
    const texts = {
      subject: 'SECRET-subject',
      intro: 'SECRET-intro',
      open: 'SECRET-open',
      reason: 'SECRET-reason',
      unsubscribe: 'SECRET-unsubscribe',
      unsubscribed: 'SECRET-unsubscribed',
    };
    await db.update(schema.apps).set({
      email: {
        name: 'SECRET-name',
        url: 'https://SECRET-app.test',
        inboxPath: '/SECRET-inbox',
        templates: { en: texts },
      },
    });
    const [customer] = await db.select().from(schema.customers).limit(1);
    await db.insert(schema.members).values({
      customerId: customer!.id,
      userId: '271',
      role: 'viewer',
      email: 'SECRET-member@example.test',
    });
    await db.insert(schema.eventTypes).values({
      app,
      type,
      paramsSchema: { type: 'object', properties: {} },
      templates: { en: { inApp: { title: 'SECRET-text' } } },
      channels: { inApp: true, email: false, push: true },
    });
    await db.insert(schema.idempotencyKeys).values({ id: eventId, app, key: 'SECRET-key', type, recipients: 1 });
    // An event that failed for good, and the error that pg-boss keeps of it.
    const event = {
      eventId,
      app,
      type,
      recipients: [recipient],
      href: '/SECRET-link',
      params: { event: 'SECRET-param' },
      collapseKey: 'SECRET-collapse',
      channels: { inApp: true, push: true, digest: false },
    };
    const [owner] = await db.select().from(schema.apps).where(eq(schema.apps.app, app));
    const failed = await service.app.get<PgBoss>(BOSS).send(FAN_OUT_DEAD, event, { group: { id: owner!.customerId } });
    await db.execute(sql`update pgboss.job set source_output = '{"message":"SECRET-error"}' where id = ${failed}`);
    const notificationId = randomUUID();
    await db.insert(schema.notifications).values({
      id: notificationId,
      eventId,
      eventSeq: 1,
      app,
      recipient,
      type,
      href: '/SECRET-link',
      params: { event: 'SECRET-param' },
      collapseKey: 'SECRET-collapse',
    });
    await db
      .insert(schema.devices)
      .values({ app, id: randomUUID(), recipient, token: 'SECRET-phone', platform: 'ios' });
    await db.insert(schema.deliveries).values({
      eventId,
      notificationId,
      app,
      recipient,
      channel: 'push',
      token: 'SECRET-phone',
      status: 'failed',
      error: 'SECRET-error',
    });
    await db.insert(schema.emailAddresses).values({ app, recipient, email: 'SECRET-ana@example.test', digestSeq: 1 });
    await db.insert(schema.preferences).values({ app, recipient, channel: 'email', enabled: false });
    await db
      .insert(schema.digests)
      .values({ app, recipient, afterSeq: 0, uptoSeq: 1, status: 'failed', error: 'SECRET-error' });
    await db
      .insert(schema.dailyCounts)
      .values({ day: '2026-12-28', app, type, channel: 'push', outcome: 'accepted', number: 1 });
    await breakBellOf(service, 'new');
  }

  it('hold no secret, also when they refuse, and neither does the log', async () => {
    const logs = captureLogs();
    const answers: string[] = [];
    // The history keeps both of these ids, and must not show them.
    const owner = await service.zitadel.loginToken('SECRET-admin', {
      roles: ['notify:admin'],
      email: 'o@example.test',
    });
    const second = await service.zitadel.loginToken('admin-2', { roles: ['notify:admin'], email: 'o@example.test' });
    const person = await service.zitadel.loginToken('person-1');
    const send = async (
      route: string,
      {
        id = '',
        app = '',
        accountId = '',
        testId = '',
        personId = '',
        query = '',
        body = {},
        bearer = owner,
        origin = PUBLIC_URL,
        requestId = 'SECRET-request',
      }: Request = {},
    ) => {
      const [method, path] = route.split(' ') as [string, string];
      const params: Record<string, string> = { id, app, accountId, testId, personId };
      const response = await fetch(
        `${service.url}${path.replace(/:(\w+)/g, (_param, name: string) => params[name]!)}${query}`,
        {
          method,
          headers: {
            ...(bearer && { authorization: `Bearer ${bearer}` }),
            origin,
            'content-type': 'application/json',
            'x-request-id': requestId,
          },
          ...(method !== 'GET' && { body: JSON.stringify(body) }),
        },
      );
      const text = await response.text();
      // A customer's people are listed with their address, on purpose. Nowhere
      // else, and never in the log.
      const listed = route === `GET ${PATH}/customers` && response.status === 200;
      // And whoever looks someone up is told the id they asked for.
      const looked = route === `POST ${CUSTOMER}/apps/:app/lookups` && response.status === 200;
      answers.push(
        listed
          ? text.replaceAll('SECRET-member@example.test', '')
          : looked
            ? text.replace('"id":"SECRET-person"', '')
            : text,
      );
      return { status: response.status, body: text ? JSON.parse(text) : null };
    };
    interface Request {
      id?: string;
      app?: string;
      accountId?: string;
      testId?: string;
      personId?: string;
      query?: string;
      body?: unknown;
      bearer?: string;
      origin?: string;
      requestId?: string;
    }
    const mail = {
      provider: 'smtp',
      name: 'Mail',
      host: '127.0.0.1',
      port: 587,
      user: 'mailer',
      from: 'mail@example.test',
      password: 'SECRET-password',
    };
    const expoAccount = { provider: 'expo', name: 'Expo', accessToken: 'SECRET-token' };
    const CUSTOMER = `${PATH}/customers/:id`;
    const ACCOUNT = `${CUSTOMER}/accounts/:accountId`;
    const PERSON = `${CUSTOMER}/people/:personId`;
    let customer = '';
    const ids = { email: '', push: '' };
    let testId = '';
    const test = async (accountId: string, code: string | null) => {
      const asked = await send(`POST ${ACCOUNT}/tests`, { id: customer, accountId });
      expect(asked.status).toBe(202);
      testId = asked.body.id;
      const done = await eventually(async () => {
        const { body } = await send(`GET ${CUSTOMER}/tests/:testId`, { id: customer, testId });
        return body.state === 'done' && body;
      });
      expect(done).toEqual({ state: 'done', code });
    };

    // Each route's own requests: what it does, and what it refuses.
    const requests: Record<string, () => Promise<void>> = {
      [`POST ${PATH}/customers`]: async () => {
        const added = await send(`POST ${PATH}/customers`, { body: { name: 'New' } });
        expect(added).toEqual({ status: 201, body: { id: expect.any(String) } });
        customer = added.body.id;
        expect((await send(`POST ${PATH}/customers`, { body: { name: 'new' } })).status).toBe(422);
        expect((await send(`POST ${PATH}/customers`, { body: { name: '', field: 'SECRET-value' } })).status).toBe(400);
      },
      [`PATCH ${CUSTOMER}`]: async () => {
        expect((await send(`PATCH ${CUSTOMER}`, { id: customer, body: { paused: true } })).status).toBe(204);
        expect((await send(`PATCH ${CUSTOMER}`, { id: 'SECRET-id' })).status).toBe(400);
      },
      [`POST ${CUSTOMER}/apps`]: async () => {
        const route = `POST ${CUSTOMER}/apps`;
        const body = { app: 'new', publisherId: '314159' };
        expect((await send(route, { id: customer, body })).status).toBe(204);
        expect((await send(route, { id: customer, body })).status).toBe(422);
        expect((await send(route, { id: customer, body: { app: 'SECRET-app' } })).status).toBe(400);
        await fillTables();
      },
      [`POST ${CUSTOMER}/accounts`]: async () => {
        const route = `POST ${CUSTOMER}/accounts`;
        for (const [channel, body] of [['email', mail] as const, ['push', expoAccount] as const]) {
          const added = await send(route, { id: customer, body });
          expect(added.status).toBe(201);
          ids[channel] = added.body.id;
        }
        expect((await send(route, { id: customer, body: expoAccount })).status).toBe(422);
        expect((await send(route, { id: customer, body: { provider: 'SECRET-provider' } })).status).toBe(400);
        const wrongToken = { ...expoAccount, accessToken: 'SECRET token' };
        expect((await send(route, { id: customer, body: wrongToken })).status).toBe(400);
        const wrongPlaces = { ...mail, host: 'SECRET host', port: 'SECRET-port', user: '', from: 'SECRET-from' };
        expect((await send(route, { id: customer, body: wrongPlaces })).status).toBe(400);
      },
      [`PUT ${ACCOUNT}`]: async () => {
        const at = { id: customer, accountId: ids.email };
        const body = { ...mail, name: 'Renamed' };
        expect((await send(`PUT ${ACCOUNT}`, { ...at, body })).status).toBe(204);
        expect((await send(`PUT ${ACCOUNT}`, { ...at, body: { ...body, user: 'other', password: '' } })).status).toBe(
          422,
        );
        // The page takes only real mail ports, and the fake server has any.
        await database.db
          .update(accounts)
          .set({ settings: sql`${accounts.settings} || ${JSON.stringify({ port: smtp.port })}::jsonb` })
          .where(eq(accounts.id, ids.email));
      },
      [`POST ${ACCOUNT}/tests`]: async () => {
        await test(ids.email, null);
        smtp.login = { user: mail.user, password: 'another' };
        await test(ids.email, 'mail-login-refused');
        for (let n = 1; n <= 3; n++) await test(ids.push, 'AUTHENTICATION_ERROR');
        const refused = await send(`POST ${ACCOUNT}/tests`, { id: customer, accountId: ids.push });
        expect(refused).toMatchObject({ status: 422, body: { code: 'too-many-tests' } });
      },
      [`GET ${CUSTOMER}/tests/:testId`]: async () => {
        const route = `GET ${CUSTOMER}/tests/:testId`;
        expect((await send(route, { id: customer, testId: 'SECRET-id' })).status).toBe(400);
        expect((await send(route, { id: customer, testId, bearer: second })).status).toBe(404);
      },
      [`PATCH ${CUSTOMER}/apps/:app`]: async () => {
        const route = `PATCH ${CUSTOMER}/apps/:app`;
        const at = { id: customer, app: 'new' };
        expect((await send(route, { ...at, body: { accounts: { push: ids.push } } })).status).toBe(204);
        expect((await send(route, { ...at, body: { accounts: { email: ids.push } } })).status).toBe(422);
        expect((await send(route, { ...at, body: { accounts: { sms: 'SECRET-id' } } })).status).toBe(400);
      },
      [`POST ${CUSTOMER}/people`]: async () => {
        const route = `POST ${CUSTOMER}/people`;
        const body = { id: '314', role: 'viewer' };
        expect((await send(route, { id: customer, body })).status).toBe(204);
        expect((await send(route, { id: customer, body })).status).toBe(422);
        expect((await send(route, { id: customer, body: { id: 'SECRET-id', role: 'SECRET-role' } })).status).toBe(400);
      },
      [`PATCH ${PERSON}`]: async () => {
        const at = { id: customer, personId: '314' };
        expect((await send(`PATCH ${PERSON}`, { ...at, body: { role: 'manager' } })).status).toBe(204);
        const wrong = { id: customer, personId: 'SECRET-id', body: { role: 'viewer' } };
        expect((await send(`PATCH ${PERSON}`, wrong)).status).toBe(400);
      },
      [`DELETE ${PERSON}`]: async () => {
        // The one with an address. Only here, after the history was read: it
        // names them by it.
        const seeded = eq(schema.members.userId, '271');
        const [row] = await database.db.select().from(schema.members).where(seeded);
        const at = { id: row!.customerId, personId: '271' };
        expect((await send(`PATCH ${PERSON}`, { ...at, body: { role: 'manager' } })).status).toBe(204);
        expect((await send(`DELETE ${PERSON}`, at)).status).toBe(204);
      },
      [`GET ${PATH}/customers`]: async () => {
        const [added] = (await send(`GET ${PATH}/customers`)).body.customers;
        expect(added).toMatchObject({
          apps: [{ bell: { state: 'failing' } }],
          accounts: [{ state: 'failing' }, { state: 'failing' }],
        });
      },
      [`GET ${PATH}/dashboard`]: async () => {
        const route = `GET ${PATH}/dashboard`;
        const whole = await send(route);
        expect(whole.body.problems).toMatchObject([
          { kind: 'account' },
          { kind: 'account' },
          { kind: 'events' },
          { kind: 'events' },
        ]);
        expect((await send(route, { query: `?customer=${customer}` })).body.table.rows).toMatchObject([
          { key: 'new', failing: ['push', 'bell'] },
        ]);
        expect((await send(route, { query: '?app=wishora&type=gift.reserved&days=90' })).status).toBe(200);
        expect((await send(route, { query: '?app=wishora&type=secret-type' })).status).toBe(404);
        expect((await send(route, { query: '?customer=SECRET-id&app=SECRET-app&type=SECRET-type' })).status).toBe(400);
      },
      [`GET ${PATH}/failed-events`]: async () => {
        const route = `GET ${PATH}/failed-events`;
        expect((await send(route)).body.events).toMatchObject([
          { app: 'new' },
          { app: 'wishora', type: 'gift.reserved', people: 1 },
        ]);
        expect((await send(route, { query: '?app=wishora&type=gift.reserved' })).body.total).toBe(1);
        expect((await send(route, { query: '?app=wishora&before=SECRET-page' })).status).toBe(400);
      },
      [`POST ${CUSTOMER}/failed-events`]: async () => {
        const route = `POST ${CUSTOMER}/failed-events`;
        const [event] = (await send(`GET ${PATH}/failed-events`, { query: '?app=wishora' })).body.events;
        const at = { id: event.customerId };
        const done = await send(route, { ...at, body: { action: 'discard', ids: [event.id] } });
        expect(done).toEqual({ status: 200, body: { done: 1, quiet: 0, gone: 0, tooOld: 0 } });
        expect((await send(route, { ...at, body: { action: 'SECRET-action', ids: ['SECRET-id'] } })).status).toBe(400);
      },
      [`POST ${CUSTOMER}/apps/:app/lookups`]: async () => {
        const route = `POST ${CUSTOMER}/apps/:app/lookups`;
        const [owner] = await database.db.select().from(schema.apps).where(eq(schema.apps.app, 'wishora'));
        const at = { id: owner!.customerId, app: 'wishora' };
        for (const person of ['SECRET-person', 'SECRET-ana@example.test']) {
          const found = await send(route, { ...at, body: { person } });
          expect(found).toMatchObject({ status: 200, body: { found: 'one', hasAddress: true } });
          expect(found.body.lines).toHaveLength(2);
        }
        expect((await send(route, { ...at, body: { person: 'SECRET-other' } })).body).toEqual({ found: 'none' });
        expect((await send(route, { ...at, body: { person: 'SECRET-person', before: 'SECRET-page' } })).status).toBe(
          400,
        );
        expect((await send(route, { ...at, app: 'new', body: { person: 'SECRET-person' } })).status).toBe(404);
      },
      [`DELETE ${ACCOUNT}`]: async () => {
        expect((await send(`DELETE ${ACCOUNT}`, { id: customer, accountId: ids.push })).status).toBe(422);
        expect((await send(`DELETE ${ACCOUNT}`, { id: customer, accountId: ids.email })).status).toBe(204);
      },
      [`POST ${CUSTOMER}/removal`]: async () => {
        const route = `POST ${CUSTOMER}/removal`;
        expect((await send(route, { id: customer, body: { name: 'SECRET-name' } })).status).toBe(422);
        expect((await send(route, { id: customer, body: { field: 'SECRET-value' } })).status).toBe(400);
        const { name } = (await send(`GET ${PATH}/customers`)).body.customers[0];
        expect((await send(route, { id: customer, body: { name } })).status).toBe(202);
        await eventually(async () =>
          (await send(`GET ${PATH}/customers`)).body.customers.every(({ id }: { id: string }) => id !== customer),
        );
      },
      [`GET ${PATH}/me`]: async () => {
        // Its own id is the one id a login may see, so not the marked one.
        const me = { id: 'admin-2', email: 'o@example.test', owner: true, customers: [] };
        expect((await send(`GET ${PATH}/me`, { bearer: second })).body).toEqual(me);
      },
      [`GET ${PATH}/history`]: async () => {
        expect((await send(`GET ${PATH}/history`)).body.entries).toHaveLength(20);
        expect((await send(`GET ${PATH}/history`, { query: '?before=SECRET-page' })).status).toBe(400);
      },
    };
    expect(adminRoutes(service)).toEqual(Object.keys(requests).sort());

    // Deleting comes last, so that there is something left to leak.
    const deletes = Object.keys(requests).filter((route) => /^DELETE|removal$/.test(route));
    for (const route of Object.keys(requests)) if (!deletes.includes(route)) await requests[route]!();
    for (const route of adminRoutes(service)) {
      // A refusal names who and which request in the log, so none marked.
      const refused = {
        id: customer,
        app: 'new',
        accountId: ids.push,
        testId,
        personId: '314',
        body: mail,
        requestId: 'request-1',
      };
      expect((await send(route, { ...refused, bearer: '' })).status).toBe(401);
      expect((await send(route, { ...refused, bearer: person })).status).toBe(403);
      if (route.startsWith('GET')) continue;
      expect((await send(route, { ...refused, bearer: second, origin: 'https://evil.example.test' })).status).toBe(403);
    }

    const sealed = await database.db.select({ sealed: accounts.secretSealed }).from(accounts);
    expect(sealed).toHaveLength(4);
    // A new table must be filled above. Only a removal fills retired_apps.
    for (const table of Object.values(schema)) {
      if (is(table, PgTable) && table !== schema.retiredApps)
        expect(await database.db.$count(table)).toBeGreaterThan(0);
    }
    for (const route of deletes) await requests[route]!();
    expect(await database.db.$count(schema.retiredApps)).toBe(1);
    expect(answers.join('\n')).not.toMatch(/secret[- ]/i);
    expect(logs()).toContain('Refused person-1');
    expect(logs()).toContain('EAUTH');
    expect(logs()).not.toMatch(/secret[- ]/i);
    // What the variables hold, and what is encrypted, can't be marked.
    const { settingsKeys, unsubscribeSecret } = service.app.get<Config>(CONFIG);
    const variables = [expo.accessToken, settingsKeys!.current, unsubscribeSecret];
    for (const secret of [...variables, ...sealed.map((row) => row.sealed)]) {
      expect(secret).toEqual(expect.any(String));
      expect(answers.join('\n')).not.toContain(secret);
      expect(logs()).not.toContain(secret);
    }
  });

  // The parser's own message quotes the text around the mistake.
  it('does not quote a body that is not JSON', async () => {
    const login = await service.zitadel.loginToken('owner', { roles: ['notify:admin'] });
    const response = await fetch(`${service.url}/admin/api/customers`, {
      method: 'POST',
      headers: { authorization: `Bearer ${login}`, origin: PUBLIC_URL, 'content-type': 'application/json' },
      body: '{"name":fake-token}',
    });
    const text = await response.text();
    expect(response.status).toBe(400);
    expect(JSON.parse(text)).toMatchObject({ code: 'invalid-request' });
    expect(text).not.toContain('fake');
  });
});
