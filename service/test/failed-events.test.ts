import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import pg from 'pg';
import { PgBoss } from 'pg-boss';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DashboardView, FailedEvent, FailedEventsPage, PostFailedEvents } from '../src/admin/admin.contract.js';
import { type CustomerId, Scope } from '../src/auth/scope.js';
import type { Database } from '../src/db/database.js';
import { DATABASE } from '../src/db/db.module.js';
import { FailedEvents } from '../src/events/failed-events.service.js';
import type { FanOutJob } from '../src/events/fan-out.js';
import { FanOutWorker } from '../src/events/fan-out.worker.js';
import { BOSS, FAN_OUT, FAN_OUT_DEAD } from '../src/jobs/jobs.module.js';
import { Removal } from '../src/removal/removal.service.js';
import { seedCustomer } from './support/customers.js';
import {
  accountsOf,
  call,
  createDatabase,
  eventually,
  FakeExpo,
  type Harness,
  PUBLIC_URL,
  startService,
} from './support/harness.js';

const WEEK_SECONDS = 7 * 86_400;

const TYPES = {
  defaultLocale: 'en',
  types: ['news', 'other'].map((type) => ({
    type,
    channels: { inApp: true, email: false, push: true },
    params: { type: 'object', properties: { who: { type: 'string', maxLength: 50 } } },
    templates: { en: { inApp: { title: type }, push: { title: type } } },
  })),
};

function helpersOf(service: () => Harness, database: () => pg.Pool) {
  const rows = async (sql: string, values: unknown[] = []) => (await database().query(sql, values)).rows;
  const owner = () => service().zitadel.loginToken('1', { roles: ['notify:admin'], email: 'owner@team.test' });
  const send = async (method: string, path: string, body?: unknown, bearer?: string) =>
    call(service().url, method, `/admin/api${path}`, {
      bearer: bearer ?? (await owner()),
      origin: PUBLIC_URL,
      body,
    });
  const list = async (query = '', bearer?: string): Promise<FailedEventsPage> => {
    const answer = await send('GET', `/failed-events${query}`, undefined, bearer);
    expect(answer.status).toBe(200);
    return answer.body;
  };
  const act = (customer: string, action: PostFailedEvents['action'], ids: string[], bearer?: string) =>
    send('POST', `/customers/${customer}/failed-events`, { action, ids }, bearer);
  const linesOf = (sub: string) =>
    rows('select event_id, href, read_at from notifications where recipient = $1', [sub]);
  const makeOld = (minutes = 61) =>
    rows(`update idempotency_keys set created_at = now() - make_interval(mins => $1)`, [minutes]);
  return { rows, owner, send, list, act, linesOf, makeOld };
}

