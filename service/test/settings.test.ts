import { randomUUID } from 'node:crypto';
import { inspect } from 'node:util';
import { Logger } from '@nestjs/common';
import { eq, is, sql } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import type { PgBoss } from 'pg-boss';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminLog } from '../src/admin-log/admin-log.service.js';
import { ChannelStatus } from '../src/channel-status/channel-status.service.js';
import { ChannelTestWorker } from '../src/channel-tests/channel-tests.worker.js';
import type { Config } from '../src/config.js';
import type { Database, Db } from '../src/db/database.js';
import { CONFIG, DATABASE } from '../src/db/db.module.js';
import { accounts, adminLog, channelStatus, mailSettings, pushSettings, schema } from '../src/db/schema.js';
import { BOSS } from '../src/jobs/jobs.module.js';
import { SettingsService } from '../src/settings/settings.service.js';
import {
  adminRoutes,
  call,
  eventually,
  FakeExpo,
  FakeSmtp,
  type Harness,
  PAGE_LOGIN,
  PUBLIC_URL,
  settingsPage,
  startService,
} from './support/harness.js';

const SETTINGS = '/admin/api/settings';
const PASSWORD = 'fake-mail-password';
const TOKEN = 'fake-expo-token';
const OTHER_KEY = 'o'.repeat(32);
const NEVER = new Date(0);

const saved = { host: 'smtp.example.test', port: 587, user: 'mailer', from: 'mail@example.test' };
const other = { host: 'smtp.other.test', port: 465, user: 'someone', from: 'other@example.test' };
const account = { ...saved, password: PASSWORD };

// Everything any logger is asked to write, whatever its level.
function captureLogs(): () => string {
  const levels = ['log', 'warn', 'error', 'debug', 'verbose', 'fatal'] as const;
  const spies = levels.map((level) => vi.spyOn(Logger.prototype, level).mockImplementation(() => {}));
  // Not JSON: that leaves out an error's message, stack and cause.
  const all = { depth: null, maxArrayLength: null, maxStringLength: null, breakLength: Infinity };
  return () =>
    inspect(
      spies.map((spy) => spy.mock.calls),
      all,
    );
}

