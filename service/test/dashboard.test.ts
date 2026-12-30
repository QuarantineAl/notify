import { Logger } from '@nestjs/common';
import pg from 'pg';
import type { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Channel, Counts, DashboardQuery, DashboardView } from '../src/admin/admin.contract.js';
import { type CustomerId, type MemberRole, Scope } from '../src/auth/scope.js';
import { WorkerStatus } from '../src/channel-status/worker-status.service.js';
import { PushWorker } from '../src/channels/push.worker.js';
import type { Database } from '../src/db/database.js';
import { DATABASE } from '../src/db/db.module.js';
import { DigestWorker } from '../src/email/digest.worker.js';
import { BOSS, FAN_OUT, FAN_OUT_DEAD } from '../src/jobs/jobs.module.js';
import { CountWorker } from '../src/statistics/count.worker.js';
import { DashboardService } from '../src/statistics/dashboard.service.js';
import { breakBellOf, seedCustomer } from './support/customers.js';
import {
  accountsOf,
  call,
  createDatabase,
  eventually,
  FakeExpo,
  FakeSmtp,
  type Harness,
  startService,
  type TestDatabase,
} from './support/harness.js';

const DASHBOARD = '/admin/api/dashboard';
const DAY_MS = 86_400_000;
// Noon, so that no test here runs over midnight.
const NOON = new Date(`${new Date().toISOString().slice(0, 10)}T12:00:00Z`);
const daysAgo = (days: number) => new Date(NOON.getTime() - days * DAY_MS);
const dayOf = (days: number) => daysAgo(days).toISOString().slice(0, 10);

const member = (...customers: string[]) =>
  Scope.of(customers.map((customerId) => ({ customerId, role: 'viewer' satisfies MemberRole })));

const texts = {
  subject: 'News',
  intro: 'Unread:',
  open: 'Open',
  reason: 'Once a day.',
  unsubscribe: 'Stop',
  unsubscribed: 'Stopped.',
};
const typesOf = (...types: string[]) => ({
  defaultLocale: 'en',
  email: { name: 'News', url: 'https://app.example.test', inboxPath: '/n', templates: { en: texts } },
  types: types.map((type) => ({
    type,
    channels: { inApp: true, email: 'digest', push: true },
    params: { type: 'object', properties: {} },
    // A push of a type without a push text is skipped.
    templates: { en: { inApp: { title: type }, ...(type === 'booking' ? {} : { push: { title: type } }) } },
  })),
});

const none = (): Counts => ({ sent: 0, failed: 0, skipped: 0, unanswered: 0 });