describe('events that failed for good', () => {
  let service: Harness;
  let expo: FakeExpo;
  let database: pg.Pool;
  let customer: CustomerId;
  const { rows, list, act, linesOf, makeOld, send } = helpersOf(
    () => service,
    () => database,
  );

  const phone = (sub: string) => `ExponentPushToken[${sub}]`;
  const addPhone = (sub: string) =>
    rows(`insert into devices (app, id, recipient, token, platform) values ('wishora', $1, $2, $3, 'ios')`, [
      randomUUID(),
      sub,
      phone(sub),
    ]);
  const publish = async (body: Record<string, unknown>, app: 'wishora' | 'termini' = 'wishora'): Promise<string> => {
    const answer = await call(service.url, 'POST', '/v1/events', {
      bearer: service.publisher(app),
      body: { app, type: 'news', href: '/n', params: {}, idempotencyKey: randomUUID(), ...body },
    });
    expect(answer.status).toBe(202);
    return answer.body.eventId;
  };
  const to = (...subs: string[]) => ({ recipients: subs.map((sub) => ({ sub })) });

  // The database refuses a line for anybody called like this.
  const breakBell = (name = 'broken-%') =>
    rows(`alter table notifications add constraint broken check (recipient not like '${name}') not valid`);
  const breakPush = () => rows(`alter table deliveries add constraint broken check (false) not valid`);
  const repair = async () => {
    await rows('alter table notifications drop constraint if exists broken');
    await rows('alter table deliveries drop constraint if exists broken');
  };
  const failed = (count: number) =>
    eventually(async () => {
      const page = await list();
      return page.total === count && page.events;
    });
  const settled = () =>
    eventually(async () => {
      const open = await rows(
        `select 1 from pgboss.job where name in ('fan-out', 'push') and state in ('created', 'retry', 'active')`,
      );
      return !open.length;
    });
  const bell = async (app = 'wishora') =>
    (await send('GET', '/customers')).body.customers
      .flatMap(({ apps }: { apps: unknown[] }) => apps)
      .find((one: { app: string }) => one.app === app).bell.state;

  beforeAll(async () => {
    expo = await new FakeExpo().start();
    service = await startService('all', undefined, expo);
    database = new pg.Pool(service.database.config);
    customer = (await accountsOf(service)).customerId;
    for (const app of ['wishora', 'termini'] as const) {
      const answer = await call(service.url, 'PUT', '/v1/types', { bearer: service.publisher(app), body: TYPES });
      expect(answer.status).toBe(200);
    }
    // Fails for good at the first try, instead of after half an hour.
    await service.app.get<PgBoss>(BOSS).updateQueue(FAN_OUT, { retryLimit: 0 });
  });

  beforeEach(async () => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    await rows('truncate notifications, deliveries, devices, idempotency_keys, admin_log, bell_status');
    await rows('delete from pgboss.job');
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await repair();
  });

  afterAll(async () => {
    await database?.end();
    await service?.close();
    await expo?.stop();
  });

  it('are listed with what they are', async () => {
    await breakBell();
    await publish({ ...to('broken-1', 'x'), type: 'other' });
    const [event] = await failed(1);
    expect(event).toStrictEqual({
      id: expect.any(String),
      customerId: customer,
      app: 'wishora',
      type: 'other',
      people: 2,
      publishedAt: expect.any(String),
      failedAt: expect.any(String),
      code: 'event-failed',
      retry: 'yes',
      retryOnceOld: 'no-push',
    });
    const [key] = await rows('select created_at from idempotency_keys');
    expect(event!.publishedAt).toBe(key.created_at.toISOString());
    expect(event!.failedAt >= event!.publishedAt).toBe(true);
  });

  it('a retried event reaches everyone once', async () => {
    await addPhone('a-first');
    await addPhone('broken-1');
    // A batch is 1,000 people, by name: the first had it before the second failed.
    const many = Array.from({ length: 999 }, (_, n) => `b-${n}`);
    await breakBell();
    const eventId = await publish(to('a-first', ...many, 'broken-1', 'z-last'));
    const [event] = await failed(1);
    expect(await linesOf('a-first')).toHaveLength(1);
    expect(await linesOf('z-last')).toHaveLength(0);
    await rows(`update notifications set read_at = now() where recipient = 'a-first'`);
    await repair();

    expect(await act(customer, 'retry', [event!.id])).toEqual({
      status: 200,
      body: { done: 1, quiet: 0, gone: 0, tooOld: 0 },
    });
    await eventually(async () => (await linesOf('z-last')).length);
    await settled();
    expect(
      await rows('select count(*)::int as lines, count(distinct recipient)::int as people from notifications'),
    ).toEqual([{ lines: 1002, people: 1002 }]);
    // It is the same event, and who had read it has nothing new.
    expect(await linesOf('a-first')).toEqual([{ event_id: eventId, href: '/n', read_at: expect.any(Date) }]);
    for (const sub of ['a-first', 'broken-1']) expect(expo.sentTo(phone(sub))).toHaveLength(1);
    expect(await list()).toEqual({ events: [], total: 0, next: null });
  });

  it('a newer event with the same key still wins', async () => {
    await breakBell();
    await publish({ ...to('broken-key'), collapseKey: 'k', href: '/older' });
    const [event] = await failed(1);
    await repair();
    await publish({ ...to('broken-key'), collapseKey: 'k', href: '/newer' });
    await eventually(async () => (await linesOf('broken-key')).length);
    await act(customer, 'retry', [event!.id]);
    await settled();
    expect(await linesOf('broken-key')).toMatchObject([{ href: '/newer' }]);
  });

  it.each([
    ['retry', 'retry'],
    ['retry', 'discard'],
    ['discard', 'discard'],
  ] as const)('two clicks at once: %s and %s', async (one, other) => {
    await breakBell();
    await publish(to('broken-twice'));
    const [event] = await failed(1);
    await repair();
    const answers = await Promise.all([one, other].map((action) => act(customer, action, [event!.id])));
    expect(answers.map(({ body }) => body).sort((a, b) => a.done - b.done)).toEqual([
      { done: 0, quiet: 0, gone: 1, tooOld: 0 },
      { done: 1, quiet: 0, gone: 0, tooOld: 0 },
    ]);
    await settled();
    const isRetried = [one, other][answers.findIndex(({ body }) => body.done)] === 'retry';
    expect(await linesOf('broken-twice')).toHaveLength(isRetried ? 1 : 0);
    expect((await list()).total).toBe(0);
    // Only who did something is in the history.
    expect(await rows('select action from admin_log')).toHaveLength(1);
  });

  it('older than an hour: no phone rings', async () => {
    await addPhone('broken-old');
    await breakBell();
    await publish(to('broken-old'));
    await failed(1);
    await makeOld(59);
    expect((await list()).events).toMatchObject([{ retry: 'yes', retryOnceOld: 'no-push' }]);
    await makeOld(61);
    const { events } = await list();
    expect(events).toMatchObject([{ retry: 'no-push' }]);
    await repair();
    expect((await act(customer, 'retry', [events[0]!.id])).body).toEqual({ done: 1, quiet: 1, gone: 0, tooOld: 0 });
    await eventually(async () => (await linesOf('broken-old')).length);
    await settled();
    expect(await rows('select 1 from deliveries')).toEqual([]);
    expect(expo.sentTo(phone('broken-old'))).toEqual([]);
  });

  it('push only and older: it stays, and can be discarded', async () => {
    await addPhone('ring');
    await breakPush();
    await publish({ ...to('ring'), channels: { inApp: false } });
    await publish(to('ring'));
    await failed(2);
    expect((await list()).events.map(({ retryOnceOld }) => retryOnceOld).sort()).toEqual(['no', 'no-push']);
    await makeOld();
    const { events } = await list();
    expect(events.map(({ retry }) => retry).sort()).toEqual(['no', 'no-push']);
    await repair();
    const ids = events.map(({ id }) => id);
    expect((await act(customer, 'retry', [...ids, ids[0]!])).body).toEqual({ done: 1, quiet: 1, gone: 0, tooOld: 1 });
    const left = await list();
    expect(left.events).toMatchObject([{ retry: 'no' }]);
    expect((await act(customer, 'retry', [left.events[0]!.id])).body).toEqual({
      done: 0,
      quiet: 0,
      gone: 0,
      tooOld: 1,
    });
    expect((await act(customer, 'discard', [left.events[0]!.id])).body).toEqual({
      done: 1,
      quiet: 0,
      gone: 0,
      tooOld: 0,
    });
    expect((await list()).total).toBe(0);
    expect(expo.sentTo(phone('ring'))).toEqual([]);
  });

  it('someone who deleted their account gets nothing from a retry', async () => {
    await breakBell();
    await publish(to('broken-stays', 'leaves'));
    await publish(to('leaves', 'broken-stays'), 'termini');
    // For nobody else: goes away as a whole.
    await breakPush();
    await addPhone('leaves');
    await publish({ ...to('leaves'), channels: { inApp: false } });
    await failed(3);
    const gone = await call(service.url, 'DELETE', '/v1/recipients/leaves', { bearer: service.publisher('wishora') });
    expect(gone.status).toBe(204);
    const { events } = await list();
    expect(events.map(({ app, people }) => `${app} ${people}`).sort()).toEqual(['termini 2', 'wishora 1']);
    await repair();
    await act(
      customer,
      'retry',
      events.map(({ id }) => id),
    );
    await eventually(async () => (await linesOf('broken-stays')).length === 2);
    await settled();
    // In the other app they are still there.
    expect(await rows(`select app from notifications where recipient = 'leaves'`)).toEqual([{ app: 'termini' }]);
  });

  // A batch waits here for a line that somebody else is writing.
  describe('while a worker is at the event', () => {
    let blocker: pg.PoolClient;
    // Also after a test that failed.
    afterEach(() => blocker.release(true));
    // Three batches. The second one hangs.
    const people = Array.from({ length: 2_500 }, (_, n) => `p-${String(n).padStart(4, '0')}`);
    const hang = async () => {
      blocker = await database.connect();
      await blocker.query('begin');
      await blocker.query(
        `insert into notifications (event_id, event_seq, app, recipient, type, href, params, collapse_key)
         values (gen_random_uuid(), 1, 'wishora', 'p-1500', 'news', '/', '{}', 'hang')`,
      );
      await publish({ ...to(...people), collapseKey: 'hang', href: '/hang/1' });
      await eventually(async () => {
        const waits = await rows(
          `select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`,
        );
        return waits.length;
      });
    };
    const goOn = async () => {
      // The request is waiting too by now.
      await new Promise((resolve) => setTimeout(resolve, 300));
      await blocker.query('rollback');
    };
    const count = async () => (await rows('select count(*)::int as lines from notifications'))[0].lines;

    it.each(['p-0001', 'p-1400', 'p-2400'])('%s deletes their account, and gets no line', async (sub) => {
      await hang();
      const gone = call(service.url, 'DELETE', `/v1/recipients/${sub}`, { bearer: service.publisher('wishora') });
      await goOn();
      expect((await gone).status).toBe(204);
      await eventually(async () => (await linesOf('p-2499')).length);
      await settled();
      expect(await linesOf(sub)).toEqual([]);
      expect(await count()).toBe(2_499);
    });

    it('it is withdrawn, and nobody has a line', async () => {
      await hang();
      const gone = call(service.url, 'POST', '/v1/notifications/delete', {
        bearer: service.publisher('wishora'),
        body: { hrefPrefix: '/hang/' },
      });
      await goOn();
      // The third batch was written before it was withdrawn, or not at all.
      expect([2_000, 2_500]).toContain((await gone).body.deleted);
      await settled();
      expect(await count()).toBe(0);
      expect((await list()).total).toBe(0);
    });
  });

  it.each([
    ['link', { hrefPrefix: '/gone/' }],
    ['key', { collapseKey: 'gone-key' }],
    // A single / is no place, so all links here begin with /go.
    ['params', { hrefPrefix: '/go', params: { who: 'Irina' } }],
  ])('a withdrawn notification doesn’t come back, by %s', async (_how, body) => {
    await breakBell();
    await publish({ ...to('broken-w'), href: '/gone/1', collapseKey: 'gone-key', params: { who: 'Irina' } });
    await publish({ ...to('broken-w'), href: '/going/1', collapseKey: 'key', params: { who: 'John' } });
    await failed(2);
    const ask = (app: 'wishora' | 'termini') =>
      call(service.url, 'POST', '/v1/notifications/delete', { bearer: service.publisher(app), body });
    await ask('termini');
    expect((await list()).total).toBe(2);
    // It counts lines in the bell, and there are none.
    expect(await ask('wishora')).toEqual({ status: 200, body: { deleted: 0 } });
    const { events } = await list();
    expect(events).toHaveLength(1);
    await repair();
    await act(customer, 'retry', [events[0]!.id]);
    await eventually(async () => (await linesOf('broken-w')).length);
    await settled();
    expect(await linesOf('broken-w')).toMatchObject([{ href: '/going/1' }]);
  });

  it('the bell works again once no failed event is left', async () => {
    await breakBell();
    for (const app of ['wishora', 'wishora', 'termini'] as const) await publish(to('broken-b'), app);
    const events = await failed(3);
    const [first, second] = events.filter(({ app }) => app === 'wishora');
    const other = events.find(({ app }) => app === 'termini')!;
    expect(await bell()).toBe('failing');
    await act(customer, 'discard', [first!.id]);
    expect(await bell()).toBe('failing');
    await act(customer, 'discard', [second!.id]);
    expect(await bell()).toBe('working');
    expect(await bell('termini')).toBe('failing');
    // It fails again: so does the bell.
    await act(customer, 'retry', [other.id]);
    await eventually(async () => (await list()).total === 1 && (await list()).events[0]!.id !== other.id);
    expect(await bell('termini')).toBe('failing');
  });

  it('the history says who, in which app and how many', async () => {
    await breakBell();
    for (const app of ['wishora', 'wishora', 'termini'] as const) await publish(to('broken-h'), app);
    const events = await failed(3);
    await act(
      customer,
      'discard',
      events.map(({ id }) => id),
    );
    await rows(`insert into members (customer_id, user_id, role) values ($1, 'hal', 'viewer')`, [customer]);
    const hal = await service.zitadel.loginToken('hal', { roles: ['notify:member'] });
    const { entries } = (await send('GET', '/history', undefined, hal)).body;
    expect(
      entries.map(({ action, object, subject, number }: Record<string, unknown>) => [action, object, subject, number]),
    ).toEqual([
      ['discarded', 'event', 'wishora', 2],
      ['discarded', 'event', 'termini', 1],
    ]);
    await rows(`delete from members where user_id = 'hal'`);
  });
});

