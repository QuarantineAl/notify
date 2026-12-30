import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import pg from 'pg';
import type { PgBoss } from 'pg-boss';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CustomerView, HistoryEntry } from '../src/admin/admin.contract.js';
import type { CustomerId } from '../src/auth/scope.js';
import { ChannelTestWorker } from '../src/channel-tests/channel-tests.worker.js';
import type { PushJob } from '../src/channels/push-queue.js';
import { PushWorker } from '../src/channels/push.worker.js';
import type { Config } from '../src/config.js';
import { CustomersService } from '../src/customers/customers.service.js';
import type { Database } from '../src/db/database.js';
import { CONFIG, DATABASE } from '../src/db/db.module.js';
import { DigestWorker } from '../src/email/digest.worker.js';
import { unsubscribeToken } from '../src/email/unsubscribe-token.js';
import type { FanOutJob } from '../src/events/fan-out.js';
import { FanOutWorker } from '../src/events/fan-out.worker.js';
import {
  BOSS,
  CHANNEL_TEST,
  DIGEST,
  DIGEST_DEAD,
  FAN_OUT,
  FAN_OUT_DEAD,
  PUSH,
  PUSH_DEAD,
  REMOVE_CUSTOMER,
} from '../src/jobs/jobs.module.js';
import { Removal } from '../src/removal/removal.service.js';
import { RemovalWorker } from '../src/removal/removal.worker.js';
import { seedCustomer } from './support/customers.js';
import {
  accountsOf,
  AppKey,
  call,
  eventually,
  FakeExpo,
  FakeSmtp,
  type Harness,
  PUBLIC_URL,
  startService,
  WISHORA_TYPES,
} from './support/harness.js';
import { captureLogs } from './support/logs.js';
import { SseClient } from './support/sse.js';

// The queues whose jobs belong to a customer, and those that work for everybody.
const OF_A_CUSTOMER = [
  FAN_OUT,
  FAN_OUT_DEAD,
  PUSH,
  PUSH_DEAD,
  DIGEST,
  DIGEST_DEAD,
  CHANNEL_TEST,
  REMOVE_CUSTOMER,
].sort();
const OF_EVERYBODY = ['push-receipts', 'digest-sweep', 'retention', 'count-days', 'removal-sweep'].sort();
// Tables that hold nothing of a customer once it is gone. The names of its
// apps stay in retired_apps on purpose.
const OF_NOBODY = ['retired_apps', 'worker_status'];

const TYPES = {
  ...WISHORA_TYPES,
  types: WISHORA_TYPES.types.filter(({ type }) => type === 'gift.reserved'),
  email: {
    name: 'News',
    url: 'https://app.example.test',
    inboxPath: '/n',
    templates: {
      en: {
        subject: 'What is new',
        intro: 'You have not seen this yet:',
        open: 'Open it',
        reason: 'You get this once a day at most.',
        unsubscribe: 'Stop these emails',
        unsubscribed: 'You will get no more of these emails.',
      },
    },
  },
};

const GONE = { statusCode: 401, code: 'unauthorized' };
const NOT_FOUND = { status: 404, body: { code: 'not-found' } };

// One customer with something in every table and every queue. All its values
// hold its word or one of its ids.
interface Filled {
  word: string;
  id: CustomerId;
  name: string;
  app: string;
  publisherId: string;
  managerId: string;
  accountIds: string[];
  key: AppKey;
}

// `machine`: the token its machine user has at this service.
const machine = (service: Harness, { publisherId }: Filled) => service.zitadel.machineToken(publisherId);