describe('the settings on the admin page', () => {
  let service: Harness;
  let login: string;
  let database: Database;
  let config: Config;

  beforeAll(async () => {
    service = await startService('admin');
    login = await service.zitadel.loginToken('admin-1', { roles: ['notify:admin'], email: 'owner@example.test' });
    database = service.app.get<Database>(DATABASE);
    config = service.app.get<Config>(CONFIG);
  });

  afterAll(async () => {
    await service?.close();
  });

  beforeEach(async () => {
    for (const table of [mailSettings, pushSettings, adminLog]) await database.db.delete(table);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const send = (method: string, path: string, body?: unknown) =>
    call(service.url, method, `${SETTINGS}${path}`, { bearer: login, origin: PUBLIC_URL, body });
  const get = async () => (await send('GET', '')).body;
  const put = (body: unknown) => send('PUT', '/email', body);
  const putPush = (body: unknown) => send('PUT', '/push', body);
  const history = async () =>
    (await database.db.select().from(adminLog).orderBy(adminLog.seq)).map(({ action, object, fields }) => ({
      action,
      object,
      fields,
    }));
  const mailRow = async () => (await database.db.select().from(mailSettings))[0];
  const pushRow = async () => (await database.db.select().from(pushSettings))[0];
  // The service of a process with other variables, on the same tables.
  const settings = (variables: Partial<Config> = {}) =>
    new SettingsService({ ...config, ...variables }, database, new AdminLog(database));

  describe('the mail account', () => {
    it('is saved and shown without its password', async () => {
      expect(await get()).toStrictEqual({ email: { saved: null }, push: { saved: null } });
      expect(await put(account)).toEqual({ status: 204, body: null });
      expect(await get()).toStrictEqual({
        email: { saved: { ...saved, changedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/) } },
        push: { saved: null },
      });
    });

    it('is what the mail is sent with', async () => {
      await put(account);
      const { changedAt } = (await mailRow())!;
      expect(await settings().mail()).toStrictEqual({
        settingsAt: changedAt,
        state: 'on',
        source: 'page',
        value: {
          host: saved.host,
          port: 587,
          security: 'starttls',
          login: { user: 'mailer', password: PASSWORD },
          from: saved.from,
        },
      });
    });

    it('is unencrypted only on this machine, and only when the variable says so', async () => {
      await put({ ...account, host: '127.0.0.1' });
      expect(await settings({ smtpSecurity: 'none' }).mail()).toMatchObject({ value: { security: 'none' } });
      expect(await settings({ smtpSecurity: null }).mail()).toMatchObject({ value: { security: 'starttls' } });
    });

    it.each([undefined, ''])('needs a password the first time (%j)', async (password) => {
      expect(await put({ ...saved, password })).toMatchObject({
        status: 422,
        body: { code: 'password-needed', errors: [{ path: 'password' }] },
      });
      expect(await get()).toMatchObject({ email: { saved: null } });
      expect(await mailRow()).toBeUndefined();
      expect(await history()).toEqual([]);
    });

    it.each(['host', 'port', 'user'] as const)('wants the password again when the %s changes', async (field) => {
      await put(account);
      const before = await get();
      expect(await put({ ...saved, [field]: other[field] })).toMatchObject({
        status: 422,
        body: { code: 'password-needed' },
      });
      expect(await get()).toEqual(before);
      expect(await history()).toHaveLength(1);
      expect(await put({ ...account, [field]: other[field] })).toMatchObject({ status: 204 });
      expect(await get()).toMatchObject({ email: { saved: { [field]: other[field] } } });
    });

    it.each([undefined, ''])('keeps the password when only the sender changes (%j)', async (password) => {
      await put(account);
      expect((await put({ ...saved, from: other.from, password })).status).toBe(204);
      expect(await settings().mail()).toMatchObject({
        value: { from: other.from, login: { user: 'mailer', password: PASSWORD } },
      });
    });

    it('wants the password again when the saved one cannot be opened', async () => {
      await put(account);
      await database.db.update(mailSettings).set({ keyMark: '00000000' });
      expect(await put({ ...saved, from: other.from })).toMatchObject({
        status: 422,
        body: { code: 'password-needed' },
      });
      expect((await put(account)).status).toBe(204);
      expect(await settings().mail()).toMatchObject({ state: 'on' });
    });

    it.each([
      ['port 25', { port: 25 }],
      ['a port as text', { port: '587' }],
      ['a scheme', { host: 'smtp://smtp.example.test' }],
      ['a space in the host', { host: 'smtp.example.test ' }],
      ['a port in the host', { host: 'smtp.example.test:587' }],
      ['an empty host', { host: '' }],
      ['a long host', { host: `${'a.'.repeat(126)}aa` }],
      ['an empty user', { user: '' }],
      ['a blank user', { user: '  ' }],
      ['a long user', { user: 'u'.repeat(321) }],
      ['a user with a control character', { user: 'mail\u0000er' }],
      ['a user with half a character', { user: 'mailer\ud800' }],
      ['a long password', { password: 'p'.repeat(1025) }],
      ['a sender with a name', { from: 'Mail <mail@example.test>' }],
      ['two senders', { from: 'mail@example.test,other@example.test' }],
      ['an unknown field', { security: 'none' }],
      ['a missing sender', { from: undefined }],
    ])('refuses %s', async (_what, wrong) => {
      const response = await put({ ...account, ...wrong });
      expect(response).toMatchObject({ status: 400, body: { code: 'invalid-request' } });
      expect(await mailRow()).toBeUndefined();
    });

    it.each(['127.0.0.1', '::1', 'localhost', 'smtp-1.example.test'])('accepts the host %s', async (host) => {
      expect((await put({ ...account, host })).status).toBe(204);
    });

    it('names in the history what really changed, and no values', async () => {
      await put(account);
      await put({ ...saved, from: other.from });
      await put({ ...saved, from: other.from });
      await put({ ...saved, from: other.from, password: 'fake-new-password' });
      await put({ ...account, host: other.host, port: other.port, user: other.user });
      const entry = { action: 'saved', object: 'email' };
      expect(await history()).toEqual([
        { ...entry, fields: ['host', 'port', 'user', 'password', 'from'] },
        { ...entry, fields: ['from'] },
        { ...entry, fields: [] },
        { ...entry, fields: ['password'] },
        { ...entry, fields: ['host', 'port', 'user', 'password', 'from'] },
      ]);
      const text = JSON.stringify(await database.db.select().from(adminLog));
      for (const value of [PASSWORD, 'fake-new-password', saved.host, other.host, saved.from, other.from]) {
        expect(text).not.toContain(value);
      }
    });

    it('says in the history who it was, with the request id', async () => {
      await fetch(`${service.url}${SETTINGS}/email`, {
        method: 'PUT',
        headers: {
          authorization: `Bearer ${login}`,
          origin: PUBLIC_URL,
          'content-type': 'application/json',
          'x-request-id': 'request-1',
        },
        body: JSON.stringify(account),
      });
      expect(await database.db.select().from(adminLog)).toMatchObject([
        { adminId: 'admin-1', adminEmail: 'owner@example.test', requestId: 'request-1' },
      ]);
    });

    it('is not saved when its history cannot be', async () => {
      await put(account);
      const before = await get();
      const logs = captureLogs();
      vi.spyOn(AdminLog.prototype, 'add').mockRejectedValue(new Error('no history'));
      expect(await put({ ...account, host: other.host })).toMatchObject({ status: 500 });
      expect(await send('DELETE', '/email', {})).toMatchObject({ status: 500 });
      expect(await get()).toEqual(before);
      expect(logs()).toContain('no history');
      expect(logs()).not.toContain(PASSWORD);
    });

    it('is removed, and the time of that stays', async () => {
      await put(account);
      const { changedAt } = (await mailRow())!;
      expect(await send('DELETE', '/email', {})).toEqual({ status: 204, body: null });
      expect(await get()).toMatchObject({ email: { saved: null } });
      const row = (await mailRow())!;
      expect(row).toMatchObject({ host: null, passwordSealed: null, keyMark: null });
      expect(row.changedAt.getTime()).toBeGreaterThan(changedAt.getTime());
      expect((await history())[1]).toEqual({ action: 'removed', object: 'email', fields: [] });
      expect(await settings().mail()).toStrictEqual({ settingsAt: row.changedAt, state: 'off', missing: null });
      // The password went with it.
      expect(await put(saved)).toMatchObject({ status: 422, body: { code: 'password-needed' } });
    });

    it('removing nothing changes nothing', async () => {
      expect((await send('DELETE', '/email', {})).status).toBe(204);
      expect(await mailRow()).toBeUndefined();
      await put(account);
      await send('DELETE', '/email', {});
      const row = await mailRow();
      expect((await send('DELETE', '/email', {})).status).toBe(204);
      expect(await mailRow()).toEqual(row);
      expect(await history()).toHaveLength(2);
    });

    it('moves its time forward also when the clock went back', async () => {
      await put(account);
      const future = new Date('2100-01-01T00:00:00.000Z');
      await database.db.update(mailSettings).set({ changedAt: future });
      await put(saved);
      expect((await mailRow())!.changedAt).toEqual(new Date('2100-01-01T00:00:00.001Z'));
    });

    // Otherwise the kept password would go to the other admin's server.
    it('looks at what is saved only once another admin is done', async () => {
      await put(account);
      let second: ReturnType<typeof put> | undefined;
      await database.transaction(async ({ db }) => {
        await db.select().from(mailSettings).for('update');
        second = put({ ...saved, from: other.from });
        await eventually(async () => {
          const { rows } = (await database.db.execute(
            sql`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`,
          )) as unknown as { rows: unknown[] };
          return rows.length > 0;
        });
        await db.update(mailSettings).set({ host: other.host });
      });
      expect(await second).toMatchObject({ status: 422, body: { code: 'password-needed' } });
      expect(await get()).toMatchObject({ email: { saved: { host: other.host, from: saved.from } } });
    });

    it('takes several first saves at once, one after the other', async () => {
      const answers = await Promise.all([1, 2, 3, 4].map((n) => put({ ...account, host: `smtp-${n}.example.test` })));
      expect(answers.map(({ status }) => status)).toEqual([204, 204, 204, 204]);
      const fields = (await history()).map((entry) => entry.fields);
      expect(fields).toEqual([['host', 'port', 'user', 'password', 'from'], ['host'], ['host'], ['host']]);
    });
  });

  describe('the Expo token', () => {
    it('is saved, trimmed, and shown only as saved', async () => {
      expect(await putPush({ accessToken: ` ${TOKEN}\n` })).toEqual({ status: 204, body: null });
      expect(await get()).toStrictEqual({ email: { saved: null }, push: { saved: { changedAt: expect.any(String) } } });
      expect(await settings().push()).toStrictEqual({
        settingsAt: (await pushRow())!.changedAt,
        state: 'on',
        source: 'page',
        value: { accessToken: TOKEN, ...config.expo },
      });
      await putPush({ accessToken: TOKEN });
      expect(await history()).toEqual([
        { action: 'saved', object: 'push', fields: ['accessToken'] },
        { action: 'saved', object: 'push', fields: [] },
      ]);
    });

    it.each([
      ['nothing', {}],
      ['an empty one', { accessToken: ' ' }],
      ['a space in it', { accessToken: 'fake token' }],
      ['one that fits in no header', { accessToken: 'fake…token' }],
      ['a long one', { accessToken: 't'.repeat(501) }],
      ['an unknown field', { accessToken: TOKEN, url: 'https://evil.example.test' }],
    ])('refuses %s', async (_what, body) => {
      expect(await putPush(body)).toMatchObject({ status: 400, body: { code: 'invalid-request' } });
      expect(await pushRow()).toBeUndefined();
    });

    it('is removed once, and the time of that stays', async () => {
      expect((await send('DELETE', '/push', {})).status).toBe(204);
      expect(await pushRow()).toBeUndefined();
      await putPush({ accessToken: TOKEN });
      expect((await send('DELETE', '/push', {})).status).toBe(204);
      expect((await send('DELETE', '/push', {})).status).toBe(204);
      expect(await get()).toMatchObject({ push: { saved: null } });
      const row = (await pushRow())!;
      expect(row).toMatchObject({ tokenSealed: null, keyMark: null });
      expect(await settings().push()).toStrictEqual({ settingsAt: row.changedAt, state: 'off', missing: null });
      expect((await history()).map((entry) => entry.action)).toEqual(['saved', 'removed']);
    });
  });

  it('keeps the secrets out of answers, logs and readable columns', async () => {
    const logs = captureLogs();
    const answers = [
      await put(account),
      await put({ ...account, port: 25 }),
      await put({ ...account, host: PASSWORD + ' ', from: PASSWORD, user: '' }),
      await putPush({ accessToken: TOKEN }),
      await putPush({ accessToken: `${TOKEN} ${TOKEN}` }),
      await send('GET', ''),
    ];
    expect(answers.map(({ status }) => status)).toEqual([204, 400, 400, 204, 400, 200]);
    const rows = [await mailRow(), await pushRow(), await database.db.select().from(adminLog)];
    for (const text of [JSON.stringify(answers), logs(), JSON.stringify(rows)]) {
      expect(text).not.toContain(PASSWORD);
      expect(text).not.toContain(TOKEN);
    }
  });

  // The parser's own message quotes the text around the mistake.
  it('does not quote a body that is not JSON', async () => {
    const response = await fetch(`${service.url}${SETTINGS}/push`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${login}`, origin: PUBLIC_URL, 'content-type': 'application/json' },
      body: `{"accessToken":${TOKEN}}`,
    });
    const text = await response.text();
    expect(response.status).toBe(400);
    expect(JSON.parse(text)).toMatchObject({ code: 'invalid-request' });
    expect(text).not.toContain('fake');
  });

  it.each([
    ['GET', ''],
    ['PUT', '/email'],
    ['PUT', '/push'],
    ['DELETE', '/email'],
    ['DELETE', '/push'],
  ])('%s %s is only for an admin', async (method, path) => {
    captureLogs();
    const person = await service.zitadel.loginToken('person-1');
    const body = method === 'GET' ? undefined : path === '/email' ? account : { accessToken: TOKEN };
    const ask = (bearer?: string) =>
      call(service.url, method, `${SETTINGS}${path}`, { bearer, origin: PUBLIC_URL, body });
    expect((await ask()).status).toBe(401);
    expect(await ask(person)).toMatchObject({ status: 403, body: { code: 'admin-role-needed' } });
  });

  describe('what the worker gets', () => {
    const variables: Partial<Config> = {
      email: { host: 'smtp.variables.test', port: 587, security: 'starttls', login: null, from: 'v@example.test' },
      push: { accessToken: 'fake-variable-token' },
    };
    const page = { state: 'on', source: 'page' };

    it('without a row, the variables or nothing', async () => {
      const on = { settingsAt: NEVER, state: 'on', source: 'variables' };
      expect(await settings(variables).mail()).toStrictEqual({ ...on, value: variables.email });
      expect(await settings(variables).push()).toStrictEqual({
        ...on,
        value: { accessToken: 'fake-variable-token', ...config.expo },
      });
      const off = { settingsAt: NEVER, state: 'off', missing: null };
      expect(await settings().mail()).toStrictEqual(off);
      expect(await settings().push()).toStrictEqual(off);
    });

    it('what the page saved before the variables, and the variables again after removing', async () => {
      await put(account);
      await putPush({ accessToken: TOKEN });
      expect(await settings(variables).mail()).toMatchObject({ ...page, value: { host: saved.host } });
      expect(await settings(variables).push()).toMatchObject({ ...page, value: { accessToken: TOKEN } });
      await send('DELETE', '/email', {});
      await send('DELETE', '/push', {});
      const on = { state: 'on', source: 'variables' };
      expect(await settings(variables).mail()).toMatchObject({ ...on, settingsAt: (await mailRow())!.changedAt });
      expect(await settings(variables).push()).toMatchObject({ ...on, settingsAt: (await pushRow())!.changedAt });
    });

    it.each<[string, Partial<Config>]>([
      ['NOTIFY_PUBLIC_URL', { publicUrl: null, mailLinks: null }],
      ['NOTIFY_PUBLIC_URL', { publicUrl: null, unsubscribeSecret: null, mailLinks: null }],
      ['NOTIFY_UNSUBSCRIBE_SECRET', { unsubscribeSecret: null, mailLinks: null }],
    ])('no mail without %s, saved or not', async (missing, without) => {
      expect(await settings(without).mail()).toStrictEqual({ settingsAt: NEVER, state: 'off', missing });
      await put(account);
      expect(await settings(without).mail()).toMatchObject({ state: 'off', missing });
      expect(await settings(without).push()).toMatchObject({ state: 'off', missing: null });
    });

    it.each<[string, Config['settingsKeys']]>([
      ['another key', { current: OTHER_KEY, previous: null }],
      ['no key', null],
    ])('nothing with %s, also when variables are set', async (_what, settingsKeys) => {
      await put(account);
      await putPush({ accessToken: TOKEN });
      const worker = settings({ ...variables, settingsKeys, mailLinks: null });
      expect(await worker.mail()).toStrictEqual({ settingsAt: (await mailRow())!.changedAt, state: 'unreadable' });
      expect(await worker.push()).toStrictEqual({ settingsAt: (await pushRow())!.changedAt, state: 'unreadable' });
    });

    // Whoever can write to the table must not get the password sent to a
    // server of their own.
    it.each([
      ['host', { host: other.host }],
      ['user', { loginUser: other.user }],
    ])('no password when the %s was changed in the table', async (_what, change) => {
      await put(account);
      await database.db.update(mailSettings).set(change);
      expect(await settings(variables).mail()).toStrictEqual({
        settingsAt: (await mailRow())!.changedAt,
        state: 'unreadable',
      });
      // Nor is it sealed for that server with a new key.
      const settingsKeys = { current: OTHER_KEY, previous: config.settingsKeys!.current };
      const before = await mailRow();
      await settings({ settingsKeys }).resealAll();
      expect(await mailRow()).toEqual(before);
    });

    it('what its own transaction sees', async () => {
      await put(account);
      await putPush({ accessToken: TOKEN });
      const undone = database.transaction(async ({ db }) => {
        await db.delete(mailSettings);
        await db.delete(pushSettings);
        expect(await settings().mail(db)).toMatchObject({ state: 'off' });
        expect(await settings().push(db)).toMatchObject({ state: 'off' });
        throw new Error('undone');
      });
      await expect(undone).rejects.toThrow('undone');
      expect(await settings().mail()).toMatchObject({ state: 'on' });
    });
  });

  it("says at the worker's start what each channel sends with, and no values", async () => {
    const logs = captureLogs();
    const start = (variables: Partial<Config> = {}) => settings({ role: 'worker', ...variables }).onModuleInit();
    await start();
    expect(logs()).toContain('Email: off, push: off');
    await start({ push: { accessToken: 'fake-variable-token' } });
    expect(logs()).toContain('Email: off, push: on (variables)');
    await put(account);
    await putPush({ accessToken: TOKEN });
    await start();
    expect(logs()).toContain('Email: on (page), push: on (page)');
    await start({ settingsKeys: null });
    expect(logs()).toContain('Email: unreadable, push: unreadable');
    for (const value of [PASSWORD, TOKEN, 'fake-variable-token', saved.host, saved.user, saved.from]) {
      expect(logs()).not.toContain(value);
    }
  });

  it('starts the worker also when it cannot say that', async () => {
    const logs = captureLogs();
    const db = { select: () => ({ from: () => Promise.reject(new Error('no connection')) }) } as unknown as Db;
    const worker = new SettingsService(
      { ...config, role: 'worker' },
      { db, transaction: (work) => database.transaction(work) },
      new AdminLog(database),
    );
    await worker.onModuleInit();
    expect(logs()).toContain('What the channels send with could not be read: no connection');
  });

  describe('changing the key', () => {
    it("seals again at the worker's start, and then the old key can go", async () => {
      await put(account);
      await putPush({ accessToken: TOKEN });
      const before = [await mailRow(), await pushRow()];
      const settingsKeys = { current: OTHER_KEY, previous: config.settingsKeys!.current };
      const logs = captureLogs();
      const worker = await startService('worker', service.database, undefined, undefined, { settingsKeys });
      try {
        // The page is not the worker's to serve.
        expect((await call(worker.url, 'GET', SETTINGS, { bearer: login })).status).toBe(404);
      } finally {
        await worker.close();
      }
      expect(logs()).toContain('Encrypted 2 ');
      for (const secret of [PASSWORD, TOKEN]) expect(logs()).not.toContain(secret);

      const after = [await mailRow(), await pushRow()];
      expect(after.map((row) => row!.changedAt)).toEqual(before.map((row) => row!.changedAt));
      const onlyNew = settings({ settingsKeys: { current: OTHER_KEY, previous: null } });
      expect(await onlyNew.mail()).toMatchObject({ value: { login: { password: PASSWORD } } });
      expect(await onlyNew.push()).toMatchObject({ value: { accessToken: TOKEN } });
    });

    it('leaves alone what is sealed with the current key, unreadable or removed', async () => {
      await put(account);
      await putPush({ accessToken: TOKEN });
      const before = [await mailRow(), await pushRow()];
      const logs = captureLogs();
      await settings().resealAll();
      await settings({ settingsKeys: { current: OTHER_KEY, previous: null } }).resealAll();
      await settings({ settingsKeys: null }).resealAll();
      expect([await mailRow(), await pushRow()]).toEqual(before);

      await send('DELETE', '/email', {});
      await send('DELETE', '/push', {});
      const removed = [await mailRow(), await pushRow()];
      await settings({ settingsKeys: { current: OTHER_KEY, previous: config.settingsKeys!.current } }).resealAll();
      expect([await mailRow(), await pushRow()]).toEqual(removed);
      expect(logs()).not.toContain('Encrypted');
    });

    it('says when it failed, and the worker starts anyway', async () => {
      await put(account);
      const logs = captureLogs();
      const settingsKeys = { current: OTHER_KEY, previous: config.settingsKeys!.current };
      const broken: Database = { db: database.db, transaction: () => Promise.reject(new Error('no connection')) };
      const worker = new SettingsService({ ...config, role: 'worker', settingsKeys }, broken, new AdminLog(database));
      await worker.onModuleInit();
      expect(logs()).toContain('no connection');
      expect(await worker.mail()).toMatchObject({ state: 'on' });
    });
  });
});

// As the platform runs it: admin asks, the worker tests. Only the worker has
// the variables.
describe('the tests an admin can start', () => {
  const TESTS = '/admin/api/tests';
  const OWNER = 'owner@example.test';
  let worker: Harness;
  let admin: Harness;
  let expo: FakeExpo;
  let smtp: FakeSmtp;
  let page: Awaited<ReturnType<typeof settingsPage>>;
  let login: string;
  let database: Database;

  const signIn = (id: string, email?: string) => admin.zitadel.loginToken(id, { roles: ['notify:admin'], email });
  const ask = (channel: unknown, bearer = login) =>
    call(admin.url, 'POST', TESTS, { bearer, origin: PUBLIC_URL, body: { channel } });
  const look = (id: string, bearer = login) => call(admin.url, 'GET', `${TESTS}/${id}`, { bearer });
  const result = (id: string, bearer = login) =>
    eventually(async () => {
      const { status, body } = await look(id, bearer);
      expect(status).toBe(200);
      return body.state === 'done' && body;
    });
  // Asks for a test and waits for its answer.
  const run = async (channel: string, bearer = login) => {
    const asked = await ask(channel, bearer);
    expect(asked).toStrictEqual({ status: 202, body: { id: expect.any(String) } });
    return { id: asked.body.id as string, ...(await result(asked.body.id, bearer)) };
  };
  const channel = async (name: string) =>
    (await call(admin.url, 'GET', '/admin/api/channels', { bearer: login })).body.channels.find(
      (one: { channel: string }) => one.channel === name,
    );
  const jobs = async () =>
    ((await database.db.execute(sql`select * from pgboss.job where name = 'channel-test'`)) as any).rows as Record<
      string,
      unknown
    >[];

  beforeAll(async () => {
    expo = await new FakeExpo().start();
    smtp = await new FakeSmtp().start();
    worker = await startService('worker', undefined, expo, smtp);
    admin = await startService('admin', worker.database);
    page = await settingsPage(admin);
    login = await signIn('admin-1', OWNER);
    database = admin.app.get<Database>(DATABASE);
  });

  beforeEach(async () => {
    for (const table of [mailSettings, pushSettings, adminLog, channelStatus]) await database.db.delete(table);
    await database.db.execute(sql`delete from pgboss.job where name = 'channel-test'`);
    await worker.app.get(ChannelStatus).beat();
    smtp.mails.length = 0;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    smtp.login = null;
    smtp.slowMs = 0;
    smtp.refusals.length = 0;
  });

  afterAll(async () => {
    await admin?.close();
    await worker?.close();
    await smtp?.stop();
    await expo?.stop();
  });

  it('sends a mail to the admin’s own address and nobody else', async () => {
    expect(await channel('email')).toMatchObject({ state: 'untested' });
    const { id, ...answer } = await run('email');
    expect(answer).toStrictEqual({ state: 'done', code: null });
    expect(smtp.mails).toHaveLength(1);
    const { to, source } = smtp.mails[0]!;
    expect(to).toBe(OWNER);
    expect(source).toMatch(/^From: notify <mail@example\.test>$/m);
    expect(source).toMatch(/^Subject: Test from notify$/m);
    expect(source).toContain('This is a test from notify.');
    expect(source).toContain(`<${id}@notify.example.test>`);
    expect(source).not.toContain('List-Unsubscribe');
    expect(await channel('email')).toMatchObject({ state: 'working' });
  });

  it('reads an odd address as one, not as a list', async () => {
    const odd = '"a,b"@example.test';
    expect(await run('email', await signIn('admin-odd', odd))).toMatchObject({ code: null });
    expect(smtp.mails.map(({ to }) => to)).toEqual([odd]);
  });

  it('uses the account saved on the page, and says why it is refused', async () => {
    smtp.login = { ...PAGE_LOGIN, password: 'another' };
    await page.saveMail(smtp, 'page@example.test');
    const logs = captureLogs();
    expect(await run('email')).toMatchObject({ code: 'mail-login-refused' });
    expect(await channel('email')).toMatchObject({ state: 'failing', failure: { code: 'mail-login-refused' } });
    expect(logs()).toContain('EAUTH, 535');
    expect(logs()).not.toContain(OWNER);
    expect(logs()).not.toContain(PAGE_LOGIN.password);
    smtp.login = PAGE_LOGIN;
    expect(await run('email')).toMatchObject({ code: null });
    expect(smtp.mails).toMatchObject([{ from: 'page@example.test', to: OWNER }]);
    expect(await channel('email')).toMatchObject({ state: 'working' });
  });

  it('does not call email failing when only the admin’s address does not exist', async () => {
    smtp.refusals.push('550 5.1.1 no such user');
    captureLogs();
    expect(await run('email')).toMatchObject({ code: 'no-such-address' });
    expect(await channel('email')).toMatchObject({ state: 'untested', failure: null });
  });

  it('stops waiting for a mail server that is slow at every step, whatever it says later', async () => {
    const { id: logId } = await new AdminLog(database).add(database.db, {
      customerId: null,
      subject: null,
      admin: { id: 'admin-1', email: OWNER },
      action: 'tested',
      object: 'email',
      requestId: 'request-1',
    });
    const logs = captureLogs();
    smtp.slowMs = 60;
    const tests = worker.app.get(ChannelTestWorker);
    expect(await tests.test({ logId, channel: 'email' }, 150)).toBe('mail-unreachable');
    expect(logs()).toContain(`Test ${logId} of email failed`);
    const failing = await channel('email');
    expect(failing).toMatchObject({ state: 'failing', failure: { code: 'mail-unreachable' } });

    // It takes the mail after all. Give that the time to arrive here.
    await eventually(async () => smtp.mails.length === 1);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(await channel('email')).toEqual(failing);
  });

  it('checks the Expo token without sending anything, also for an admin without an address', async () => {
    const bearer = await signIn('admin-no-address');
    expect(await run('push', bearer)).toMatchObject({ code: null });
    expect(await channel('push')).toMatchObject({ state: 'working' });
    await page.savePush('fake-wrong-token');
    const logs = captureLogs();
    expect(await run('push', bearer)).toMatchObject({ code: 'AUTHENTICATION_ERROR' });
    expect(await channel('push')).toMatchObject({ state: 'failing', failure: { code: 'AUTHENTICATION_ERROR' } });
    expect(logs()).not.toContain('fake-wrong-token');
    expect(expo.requests).toEqual([]);
    expect(smtp.mails).toEqual([]);
  });

  it('refuses an email test without a confirmed address', async () => {
    const unconfirmed = await admin.zitadel.loginToken('admin-1', {
      roles: ['notify:admin'],
      email: OWNER,
      emailVerified: false,
    });
    for (const bearer of [await signIn('admin-1'), unconfirmed]) {
      expect(await ask('email', bearer)).toMatchObject({ status: 422, body: { code: 'no-confirmed-address' } });
    }
    expect(await jobs()).toEqual([]);
    expect(await database.db.$count(adminLog)).toBe(0);
  });

  it.each(['email', 'push'])('refuses %s when it is off', async (name) => {
    await database.db.update(channelStatus).set({ variables: false });
    expect(await ask(name)).toMatchObject({ status: 422, body: { code: 'channel-off' } });
    expect(await jobs()).toEqual([]);
  });

  it('refuses a channel whose saved secret cannot be opened', async () => {
    await page.savePush('fake-token');
    await database.db.update(pushSettings).set({ keyMark: '00000000' });
    await worker.app.get(ChannelStatus).beat();
    expect(await ask('push')).toMatchObject({ status: 422, body: { code: 'unreadable' } });
  });

  it.each(['email', 'push'])('says so when the worker cannot open the secret of %s', async (name) => {
    await page.saveMail(smtp, 'page@example.test');
    await page.savePush(expo.accessToken);
    // The worker has not reported it yet, so asking is still allowed.
    for (const table of [mailSettings, pushSettings]) await database.db.update(table).set({ keyMark: '00000000' });
    expect(await run(name)).toMatchObject({ code: 'unreadable' });
    expect(smtp.mails).toEqual([]);
  });

  it('says so when a channel is off by the time the worker looks', async () => {
    captureLogs();
    vi.spyOn(SettingsService.prototype, 'push').mockResolvedValue({ settingsAt: NEVER, state: 'off', missing: null });
    expect(await run('push')).toMatchObject({ code: 'channel-off' });
    expect(await channel('push')).toMatchObject({ state: 'untested', failure: null });
  });

  it.each([
    ['another channel', { channel: 'bell' }],
    ['no channel', {}],
    ['an address to send to', { channel: 'email', to: 'other@example.test' }],
  ])('refuses %s', async (_what, body) => {
    expect(await call(admin.url, 'POST', TESTS, { bearer: login, origin: PUBLIC_URL, body })).toMatchObject({
      status: 400,
      body: { code: 'invalid-request' },
    });
  });

  it('allows five in ten minutes, both channels together, for each admin', async () => {
    for (const name of ['email', 'push', 'email', 'push', 'email']) await run(name);
    expect(await ask('push')).toMatchObject({ status: 422, body: { code: 'too-many-tests' } });
    expect(await database.db.$count(adminLog)).toBe(5);
    await run('push', await signIn('admin-2', 'second@example.test'));

    const oldest = sql`(select min(seq) from admin_log)`;
    await database.db
      .update(adminLog)
      .set({ at: sql`now() - interval '11 minutes'` })
      .where(eq(adminLog.seq, oldest));
    await run('push');
  });

  it('allows five also when six are asked for at once', async () => {
    const answers = await Promise.all(Array.from({ length: 6 }, () => ask('push')));
    expect(answers.map(({ status }) => status).sort((a, b) => a - b)).toEqual([202, 202, 202, 202, 202, 422]);
    for (const { status, body } of answers) if (status === 202) await result(body.id);
    expect(await jobs()).toHaveLength(5);
  });

  it('is not in the history when its job could not be made', async () => {
    const logs = captureLogs();
    vi.spyOn(admin.app.get<PgBoss>(BOSS), 'send').mockRejectedValue(new Error('no job'));
    expect((await ask('push')).status).toBe(500);
    expect(logs()).toContain('no job');
    expect(await database.db.$count(adminLog)).toBe(0);
  });

  it('is in the history, and its job holds no address', async () => {
    const { id } = await run('email');
    const [entry] = await database.db.select().from(adminLog);
    expect(entry).toMatchObject({ id, adminId: 'admin-1', adminEmail: OWNER, action: 'tested', object: 'email' });
    const [job] = await jobs();
    expect(job).toMatchObject({ id, data: { logId: id, channel: 'email' }, retry_limit: 0, expire_seconds: 60 });
    expect(JSON.stringify(job)).not.toContain('@');
  });

  describe('the answer', () => {
    it('is only for the admin who asked, and gone with its job', async () => {
      const { id } = await run('push');
      const gone = { status: 404, body: { code: 'not-found' } };
      expect(await look(id, await signIn('admin-2', 'second@example.test'))).toMatchObject(gone);
      expect(await look(randomUUID())).toMatchObject(gone);
      await database.db.execute(sql`delete from pgboss.job where id = ${id}`);
      expect(await look(id)).toMatchObject(gone);
    });

    it('is not for another entry of the history', async () => {
      await page.savePush(expo.accessToken);
      const [saving] = await database.db.select().from(adminLog);
      expect(await look(saving!.id, await signIn('owner'))).toMatchObject({ status: 404 });
    });

    it('needs an id', async () => {
      expect(await look('no-uuid')).toMatchObject({ status: 400, body: { code: 'invalid-request' } });
    });

    it('is test-failed when the test itself broke', async () => {
      const logs = captureLogs();
      vi.spyOn(SettingsService.prototype, 'push').mockRejectedValue(new Error('broken'));
      expect(await run('push')).toMatchObject({ code: 'test-failed' });
      expect(logs()).toContain('broken');
      // pg-boss keeps the error for an hour, and any error can hold values.
      const [job] = await jobs();
      expect(job).toMatchObject({ state: 'failed', output: { message: 'test-failed' } });
      expect(JSON.stringify(job)).not.toContain('broken');
      expect(await channel('push')).toMatchObject({ state: 'untested' });
    });

    it.each(['created', 'active', 'retry'])('is waiting while the job is %s', async (state) => {
      const { id } = await run('push');
      await database.db.execute(sql`update pgboss.job set state = ${state} where id = ${id}`);
      expect(await look(id)).toStrictEqual({ status: 200, body: { state: 'waiting' } });
    });
  });

  it.each([
    ['POST', TESTS],
    ['GET', `${TESTS}/00000000-0000-4000-8000-000000000000`],
  ])('%s %s is only for an admin', async (method, path) => {
    captureLogs();
    const body = method === 'POST' ? { channel: 'push' } : undefined;
    const person = await admin.zitadel.loginToken('person-1');
    const send = (bearer?: string) => call(admin.url, method, path, { bearer, origin: PUBLIC_URL, body });
    expect((await send()).status).toBe(401);
    expect(await send(person)).toMatchObject({ status: 403, body: { code: 'admin-role-needed' } });
  });
});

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
    await db.insert(schema.eventTypes).values({
      app,
      type,
      paramsSchema: { type: 'object', properties: {} },
      templates: { en: { inApp: { title: 'SECRET-text' } } },
      channels: { inApp: true, email: false, push: true },
    });
    await db.insert(schema.idempotencyKeys).values({ app, key: 'SECRET-key', type, recipients: 1 });
    await db.insert(schema.notifications).values({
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
        query = '',
        body = {},
        bearer = owner,
        origin = PUBLIC_URL,
        requestId = 'SECRET-request',
      }: Request = {},
    ) => {
      const [method, path] = route.split(' ') as [string, string];
      const response = await fetch(
        `${service.url}${path.replace(':id', id).replace(':app', app).replace(':accountId', accountId)}${query}`,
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
      answers.push(text);
      return { status: response.status, body: text ? JSON.parse(text) : null };
    };
    interface Request {
      id?: string;
      app?: string;
      accountId?: string;
      query?: string;
      body?: unknown;
      bearer?: string;
      origin?: string;
      requestId?: string;
    }
    const mail = { ...saved, host: '127.0.0.1', password: 'SECRET-password' };
    let testId = '';
    const test = async (channel: string, code: string | null) => {
      const asked = await send(`POST ${PATH}/tests`, { body: { channel } });
      expect(asked.status).toBe(202);
      testId = asked.body.id;
      const done = await eventually(async () => {
        const { body } = await send(`GET ${PATH}/tests/:id`, { id: testId });
        return body.state === 'done' && body;
      });
      expect(done).toEqual({ state: 'done', code });
    };

    const CUSTOMER = `${PATH}/customers/:id`;
    let customer = '';
    const accountIds: string[] = [];
    // The last account added is the one in use.
    const accountId = () => accountIds.at(-1)!;

    // Each route's own requests: what it does, and what it refuses.
    const requests: Record<string, () => Promise<void>> = {
      [`PUT ${PATH}/settings/email`]: async () => {
        const route = `PUT ${PATH}/settings/email`;
        expect((await send(route, { body: mail })).status).toBe(204);
        expect((await send(route, { body: { ...mail, port: 25 } })).status).toBe(400);
        const wrongPlaces = { host: 'SECRET host', port: 'SECRET-port', user: '', from: 'SECRET-from' };
        expect((await send(route, { body: wrongPlaces })).status).toBe(400);
        expect((await send(route, { body: { ...mail, user: 'other', password: '' } })).status).toBe(422);
        await database.db.update(mailSettings).set({ port: smtp.port });
      },
      [`PUT ${PATH}/settings/push`]: async () => {
        const route = `PUT ${PATH}/settings/push`;
        expect((await send(route, { body: { accessToken: 'SECRET-token' } })).status).toBe(204);
        expect((await send(route, { body: { accessToken: 'SECRET token' } })).status).toBe(400);
      },
      [`GET ${PATH}/settings`]: async () => {
        expect((await send(`GET ${PATH}/settings`)).body).toMatchObject({ email: { saved: { user: mail.user } } });
      },
      [`POST ${PATH}/tests`]: async () => {
        await test('email', null);
        smtp.login = { user: mail.user, password: 'another' };
        await test('email', 'mail-login-refused');
        await test('push', 'AUTHENTICATION_ERROR');
        expect((await send(`POST ${PATH}/tests`, { body: { channel: 'SECRET-channel' } })).status).toBe(400);
        await test('push', 'AUTHENTICATION_ERROR');
        await test('push', 'AUTHENTICATION_ERROR');
        expect((await send(`POST ${PATH}/tests`, { body: { channel: 'push' } })).status).toBe(422);
      },
      [`GET ${PATH}/tests/:id`]: async () => {
        expect((await send(`GET ${PATH}/tests/:id`, { id: 'SECRET-id' })).status).toBe(400);
        expect((await send(`GET ${PATH}/tests/:id`, { id: testId, bearer: second })).status).toBe(404);
      },
      [`GET ${PATH}/channels`]: async () => {
        expect((await send(`GET ${PATH}/channels`)).body.channels).toHaveLength(3);
      },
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
      },
      [`POST ${CUSTOMER}/accounts`]: async () => {
        const route = `POST ${CUSTOMER}/accounts`;
        const expoAccount = { provider: 'expo', name: 'Expo', accessToken: 'SECRET-token' };
        for (const body of [{ ...mail, provider: 'smtp', name: 'Mail' }, expoAccount]) {
          const added = await send(route, { id: customer, body });
          expect(added.status).toBe(201);
          accountIds.push(added.body.id);
        }
        expect((await send(route, { id: customer, body: expoAccount })).status).toBe(422);
        expect((await send(route, { id: customer, body: { provider: 'SECRET-provider' } })).status).toBe(400);
        const wrongPlaces = { ...mail, provider: 'smtp', name: 'Mail', host: 'SECRET host', from: 'SECRET-from' };
        expect((await send(route, { id: customer, body: wrongPlaces })).status).toBe(400);
      },
      [`PUT ${CUSTOMER}/accounts/:accountId`]: async () => {
        const route = `PUT ${CUSTOMER}/accounts/:accountId`;
        const at = { id: customer, accountId: accountIds[0]! };
        const body = { ...mail, provider: 'smtp', name: 'Renamed' };
        expect((await send(route, { ...at, body })).status).toBe(204);
        expect((await send(route, { ...at, body: { ...body, user: 'other', password: '' } })).status).toBe(422);
      },
      [`PATCH ${CUSTOMER}/apps/:app`]: async () => {
        const route = `PATCH ${CUSTOMER}/apps/:app`;
        const at = { id: customer, app: 'new' };
        expect((await send(route, { ...at, body: { accounts: { push: accountId() } } })).status).toBe(204);
        expect((await send(route, { ...at, body: { accounts: { email: accountId() } } })).status).toBe(422);
        expect((await send(route, { ...at, body: { accounts: { sms: 'SECRET-id' } } })).status).toBe(400);
        // Something of the worker's to leak.
        await database.db
          .insert(schema.accountStatus)
          .values({ accountId: accountId(), settingsAt: new Date(0), failureCode: 'mail-refused' });
      },
      [`GET ${PATH}/customers`]: async () => {
        expect((await send(`GET ${PATH}/customers`)).body.customers).toHaveLength(2);
      },
      [`DELETE ${CUSTOMER}/accounts/:accountId`]: async () => {
        const route = `DELETE ${CUSTOMER}/accounts/:accountId`;
        expect((await send(route, { id: customer, accountId: accountId() })).status).toBe(422);
        expect((await send(route, { id: customer, accountId: accountIds[0]! })).status).toBe(204);
      },
      [`GET ${PATH}/me`]: async () => {
        expect((await send(`GET ${PATH}/me`)).body).toEqual({ email: 'o@example.test' });
      },
      [`DELETE ${PATH}/settings/email`]: async () => {
        expect((await send(`DELETE ${PATH}/settings/email`)).status).toBe(204);
      },
      [`DELETE ${PATH}/settings/push`]: async () => {
        expect((await send(`DELETE ${PATH}/settings/push`)).status).toBe(204);
      },
      [`GET ${PATH}/history`]: async () => {
        expect((await send(`GET ${PATH}/history`)).body.entries).toHaveLength(14);
        expect((await send(`GET ${PATH}/history`, { query: '?before=SECRET-page' })).status).toBe(400);
      },
    };
    expect(adminRoutes(service)).toEqual(Object.keys(requests).sort());

    await fillTables();
    // Deleting comes last, so that there is something left to leak.
    const deletes = Object.keys(requests).filter((route) => route.startsWith('DELETE'));
    for (const route of Object.keys(requests)) if (!deletes.includes(route)) await requests[route]!();
    for (const route of adminRoutes(service)) {
      // A refusal names who and which request in the log, so none marked.
      const refused = { id: testId, app: 'new', accountId: testId, body: mail, requestId: 'request-1' };
      expect((await send(route, { ...refused, bearer: '' })).status).toBe(401);
      expect((await send(route, { ...refused, bearer: person })).status).toBe(403);
      if (route.startsWith('GET')) continue;
      expect((await send(route, { ...refused, bearer: second, origin: 'https://evil.example.test' })).status).toBe(403);
    }

    const [{ passwordSealed } = {}] = await database.db.select().from(mailSettings);
    const [{ tokenSealed } = {}] = await database.db.select().from(pushSettings);
    const sealed = await database.db.select({ sealed: accounts.secretSealed }).from(accounts);
    expect(sealed).toHaveLength(2);
    for (const route of deletes) await requests[route]!();

    // A new table must be filled above.
    for (const table of Object.values(schema)) {
      if (is(table, PgTable)) expect(await database.db.$count(table)).toBeGreaterThan(0);
    }
    expect(answers.join('\n')).not.toMatch(/secret[- ]/i);
    expect(logs()).toContain('Refused person-1');
    expect(logs()).toContain('EAUTH');
    expect(logs()).not.toMatch(/secret[- ]/i);
    // What the variables hold, and what is encrypted, can't be marked.
    const { settingsKeys, unsubscribeSecret } = service.app.get<Config>(CONFIG);
    const variables = [expo.accessToken, settingsKeys!.current, unsubscribeSecret];
    for (const secret of [...variables, passwordSealed, tokenSealed, ...sealed.map((row) => row.sealed)]) {
      expect(secret).toEqual(expect.any(String));
      expect(answers.join('\n')).not.toContain(secret);
      expect(logs()).not.toContain(secret);
    }
  });
});