describe('the dashboard’s numbers', () => {
  let shared: TestDatabase;
  let service: Harness;
  let database: pg.Pool;
  let dashboard: DashboardService;
  let first: CustomerId;
  let second: CustomerId;

  const rows = async (sql: string, values: unknown[] = []) => (await database.query(sql, values)).rows;
  const view = (query: Partial<DashboardQuery> = {}, scope = Scope.everything) =>
    dashboard.view(scope, { days: 30, ...query }, NOON);

  const APPS = ['menuqr', 'termini', 'wishora'];
  const customerOf = (app: string) => (app === 'menuqr' ? second : first);
  const nameOf = (customer: string) => (customer === second ? 'Second' : 'Test');
  // At first. Later wishora has `unused` in place of group.chat.
  const TYPES: Record<string, string[]> = {
    wishora: ['gift.reserved', 'group.chat'],
    termini: ['booking'],
    menuqr: ['gift.reserved', 'order'],
  };

  const TYPES_NOW: Record<string, string[]> = { ...TYPES, wishora: ['gift.reserved', 'unused'] };

  const EVENTS: { app: string; type: string; days: number; people: string[] }[] = [
    { app: 'wishora', type: 'gift.reserved', days: 0, people: ['ana', 'ben', 'eva', 'fay'] },
    { app: 'wishora', type: 'gift.reserved', days: 6, people: ['ana', 'ben'] },
    { app: 'wishora', type: 'gift.reserved', days: 7, people: ['ana'] },
    { app: 'wishora', type: 'group.chat', days: 1, people: ['ana', 'eva'] },
    { app: 'wishora', type: 'group.chat', days: 29, people: ['ben', 'fay'] },
    { app: 'wishora', type: 'group.chat', days: 30, people: ['ana', 'ben', 'fay'] },
    { app: 'wishora', type: 'gift.reserved', days: 58, people: ['ana'] },
    { app: 'wishora', type: 'gift.reserved', days: 89, people: ['ana', 'eva'] },
    { app: 'wishora', type: 'gift.reserved', days: 120, people: ['ana', 'ben'] },
    { app: 'wishora', type: 'gift.reserved', days: 200, people: ['ana'] },
    { app: 'termini', type: 'booking', days: 0, people: ['ana', 'ben'] },
    { app: 'termini', type: 'booking', days: 12, people: ['ana'] },
    { app: 'menuqr', type: 'order', days: 0, people: ['ana', 'fay'] },
    { app: 'menuqr', type: 'order', days: 2, people: ['ana', 'ben', 'eva'] },
    { app: 'menuqr', type: 'gift.reserved', days: 12, people: ['ana', 'ben'] },
    { app: 'menuqr', type: 'gift.reserved', days: 40, people: ['ana', 'ben', 'fay'] },
  ];

  // What the tables hold, one entry for each thing that became of something.
  // The numbers of the page are counted from these again, by hand.
  interface Seen {
    day: string;
    app: string;
    type: string;
    channel: string;
    outcome: string;
  }
  let seen: Seen[];

  beforeAll(async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    shared = await createDatabase();
    database = new pg.Pool(shared.config);
    const expo = await new FakeExpo().start();
    const smtp = await new FakeSmtp().start();
    const worker = await startService('all', shared, expo, smtp);
    try {
      first = (await accountsOf(worker)).customerId;
      second = await seedCustomer(worker.app.get<Database>(DATABASE), {
        name: 'Second',
        apps: [{ app: 'menuqr', publisherId: 'machine-menuqr' }],
      });
      const accounts = await accountsOf(worker, 'Second');
      await accounts.savePush(expo.accessToken);
      await accounts.saveMail(smtp);
      const bearerOf = (app: string) => worker.zitadel.machineToken(`machine-${app}`);
      for (const app of APPS) {
        const body = typesOf(...TYPES[app]!);
        expect((await call(worker.url, 'PUT', '/v1/types', { bearer: bearerOf(app), body })).status).toBe(200);
        for (const name of ['ana', 'ben', 'eva', 'fay']) {
          const token = `ExponentPushToken[${app}-${name}]`;
          await rows(
            `insert into devices (app, id, recipient, token, platform) values ($1, gen_random_uuid(), $2, $3, 'ios')`,
            [app, name, token],
          );
          if (name === 'fay') expo.ticketErrors.set(token, 'MessageTooBig');
        }
      }

      const ids: string[] = [];
      for (const [i, { app, type, people }] of EVENTS.entries()) {
        const body = {
          app,
          type,
          href: `/e/${i}`,
          params: {},
          recipients: people.map((sub) => ({ sub })),
          idempotencyKey: `${i}`,
        };
        const answer = await call(worker.url, 'POST', '/v1/events', { bearer: bearerOf(app), body });
        expect(answer.status).toBe(202);
        ids.push(answer.body.eventId);
      }
      const people = EVENTS.reduce((sum, event) => sum + event.people.length, 0);
      await eventually(async () => {
        const settled = await rows(`select 1 from deliveries where status <> 'pending'`);
        return settled.length === people;
      });
      // Nobody ever says what became of eva's.
      for (const { to, data } of expo.requests.flat()) {
        if (!to.includes('eva')) expo.receipts.set(`ticket-${to}-${data.href}`, { status: 'ok' });
      }
      await rows(`update deliveries set updated_at = now() - interval '16 minutes'`);
      await worker.app.get(PushWorker).checkReceipts();

      await rows(`update notifications set unread_since = now() - interval '5 hours'`);
      for (const [round, days] of [0, 8, 35].entries()) {
        await rows('delete from email_addresses');
        for (const app of APPS) {
          for (const name of ['ana', 'ben']) {
            await rows(`insert into email_addresses (app, recipient, email, digest_seq) values ($1, $2, $3, 0)`, [
              app,
              name,
              `${name}@${app}.test`,
            ]);
          }
        }
        // One is refused in each round.
        smtp.refusals.push('550 5.1.1 no such user');
        await worker.app.get(DigestWorker).sweep();
        await eventually(async () => {
          const settled = await rows(`select 1 from digests where status <> 'pending'`);
          return settled.length === (round + 1) * 6;
        });
        await rows('update digests set created_at = $1 where created_at > $2', [daysAgo(days + 1), daysAgo(1)]);
      }
      // One with nothing unread left.
      const [empty] = await rows(
        `insert into digests (app, recipient, after_seq, upto_seq, created_at) values ('wishora', 'eva', 0, 0, $1)
         returning id`,
        [daysAgo(3)],
      );
      await rows(
        `insert into email_addresses (app, recipient, email, digest_seq) values ('wishora', 'eva', 'e@wishora.test', 0)`,
      );
      await worker.app.get(DigestWorker).send(empty.id);

      await rows(`update notifications set read_at = now() where recipient = 'ana'`);
      for (const [i, { days }] of EVENTS.entries()) {
        await rows('update idempotency_keys set created_at = $1 where id = $2', [daysAgo(days), ids[i]]);
      }
      // Each count takes eight days.
      for (let days = 0; days <= 208; days += 8) await worker.app.get(CountWorker).count(daysAgo(days));

      const body = typesOf(...TYPES_NOW.wishora!);
      await call(worker.url, 'PUT', '/v1/types', { bearer: bearerOf('wishora'), body });
    } finally {
      // So that no job changes anything from here on.
      await worker.close();
      await expo.stop();
      await smtp.stop();
      vi.restoreAllMocks();
    }

    const utcDay = (column: string) => `to_char(${column} at time zone 'utc', 'YYYY-MM-DD') as day`;
    seen = [
      ...(await rows(
        `select ${utcDay('e.created_at')}, d.app, e.type, 'push' as channel, d.status as outcome
         from deliveries d join idempotency_keys e on e.id = d.event_id`,
      )),
      ...(await rows(
        `select ${utcDay('created_at')}, app, '' as type, 'email' as channel, status as outcome from digests`,
      )),
      ...(await rows(
        `select ${utcDay('e.created_at')}, n.app, e.type, 'bell' as channel,
           case when n.read_at is null then 'unread' else 'read' end as outcome
         from notifications n join idempotency_keys e on e.id = n.event_id`,
      )),
    ];
    service = await startService('admin', shared);
    dashboard = service.app.get(DashboardService);
  }, 60_000);

  afterAll(async () => {
    await service?.close();
    await database?.end();
    await shared?.drop();
  });

  // ---- By hand ----

  const isSent = ({ channel, outcome }: Seen) => outcome === (channel === 'push' ? 'delivered' : 'sent');
  const count = (list: Seen[], channel: string): Counts => {
    const own = list.filter((one) => one.channel === channel);
    return {
      sent: own.filter(isSent).length,
      failed: own.filter(({ outcome }) => outcome === 'failed').length,
      skipped: own.filter(({ outcome }) => outcome === 'skipped').length,
      unanswered: channel === 'push' ? own.filter(({ outcome }) => outcome === 'sent').length : 0,
    };
  };

  function byHand({ days, customer, app, channel, type }: DashboardQuery) {
    const apps = APPS.filter((one) => (!app || one === app) && (!customer || customerOf(one) === customer));
    const fits = seen.filter(
      (one) =>
        apps.includes(one.app) &&
        (!type || one.type === type) &&
        (!channel || one.channel === channel || one.channel === 'bell'),
    );
    const between = (list: Seen[], oldest: number, newest: number) =>
      list.filter(({ day }) => day >= dayOf(oldest) && day <= dayOf(newest));
    const now = between(fits, days - 1, 0);
    const full = between(fits, days - 1, 1);
    const before = between(fits, 2 * (days - 1), days);
    const bell = (list: Seen[]) => list.filter((one) => one.channel === 'bell');
    const read = (list: Seen[]) => bell(list).filter(({ outcome }) => outcome === 'read');
    const sent = (list: Seen[]) => list.filter(isSent);
    const both = [count(now, 'push'), count(now, 'email')];

    const row = (key: string, name: string, list: Seen[], hasEmail: boolean) => ({
      key,
      name,
      push: count(list, 'push'),
      email: hasEmail ? count(list, 'email') : null,
    });
    const typeNames = () => (type ? [type] : [...new Set([...TYPES_NOW[app!]!, ...typesSeen(app!, days)])]);
    const table = app
      ? {
          by: 'type',
          rows: typeNames().map((one) =>
            row(
              one,
              one,
              now.filter((entry) => entry.type === one),
              false,
            ),
          ),
        }
      : customer
        ? {
            by: 'app',
            rows: apps.map((one) =>
              row(
                one,
                one,
                now.filter((entry) => entry.app === one),
                true,
              ),
            ),
          }
        : {
            by: 'customer',
            rows: [first, second].map((id) =>
              row(
                id,
                nameOf(id),
                now.filter((entry) => customerOf(entry.app) === id),
                true,
              ),
            ),
          };
    const sum = ({ push, email }: (typeof table.rows)[number]) => push.sent + (email?.sent ?? 0);
    table.rows.sort((a, b) => sum(b) - sum(a) || (a.name < b.name ? -1 : 1));

    // Counted from all types and channels of the app.
    const isOldEnough = seen.some((one) => apps.includes(one.app) && one.day <= dayOf(2 * (days - 1)));
    return {
      emailCounted: !type,
      totals: {
        sent: both[0]!.sent + both[1]!.sent,
        failed: both[0]!.failed + both[1]!.failed,
        unanswered: both[0]!.unanswered,
        lines: bell(now).length,
        read: read(now).length,
        compared: isOldEnough
          ? {
              sent: [sent(full).length, sent(before).length],
              lines: [bell(full).length, bell(before).length],
              read: [read(full).length, read(before).length],
            }
          : null,
        waiting: { number: 0, oldestSince: null },
      },
      charts: (['push', 'email'] as const)
        .filter((one) => (!channel || one === channel) && !(one === 'email' && type))
        .map((one) => ({
          channel: one,
          days: Array.from({ length: days }, (_, i) => {
            const { sent: ok, failed } = count(between(now, days - 1 - i, days - 1 - i), one);
            return { day: dayOf(days - 1 - i), sent: ok, failed };
          }),
        })),
      table,
    };
  }
  const typesSeen = (app: string, days: number) =>
    seen.filter((one) => one.app === app && one.type && one.day >= dayOf(days - 1)).map(({ type }) => type);

  function everyFilter(): Partial<DashboardQuery>[] {
    const found: Partial<DashboardQuery>[] = [];
    for (const customer of [undefined, first, second]) {
      for (const app of [undefined, ...APPS]) {
        if (app && customer && customerOf(app) !== customer) continue;
        for (const channel of [undefined, 'push', 'email'] as const) {
          for (const type of [undefined, ...(app ? TYPES[app]! : [])]) {
            const all = { customer, app, channel, type };
            found.push(Object.fromEntries(Object.entries(all).filter(([, value]) => value)));
          }
        }
      }
    }
    return found;
  }

  // ---- The tests ----

  it('has something of everything to count', () => {
    for (const app of ['wishora', 'menuqr']) {
      const own = byHand({ days: 30, app }).totals;
      for (const number of [own.sent, own.failed, own.unanswered, own.lines, own.read])
        expect(number).toBeGreaterThan(0);
    }
    for (const days of [7, 30, 90] as const) {
      const [, before] = byHand({ days, app: 'wishora' }).totals.compared!.sent;
      expect(before, `${days} days before`).toBeGreaterThan(0);
    }
    expect(count(seen, 'push').skipped).toBe(3);
    expect(count(seen, 'email')).toMatchObject({ failed: 3, skipped: 1 });
  });

  it.each([7, 30, 90] as const)('the numbers match a count by hand, for %d days and every filter', async (days) => {
    const filters = everyFilter();
    expect(filters.length).toBeGreaterThan(40);
    for (const filter of filters) {
      const { table, ...rest } = await view({ days, ...filter });
      const what = JSON.stringify(filter);
      const { table: expected, ...others } = byHand({ days, ...filter });
      expect(rest, what).toMatchObject(others);
      const numbers = table.rows.map(({ failing: _failing, ...row }) => row);
      expect({ by: table.by, rows: numbers }, what).toStrictEqual(expected);
    }
  });

  it.each([7, 30, 90] as const)('tiles, charts and table add up to the same, for %d days', async (days) => {
    const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
    for (const filter of everyFilter()) {
      const { totals, charts, table } = await view({ days, ...filter });
      const chart = (channel: Channel) => charts.find((one) => one.channel === channel)?.days ?? [];
      for (const what of ['sent', 'failed'] as const) {
        expect(sum(charts.flatMap((one) => one.days.map((day) => day[what])))).toBe(totals[what]);
        expect(sum(table.rows.map(({ push }) => push[what]))).toBe(sum(chart('push').map((day) => day[what])));
        // By type the table has no email.
        if (table.by !== 'type')
          expect(sum(table.rows.map(({ email }) => email![what]))).toBe(sum(chart('email').map((day) => day[what])));
      }
      expect(sum(table.rows.map(({ push }) => push.unanswered))).toBe(totals.unanswered);
    }
  });

  it('the table goes from customers to apps to types', async () => {
    const tableOf = async (query: Partial<DashboardQuery>, scope?: Scope) => {
      const { by, rows: list } = (await view(query, scope)).table;
      return [by, ...list.map(({ name }) => name).sort()];
    };
    expect(await tableOf({})).toEqual(['customer', 'Second', 'Test']);
    expect(await tableOf({ customer: first })).toEqual(['app', 'termini', 'wishora']);
    expect(await tableOf({ app: 'termini' })).toEqual(['type', 'booking']);
    expect(await tableOf({}, member(first))).toEqual(['app', 'termini', 'wishora']);
    expect(await tableOf({}, member(first, second))).toEqual(['customer', 'Second', 'Test']);
  });

  it('a type the app no longer has stays with its counts, and one without counts is there too', async () => {
    const { table, choices } = await view({ app: 'wishora' });
    expect(choices.types).toEqual(['gift.reserved', 'group.chat', 'unused']);
    expect(table.rows.map(({ name }) => name)).toEqual(['gift.reserved', 'group.chat', 'unused']);
    expect(table.rows[2]).toMatchObject({ push: none(), email: null, failing: [] });
    // An address with it still works when it has only older counts.
    await rows(`insert into daily_counts values ($1, 'termini', 'old', 'push', 'delivered', 5)`, [dayOf(100)]);
    const old = await view({ app: 'termini', type: 'old' });
    expect(old.choices.types).toEqual(['booking', 'old']);
    expect(old.table.rows).toMatchObject([{ key: 'old', push: none() }]);
    expect((await view({ app: 'termini' })).choices.types).toEqual(['booking']);
    await rows(`delete from daily_counts where type = 'old'`);
  });

  it('a chosen type leaves the daily email out', async () => {
    const whole = await view({ app: 'wishora' });
    expect(whole).toMatchObject({ emailCounted: true, charts: [{ channel: 'push' }, { channel: 'email' }] });
    const chosen = await view({ app: 'wishora', type: 'gift.reserved' });
    expect(chosen).toMatchObject({ emailCounted: false, charts: [{ channel: 'push' }] });
    expect(chosen.charts).toHaveLength(1);
    expect(chosen.table.rows).toMatchObject([{ key: 'gift.reserved', email: null }]);
    expect(chosen.totals.sent).toBe(chosen.table.rows[0]!.push.sent);
    expect(await view({ app: 'wishora', type: 'gift.reserved', channel: 'email' })).toMatchObject({
      emailCounted: false,
      charts: [],
      totals: { sent: 0 },
    });
  });

  it('the comparison leaves today out', async () => {
    const before = await view({ days: 7 });
    await rows(`update daily_counts set number = number + 100 where day = $1`, [dayOf(0)]);
    try {
      const after = await view({ days: 7 });
      expect(after.totals.sent).toBeGreaterThan(before.totals.sent);
      expect(before.totals.compared).not.toBeNull();
      expect(after.totals.compared).toEqual(before.totals.compared);
    } finally {
      await rows(`update daily_counts set number = number - 100 where day = $1`, [dayOf(0)]);
    }
  });

  it('there is no comparison while the counts do not go back far enough', async () => {
    // Its first is of 40 days ago, and 30 days need 58.
    expect((await view({ customer: second, days: 30 })).totals.compared).toBeNull();
    // To the day: 7 days need 12.
    await rows('delete from daily_counts where app = $1 and day < $2', ['termini', dayOf(12)]);
    expect((await view({ app: 'termini', days: 7 })).totals.compared).not.toBeNull();
    await rows('delete from daily_counts where app = $1 and day = $2', ['termini', dayOf(12)]);
    expect((await view({ app: 'termini', days: 7 })).totals.compared).toBeNull();
    // Another customer's older counts say nothing to this one.
    expect((await view({ days: 30 }, member(second))).totals.compared).toBeNull();
  });

  it('says when it was counted', async () => {
    const { countedAt } = await view();
    expect(Date.now() - new Date(countedAt!).getTime()).toBeLessThan(10 * 60_000);
  });
});