function helpersOf(database: pg.Pool, admin: () => Harness, api: () => Harness) {
  const rows = async (sql: string, values: unknown[] = []) => (await database.query(sql, values)).rows;
  const owner = () => admin().zitadel.loginToken('1', { roles: ['notify:admin'], email: 'owner@team.test' });
  const send = async (method: string, path: string, body?: unknown, bearer = owner()) =>
    call(admin().url, method, `/admin/api${path}`, {
      bearer: await bearer,
      origin: PUBLIC_URL,
      body: method === 'GET' ? undefined : (body ?? {}),
    });
  const askRemoval = ({ id, name }: Pick<Filled, 'id' | 'name'>) => send('POST', `/customers/${id}/removal`, { name });

  async function add(word: string): Promise<Filled> {
    const name = `${word} company`;
    const app = `${word}-app`;
    const publisherId = String(Math.floor(Math.random() * 1e15));
    const managerId = String(Math.floor(Math.random() * 1e15));
    const id = await seedCustomer(admin().app.get<Database>(DATABASE), { name, apps: [{ app, publisherId }] });
    await rows(`insert into members (customer_id, user_id, role, email) values ($1, $2, 'manager', $3)`, [
      id,
      managerId,
      `${word}@people.test`,
    ]);
    const key = await AppKey.create();
    const filled = { word, id, name, app, publisherId, managerId, accountIds: [], key };
    const bearer = machine(api(), filled);
    expect((await call(api().url, 'PUT', '/v1/types', { bearer, body: TYPES })).status).toBe(200);
    const keys = { keys: [key.publicJwk] };
    expect((await call(api().url, 'PUT', '/v1/keys', { bearer, body: keys })).status).toBe(200);
    return filled;
  }

  // Straight into the tables, and into the queues with pg-boss's own send.
  async function fill(filled: Filled, count = 3): Promise<void> {
    const { word, id, app, managerId } = filled;
    const accounts = await accountsOf(admin(), filled.name);
    filled.accountIds.push(await accounts.saveMail({ port: 1 }, `${word}@mail.test`));
    filled.accountIds.push(await accounts.savePush(`${word}-token`));
    const sub = `${word}-person-`;
    await rows(
      `insert into notifications (event_id, event_seq, app, recipient, type, href, params)
       select gen_random_uuid(), 1, $1, $2 || n, 'gift.reserved', '/' || $2, jsonb_build_object('event', $2)
       from generate_series(1, $3::int) n`,
      [app, sub, count],
    );
    await rows(
      `insert into devices (app, id, recipient, token, platform)
       select $1, gen_random_uuid(), $2 || n, $2 || 'phone-' || n, 'ios' from generate_series(1, 3) n`,
      [app, sub],
    );
    await rows(
      `insert into deliveries (event_id, app, recipient, channel, token, status, account_id)
       select gen_random_uuid(), $1, $2 || n, 'push', $2 || 'phone-' || n, 'sent', $3 from generate_series(1, 3) n`,
      [app, sub, filled.accountIds[1]],
    );
    await rows(`insert into email_addresses (app, recipient, email, digest_seq) values ($1, $2, $2 || '@x.test', 0)`, [
      app,
      sub,
    ]);
    await rows(`insert into preferences (app, recipient, channel, enabled) values ($1, $2, 'push', true)`, [app, sub]);
    await rows(`insert into digests (app, recipient, after_seq, upto_seq) values ($1, $2, 0, 1)`, [app, sub]);
    await rows(`insert into idempotency_keys (app, key, type, recipients) values ($1, $2, 'gift.reserved', 1)`, [
      app,
      sub,
    ]);
    await rows(
      `insert into daily_counts (day, app, type, channel, outcome, number)
       values ('2026-12-30', $1, 'gift.reserved', 'bell', 'lines', 1)`,
      [app],
    );
    await rows(`insert into bell_status (app) values ($1)`, [app]);
    await rows(
      `insert into account_status (account_id, settings_at) select unnest($1::uuid[]), now()
       on conflict do nothing`,
      [filled.accountIds],
    );
    // What its manager did, and what was refused to them.
    await rows(
      `insert into admin_log (admin_id, admin_email, by_team, action, object, customer_id, subject, result, request_id)
       values ($1, $2, false, 'changed', 'account', $3, $4, 'ok', 'r'),
              ($1, $2, false, 'refused', 'request', null, 'GET /admin/api/history', 'refused', 'r')`,
      [managerId, `${word}@people.test`, id, `${word} mail`],
    );
    const boss = admin().app.get<PgBoss>(BOSS);
    for (const queue of OF_A_CUSTOMER.filter((name) => name !== REMOVE_CUSTOMER)) {
      for (const state of ['created', 'retry', 'completed', 'cancelled', 'failed']) {
        const job = await boss.send(queue, { recipients: [word], customerId: id }, { group: { id } });
        await rows(`update pgboss.job set state = $2::pgboss.job_state, output = $3 where id = $1`, [
          job,
          state,
          { was: word },
        ]);
      }
    }
  }

  // Every row of every table, pg-boss's too, in which one of these texts is.
  async function holding(texts: string[]): Promise<Record<string, string[]>> {
    const tables = await rows(
      `select n.nspname as schema, c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname in ('public', 'pgboss') and c.relkind in ('r', 'p') and not c.relispartition order by 1, 2`,
    );
    const found: Record<string, string[]> = {};
    for (const { schema, name } of tables) {
      const hits = await rows(
        `select t::text as row from "${schema}"."${name}" t
         where exists (select from unnest($1::text[]) mark where strpos(t::text, mark) > 0) order by 1`,
        [texts],
      );
      if (hits.length) found[`${schema}.${name}`] = hits.map(({ row }) => row);
    }
    return found;
  }
  const marksOf = ({ word, id, publisherId, managerId, accountIds }: Filled) => [
    word,
    id,
    publisherId,
    managerId,
    ...accountIds,
  ];
  const all = (filled: Filled) => holding(marksOf(filled));

  const listed = async (id: string): Promise<CustomerView | undefined> =>
    ((await send('GET', '/customers')).body.customers as CustomerView[]).find((customer) => customer.id === id);
  const history = async (): Promise<HistoryEntry[]> => (await send('GET', '/history')).body.entries;
  const removalJobs = ({ id }: Filled) =>
    rows(`select id, state from pgboss.job where name = $1 and group_id = $2`, [REMOVE_CUSTOMER, id]);
  const publish = (filled: Filled, sub: string) =>
    call(api().url, 'POST', '/v1/events', {
      bearer: machine(api(), filled),
      body: {
        app: filled.app,
        type: 'gift.reserved',
        href: '/e',
        params: { event: 'E' },
        recipients: [{ sub }],
        idempotencyKey: randomUUID(),
      },
    });
  return { rows, owner, send, askRemoval, add, fill, all, listed, history, removalJobs, publish };
}

const newWord = (word: string) => `${word}-${randomUUID().slice(0, 8)}`;

