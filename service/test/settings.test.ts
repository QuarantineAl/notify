import { Logger } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminLog } from '../src/admin/admin-log.service.js';
import type { Config } from '../src/config.js';
import type { Database, Db } from '../src/db/database.js';
import { CONFIG, DATABASE } from '../src/db/db.module.js';
import { adminLog, mailSettings, pushSettings } from '../src/db/schema.js';
import { SettingsService } from '../src/settings/settings.service.js';
import { call, eventually, type Harness, PUBLIC_URL, startService } from './support/harness.js';

const SETTINGS = '/admin/api/settings';
const PASSWORD = 'fake-mail-password';
const TOKEN = 'fake-expo-token';
const OTHER_KEY = 'o'.repeat(32);
const NEVER = new Date(0);

const saved = { host: 'smtp.example.test', port: 587, user: 'mailer', from: 'mail@example.test' };
const other = { host: 'smtp.other.test', port: 465, user: 'someone', from: 'other@example.test' };
const account = { ...saved, password: PASSWORD };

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

  // Everything any logger is asked to write, whatever its level.
  function captureLogs(): () => string {
    const levels = ['log', 'warn', 'error', 'debug', 'verbose', 'fatal'] as const;
    const spies = levels.map((level) => vi.spyOn(Logger.prototype, level).mockImplementation(() => {}));
    return () => JSON.stringify(spies.map((spy) => spy.mock.calls));
  }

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