describe('the dashboard of what is now', () => {
  let service: Harness;
  let database: pg.Pool;
  let login: string;
  let first: Awaited<ReturnType<typeof accountsOf>>;
  let second: Awaited<ReturnType<typeof accountsOf>>;
  let empty: string;
  let mail: string;
  let push: string;
  let other: string;

  const rows = async (sql: string, values: unknown[] = []) => (await database.query(sql, values)).rows;
  const view = (query: Partial<DashboardQuery> = {}, scope = Scope.everything): Promise<DashboardView> =>
    service.app.get(DashboardService).view(scope, { days: 30, ...query });
  const get = (query: string, bearer = login) => call(service.url, 'GET', `${DASHBOARD}${query}`, { bearer });
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);

  beforeAll(async () => {
    // Nobody works the jobs here.
    service = await startService('admin');
    database = new pg.Pool(service.database.config);
    const tables = service.app.get<Database>(DATABASE);
    await seedCustomer(tables, { name: 'Second', apps: [{ app: 'menuqr', publisherId: '300' }] });
    empty = await seedCustomer(tables, { name: 'Empty', apps: [] });
    first = await accountsOf(service);
    second = await accountsOf(service, 'Second');
    mail = await first.saveMail({ port: 587 });
    push = await first.savePush('fake-token');
    other = await second.saveMail({ port: 587 });
    login = await service.zitadel.loginToken('owner', { roles: ['notify:admin'] });
  });

  beforeEach(async () => {
    await rows('truncate deliveries, digests, idempotency_keys, daily_counts, account_status, bell_status');
    await rows('delete from worker_status');
    await rows('delete from pgboss.job');
    await rows('delete from event_types');
    await rows('update customers set removing_since = null, paused_at = null');
  });

  afterAll(async () => {
    await database?.end();
    await service?.close();
  });

  it('nothing yet', async () => {
    const answer = await get('');
    expect(answer.status).toBe(200);
    const body = answer.body as DashboardView;
    expect(body.countedAt).toBeNull();
    expect(body.totals).toStrictEqual({
      sent: 0,
      failed: 0,
      unanswered: 0,
      lines: 0,
      read: 0,
      compared: null,
      waiting: { number: 0, oldestSince: null },
    });
    expect(body.charts.map(({ channel, days }) => [channel, days.length])).toEqual([
      ['push', 30],
      ['email', 30],
    ]);
    // Without an app a customer has no row, but it can be chosen.
    expect(body.table.rows.map(({ name }) => name)).toEqual(['Second', 'Test']);
    expect(body.choices.customers.map(({ name }) => name)).toEqual(['Empty', 'Second', 'Test']);
    expect(body.choices.types).toEqual([]);
    expect((await view({ customer: empty })).table).toEqual({ by: 'app', rows: [] });
    expect((await view({ app: 'menuqr' })).table).toEqual({ by: 'type', rows: [] });
    expect(await view({}, Scope.of([]))).toMatchObject({
      choices: { customers: [], apps: [] },
      table: { rows: [] },
      totals: { sent: 0, waiting: { number: 0 } },
    });
  });

  it('the first count says when it was, and a worker that beats keeps that', async () => {
    const worker = service.app.get(WorkerStatus);
    await worker.beat();
    expect((await view()).countedAt).toBeNull();
    await worker.counted();
    const { countedAt } = await view();
    expect(countedAt).not.toBeNull();
    await worker.beat();
    expect((await view()).countedAt).toBe(countedAt);
  });

  it('waiting', async () => {
    const addPush = async (app: string, type: string, minutes: number, status = 'pending') => {
      const [event] = await rows(
        `insert into idempotency_keys (app, key, type, recipients) values ($1, gen_random_uuid(), $2, 1) returning id`,
        [app, type],
      );
      await rows(
        `insert into deliveries (event_id, app, recipient, channel, token, status, created_at)
         values ($1, $2, 'ana', 'push', 't', $3, $4)`,
        [event.id, app, status, minutesAgo(minutes)],
      );
    };
    const addDigest = (app: string, minutes: number, status = 'pending') =>
      rows(
        `insert into digests (app, recipient, after_seq, upto_seq, status, created_at) values ($1, 'a', 0, 1, $2, $3)`,
        [app, status, minutesAgo(minutes)],
      );
    const boss = service.app.get<PgBoss>(BOSS);
    const addEvent = async (customer: string, app: string, type: string, minutes: number, state = 'created') => {
      const id = await boss.send(FAN_OUT, { app, type }, { group: { id: customer } });
      await rows('update pgboss.job set created_on = $1, state = $2 where id = $3', [minutesAgo(minutes), state, id]);
    };
    await rows(
      `insert into event_types (app, type, params_schema, templates, channels)
       select app, type, '{}', '{}', '{}' from (values ('wishora', 'gift'), ('wishora', 'chat')) as t (app, type)`,
    );
    await addPush('wishora', 'gift', 10);
    await addPush('wishora', 'chat', 20);
    await addPush('wishora', 'chat', 500, 'sent');
    await addPush('menuqr', 'gift', 30);
    await addDigest('wishora', 40);
    await addDigest('menuqr', 50);
    await addDigest('menuqr', 500, 'skipped');
    await addEvent(first.customerId, 'wishora', 'gift', 5);
    await addEvent(first.customerId, 'wishora', 'chat', 60, 'retry');
    await addEvent(first.customerId, 'termini', 'gift', 6, 'active');
    await addEvent(second.customerId, 'menuqr', 'gift', 70);
    await addEvent(second.customerId, 'menuqr', 'gift', 500, 'completed');
    // That one failed for good.
    await boss.send(FAN_OUT_DEAD, { app: 'menuqr', type: 'gift' }, { group: { id: second.customerId } });

    const waiting = async (query: Partial<DashboardQuery> = {}, scope?: Scope) => {
      const { number, oldestSince } = (await view(query, scope)).totals.waiting;
      return [number, oldestSince && Math.round((Date.now() - new Date(oldestSince).getTime()) / 60_000)];
    };
    expect(await waiting()).toEqual([9, 70]);
    expect(await waiting({ customer: first.customerId })).toEqual([6, 60]);
    expect(await waiting({}, member(second.customerId))).toEqual([3, 70]);
    expect(await waiting({ app: 'termini' })).toEqual([1, 6]);
    expect(await waiting({ channel: 'push' })).toEqual([3, 30]);
    expect(await waiting({ channel: 'email' })).toEqual([2, 50]);
    expect(await waiting({ app: 'wishora', type: 'gift' })).toEqual([2, 10]);
    expect(await waiting({ app: 'wishora', type: 'chat', channel: 'push' })).toEqual([1, 20]);
    expect(await waiting({ app: 'wishora', type: 'chat', channel: 'email' })).toEqual([0, null]);

    // What a paused customer has already waits too.
    await second.pause(true);
    expect(await waiting()).toEqual([9, 70]);
    // Unread news of it only becomes an email once it goes on.
    await rows(
      `insert into notifications (event_id, event_seq, app, recipient, type, href, params, digest, unread_since)
       values (gen_random_uuid(), 1, 'menuqr', 'ana', 'gift', '/', '{}', true, now() - interval '9 hours')`,
    );
    expect(await waiting()).toEqual([9, 70]);
    await rows('delete from notifications');

    await rows('update customers set removing_since = now() where id = $1', [second.customerId]);
    expect(await waiting()).toEqual([6, 60]);
  });

  describe('problems', () => {
    const fail = (accountId: string, minutes: number, code = 'mail-refused') =>
      rows(
        `insert into account_status (account_id, settings_at, last_failure_at, failure_code, failing_since)
         select id, changed_at, now(), $2, $3 from accounts where id = $1`,
        [accountId, code, minutesAgo(minutes)],
      );
    const seenWorker = (minutes: number) =>
      rows(
        `insert into worker_status (seen_at) values ($1) on conflict (id) do update set seen_at = excluded.seen_at`,
        [minutesAgo(minutes)],
      );
    it('a dead worker comes first, then failing accounts by how long', async () => {
      await fail(mail, 10);
      await fail(push, 300, 'http-503');
      await fail(other, 60);
      expect((await view()).problems[0]).toEqual({ kind: 'worker', seenAt: null });
      await seenWorker(6);
      const { problems } = await view();
      expect(problems.map((one) => (one.kind === 'account' ? one.accountId : one.kind))).toEqual([
        'worker',
        push,
        other,
        mail,
      ]);
      expect(problems[1]).toStrictEqual({
        kind: 'account',
        customerId: first.customerId,
        customerName: 'Test',
        accountId: push,
        accountName: 'Expo',
        channel: 'push',
        code: 'http-503',
        since: expect.any(String),
        apps: ['termini', 'wishora'],
      });
      await seenWorker(4);
      expect((await view()).problems.map(({ kind }) => kind)).toEqual(['account', 'account', 'account']);
    });

    it('follow the filters, and a member sees no other customer’s', async () => {
      await seenWorker(0);
      await fail(mail, 10);
      await fail(push, 20);
      await fail(other, 60);
      const of = async (query: Partial<DashboardQuery>, scope?: Scope) =>
        (await view(query, scope)).problems.map((one) => one.kind === 'account' && one.accountId);
      expect(await of({}, member(first.customerId))).toEqual([push, mail]);
      expect(await of({}, member(second.customerId))).toEqual([other]);
      expect(await of({ customer: second.customerId })).toEqual([other]);
      expect(await of({ app: 'wishora' })).toEqual([push, mail]);
      expect(await of({ channel: 'email' })).toEqual([other, mail]);
    });

    it('a secret that can not be opened is one, and a code from outside is not passed on', async () => {
      await seenWorker(0);
      await rows(
        `insert into account_status (account_id, settings_at, unreadable_of)
         select id, 'epoch', changed_at from accounts where id = $1`,
        [mail],
      );
      await fail(push, 20, 'secret-of-expo');
      const { problems, table } = await view({ customer: first.customerId });
      // Saved a moment ago, so that is since when.
      expect(problems).toMatchObject([
        { accountId: push, code: 'unknown' },
        { accountId: mail, code: 'unreadable' },
      ]);
      expect(table.rows).toMatchObject([
        { key: 'termini', failing: ['push', 'email'] },
        { key: 'wishora', failing: ['push', 'email'] },
      ]);
    });

    it('a row says which channels fail, and the bell', async () => {
      await breakBellOf(service, 'wishora');
      await fail(other, 60);
      const failing = async (query: Partial<DashboardQuery> = {}) =>
        Object.fromEntries((await view(query)).table.rows.map((row) => [row.name, row.failing]));
      expect(await failing()).toEqual({ Second: ['email'], Test: ['bell'] });
      expect(await failing({ channel: 'push' })).toEqual({ Second: [], Test: ['bell'] });
      // Nothing above the table would say why.
      expect(await failing({ channel: 'email' })).toEqual({ Second: ['email'], Test: [] });
      expect(await failing({ customer: first.customerId })).toEqual({ termini: [], wishora: ['bell'] });
    });

    it('a customer that is being removed is nowhere', async () => {
      await fail(other, 60);
      await rows(`insert into daily_counts values (current_date - 1, 'menuqr', 'gift', 'push', 'delivered', 4242)`);
      expect(JSON.stringify(await view())).toContain('4242');
      await rows('update customers set removing_since = now() where id = $1', [second.customerId]);
      const text = JSON.stringify(await view());
      for (const theirs of ['4242', 'menuqr', 'Second', second.customerId]) expect(text).not.toContain(theirs);
      expect(await get(`?customer=${second.customerId}`)).toMatchObject({ status: 404, body: { code: 'not-found' } });
      expect(await get('?app=menuqr')).toMatchObject({ status: 404, body: { code: 'not-found' } });
    });
  });

  it('a filter outside the scope is as unknown as one that does not exist', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    await rows(`insert into members (customer_id, user_id, role) values ($1, 'mia', 'viewer')`, [first.customerId]);
    await rows(`insert into daily_counts values (current_date, 'menuqr', 'order', 'push', 'delivered', 1)`);
    const mia = await service.zitadel.loginToken('mia', { roles: ['notify:member'] });
    const nobody = '00000000-0000-4000-8000-000000000000';
    const pairs = [
      [`?customer=${second.customerId}`, `?customer=${nobody}`],
      ['?app=menuqr', '?app=nothing'],
      ['?app=menuqr&type=order', '?app=nothing&type=order'],
      ['?app=wishora&type=order', '?app=wishora&type=nothing'],
      [`?customer=${first.customerId}&app=menuqr`, `?customer=${first.customerId}&app=nothing`],
    ];
    for (const [theirs, unknown] of pairs) {
      const answer = await get(theirs!, mia);
      expect(answer, theirs).toMatchObject({ status: 404, body: { code: 'not-found' } });
      expect(answer, theirs).toStrictEqual(await get(unknown!, mia));
    }
    // Both are the owner's to see, but don't belong together.
    expect((await get(`?customer=${first.customerId}&app=menuqr`)).status).toBe(404);
    expect((await get(`?customer=${second.customerId}&app=menuqr&type=order`)).status).toBe(200);
    vi.restoreAllMocks();
  });

  it.each([
    'days=8',
    'days=',
    'type=order',
    'customer=1',
    'app=A',
    'channel=bell',
    'channel=sms',
    'app=menuqr&type=%00',
    'page=2',
  ])('refuses %s', async (query) => {
    expect(await get(`?${query}`)).toMatchObject({ status: 400, body: { code: 'invalid-request' } });
  });
});