describe('failed events, without a worker', () => {
  let service: Harness;
  let api: Harness;
  let database: pg.Pool;
  let first: CustomerId;
  let second: CustomerId;
  const { rows, list, act, send } = helpersOf(
    () => service,
    () => database,
  );

  const jobOf = (changes: Partial<FanOutJob> = {}): FanOutJob => ({
    eventId: randomUUID(),
    eventSeq: 1,
    app: 'wishora',
    tenant: '',
    type: 'news',
    recipients: ['SECRET-ana', 'ben'],
    href: '/SECRET-link',
    params: { who: 'SECRET-name' },
    collapseKey: 'SECRET-key',
    once: false,
    channels: { inApp: true, push: true, digest: false },
    ...changes,
  });
  const customerOf = (app: string) => (app === 'menuqr' ? second : first);
  const add = async (changes: Partial<FanOutJob> = {}, queue: typeof FAN_OUT | typeof FAN_OUT_DEAD = FAN_OUT_DEAD) => {
    const job = jobOf(changes);
    await rows(`insert into idempotency_keys (id, app, key, type, recipients) values ($1, $2, $4, $3, 2)`, [
      job.eventId,
      job.app,
      job.type,
      `SECRET-${job.eventId}`,
    ]);
    const id = await service.app.get<PgBoss>(BOSS).send(queue, job, { group: { id: customerOf(job.app) } });
    await rows(`update pgboss.job set source_output = '{"message":"SECRET-error"}' where id = $1`, [id]);
    return id!;
  };
  const jobs = (queue: string) =>
    rows(`select id, data from pgboss.job where name = $1 order by created_on, id`, [queue]);
  const login = async (id: string, customerId: string, role: string) => {
    await rows(`insert into members (customer_id, user_id, role) values ($1, $2, $3) on conflict do nothing`, [
      customerId,
      id,
      role,
    ]);
    return service.zitadel.loginToken(id, { roles: ['notify:member'] });
  };

  beforeAll(async () => {
    service = await startService('admin');
    api = await startService('api', service.database);
    database = new pg.Pool(service.database.config);
    first = (await accountsOf(service)).customerId;
    const types = await call(api.url, 'PUT', '/v1/types', { bearer: api.publisher('wishora'), body: TYPES });
    expect(types.status).toBe(200);
    second = await seedCustomer(service.app.get<Database>(DATABASE), {
      name: 'Second',
      apps: [{ app: 'menuqr', publisherId: '300' }],
    });
  });

  beforeEach(async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    await rows('truncate idempotency_keys, admin_log');
    await rows('delete from pgboss.job');
    await rows('update customers set removing_since = null');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await database?.end();
    await api?.close();
    await service?.close();
  });

  it('only this customer’s: another’s is gone like one that never was', async () => {
    const theirs = await add({ app: 'menuqr' });
    const waiting = await add({}, FAN_OUT);
    const manager = await login('mia', first, 'manager');
    for (const action of ['retry', 'discard'] as const) {
      const answer = await act(first, action, [theirs], manager);
      expect(answer).toEqual({ status: 200, body: { done: 0, quiet: 0, gone: 1, tooOld: 0 } });
      expect(answer).toEqual(await act(first, action, [randomUUID()], manager));
      expect(answer).toEqual(await act(first, action, [waiting], manager));
    }
    expect(await jobs(FAN_OUT_DEAD)).toMatchObject([{ id: theirs }]);
    expect(await jobs(FAN_OUT)).toMatchObject([{ id: waiting }]);
    expect(await rows('select 1 from admin_log')).toEqual([]);
    expect((await act(second, 'discard', [theirs], manager)).status).toBe(404);
    expect((await act(first, 'discard', [theirs], await login('vic', first, 'viewer'))).status).toBe(403);
    // A viewer sees them.
    const own = await add();
    expect((await list('', await login('vic', first, 'viewer'))).events.map(({ id }) => id)).toEqual([own]);
  });

  it('one request may be about several apps, and a retry is for the same event in its customer’s group', async () => {
    const ids = [await add(), await add({ app: 'termini' })];
    const before = (await jobs(FAN_OUT_DEAD)).map(({ data }) => data);
    expect((await act(first, 'retry', ids)).body).toEqual({ done: 2, quiet: 0, gone: 0, tooOld: 0 });
    const sent = await rows(`select data, group_id, deletion_seconds, dead_letter from pgboss.job where name = $1`, [
      FAN_OUT,
    ]);
    expect(sent.map(({ data }) => data)).toEqual(expect.arrayContaining(before));
    for (const job of sent) {
      expect(job).toMatchObject({ group_id: first, deletion_seconds: 3_600, dead_letter: FAN_OUT_DEAD });
    }
    expect(await rows('select action, subject, number from admin_log order by subject')).toEqual([
      { action: 'retried', subject: 'termini', number: 1 },
      { action: 'retried', subject: 'wishora', number: 1 },
    ]);
  });

  it('an event whose own time nobody knows any more counts as old', async () => {
    await add();
    await rows('truncate idempotency_keys');
    const [event] = (await list()).events;
    expect(event).toMatchObject({ retry: 'no-push', publishedAt: event!.failedAt });
  });

  it('50 at a time, the newest first, without a gap or a repeat', async () => {
    for (let n = 0; n < 60; n++) await add({ app: n % 2 ? 'wishora' : 'termini' });
    // All within one millisecond, a microsecond apart, and always three at the
    // same moment. The 50th is one of three.
    await rows(
      `update pgboss.job set created_on = date_trunc('second', now()) + (n / 3) * interval '1 microsecond'
       from (select id, row_number() over (order by id) - 1 as n from pgboss.job) as numbered
       where job.id = numbered.id`,
    );
    const page = await list();
    expect(page).toMatchObject({ total: 60, next: expect.any(String) });
    expect(page.events).toHaveLength(50);
    const newer = await add();
    // The last one shown goes away meanwhile.
    await act(first, 'discard', [page.events.at(-1)!.id]);
    const rest = await list(`?before=${page.next}`);
    expect(rest).toMatchObject({ next: null, total: 60 });
    const ids = [...page.events, ...rest.events].map(({ id }: FailedEvent) => id);
    expect(ids).toHaveLength(60);
    expect(new Set(ids).size).toBe(60);
    expect(ids).not.toContain(newer);
    const times = [...page.events, ...rest.events].map(({ failedAt }) => failedAt);
    expect(times).toEqual([...times].sort().reverse());
  });

  it('the total is of the same moment as the list', async () => {
    await add();
    const tables = service.app.get<Database>(DATABASE);
    const transaction = tables.transaction.bind(tables);
    let late = false;
    // Another event fails right after the list was read.
    vi.spyOn(tables, 'transaction').mockImplementation((work) =>
      transaction(({ db, sql }) => {
        const executeSql: typeof sql.executeSql = async (text, values) => {
          const found = await sql.executeSql(text, values);
          if (!late && text.includes(FAN_OUT_DEAD)) {
            late = true;
            await add();
          }
          return found;
        };
        return work({ db, sql: { executeSql } });
      }),
    );
    const page = await list();
    expect(late).toBe(true);
    expect([page.events.length, page.total]).toEqual([1, 1]);
    expect(await list()).toMatchObject({ events: { length: 2 }, total: 2 });
  });

  it('follows the filters and the scope', async () => {
    const news = await add();
    const other = await add({ type: 'other' });
    const termini = await add({ app: 'termini' });
    const theirs = await add({ app: 'menuqr' });
    const ids = async (query: string, bearer?: string) => (await list(query, bearer)).events.map(({ id }) => id).sort();
    expect(await ids('')).toEqual([news, other, termini, theirs].sort());
    expect(await ids(`?customer=${second}`)).toEqual([theirs]);
    expect(await ids('?app=wishora')).toEqual([news, other].sort());
    expect(await ids('?app=wishora&type=other')).toEqual([other]);
    expect(await ids('?app=wishora&type=nothing')).toEqual([]);
    const viewer = await login('vic', first, 'viewer');
    expect(await ids('', viewer)).toEqual([news, other, termini].sort());
    for (const query of [`customer=${second}`, 'app=menuqr', 'app=nothing', `customer=${randomUUID()}`]) {
      const answer = await send('GET', `/failed-events?${query}`, undefined, viewer);
      expect(answer, query).toMatchObject({ status: 404, body: { code: 'not-found' } });
    }
    expect((await send('GET', `/failed-events?customer=${first}&app=menuqr`)).status).toBe(404);
    for (const query of ['type=news', 'before=1', 'before=x_y', 'days=7', 'app=A']) {
      expect((await send('GET', `/failed-events?${query}`)).status, query).toBe(400);
    }
    for (const body of [
      { action: 'retry', ids: [] },
      { action: 'retry', ids: Array.from({ length: 501 }, () => randomUUID()) },
      { action: 'delete', ids: [news] },
      { action: 'retry', ids: ['1'] },
      { action: 'retry', ids: [news], all: true },
    ]) {
      expect((await send('POST', `/customers/${first}/failed-events`, body)).status).toBe(400);
    }
  });

  it('no saved error, text or person in an answer', async () => {
    const id = await add();
    const answers = [
      await send('GET', '/failed-events'),
      await send('GET', '/dashboard'),
      await act(first, 'retry', [id]),
      await send('GET', '/history'),
    ];
    for (const { status } of answers) expect(status).toBe(200);
    expect(answers[0]!.body.events).toHaveLength(1);
    expect(JSON.stringify(answers)).not.toMatch(/SECRET|ben/);
  });

  describe('on the dashboard', () => {
    const problems = async (query = '', bearer?: string) =>
      ((await send('GET', `/dashboard${query}`, undefined, bearer)).body as DashboardView).problems.filter(
        ({ kind }) => kind === 'events',
      );

    it('are a problem per customer, after the others, by the same filters', async () => {
      const oldest = await add();
      await add({ type: 'other' });
      await add({ app: 'termini' });
      const theirs = await add({ app: 'menuqr' });
      const at = async (id: string, minutes: number) => {
        const [job] = await rows(
          `update pgboss.job set created_on = now() - make_interval(mins => $2) where id = $1 returning created_on`,
          [id, minutes],
        );
        return job.created_on.toISOString();
      };
      const ours = { kind: 'events', customerId: first, customerName: 'Test', number: 3, since: await at(oldest, 30) };
      const others = { ...ours, customerId: second, customerName: 'Second', number: 1, since: await at(theirs, 60) };
      expect(await problems()).toStrictEqual([others, ours]);
      expect((await send('GET', '/dashboard')).body.problems[0].kind).toBe('worker');
      expect(await problems(`?customer=${first}`)).toStrictEqual([ours]);
      expect(await problems('?app=termini')).toMatchObject([{ number: 1 }]);
      expect(await problems('?app=wishora&type=news')).toMatchObject([{ number: 1 }]);
      expect(await problems('?channel=push')).toHaveLength(2);
      expect(await problems('?channel=email')).toEqual([]);
      expect(await problems('', await login('vic', first, 'viewer'))).toStrictEqual([ours]);
      const summary = await service.app.get(FailedEvents).summary(Scope.everything);
      expect(summary.map(({ number }) => number).sort((a, b) => a - b)).toEqual([1, 3]);
    });
  });

  // The service has 256 MB, and one request can be about 500 events for 10,000
  // people each.
  describe('many large events', () => {
    const LARGE = 6;
    const people = Array.from({ length: 10_000 }, (_, n) => String(n).padStart(120, 'x'));
    let ids: string[];

    beforeEach(async () => {
      ids = [];
      for (let n = 0; n < LARGE; n++) ids.push(await add({ recipients: people }));
    });

    // Sees every statement of a transaction, with how much text went each way.
    const watch = (seen: (text: string, size: number) => void) => {
      const tables = service.app.get<Database>(DATABASE);
      const transaction = tables.transaction.bind(tables);
      vi.spyOn(tables, 'transaction').mockImplementation((work) =>
        transaction(({ db, sql }) => {
          const executeSql: typeof sql.executeSql = async (text, values) => {
            seen(text, JSON.stringify(values ?? []).length);
            const found = await sql.executeSql(text, values);
            seen(text, JSON.stringify(found.rows).length);
            return found;
          };
          return work({ db, sql: { executeSql } });
        }),
      );
    };
    const isInsert = (text: string) => /insert into/i.test(text);

    it('are sent again a few at a time, and whole', async () => {
      const sizes: number[] = [];
      watch((_text, size) => sizes.push(size));
      expect((await act(first, 'retry', ids)).body).toEqual({ done: LARGE, quiet: 0, gone: 0, tooOld: 0 });
      // Together they are over 7 MB. Quotes inside a value make it a bit longer.
      expect(Math.max(...sizes)).toBeLessThan(5_000_000);
      expect(await jobs(FAN_OUT_DEAD)).toEqual([]);
      const sent = await jobs(FAN_OUT);
      expect(sent).toHaveLength(LARGE);
      for (const { data } of sent) expect(data.recipients).toEqual(people);
    });

    it('are discarded without reading who they were for', async () => {
      const sizes: number[] = [];
      watch((_text, size) => sizes.push(size));
      expect((await act(first, 'discard', ids)).body).toEqual({ done: LARGE, quiet: 0, gone: 0, tooOld: 0 });
      expect(Math.max(...sizes)).toBeLessThan(10_000);
      expect(await jobs(FAN_OUT_DEAD)).toEqual([]);
    });

    it('all or none are sent again', async () => {
      vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
      let inserts = 0;
      watch((text, size) => {
        if (isInsert(text) && size > 1_000_000 && ++inserts === 2) throw new Error('The database is gone');
      });
      expect((await act(first, 'retry', ids)).status).toBe(500);
      expect(await jobs(FAN_OUT)).toEqual([]);
      expect(new Set((await jobs(FAN_OUT_DEAD)).map(({ id }) => id))).toEqual(new Set(ids));
      expect(await rows('select 1 from admin_log')).toEqual([]);
    });

    it('two clicks at once: each event goes to one of them', async () => {
      const [retried, discarded] = await Promise.all([act(first, 'retry', ids), act(first, 'discard', ids)]);
      const { done, gone } = retried.body;
      expect(done + gone).toBe(LARGE);
      expect(discarded.body).toMatchObject({ done: gone, gone: done });
      expect(await jobs(FAN_OUT)).toHaveLength(done);
      expect(await jobs(FAN_OUT_DEAD)).toEqual([]);
    });
  });

  it('a customer that is being removed: nothing of it, and both queues get empty', async () => {
    const id = await add({ app: 'menuqr' });
    await add({ app: 'menuqr' }, FAN_OUT);
    const kept = await add();
    const manager = await login('sam', second, 'manager');
    await rows('update customers set removing_since = now() where id = $1', [second]);
    expect((await list()).events.map((event) => event.id)).toEqual([kept]);
    expect((await send('GET', `/failed-events?customer=${second}`)).status).toBe(404);
    for (const action of ['retry', 'discard'] as const) {
      expect(await act(second, action, [id])).toMatchObject({ status: 422, body: { code: 'being-removed' } });
      expect((await act(second, action, [id], manager)).status).toBe(404);
    }
    const removal = new Removal(service.app.get(DATABASE), service.app.get(BOSS));
    await removal.step(second);
    expect(await jobs(FAN_OUT_DEAD)).toMatchObject([{ id: kept }]);
    expect(await jobs(FAN_OUT)).toEqual([]);
    await rows('update customers set removing_since = null');
  });

  const forget = (sub: string) =>
    call(api.url, 'DELETE', `/v1/recipients/${sub}`, { bearer: api.publisher('wishora') });

  // The worker wrote that the bell fails. Whether it still does is about the
  // failed events that are left.
  describe('the bell', () => {
    const failsSince = (minutes: number) =>
      rows(
        `insert into bell_status (app, last_failure_at, failure_code, failing_since)
         values ('wishora', now(), 'event-failed', now() - make_interval(mins => $1))
         on conflict (app) do update set failing_since = excluded.failing_since
         returning failing_since`,
        [minutes],
      ).then(([row]) => row.failing_since.toISOString());
    const bell = async () =>
      (await send('GET', '/customers')).body.customers
        .flatMap(({ apps }: { apps: unknown[] }) => apps)
        .find(({ app }: { app: string }) => app === 'wishora').bell;
    const WORKING = { state: 'working', failure: null };

    beforeEach(async () => {
      await failsSince(10);
    });
    afterAll(async () => {
      await rows('delete from bell_status');
    });

    it('works again when the last two are discarded at once', async () => {
      for (let round = 0; round < 20; round++) {
        await failsSince(10);
        const ids = [await add(), await add()];
        expect((await bell()).state).toBe('failing');
        const answers = await Promise.all(ids.map((id) => act(first, 'discard', [id])));
        expect(answers.map(({ body }) => body.done)).toEqual([1, 1]);
        expect(await bell(), `round ${round}`).toEqual(WORKING);
      }
    });

    it('works again when the last one was only for someone who deleted their account', async () => {
      await add({ recipients: ['lea'] });
      expect((await bell()).state).toBe('failing');
      await forget('lea');
      expect(await bell()).toEqual(WORKING);
    });

    it('works again when the 7 days of the last one are over', async () => {
      await add();
      expect((await bell()).state).toBe('failing');
      await rows(`update pgboss.job set keep_until = now() - interval '1 minute'`);
      await service.app.get<PgBoss>(BOSS).supervise(FAN_OUT_DEAD);
      expect(await jobs(FAN_OUT_DEAD)).toEqual([]);
      expect(await bell()).toEqual(WORKING);
    });

    it('fails since the later of the two times', async () => {
      const oldest = await add();
      await add();
      const [{ created_on }] = await rows(
        `update pgboss.job set created_on = now() - interval '5 minutes' where id = $1 returning created_on`,
        [oldest],
      );
      // An event before this one failed 10 minutes ago, and is gone.
      expect((await bell()).failure).toEqual({ code: 'event-failed', since: created_on.toISOString() });
      // The bell worked in between.
      const since = await failsSince(2);
      expect((await bell()).failure).toEqual({ code: 'event-failed', since });
    });
  });

  it('a worker writes nothing for a job that it lost', async () => {
    const worker = await startService('worker', service.database);
    try {
      const job = jobOf({ channels: { inApp: true, push: false, digest: false } });
      const id = await service.app.get<PgBoss>(BOSS).send(FAN_OUT, job, { group: { id: first }, startAfter: 3_600 });
      const lines = async (state: string) => {
        await rows('update pgboss.job set state = $2 where id = $1', [id, state]);
        await worker.app.get(FanOutWorker).fanOut(job, id!);
        return (await rows('select recipient from notifications where event_id = $1', [job.eventId])).length;
      };
      expect(await lines('retry')).toBe(0);
      expect(await lines('active')).toBe(2);
    } finally {
      await worker.close();
    }
  });

  describe('an account that is deleted', () => {
    it('is taken out of what waits', async () => {
      await add({ recipients: ['lea', 'ben'] }, FAN_OUT);
      await add({ recipients: ['lea'] }, FAN_OUT);
      const [{ id }] = await rows(`select id from pgboss.job where jsonb_array_length(data->'recipients') = 2`);
      await rows(`update pgboss.job set state = 'retry' where id = $1`, [id]);
      expect((await forget('lea')).status).toBe(204);
      expect((await jobs(FAN_OUT)).map(({ data }) => data.recipients)).toEqual([['ben']]);
    });

    it('also of an event that is retried at this moment', async () => {
      const id = await add({ recipients: ['lea', 'ben'] });
      const [{ data }] = await jobs(FAN_OUT_DEAD);
      // What a retry does, stopped before its commit.
      const other = await database.connect();
      await other.query('begin');
      await other.query('select 1 from pgboss.job where id = $1 for update', [id]);
      await other.query('delete from pgboss.job where id = $1', [id]);
      await service.app.get<PgBoss>(BOSS).send(FAN_OUT, data, {
        group: { id: first },
        db: { executeSql: (text, values) => other.query(text, values) },
      });
      const gone = forget('lea');
      await eventually(async () => {
        const waits = await rows(
          `select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`,
        );
        return waits.length;
      });
      await other.query('commit');
      other.release();
      expect((await gone).status).toBe(204);
      expect((await jobs(FAN_OUT)).map((job) => job.data.recipients)).toEqual([['ben']]);
      expect(await jobs(FAN_OUT_DEAD)).toEqual([]);
    });

    it('is taken out of many events a few at a time', async () => {
      await rows(
        `insert into pgboss.job (name, group_id, data)
         select $1, $2, jsonb_build_object('app', 'wishora', 'recipients', jsonb_build_array('lea', 'ben'))
         from generate_series(1, 120)`,
        [FAN_OUT_DEAD, first],
      );
      const tables = api.app.get<Database>(DATABASE);
      const transaction = tables.transaction.bind(tables);
      const changed: number[] = [];
      vi.spyOn(tables, 'transaction').mockImplementation((work) =>
        transaction(({ db, sql }) => {
          const executeSql: typeof sql.executeSql = async (text, values) => {
            const found = await sql.executeSql(text, values);
            if (text.startsWith('update')) changed.push(found.rows.length);
            return found;
          };
          return work({ db, sql: { executeSql } });
        }),
      );
      expect((await forget('lea')).status).toBe(204);
      expect(changed.reduce((sum, number) => sum + number, 0)).toBe(120);
      expect(Math.max(...changed)).toBeLessThanOrEqual(50);
      for (const { data } of await jobs(FAN_OUT_DEAD)) expect(data.recipients).toEqual(['ben']);
    });

    it('several at once don’t get in each other’s way', async () => {
      const people = Array.from({ length: 8 }, (_, n) => `at-once-${n}`);
      for (let n = 0; n < 20; n++) await add({ recipients: [...people, 'ben'] }, n % 2 ? FAN_OUT : FAN_OUT_DEAD);
      const answers = await Promise.all(people.map(forget));
      expect(answers.map(({ status }) => status)).toEqual(people.map(() => 204));
      for (const queue of [FAN_OUT, FAN_OUT_DEAD]) {
        for (const { data } of await jobs(queue)) expect(data.recipients).toEqual(['ben']);
      }
    });
  });
});