// The api and admin as two processes, and no worker: nothing happens but what
// a test does.
describe('removing a customer, without a worker', () => {
  let api: Harness;
  let admin: Harness;
  let database: pg.Pool;
  let to: ReturnType<typeof helpersOf>;
  let removal: Removal;
  let gone: Filled;
  let stays: Filled;

  beforeAll(async () => {
    api = await startService('api');
    admin = await startService('admin', api.database);
    database = new pg.Pool({ ...api.database.config });
    to = helpersOf(
      database,
      () => admin,
      () => api,
    );
    removal = new Removal(admin.app.get(DATABASE), admin.app.get(BOSS));
  });

  beforeEach(async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    gone = await to.add(newWord('gone'));
    stays = await to.add(newWord('stays'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await database?.end();
    await admin?.close();
    await api?.close();
  });

  async function removeAll(id: string): Promise<number> {
    for (let steps = 1; steps < 200; steps++) if (!(await removal.step(id))) return steps;
    throw new Error('It never ends');
  }

  it('needs the exact name', async () => {
    const path = `/customers/${gone.id}/removal`;
    for (const name of [stays.name, gone.name.toUpperCase(), gone.word, `${gone.name} `, '']) {
      const answer = await to.send('POST', path, { name });
      expect(answer, name).toMatchObject({ status: 422, body: { code: 'wrong-name', errors: [{ path: 'name' }] } });
    }
    expect((await to.send('POST', path, {})).status).toBe(400);
    expect(await to.listed(gone.id)).toMatchObject({ removing: false });
    expect(await to.removalJobs(gone)).toEqual([]);

    expect((await to.askRemoval(gone)).status).toBe(202);
    expect(await to.listed(gone.id)).toMatchObject({ removing: true });
    expect(await to.listed(stays.id)).toMatchObject({ removing: false });
    expect(await to.removalJobs(gone)).toHaveLength(1);
    // Once done, its job keeps the customer's id for an hour, not for days.
    const kept = 'select deletion_seconds from pgboss.job where name = $1 and group_id = $2';
    expect(await to.rows(kept, [REMOVE_CUSTOMER, gone.id])).toEqual([{ deletion_seconds: 3_600 }]);
  });

  it('a customer that does not exist can not be removed', async () => {
    expect(await to.askRemoval({ ...gone, id: randomUUID() as CustomerId })).toMatchObject(NOT_FOUND);
    expect(await removal.step(randomUUID())).toBe(false);
  });

  it('asked twice, also at once, it starts nothing twice', async () => {
    const answers = await Promise.all([1, 2, 3].map(() => to.askRemoval(gone)));
    expect(answers.map(({ status }) => status)).toEqual([202, 202, 202]);
    expect(await to.removalJobs(gone)).toHaveLength(1);
    expect((await to.history()).filter(({ subject }) => subject === gone.name)).toHaveLength(1);
  });

  it('deletes nothing of a customer that nobody asked to remove', async () => {
    await to.fill(gone);
    const before = await to.all(gone);
    await expect(removal.step(gone.id)).rejects.toThrow('not to be removed');
    expect(await to.all(gone)).toEqual(before);
  });

  describe('from that moment', () => {
    it('its apps are refused, and an unsubscribe link still says it worked', async () => {
      const bearer = machine(api, gone);
      const { unsubscribeSecret } = api.app.get<Config>(CONFIG);
      const person = { app: gone.app, tenant: '', sub: `${gone.word}-reader` };
      const link = `${api.url}/v1/unsubscribe?t=${unsubscribeToken(person, unsubscribeSecret!)}`;
      const event = () => to.publish(gone, 'ana');
      const own = async () => ({ notifyToken: await gone.key.sign({ sub: 'ana', app: gone.app }) });
      const asPublisher = () => call(api.url, 'PUT', '/v1/types', { bearer, body: TYPES });
      const requests = async () => [
        await event(),
        await asPublisher(),
        await call(api.url, 'PUT', '/v1/keys', { bearer, body: { keys: [gone.key.publicJwk] } }),
        await call(api.url, 'GET', '/v1/me/count', await own()),
        await call(api.url, 'GET', '/v1/me/notifications', await own()),
      ];
      // Now this api knows the token, and everything works.
      for (const { status } of await requests()) expect(status).toBeLessThan(300);
      expect(await (await fetch(link)).text()).toContain('Stop these emails');

      const refused = async () => {
        for (const answer of await requests()) expect(answer).toMatchObject({ status: 401, body: GONE });
        const stream = await SseClient.open(`${api.url}/v1/me/stream`, {
          'x-notify-token': (await own()).notifyToken,
        });
        expect(stream.status).toBe(401);
        for (const method of ['GET', 'POST']) {
          const answer = await fetch(link, { method });
          expect(answer.status).toBe(200);
          expect(await answer.text()).toContain('You will get no more of these emails.');
        }
        expect(await to.rows('select 1 from preferences where app = $1', [gone.app])).toEqual([]);
      };
      await to.askRemoval(gone);
      await refused();
      await removeAll(gone.id);
      await refused();
      expect((await to.publish(stays, 'ana')).status).toBe(202);
    });

    it('its people see nothing of it, and the owner can change nothing', async () => {
      await to.fill(gone);
      const manager = admin.zitadel.loginToken(gone.managerId, { roles: ['notify:member'], email: 'm@people.test' });
      const accountId = gone.accountIds[0]!;
      const mail = { provider: 'smtp', name: 'M', host: 'm.test', port: 587, user: 'u', from: 'f@m.test' };
      const at = `/customers/${gone.id}`;
      const changes: [string, string, unknown?][] = [
        ['PATCH', at, { name: 'Other' }],
        ['PATCH', at, { paused: true }],
        ['POST', `${at}/apps`, { app: newWord('new'), publisherId: '987' }],
        ['PATCH', `${at}/apps/${gone.app}`, { publisherId: '987' }],
        ['PATCH', `${at}/apps/${gone.app}`, { accounts: { email: null } }],
        ['POST', `${at}/accounts`, { ...mail, password: 'p' }],
        ['PUT', `${at}/accounts/${accountId}`, { ...mail, password: 'p' }],
        ['DELETE', `${at}/accounts/${accountId}`],
        ['POST', `${at}/accounts/${accountId}/tests`],
        ['POST', `${at}/people`, { id: '987', role: 'viewer' }],
        ['PATCH', `${at}/people/${gone.managerId}`, { role: 'viewer' }],
        ['DELETE', `${at}/people/${gone.managerId}`],
      ];
      expect((await to.send('GET', '/me', undefined, manager)).body.customers).toHaveLength(1);
      await to.askRemoval(gone);
      const before = await to.all(gone);
      for (const [method, path, body] of changes) {
        const what = `${method} ${path}`;
        expect(await to.send(method, path, body), what).toMatchObject({ status: 422, body: { code: 'being-removed' } });
      }
      expect(await to.all(gone)).toEqual(before);

      for (const [method, path, body] of changes) {
        expect(await to.send(method, path, body, manager), path).toMatchObject(NOT_FOUND);
      }
      expect((await to.send('GET', '/me', undefined, manager)).body.customers).toEqual([]);
      expect((await to.send('GET', '/customers', undefined, manager)).body.customers).toEqual([]);
      expect((await to.send('GET', '/history', undefined, manager)).body.entries).toEqual([]);
      expect(await to.send('GET', `/history?customer=${gone.id}`, undefined, manager)).toMatchObject(NOT_FOUND);
    });
  });

  // From the database's own catalog, so that a new table or queue has to be
  // filled above, and then has to be emptied.
  it('nothing is left in any table or job, and the other customer has every row as before', async () => {
    await to.fill(gone);
    await to.fill(stays);
    const tables = (await to.rows(`select tablename from pg_tables where schemaname = 'public'`)).map(
      ({ tablename }) => tablename as string,
    );
    const queues = (await to.rows('select name from pgboss.queue')).map(({ name }) => name as string);
    expect(queues.sort()).toEqual([...OF_A_CUSTOMER, ...OF_EVERYBODY].sort());
    await to.askRemoval(gone);
    const [before, others] = [await to.all(gone), await to.all(stays)];
    for (const table of tables.filter((name) => !OF_NOBODY.includes(name))) {
      expect(Object.keys(before), `${table} has a row of this customer`).toContain(`public.${table}`);
    }
    const queued = await to.rows('select distinct name from pgboss.job where group_id = $1 order by 1', [gone.id]);
    expect(queued.map(({ name }) => name)).toEqual(OF_A_CUSTOMER);

    await removeAll(gone.id);

    // The two that stay on purpose.
    const left = await to.all(gone);
    expect(Object.keys(left)).toEqual(['public.admin_log', 'public.retired_apps']);
    expect(left['public.admin_log']).toHaveLength(1);
    expect(left['public.retired_apps']).toHaveLength(1);
    expect(await to.all(stays)).toEqual(others);
    // Whatever a table calls them.
    const kept = await to.rows(`select count(*)::int as n from customers where id = $1`, [stays.id]);
    expect(kept).toEqual([{ n: 1 }]);
  });

  it('what was refused to its people goes too, but not of someone who has another customer', async () => {
    await to.fill(gone);
    const both = String(Math.floor(Math.random() * 1e15));
    for (const { id } of [gone, stays]) {
      await to.rows(`insert into members (customer_id, user_id, role) values ($1, $2, 'viewer')`, [id, both]);
    }
    await to.rows(
      `insert into admin_log (admin_id, by_team, action, object, result, request_id)
       select unnest($1::text[]), by_team, 'refused', 'request', 'refused', 'r' from unnest(array[false, true]) by_team`,
      [[both, gone.managerId]],
    );
    await to.askRemoval(gone);
    await removeAll(gone.id);
    const left = await to.rows(
      `select admin_id, by_team from admin_log where action = 'refused' and admin_id = any($1) order by 1, 2`,
      [[both, gone.managerId]],
    );
    expect(left).toHaveLength(3);
    // As one of ours, someone is not the customer's.
    expect(left.filter(({ admin_id }) => admin_id === gone.managerId)).toEqual([
      { admin_id: gone.managerId, by_team: true },
    ]);
  });

  it('what was refused goes too of someone who was taken off the list and never changed anything', async () => {
    await to.fill(gone);
    const former = String(Math.floor(Math.random() * 1e15));
    // We added them, they were refused something, and they are on no list now.
    await to.rows(
      `insert into admin_log (admin_id, admin_email, by_team, action, object, customer_id, subject, result, request_id)
       values ('1', 'owner@team.test', true, 'added', 'person', $2, $1, 'ok', 'r'),
              ($1, 'former@people.test', false, 'refused', 'request', null, 'PATCH /customers/:id', 'refused', 'r')`,
      [former, gone.id],
    );
    await to.askRemoval(gone);
    await removeAll(gone.id);
    expect(await to.rows('select 1 from admin_log where admin_id = $1', [former])).toEqual([]);
  });

  it('what was refused stays for someone who did something for another customer', async () => {
    await to.fill(gone);
    const left = String(Math.floor(Math.random() * 1e15));
    await to.rows(
      `insert into admin_log (admin_id, by_team, action, object, customer_id, result, request_id)
       values ($1, false, 'changed', 'account', $2, 'ok', 'r'), ($1, false, 'changed', 'account', $3, 'ok', 'r'),
              ($1, false, 'refused', 'request', null, 'refused', 'r')`,
      [left, gone.id, stays.id],
    );
    await to.askRemoval(gone);
    await removeAll(gone.id);
    const kept = await to.rows('select action, customer_id from admin_log where admin_id = $1 order by 1', [left]);
    expect(kept).toEqual([
      { action: 'changed', customer_id: stays.id },
      { action: 'refused', customer_id: null },
    ]);
  });

  it('its people leave no address behind when they try something meanwhile or afterwards', async () => {
    const people = 'select 1 from members where customer_id = $1';
    const login = admin.zitadel.loginToken(gone.managerId, { roles: ['notify:member'], email: 'm@people.test' });
    const change = () => to.send('PATCH', `/customers/${gone.id}`, { name: 'Other' }, login);
    const byThem = () => to.rows('select action from admin_log where admin_id = $1', [gone.managerId]);
    await to.fill(gone);
    await to.askRemoval(gone);
    while ((await to.rows(people, [gone.id])).length) expect(await removal.step(gone.id)).toBe(true);
    // Only the last step is left, and nothing says any more whose this was.
    expect(await change()).toMatchObject(NOT_FOUND);
    expect(await byThem()).toEqual([]);
    expect(await removeAll(gone.id)).toBe(1);
    expect(await change()).toMatchObject(NOT_FOUND);
    expect(await byThem()).toEqual([]);
  });

  it('one line stays in the history, and only the owner sees it', async () => {
    await to.fill(gone);
    await to.askRemoval(gone);
    await removeAll(gone.id);
    const line = (await to.history()).find(({ subject }) => subject === gone.name);
    expect(line).toStrictEqual({
      at: expect.any(String),
      by: { team: true, email: 'owner@team.test' },
      action: 'removed',
      object: 'customer',
      customer: null,
      subject: gone.name,
      fields: [],
      number: null,
    });
    for (const { managerId } of [gone, stays]) {
      const bearer = admin.zitadel.loginToken(managerId, { roles: ['notify:member'] });
      expect(JSON.stringify((await to.send('GET', '/history', undefined, bearer)).body)).not.toContain(gone.word);
    }
    expect(await to.listed(gone.id)).toBeUndefined();
  });

  it('its apps’ names can not be used again, its name and machine user can', async () => {
    await to.askRemoval(gone);
    // Not yet: all of it is still there.
    const early = await to.send('POST', '/customers', { name: gone.name });
    expect(early).toMatchObject({ status: 422, body: { code: 'name-taken' } });
    await removeAll(gone.id);

    const again = await to.send('POST', '/customers', { name: gone.name });
    expect(again.status).toBe(201);
    const apps = `/customers/${again.body.id}/apps`;
    expect(await to.send('POST', apps, { app: gone.app, publisherId: gone.publisherId })).toMatchObject({
      status: 422,
      body: { code: 'app-taken', errors: [{ path: 'app' }] },
    });
    const { publisherId } = gone;
    expect((await to.send('POST', apps, { app: newWord('new'), publisherId })).status).toBe(204);
  });

  it('a name that is taken while its app is being removed is refused too', async () => {
    await to.askRemoval(gone);
    const client = await database.connect();
    try {
      // The last step, not yet committed.
      await client.query('begin');
      await client.query('delete from event_types where app = $1', [gone.app]);
      await client.query('delete from apps where app = $1', [gone.app]);
      await client.query('insert into retired_apps (app) values ($1)', [gone.app]);
      const adding = to.send('POST', `/customers/${stays.id}/apps`, { app: gone.app, publisherId: '4711' });
      await waitingForALock();
      await client.query('commit');
      expect(await adding).toMatchObject({ status: 422, body: { code: 'app-taken' } });
    } finally {
      client.release();
    }
  });

  const waitingForALock = () =>
    eventually(async () => {
      const waiting = await to.rows(
        `select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`,
      );
      return waiting.length > 0;
    });

  it('goes in steps of 1,000 rows', async () => {
    await to.fill(gone, 3_500);
    await to.askRemoval(gone);
    const count = async () =>
      (await to.rows('select count(*)::int as n from notifications where app = $1', [gone.app]))[0].n as number;
    const seen = [await count()];
    while (await removal.step(gone.id)) seen.push(await count());
    seen.push(await count());
    for (let n = 1; n < seen.length; n++) expect(seen[n - 1]! - seen[n]!).toBeLessThanOrEqual(1_000);
    expect(seen.at(-1)).toBe(0);
    expect(new Set(seen).size).toBeGreaterThanOrEqual(5);
  });

  it('waits for a job that runs, and deletes no row meanwhile', async () => {
    await to.fill(gone);
    const boss = admin.app.get<PgBoss>(BOSS);
    const id = await boss.send(PUSH, { app: gone.app }, { group: { id: gone.id } });
    await to.rows(`update pgboss.job set state = 'active' where id = $1`, [id]);
    await to.askRemoval(gone);
    const notifications = () => to.rows('select id from notifications where app = $1', [gone.app]);
    const before = await notifications();
    for (let n = 0; n < 3; n++) expect(await removal.step(gone.id)).toBe(true);
    // Those that waited are gone, so none of them starts.
    const jobs = await to.rows('select id, state from pgboss.job where group_id = $1 and name <> $2', [
      gone.id,
      REMOVE_CUSTOMER,
    ]);
    expect(jobs).toEqual([{ id, state: 'active' }]);
    expect(await notifications()).toEqual(before);

    // Not for ever: the job ends, and pg-boss tries it again later.
    const worker = new RemovalWorker(removal, admin.app.get(CustomersService), admin.app.get(BOSS));
    await expect(worker.remove(gone.id, { times: 2, everyMs: 10 })).rejects.toThrow('still runs');
    await boss.complete(PUSH, id!);
    await worker.remove(gone.id);
    expect(await to.listed(gone.id)).toBeUndefined();
  });

  // It had passed the check just before the removal began.
  it('finds what a request writes at the last moment, and goes round again', async () => {
    await to.askRemoval(gone);
    // Only the last step is left now.
    await to.rows('delete from event_types where app = $1', [gone.app]);
    await to.rows('delete from members where customer_id = $1', [gone.id]);
    const client = await database.connect();
    try {
      await client.query('begin');
      const late = `insert into idempotency_keys (app, key, type, recipients) values ($1, 'late', 't', 1)`;
      await client.query(late, [gone.app]);
      const job = { recipients: [gone.word] };
      const db = { executeSql: (text: string, values?: unknown[]) => client.query(text, values) };
      await admin.app.get<PgBoss>(BOSS).send(FAN_OUT, job, { db, group: { id: gone.id } });
      const step = removal.step(gone.id);
      await waitingForALock();
      await client.query('commit');
      expect(await step).toBe(true);
      expect(await to.listed(gone.id)).toBeDefined();
      await removeAll(gone.id);
      expect(Object.keys(await to.all(gone))).toEqual(['public.admin_log', 'public.retired_apps']);
      // And after it, the database refuses.
      await expect(client.query(late, [gone.app])).rejects.toMatchObject({
        constraint: expect.stringContaining('app'),
      });
    } finally {
      client.release();
    }
  });

  it('the last step happens wholly or not at all', async () => {
    await to.fill(gone);
    await to.askRemoval(gone);
    const boss = admin.app.get<PgBoss>(BOSS);
    // As if the worker were killed at the very end.
    const real = boss.deleteJob.bind(boss);
    vi.spyOn(boss, 'deleteJob').mockImplementation(async (name, ...rest) => {
      if (name === REMOVE_CUSTOMER) throw new Error('as if killed');
      return real(name, ...rest);
    });
    await expect(removeAll(gone.id)).rejects.toThrow('as if killed');
    expect(await to.listed(gone.id)).toMatchObject({ removing: true, apps: [{ app: gone.app }] });
    expect(await to.rows('select 1 from retired_apps where app = $1', [gone.app])).toEqual([]);
    vi.restoreAllMocks();
    await removeAll(gone.id);
    expect(await to.listed(gone.id)).toBeUndefined();
  });

  it('the hourly look reports a removal that is not done after three hours', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    for (const [{ id }, age] of [[gone, '181 minutes'] as const, [stays, '179 minutes'] as const]) {
      await to.rows('update customers set removing_since = now() - $2::interval where id = $1', [id, age]);
    }
    const [{ since }] = await to.rows('select removing_since as since from customers where id = $1', [gone.id]);
    await new RemovalWorker(removal, admin.app.get(CustomersService), admin.app.get(BOSS)).lookForUnfinished();
    const lines = error.mock.calls.map(String);
    expect(lines.filter((line) => line.includes(gone.id))).toEqual([expect.stringContaining(since.toISOString())]);
    expect(lines.join()).not.toContain(stays.id);
    expect(lines.join()).not.toContain(gone.word);
    // Both are tried again all the same.
    for (const filled of [gone, stays]) expect(await to.removalJobs(filled)).toHaveLength(1);
  });

  it('the hourly look starts a removal that has no job any more, once', async () => {
    await to.askRemoval(gone);
    await to.rows(`update pgboss.job set state = 'failed' where name = $1 and group_id = $2`, [
      REMOVE_CUSTOMER,
      gone.id,
    ]);
    const worker = new RemovalWorker(removal, admin.app.get(CustomersService), admin.app.get(BOSS));
    await worker.lookForUnfinished();
    await worker.lookForUnfinished();
    expect((await to.removalJobs(gone)).map(({ state }) => state as string).sort()).toEqual(['created', 'failed']);
    expect(await to.removalJobs(stays)).toEqual([]);
    await removeAll(gone.id);
    expect(await to.removalJobs(gone)).toEqual([]);
  });
});

