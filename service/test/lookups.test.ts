import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LookupView, PersonLine } from '../src/admin/admin.contract.js';
import { AdminLog } from '../src/admin-log/admin-log.service.js';
import { AppsService } from '../src/apps/apps.service.js';
import type { CustomerId } from '../src/auth/scope.js';
import type { Config } from '../src/config.js';
import { CustomersService } from '../src/customers/customers.service.js';
import type { Database } from '../src/db/database.js';
import { CONFIG, DATABASE } from '../src/db/db.module.js';
import { Lookups } from '../src/lookups/lookups.service.js';
import { seedCustomer } from './support/customers.js';
import { accountsOf, call, eventually, FakeExpo, type Harness, PUBLIC_URL, startService } from './support/harness.js';
import { captureLogs } from './support/logs.js';

type Found = Extract<LookupView, { found: 'one' }>;
type News = Extract<PersonLine, { kind: 'news' }>;

const TYPES = {
  defaultLocale: 'en',
  types: ['news', 'other'].map((type) => ({
    type,
    channels: { inApp: true, email: false, push: true },
    params: { type: 'object', properties: {} },
    templates: { en: { inApp: { title: type }, push: { title: type } } },
  })),
};

describe('finding a person', () => {
  let service: Harness;
  let expo: FakeExpo;
  let database: pg.Pool;
  let first: CustomerId;
  let second: CustomerId;

  const rows = async (sql: string, values: unknown[] = []) => (await database.query(sql, values)).rows;
  const owner = () => service.zitadel.loginToken('1', { roles: ['notify:admin'], email: 'owner@team.test' });
  const login = async (id: string, customerId: string, role: string) => {
    await rows(`insert into members (customer_id, user_id, role) values ($1, $2, $3) on conflict do nothing`, [
      customerId,
      id,
      role,
    ]);
    return service.zitadel.loginToken(id, { roles: ['notify:member'] });
  };
  const ask = async (
    body: unknown,
    { app = 'wishora', customer = first as string, bearer }: { app?: string; customer?: string; bearer?: string } = {},
  ) =>
    call(service.url, 'POST', `/admin/api/customers/${customer}/apps/${app}/lookups`, {
      bearer: bearer ?? (await owner()),
      origin: PUBLIC_URL,
      body,
    });
  const look = async (body: Record<string, unknown>, app?: string): Promise<LookupView> => {
    const answer = await ask(body, { app });
    expect(answer.status).toBe(200);
    return answer.body;
  };
  const one = async (body: Record<string, unknown>, app?: string): Promise<Found> => {
    const view = await look(body, app);
    expect(view.found).toBe('one');
    return view as Found;
  };
  const newsOf = ({ lines }: Found) => lines.filter((line): line is News => line.kind === 'news');

  // What the worker writes. `at`: SQL for a time.
  const addEvent = async ({ app = 'wishora', type = 'news', at = 'now()' } = {}): Promise<string> => {
    const [row] = await rows(
      `insert into idempotency_keys (app, key, type, recipients, created_at)
       values ($1, gen_random_uuid()::text, $2, 1, ${at}) returning id`,
      [app, type],
    );
    return row.id;
  };
  const addLine = async (
    sub: string,
    { app = 'wishora', tenant = '', type = 'news', at = 'now()', read = false, event = '' } = {},
  ): Promise<{ id: string; event: string }> => {
    const eventId = event || (await addEvent({ app, type, at }));
    const [row] = await rows(
      `insert into notifications (event_id, event_seq, app, tenant, recipient, type, href, params, collapse_key,
         created_at, updated_at, read_at)
       values ($1, 1, $2, $3, $4, $5, '/SECRET-link', '{"who":"SECRET-name"}', gen_random_uuid()::text,
         ${at}, ${at}, ${read ? 'now()' : 'null'}) returning id`,
      [eventId, app, tenant, sub, type],
    );
    return { id: row.id, event: eventId };
  };
  const addPush = async (
    sub: string,
    {
      app = 'wishora',
      event = '',
      line = null as string | null,
      tenant = '' as string | null,
      status = 'delivered',
      error = null as string | null,
      at = 'now()',
      type = 'news',
    } = {},
  ): Promise<string> => {
    const eventId = event || (await addEvent({ app, type, at }));
    await rows(
      `insert into deliveries (event_id, notification_id, app, tenant, recipient, channel, token, status, error, created_at)
       values ($1, $2, $3, $4, $5, 'push', 'SECRET-' || gen_random_uuid(), $6, $7, ${at})`,
      [eventId, line, app, tenant, sub, status, error],
    );
    return eventId;
  };
  const addEmail = (
    sub: string,
    { app = 'wishora', tenant = '', status = 'sent', error = null as string | null, at = 'now()' } = {},
  ) =>
    rows(
      `insert into digests (app, tenant, recipient, after_seq, upto_seq, status, error, created_at)
       values ($1, $2, $3, 0, 1, $4, $5, ${at})`,
      [app, tenant, sub, status, error],
    );
  const addAddress = (sub: string, email: string, { app = 'wishora', tenant = '', at = 'now()' } = {}) =>
    rows(
      `insert into email_addresses (app, tenant, recipient, email, digest_seq, last_seen_at)
       values ($1, $2, $3, $4, 0, ${at})`,
      [app, tenant, sub, email],
    );
  const addPhone = (sub: string, { app = 'wishora', platform = 'ios', at = 'now()', token = '' } = {}) =>
    rows(`insert into devices (app, id, recipient, token, platform, last_seen_at) values ($1, $2, $3, $4, $5, ${at})`, [
      app,
      randomUUID(),
      sub,
      token || `SECRET-${randomUUID()}`,
      platform,
    ]);
  const turnOff = (sub: string, { tenant = '', type = '', channel = 'email', enabled = false } = {}) =>
    rows(
      `insert into preferences (app, tenant, recipient, type, channel, enabled) values ('wishora', $1, $2, $3, $4, $5)`,
      [tenant, sub, type, channel, enabled],
    );

  beforeAll(async () => {
    expo = await new FakeExpo().start();
    service = await startService('all', undefined, expo);
    database = new pg.Pool(service.database.config);
    first = (await accountsOf(service)).customerId;
    const types = await call(service.url, 'PUT', '/v1/types', { bearer: service.publisher('wishora'), body: TYPES });
    expect(types.status).toBe(200);
    second = await seedCustomer(service.app.get<Database>(DATABASE), {
      name: 'Second',
      apps: [{ app: 'menuqr', publisherId: '300' }],
    });
  });

  beforeEach(async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    await rows(
      'truncate notifications, deliveries, devices, idempotency_keys, admin_log, email_addresses, preferences, digests',
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await database?.end();
    await service?.close();
    await expo?.stop();
  });

  // One of each kind, a minute apart.
  async function fillAna() {
    await addAddress('ana-1', 'Ana@Example.test');
    await addPhone('ana-1', { platform: 'ios', at: `'2026-12-20T10:00Z'` });
    await addPhone('ana-1', { platform: 'android', at: `'2026-12-21T10:00Z'` });
    await turnOff('ana-1', { type: 'other', channel: 'push' });
    await turnOff('ana-1', { channel: 'email' });
    await turnOff('ana-1', { type: 'news', channel: 'push', enabled: true });
    const read = await addLine('ana-1', { at: `now() - interval '1 minute'`, read: true });
    await addPush('ana-1', { ...read, line: read.id, status: 'delivered' });
    await addPush('ana-1', { ...read, line: read.id, status: 'failed', error: 'DeviceNotRegistered' });
    await addEmail('ana-1', { at: `now() - interval '2 minutes'` });
    await addPush('ana-1', { at: `now() - interval '3 minutes'`, type: 'other', status: 'skipped' });
    await addLine('ana-1', { at: `now() - interval '4 minutes'`, type: 'other' });
  }

  const ANA = {
    found: 'one',
    id: 'ana-1',
    hasAddress: true,
    phones: [
      { platform: 'android', seenAt: '2026-12-21T10:00:00.000Z' },
      { platform: 'ios', seenAt: '2026-12-20T10:00:00.000Z' },
    ],
    turnedOff: [
      { tenant: '', type: '', channel: 'email' },
      { tenant: '', type: 'other', channel: 'push' },
    ],
    lines: [
      {
        kind: 'news',
        at: expect.any(String),
        tenant: '',
        type: 'news',
        bell: 'read',
        pushes: expect.arrayContaining([
          { outcome: 'sent', code: null },
          { outcome: 'failed', code: 'DeviceNotRegistered' },
        ]),
      },
      { kind: 'email', at: expect.any(String), tenant: '', outcome: 'sent', code: null },
      {
        kind: 'news',
        at: expect.any(String),
        tenant: '',
        type: 'other',
        bell: null,
        pushes: [{ outcome: 'skipped', code: null }],
      },
      { kind: 'news', at: expect.any(String), tenant: '', type: 'other', bell: 'unread', pushes: [] },
    ],
    next: null,
  };

  it.each(['ana-1', 'Ana@Example.test', 'ana@example.test', 'ANA@EXAMPLE.TEST'])('by %s', async (person) => {
    await fillAna();
    const view = await one({ person });
    expect(view).toStrictEqual(ANA);
    expect(newsOf(view)[0]!.pushes).toHaveLength(2);
  });

  it('an id is taken as it is written', async () => {
    await fillAna();
    expect(await look({ person: 'ANA-1' })).toStrictEqual({ found: 'none' });
  });

  it('an id wins over the address of someone else', async () => {
    await addAddress('ben', 'ana@example.test');
    await addLine('ana@example.test');
    expect(await one({ person: 'ana@example.test' })).toMatchObject({ id: 'ana@example.test', hasAddress: false });
  });

  it('an address of several people: who, and when they were last seen, and nothing else', async () => {
    await addAddress('ana-1', 'family@example.test', { at: `'2026-12-20T10:00Z'` });
    await addAddress('ben', 'Family@example.test', { at: `'2026-12-22T10:00Z'`, tenant: 'salon' });
    await addAddress('cleo', 'cleo@example.test');
    await addLine('ana-1');
    expect(await look({ person: 'family@example.test' })).toStrictEqual({
      found: 'several',
      people: [
        { id: 'ben', tenant: 'salon', seenAt: '2026-12-22T10:00:00.000Z' },
        { id: 'ana-1', tenant: '', seenAt: '2026-12-20T10:00:00.000Z' },
      ],
    });
    expect((await one({ person: 'ana-1' })).lines).toHaveLength(1);
    expect(await one({ person: 'family@example.test', tenant: 'salon' })).toMatchObject({ id: 'ben' });
  });

  it('someone is not hidden behind another person with very many tenants', async () => {
    await addAddress('ben', 'family@example.test', { at: `'2026-12-01T10:00Z'` });
    for (let n = 0; n < 120; n++) await addAddress('ana-1', 'family@example.test', { tenant: `t-${n}` });
    const view = await look({ person: 'family@example.test' });
    expect(view.found).toBe('several');
    const { people } = view as Extract<LookupView, { found: 'several' }>;
    expect(people).toHaveLength(100);
    expect(people.at(-1)).toEqual({ id: 'ben', tenant: '', seenAt: '2026-12-01T10:00:00.000Z' });
  });

  it('one person with the same address in two tenants is one person', async () => {
    await addAddress('ana-1', 'ana@example.test', { tenant: 'salon' });
    await addAddress('ana-1', 'ana@example.test', { tenant: 'spa' });
    expect(await one({ person: 'ana@example.test' })).toMatchObject({ id: 'ana-1', hasAddress: true });
  });

  it('each line names its tenant, and one tenant can be asked for', async () => {
    for (const tenant of ['salon', 'spa', '']) {
      await addLine('ana-1', { tenant });
      await addEmail('ana-1', { tenant });
      await addPush('ana-1', { tenant });
      await turnOff('ana-1', { tenant });
    }
    await addAddress('ana-1', 'ana@example.test', { tenant: 'spa' });
    await addPhone('ana-1');
    const all = await one({ person: 'ana-1' });
    expect(all.lines.map(({ tenant }) => tenant).sort()).toEqual([
      '',
      '',
      '',
      ...Array(3).fill('salon'),
      ...Array(3).fill('spa'),
    ]);
    expect(all.turnedOff.map(({ tenant }) => tenant)).toEqual(['', 'salon', 'spa']);
    for (const tenant of ['salon', 'spa', '']) {
      const view = await one({ person: 'ana-1', tenant });
      expect(view.lines).toHaveLength(3);
      for (const part of [...view.lines, ...view.turnedOff]) expect(part.tenant).toBe(tenant);
      expect(view.turnedOff).toHaveLength(1);
      // A phone is the person's in all of them.
      expect(view.phones).toHaveLength(1);
      expect(view.hasAddress).toBe(tenant === 'spa');
    }
    expect(await look({ person: 'ana@example.test', tenant: 'salon' })).toStrictEqual({ found: 'none' });
  });

  it('a push of before tenants were kept with it: without one, and in none that is asked for', async () => {
    await addPush('ana-1', { tenant: null });
    expect((await one({ person: 'ana-1' })).lines).toMatchObject([{ tenant: '', bell: null }]);
    expect((await one({ person: 'ana-1', tenant: '' })).lines).toEqual([]);
  });

  it('goes back 30 days', async () => {
    for (const days of [29, 31]) {
      const at = `now() - interval '${days} days'`;
      await addLine('ana-1', { at });
      await addPush('ana-1', { at });
      await addEmail('ana-1', { at });
    }
    // An old line with new news.
    const { id } = await addLine('ana-1', { at: `now() - interval '100 days'`, type: 'other' });
    await rows('update notifications set updated_at = now() where id = $1', [id]);
    const { lines } = await one({ person: 'ana-1' });
    expect(lines).toHaveLength(4);
    expect(lines[0]).toMatchObject({ type: 'other', bell: 'unread' });

    await addLine('long-ago', { at: `now() - interval '80 days'` });
    expect(await one({ person: 'long-ago' })).toMatchObject({ lines: [], next: null });
  });

  it('50 at a time, the newest first, without a gap or a repeat while new lines come in', async () => {
    // All within one millisecond, a microsecond apart, three kinds at each
    // moment. The 50th is one of three.
    await rows(`create table moment as select date_trunc('second', now()) - interval '1 minute' as at`);
    for (let n = 0; n < 40; n++) {
      const at = `(select at + interval '${n} microseconds' from moment)`;
      await addLine('ana-1', { at, type: `line-${n}` });
      await addPush('ana-1', { at, type: `push-${n}` });
      await addEmail('ana-1', { at, tenant: `email-${n}` });
    }
    await rows('drop table moment');
    const nameOf = (line: PersonLine) => (line.kind === 'email' ? line.tenant : line.type);
    const seen: string[] = [];
    let before: string | null | undefined;
    const sizes: number[] = [];
    do {
      const view = await one({ person: 'ana-1', ...(before && { before }) });
      sizes.push(view.lines.length);
      seen.push(...view.lines.map(nameOf));
      before = view.next;
      await addLine('ana-1', { type: 'newer' });
      await addPush('ana-1', { type: 'newer' });
      await addEmail('ana-1', { tenant: 'newer' });
      // The last one shown goes away meanwhile.
      const [kind, n] = seen.at(-1)!.split('-');
      if (kind === 'line') await rows('delete from notifications where type = $1', [`line-${n}`]);
      if (kind === 'email') await rows('delete from digests where tenant = $1', [`email-${n}`]);
    } while (before && sizes.length < 10);
    expect(sizes).toEqual([50, 50, 20]);
    expect(new Set(seen).size).toBe(120);
    expect(seen).not.toContain('newer');
    const moments = seen.map((name) => Number(name.split('-')[1]));
    expect(moments).toEqual([...moments].sort((a, b) => b - a));
  });

  it('exactly 50: nothing older', async () => {
    for (let n = 0; n < 50; n++) await addLine('ana-1');
    expect(await one({ person: 'ana-1' })).toMatchObject({ lines: { length: 50 }, next: null });
  });

  // Through the real worker and a fake Expo.
  describe('what the worker writes', () => {
    const publish = async (body: Record<string, unknown>) => {
      const answer = await call(service.url, 'POST', '/v1/events', {
        bearer: service.publisher('wishora'),
        body: {
          app: 'wishora',
          type: 'news',
          href: '/n',
          params: {},
          idempotencyKey: randomUUID(),
          recipients: [{ sub: 'ana-1' }],
          ...body,
        },
      });
      expect(answer.status).toBe(202);
    };
    const linesWhen = (isDone: (news: News[]) => boolean) =>
      eventually(async () => {
        const view = await look({ person: 'ana-1' });
        if (view.found !== 'one') return false;
        const news = newsOf(view);
        const waits = news.some(({ pushes }) => pushes.some(({ outcome }) => outcome === 'waiting'));
        return !waits && isDone(news) && news;
      });

    beforeEach(async () => {
      for (const n of [1, 2]) await addPhone('ana-1', { token: `ExponentPushToken[ana-${n}]` });
    });

    it('a push that is not in the bell has its own line, for all phones, with its tenant', async () => {
      await publish({ channels: { inApp: false }, tenant: 'salon' });
      expect(await linesWhen((news) => news.length === 1)).toStrictEqual([
        {
          kind: 'news',
          at: expect.any(String),
          tenant: 'salon',
          type: 'news',
          bell: null,
          pushes: Array(2).fill({ outcome: 'unanswered', code: null }),
        },
      ]);
    });

    it('a line that newer news replaced shows once, with the newest push and time', async () => {
      await publish({ collapseKey: 'k' });
      const [before] = await linesWhen((news) => news.length === 1 && news[0]!.pushes.length === 2);
      expo.ticketErrors.set('ExponentPushToken[ana-1]', 'MessageTooBig');
      await publish({ collapseKey: 'k', type: 'other' });
      const [line, ...more] = await linesWhen((news) => news[0]!.type === 'other');
      expect(more).toEqual([]);
      expect(line!.at > before!.at).toBe(true);
      expect(line!.pushes).toHaveLength(2);
      expect(line!.pushes).toEqual(
        expect.arrayContaining([
          { outcome: 'failed', code: 'MessageTooBig' },
          { outcome: 'unanswered', code: null },
        ]),
      );
      expect(await rows('select 1 from deliveries')).toHaveLength(4);

      // Withdrawn: it rang, and is not in the bell any more.
      const gone = await call(service.url, 'POST', '/v1/notifications/delete', {
        bearer: service.publisher('wishora'),
        body: { collapseKey: 'k' },
      });
      expect(gone.status).toBe(200);
      const left = await linesWhen((news) => news.length === 2);
      expect(left).toMatchObject([
        { type: 'other', bell: null },
        { type: 'news', bell: null },
      ]);
    });
  });

  it.each([
    ['pending', null, 'waiting', null],
    ['pending', 'unreachable', 'waiting', 'unreachable'],
    ['sent', null, 'unanswered', null],
    ['delivered', null, 'sent', null],
    ['failed', 'http-503', 'failed', 'http-503'],
    ['failed', 'SECRET-error of ana', 'failed', 'unknown'],
    ['skipped', null, 'skipped', null],
  ])('a push that is %s with %s: %s, %s', async (status, error, outcome, code) => {
    const { id, event } = await addLine('ana-1');
    await addPush('ana-1', { event, line: id, status, error });
    expect(newsOf(await one({ person: 'ana-1' }))[0]!.pushes).toStrictEqual([{ outcome, code }]);
  });

  it.each([
    ['pending', 'mail-unreachable', 'waiting', 'mail-unreachable'],
    ['sent', null, 'sent', null],
    ['failed', 'SECRET-error', 'failed', 'unknown'],
    ['skipped', null, 'skipped', null],
  ])('an email that is %s with %s: %s, %s', async (status, error, outcome, code) => {
    await addEmail('ana-1', { status, error });
    const { lines } = await one({ person: 'ana-1' });
    expect(lines).toStrictEqual([{ kind: 'email', at: expect.any(String), tenant: '', outcome, code }]);
  });

  it('nobody knows them: an answer, which the history has too', async () => {
    for (const person of ['nobody', 'nobody@example.test']) {
      expect(await look({ person })).toStrictEqual({ found: 'none' });
    }
    expect(await rows('select action from admin_log')).toEqual(Array(2).fill({ action: 'looked-up' }));
  });

  it.each([
    ['a phone', () => addPhone('ana-1')],
    ['a choice', () => turnOff('ana-1')],
    ['an address', () => addAddress('ana-1', 'ana@example.test')],
    ['an email', () => addEmail('ana-1')],
    ['a push', () => addPush('ana-1')],
  ])('someone with only %s is known', async (_what, add) => {
    await add();
    expect(await one({ person: 'ana-1' })).toMatchObject({ id: 'ana-1' });
  });

  it('nothing of another app or customer, whoever has the same id or address', async () => {
    for (const app of ['termini', 'menuqr']) {
      await addLine('ana-1', { app });
      await addPush('ana-1', { app });
      await addEmail('ana-1', { app });
      await addPhone('ana-1', { app });
      await addAddress('ana-1', 'ana@example.test', { app });
    }
    await addLine('someone-else');
    const manager = await login('mia', first, 'manager');
    for (const person of ['ana-1', 'ana@example.test']) {
      expect((await ask({ person }, { bearer: manager })).body).toStrictEqual({ found: 'none' });
      expect((await one({ person }, 'termini')).lines).toHaveLength(3);
      const unknown = await ask({ person }, { bearer: manager, app: 'nothing' });
      expect(unknown).toMatchObject({ status: 404, body: { code: 'not-found' } });
      expect(await ask({ person }, { bearer: manager, app: 'menuqr' })).toStrictEqual(unknown);
      expect((await ask({ person }, { app: 'menuqr' })).status).toBe(404);
      const foreign = await ask({ person }, { bearer: manager, app: 'menuqr', customer: second });
      expect(foreign).toMatchObject({ status: 404, body: { code: 'not-found' } });
      expect(await ask({ person }, { bearer: manager, customer: randomUUID() })).toStrictEqual(foreign);
    }
    await addLine('ana-1');
    expect((await one({ person: 'ana-1' })).lines).toHaveLength(1);
  });

  it('who may only look is refused', async () => {
    const answer = await ask({ person: 'ana-1' }, { bearer: await login('vic', first, 'viewer') });
    expect(answer).toMatchObject({ status: 403, body: { code: 'not-allowed' } });
  });

  it('nothing of a customer that is being removed', async () => {
    await addLine('ana-1');
    await rows('update customers set removing_since = now() where id = $1', [first]);
    try {
      expect((await ask({ person: 'ana-1' })).body).toMatchObject({ code: 'being-removed' });
      expect(await rows('select 1 from admin_log')).toEqual([]);
    } finally {
      await rows('update customers set removing_since = null');
    }
  });

  it.each([
    {},
    { person: '' },
    { person: 'x'.repeat(321) },
    { person: 'a\0b' },
    { person: '\ud800' },
    { person: 1 },
    { person: 'ana-1', tenant: 'x'.repeat(201) },
    { person: 'ana-1', tenant: '\0' },
    { person: 'ana-1', before: '1' },
    { person: 'ana-1', before: 'x_y' },
    { person: 'ana-1', app: 'termini' },
  ])('refuses %j', async (body) => {
    expect(await ask(body)).toMatchObject({ status: 400, body: { code: 'invalid-request' } });
    expect(await rows('select 1 from admin_log')).toEqual([]);
  });

  it('no text, param, link, token, address, or id of an event or of somebody else', async () => {
    await fillAna();
    await addAddress('somebody', 'somebody@example.test');
    const { event } = await addLine('ana-1');
    await addLine('somebody', { event });
    for (let n = 0; n < 60; n++) {
      const pushed = await addPush('ana-1', { at: `now() - interval '1 hour'` });
      await addPush('somebody', { event: pushed });
    }
    const events = (await rows('select id from idempotency_keys')).map(({ id }) => id as string);
    expect(events.length).toBeGreaterThan(60);
    const page = await one({ person: 'ana@example.test' });
    // The position too. It is of a push that isn't in the bell.
    expect(page).toMatchObject({ next: expect.any(String), lines: { 49: { bell: null } } });
    const text = JSON.stringify([page, await one({ person: 'ana@example.test', before: page.next })]);
    for (const secret of ['SECRET', '@', 'somebody', ...events]) expect(text).not.toContain(secret);
  });

  it('the history says once per search that someone was looked up in this app, and not whom', async () => {
    await addAddress('ana-1', 'ana@example.test');
    for (let n = 0; n < 60; n++) await addLine('ana-1');
    const { next } = await one({ person: 'ana@example.test' });
    await one({ person: 'ana@example.test', before: next });
    const entries = await rows('select * from admin_log');
    expect(entries).toMatchObject([
      {
        admin_id: '1',
        action: 'looked-up',
        object: 'person',
        customer_id: first,
        subject: 'wishora',
        fields: [],
        number: null,
        result: 'ok',
      },
    ]);
    expect(JSON.stringify(entries)).not.toContain('ana');
  });

  // The position of one search would otherwise open every other one unseen.
  describe('a position is only good for its own search', () => {
    const count = async () => (await rows('select count(*)::int as lines from admin_log'))[0].lines as number;
    // Asks with the position, and says how many lines the history got.
    const linesFor = async (asking: Promise<{ status: number }>) => {
      const before = await count();
      expect((await asking).status).toBe(200);
      return (await count()) - before;
    };

    beforeEach(async () => {
      for (const app of ['wishora', 'termini'])
        for (const tenant of ['', 'salon'])
          await rows(
            `insert into notifications (event_id, event_seq, app, tenant, recipient, type, href, params, updated_at)
             select gen_random_uuid(), 1, $1, $2, sub, 'news', '/', '{}', now() - n * interval '1 minute'
             from generate_series(1, 120) n, unnest(array['ana-1', 'ben']) sub`,
            [app, tenant],
          );
      await addAddress('ana-1', 'ana@example.test');
      await addAddress('ben', 'ben@example.test');
    });

    it('its next pages leave no line, by id or by address', async () => {
      const page = await one({ person: 'ana@example.test' });
      expect(await linesFor(ask({ person: 'ana@example.test', before: page.next }))).toBe(0);
      const second = await one({ person: 'ana-1', before: page.next });
      expect(await linesFor(ask({ person: 'ana-1', before: second.next }))).toBe(0);
      const ofTenant = await one({ person: 'ana-1', tenant: '' });
      expect(await linesFor(ask({ person: 'ana-1', tenant: '', before: ofTenant.next }))).toBe(0);
    });

    it.each<[string, Record<string, unknown>, string?]>([
      ['another person', { person: 'ben' }],
      ['another person’s address', { person: 'ben@example.test' }],
      ['nobody', { person: 'nobody' }],
      ['another app', { person: 'ana-1' }, 'termini'],
      ['one tenant', { person: 'ana-1', tenant: 'salon' }],
      ['no tenant', { person: 'ana-1', tenant: '' }],
    ])('used for %s it leaves one', async (_what, body, app) => {
      const { next } = await one({ person: 'ana-1' });
      expect(await linesFor(ask({ ...body, before: next }, { app }))).toBe(1);
    });

    it('used by someone else it leaves one', async () => {
      const { next } = await one({ person: 'ana-1' });
      const bearer = await login('mia', first, 'manager');
      expect(await linesFor(ask({ person: 'ana-1', before: next }, { bearer }))).toBe(1);
    });

    it('a made-up one leaves one, and is answered like any other', async () => {
      const { next } = await one({ person: 'ana-1' });
      const [place, since, signature] = next!.split('.') as [string, string, string];
      const real = await one({ person: 'ana-1', before: next });
      const madeUp = `${place}.${since}.${'A'.repeat(signature.length)}`;
      expect(await linesFor(ask({ person: 'ana-1', before: madeUp }))).toBe(1);
      // Only its own next pages differ: it is a search that starts now.
      const answer = await one({ person: 'ana-1', before: madeUp });
      expect({ ...answer, next: null }).toStrictEqual({ ...real, next: null });
      // The signature of another place.
      const moved = `${place.replace(/^\d/, '9')}.${since}.${signature}`;
      expect(await linesFor(ask({ person: 'ana-1', before: moved }))).toBe(1);
      // A later start, which would make it last longer.
      const longer = `${place}.${Number(since) + 1}.${signature}`;
      expect(await linesFor(ask({ person: 'ana-1', before: longer }))).toBe(1);
    });

    describe('for one hour', () => {
      const START = Date.now();
      const at = (ms: number) => vi.setSystemTime(START + ms);

      beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] });
        at(0);
      });

      afterEach(() => {
        vi.useRealTimers();
      });

      it('after the first search, whatever was asked in between', async () => {
        const { next } = await one({ person: 'ana-1' });
        at(1_800_000);
        const second = await one({ person: 'ana-1', before: next });
        expect(second.next).not.toBeNull();
        at(3_600_000);
        expect(await linesFor(ask({ person: 'ana-1', before: next }))).toBe(0);
        expect(await linesFor(ask({ person: 'ana-1', before: second.next }))).toBe(0);
        at(3_600_001);
        expect(await linesFor(ask({ person: 'ana-1', before: next }))).toBe(1);
        expect(await linesFor(ask({ person: 'ana-1', before: second.next }))).toBe(1);
      });

      it('and the new search has an hour of its own', async () => {
        const { next } = await one({ person: 'ana-1' });
        at(3_600_001);
        const again = await one({ person: 'ana-1', before: next });
        at(7_200_001);
        expect(await linesFor(ask({ person: 'ana-1', before: again.next }))).toBe(0);
        at(7_200_002);
        expect(await linesFor(ask({ person: 'ana-1', before: again.next }))).toBe(1);
      });
    });

    it('after the key was changed an old one only leaves a line', async () => {
      const { next } = await one({ person: 'ana-1' });
      const real = await one({ person: 'ana-1', before: next });
      const config = service.app.get<Config>(CONFIG);
      const lookups = new Lookups(
        { ...config, settingsKeys: { current: 'o'.repeat(32), previous: config.settingsKeys!.current } },
        service.app.get<Database>(DATABASE),
        service.app.get(CustomersService),
        service.app.get(AppsService),
        service.app.get(AdminLog),
      );
      const by = { admin: { id: '1', email: null, isOwner: true }, requestId: 'r' };
      const before = await count();
      const view = await lookups.find(by, first, 'wishora', { person: 'ana-1', before: next! });
      expect(await count()).toBe(before + 1);
      expect(view).toMatchObject({ found: 'one', lines: real.lines });
      await lookups.find(by, first, 'wishora', { person: 'ana-1', before: (view as Found).next! });
      expect(await count()).toBe(before + 1);
    });
  });

  it('whoever deleted their account is found no more', async () => {
    await fillAna();
    await one({ person: 'ana@example.test' });
    const gone = await call(service.url, 'DELETE', '/v1/recipients/ana-1', { bearer: service.publisher('wishora') });
    expect(gone.status).toBe(204);
    for (const person of ['ana-1', 'ana@example.test']) expect(await look({ person })).toStrictEqual({ found: 'none' });
  });

  it('neither the log nor the history has the id or the address, also when it is refused or fails', async () => {
    const logs = captureLogs();
    const manager = await login('mia', first, 'manager');
    const viewer = await login('vic', first, 'viewer');
    for (const person of ['whom-1', 'whom@example.test']) {
      expect((await ask({ person })).status).toBe(200);
      expect((await ask({ person }, { bearer: viewer })).status).toBe(403);
      expect((await ask({ person }, { bearer: manager, app: 'menuqr' })).status).toBe(404);
      expect((await ask({ person }, { bearer: manager, customer: second })).status).toBe(404);
      expect((await ask({ person, [person]: person })).status).toBe(400);
      expect((await ask({ person, before: person })).status).toBe(400);
      for (const table of ['digests', 'email_addresses']) {
        await rows(`alter table ${table} rename to gone`);
        expect((await ask({ person })).status).toBe(500);
        await rows(`alter table gone rename to ${table}`);
      }
    }
    expect(logs()).toContain('Failed query');
    expect(logs()).toContain('Refused vic');
    expect(logs()).not.toContain('whom');
    expect(JSON.stringify(await rows('select * from admin_log'))).not.toContain('whom');
  });
});