describe('failed events are kept 7 days', () => {
  const queueOf = async (database: pg.Pool) =>
    (await database.query(`select retention_seconds, updated_on from pgboss.queue where name = $1`, [FAN_OUT_DEAD]))
      .rows[0];

  it('in a new database', async () => {
    const service = await startService('api');
    const database = new pg.Pool(service.database.config);
    try {
      expect(await queueOf(database)).toMatchObject({ retention_seconds: WEEK_SECONDS });
    } finally {
      await database.end();
      await service.close();
    }
  });

  it('also when 0.7.0 made the queue, which is changed only once', async () => {
    const shared = await createDatabase();
    const database = new pg.Pool(shared.config);
    try {
      const { host, port, database: name, user, password } = shared.config;
      const old = new PgBoss({ host, port, database: name, user, password, supervise: false, schedule: false });
      await old.start();
      await old.createQueue(FAN_OUT_DEAD);
      await old.stop({ graceful: false });
      expect(await queueOf(database)).toMatchObject({ retention_seconds: 14 * 86_400 });

      const service = await startService('admin', shared);
      const changed = await queueOf(database);
      expect(changed).toMatchObject({ retention_seconds: WEEK_SECONDS });
      const id = await service.app.get<PgBoss>(BOSS).send(FAN_OUT_DEAD, {}, { group: { id: 'x' } });
      const { rows } = await database.query(
        `select extract(epoch from keep_until - created_on)::int as kept from pgboss.job where id = $1`,
        [id],
      );
      expect(rows).toEqual([{ kept: WEEK_SECONDS }]);
      await service.close();

      const again = await startService('admin', shared);
      expect(await queueOf(database)).toEqual(changed);
      await again.close();
    } finally {
      await database.end();
      await shared.drop();
    }
  });
});