describe('removing a customer, with a worker', () => {
  let service: Harness;
  let expo: FakeExpo;
  let smtp: FakeSmtp;
  let database: pg.Pool;
  let to: ReturnType<typeof helpersOf>;
  let gone: Filled;
  let stays: Filled;

  // With real accounts and one phone.
  async function working(word: string): Promise<Filled> {
    const filled = await to.add(newWord(word));
    const accounts = await accountsOf(service, filled.name);
    expo.otherTokens.add(`${filled.word}-token`);
    filled.accountIds.push(await accounts.saveMail(smtp, `${filled.word}@mail.test`));
    filled.accountIds.push(await accounts.savePush(`${filled.word}-token`));
    await to.rows(
      `insert into devices (app, id, recipient, token, platform) values ($1, gen_random_uuid(), 'ana', $2, 'ios')`,
      [filled.app, phone(filled)],
    );
    return filled;
  }
  const phone = ({ word }: Filled) => `ExponentPushToken[${word}]`;
  const isGone = ({ id }: Filled, withinMs?: number) =>
    eventually(async () => (await to.rows('select 1 from customers where id = $1', [id])).length === 0, withinMs);
  // As askRemoval, but without its job.
  const onlyMark = ({ id }: Filled) => to.rows('update customers set removing_since = now() where id = $1', [id]);

  beforeAll(async () => {
    expo = await new FakeExpo().start();
    smtp = await new FakeSmtp().start();
    service = await startService('all', undefined, expo, smtp);
    database = new pg.Pool({ ...service.database.config });
    to = helpersOf(
      database,
      () => service,
      () => service,
    );
  });

  beforeEach(async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    gone = await working('gone');
    stays = await working('stays');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await database?.end();
    await service?.close();
    await smtp?.stop();
    await expo?.stop();
  });

  it('removes it, with its own job, and says no name or address in a log', async () => {
    const logged = captureLogs();
    expect((await to.publish(gone, 'ana')).status).toBe(202);
    await eventually(async () => expo.sentTo(phone(gone)).length === 1);
    expect((await to.askRemoval(gone)).status).toBe(202);
    await isGone(gone);
    expect(Object.keys(await to.all(gone))).toEqual(['public.admin_log', 'public.retired_apps']);
    expect(logged()).toContain(gone.id);
    for (const text of [gone.name, `${gone.word}@`, phone(gone)]) expect(logged()).not.toContain(text);
  });

  it('no push or email goes out any more, also for jobs that already waited', async () => {
    const [eventId, digestId] = [randomUUID(), randomUUID()];
    const [delivery] = await to.rows(
      `insert into deliveries (event_id, app, recipient, channel, token) values ($1, $2, 'ana', 'push', $3) returning id`,
      [eventId, gone.app, phone(gone)],
    );
    await to.rows(
      `insert into notifications (event_id, event_seq, app, recipient, type, href, params, digest, unread_since)
       values ($1, 1, $2, 'ana', 'gift.reserved', '/e', '{"event":"E"}', true, now() - interval '5 hours')`,
      [eventId, gone.app],
    );
    await to.rows(`insert into email_addresses (app, recipient, email, digest_seq) values ($1, 'ana', $2, 0)`, [
      gone.app,
      `ana@${gone.word}.test`,
    ]);
    await to.rows(
      `insert into digests (id, app, recipient, after_seq, upto_seq) values ($1, $2, 'ana', 0, 9999999999)`,
      [digestId, gone.app],
    );
    // One that was sent, whose receipt nobody has asked for yet.
    await to.rows(
      `insert into deliveries (event_id, app, recipient, channel, token, status, provider_id, account_id, updated_at)
       values (gen_random_uuid(), $1, 'ana', 'push', 'x', 'sent', $2, $3, now() - interval '20 minutes')`,
      [gone.app, `${gone.word}-ticket`, gone.accountIds[1]],
    );
    const [asked] = await to.rows(
      `insert into admin_log (admin_id, admin_email, by_team, action, object, customer_id, result, request_id)
       values ('1', 'tester@team.test', true, 'tested', 'account', $1, 'ok', 'r') returning id`,
      [gone.id],
    );
    await onlyMark(gone);

    const app = service.app;
    const push: PushJob = {
      app: gone.app,
      type: 'gift.reserved',
      href: '/e',
      params: { event: 'E' },
      deliveryIds: [delivery.id],
    };
    await app.get(PushWorker).send(push);
    await app.get(PushWorker).checkReceipts();
    await app.get(DigestWorker).send(digestId);
    await app.get(DigestWorker).sweep();
    for (const accountId of gone.accountIds) {
      const test = { logId: asked.id, customerId: gone.id, accountId };
      expect(await app.get(ChannelTestWorker).test(test)).toBe('channel-off');
    }
    expect(expo.asked.filter(({ accessToken }) => accessToken === `${gone.word}-token`)).toEqual([]);
    expect(smtp.mails.filter(({ from }) => from.includes(gone.word))).toEqual([]);
    expect(await to.rows('select status from digests where app = $1', [gone.app])).toEqual([{ status: 'skipped' }]);
    expect(await to.rows('select status from deliveries where id = $1', [delivery.id])).toEqual([
      { status: 'skipped' },
    ]);
  });

  it('a job that runs meanwhile can not bring rows back', async () => {
    const job: FanOutJob = {
      eventId: randomUUID(),
      eventSeq: 1,
      app: gone.app,
      tenant: '',
      type: 'gift.reserved',
      recipients: ['ana', 'ben'],
      href: '/e',
      params: { event: gone.word },
      collapseKey: null,
      once: false,
      channels: { inApp: true, push: true, digest: false },
    };
    const worker = service.app.get(FanOutWorker);
    const errors = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    await to.askRemoval(gone);
    // Like workers that lost their job but don't know. Those at the start still
    // write rows, and the later ones are refused by the database.
    for (let n = 0; n < 30; n++) {
      await worker.fanOut({ ...job, eventId: randomUUID() }).catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    await isGone(gone, 25_000);
    await expect(worker.fanOut(job)).rejects.toThrow();
    expect(Object.keys(await to.all(gone))).toEqual(['public.admin_log', 'public.retired_apps']);
    expect(expo.sentTo(phone(gone))).toEqual([]);
    errors.mockRestore();
  });

  it('goes on after the worker was killed halfway', async () => {
    await to.fill(gone, 3_000);
    const worker = service.app.get(Removal);
    const real = worker.step.bind(worker);
    let steps = 0;
    // The first worker stops saying anything in the middle of its work.
    let forget!: (error: Error) => void;
    const silent = new Promise<boolean>((_, reject) => (forget = reject));
    const spy = vi.spyOn(worker, 'step').mockImplementation((id) => (++steps > 2 ? silent : real(id)));
    await to.askRemoval(gone);
    await eventually(async () => steps > 2);
    const left = (await to.rows('select count(*)::int as n from notifications where app = $1', [gone.app]))[0].n;
    expect(left).toBeLessThanOrEqual(3_000);
    expect(await to.listed(gone.id)).toMatchObject({ removing: true });
    spy.mockRestore();

    // Nobody hears from it for 30 seconds, and pg-boss gives the job away.
    const [job] = await to.removalJobs(gone);
    expect(job.state).toBe('active');
    const boss = service.app.get<PgBoss>(BOSS);
    await to.rows(`update pgboss.job set retry_delay = 0, heartbeat_on = now() - interval '31 seconds' where id = $1`, [
      job.id,
    ]);
    await boss.supervise(REMOVE_CUSTOMER);
    forget(new Error('as if killed'));
    await isGone(gone);
    expect(Object.keys(await to.all(gone))).toEqual(['public.admin_log', 'public.retired_apps']);
  });

  it('10,000 notifications go in steps of 1,000, and another customer’s push goes out meanwhile', async () => {
    await to.rows(
      `insert into notifications (event_id, event_seq, app, recipient, type, href, params)
       select gen_random_uuid(), 1, $1, 'p' || n, 'gift.reserved', '/', '{}' from generate_series(1, 10000) n`,
      [gone.app],
    );
    const left = async () =>
      (await to.rows('select count(*)::int as n from notifications where app = $1', [gone.app]))[0].n as number;
    const worker = service.app.get(Removal);
    const real = worker.step.bind(worker);
    const seen: number[] = [];
    let halfway!: () => void;
    const pushed = new Promise<void>((resolve) => (halfway = resolve));
    vi.spyOn(worker, 'step').mockImplementation(async (id) => {
      const more = await real(id);
      seen.push(await left());
      return more;
    });
    // The fifth step stops after deleting, before its transaction ends.
    const inside = worker as unknown as { deleteSome(...args: unknown[]): Promise<boolean> };
    const deleteSome = inside.deleteSome.bind(inside);
    let held = false;
    vi.spyOn(inside, 'deleteSome').mockImplementation(async (...args) => {
      const more = await deleteSome(...args);
      if (seen.length === 4 && !held) {
        held = true;
        await pushed;
      }
      return more;
    });
    await to.askRemoval(gone);
    await eventually(async () => held);
    const itsRow = to.rows('select from customers where id = $1 for key share nowait', [gone.id]);
    await expect(itsRow).rejects.toThrow('could not obtain lock');
    expect((await to.publish(stays, 'ana')).status).toBe(202);
    await eventually(async () => expo.sentTo(phone(stays)).length === 1);
    expect(await left()).toBeGreaterThan(0);
    halfway();
    await isGone(gone);
    let before = 10_000;
    for (const now of seen) {
      expect(before - now).toBeLessThanOrEqual(1_000);
      before = now;
    }
    expect(before).toBe(0);
  });

  it('ends the open streams of its people, and no others', async () => {
    const open = async ({ app, key }: Filled) => {
      const headers = { 'x-notify-token': await key.sign({ sub: 'ana', app }) };
      const client = await SseClient.open(`${service.url}/v1/me/stream`, headers);
      await client.waitFor((event) => event.event === 'count');
      return client;
    };
    const [theirs, other] = [await open(gone), await open(stays)];
    expect(theirs.ended).toBe(false);
    await onlyMark(gone);
    await eventually(async () => theirs.ended, 15_000);
    expect(other.ended).toBe(false);
    other.close();
  });
});
