import { Logger } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedCustomer } from '../../test/support/customers.js';
import type { PostAccount, PutAccount } from '../admin/admin.contract.js';
import { AdminLog, type By } from '../admin-log/admin-log.service.js';
import { AppsService } from '../apps/apps.service.js';
import { type CustomerId, Scope } from '../auth/scope.js';
import { type Config, loadConfig } from '../config.js';
import { CustomersService } from '../customers/customers.service.js';
import type { Database } from '../db/database.js';
import { accounts, accountStatus, adminLog, appAccounts, apps, customers } from '../db/schema.js';
import type { Boss } from '../jobs/jobs.module.js';
import { pgliteDatabase } from '../testing/pglite.js';
import { AccountsService } from './accounts.service.js';

const by: By = { admin: { id: 'admin-1', email: 'owner@example.test', isOwner: true }, requestId: 'request-1' };
const NOBODY = '00000000-0000-4000-8000-000000000000' as CustomerId;
const KEY = 'k'.repeat(32);
const OTHER_KEY = 'o'.repeat(32);

const saved = {
  provider: 'smtp',
  name: 'Mail server',
  host: 'smtp.example.test',
  port: 587,
  user: 'mailer',
  from: 'mail@example.test',
} as const;
const other = { host: 'smtp.other.test', port: 465, user: 'someone', from: 'other@example.test' } as const;
const PASSWORD = 'fake-mail-password';
const TOKEN = 'fake-expo-token';
const MAIL: PostAccount = { ...saved, password: PASSWORD };
const EXPO: PostAccount = { provider: 'expo', name: 'Expo', accessToken: TOKEN };

const missing = { kind: 'not-found', code: 'not-found' };
const passwordNeeded = { kind: 'invalid', code: 'password-needed' };

describe('AccountsService', () => {
  let database: Database & { close(): Promise<void> };
  let service: AccountsService;
  // Two customers with one app each.
  let one: CustomerId;
  let two: CustomerId;

  beforeAll(async () => {
    database = await pgliteDatabase();
  });

  afterAll(async () => {
    await database.close();
  });

  beforeEach(async () => {
    for (const table of [appAccounts, accounts, adminLog, apps, customers]) await database.db.delete(table);
    one = await seedCustomer(database, { name: 'One', apps: [{ app: 'wishora', publisherId: '111' }] });
    two = await seedCustomer(database, { name: 'Two', apps: [{ app: 'menuqr', publisherId: '222' }] });
    service = withConfig();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const customersService = () =>
    new CustomersService(database, new AppsService(database), new AdminLog(database), {} as Boss);
  // The service of a process with other variables, on the same tables.
  function withConfig(variables: Partial<Config> = {}, on: Database = database): AccountsService {
    const config = loadConfig({
      ROLE: 'worker',
      DATABASE_HOST: 'unused',
      DATABASE_NAME: 'unused',
      DATABASE_USER: 'unused',
      DATABASE_PASSWORD: 'unused',
      NOTIFY_SETTINGS_KEY: KEY,
      NOTIFY_PUBLIC_URL: 'https://notify.example.test',
      NOTIFY_UNSUBSCRIBE_SECRET: 'x'.repeat(32),
    });
    const appsService = new AppsService(database);
    return new AccountsService(
      { ...config, ...variables },
      on,
      customersService(),
      appsService,
      new AdminLog(database),
    );
  }

  const add = async (customer: CustomerId, body: PostAccount) => (await service.add(by, customer, body)).id;
  const change = (id: string, body: PutAccount) => service.change(by, one, id, body);
  const row = async (id: string) => (await database.db.select().from(accounts).where(eq(accounts.id, id)))[0]!;
  const set = (id: string, values: Partial<typeof accounts.$inferInsert>) =>
    database.db.update(accounts).set(values).where(eq(accounts.id, id));
  const history = () =>
    database.db
      .select({
        customerId: adminLog.customerId,
        subject: adminLog.subject,
        action: adminLog.action,
        object: adminLog.object,
        fields: adminLog.fields,
      })
      .from(adminLog)
      .orderBy(adminLog.seq);
  const view = async (id: string) => (await service.list(Scope.everything)).find((account) => account.id === id)!;

  describe('what an app sends with', () => {
    it('no account: off', async () => {
      await add(one, MAIL);
      await add(one, EXPO);
      expect(await service.mailFor('wishora')).toEqual({ state: 'off' });
      expect(await service.pushFor('wishora')).toEqual({ state: 'off' });
      expect(await service.mailOf(NOBODY)).toEqual({ state: 'off' });
      expect(await service.pushOf(NOBODY)).toEqual({ state: 'off' });
    });

    it('is the account chosen for it, with its secret', async () => {
      const [mail, push] = [await add(one, MAIL), await add(one, EXPO)];
      await service.changeApp(by, one, 'wishora', { accounts: { email: mail } });
      await service.changeApp(by, one, 'wishora', { accounts: { push } });
      const email = {
        state: 'on',
        sender: {
          accountId: mail,
          customerId: one,
          settingsAt: (await row(mail)).changedAt,
          value: {
            host: saved.host,
            port: 587,
            security: 'starttls',
            login: { user: 'mailer', password: PASSWORD },
            from: saved.from,
            privateAllowed: false,
          },
        },
      };
      expect(await service.mailFor('wishora')).toStrictEqual(email);
      expect(await service.mailOf(mail)).toStrictEqual(email);
      const expo = {
        state: 'on',
        sender: {
          accountId: push,
          customerId: one,
          settingsAt: (await row(push)).changedAt,
          value: { accessToken: TOKEN, url: 'https://exp.host', perSecond: 600 },
        },
      };
      expect(await service.pushFor('wishora')).toStrictEqual(expo);
      expect(await service.pushOf(push)).toStrictEqual(expo);
      // Nothing of it for the other customer's app.
      expect(await service.mailFor('menuqr')).toEqual({ state: 'off' });
      expect(await service.pushFor('menuqr')).toEqual({ state: 'off' });
    });

    it('an account of the other channel is none', async () => {
      const [mail, push] = [await add(one, MAIL), await add(one, EXPO)];
      expect(await service.mailOf(push)).toEqual({ state: 'off' });
      expect(await service.pushOf(mail)).toEqual({ state: 'off' });
    });

    it('a paused customer: paused, but a test still works', async () => {
      const [mail, push] = [await add(one, MAIL), await add(one, EXPO)];
      await service.changeApp(by, one, 'wishora', { accounts: { email: mail } });
      await service.changeApp(by, one, 'wishora', { accounts: { push } });
      await customersService().change(by, one, { paused: true });
      expect(await service.mailFor('wishora')).toEqual({ state: 'paused' });
      expect(await service.pushFor('wishora')).toEqual({ state: 'paused' });
      expect(await service.mailOf(mail)).toMatchObject({ state: 'on' });
      expect(await service.pushOf(push)).toMatchObject({ state: 'on' });
      await customersService().change(by, one, { paused: false });
      expect(await service.mailFor('wishora')).toMatchObject({ state: 'on' });
    });

    it('is unencrypted only on this machine, and only when the variable says so', async () => {
      const id = await add(one, { ...MAIL, host: '127.0.0.1' });
      const security = async (smtpSecurity: Config['smtpSecurity']) =>
        (await withConfig({ smtpSecurity }).mailOf(id)) as unknown;
      expect(await security('none')).toMatchObject({ sender: { value: { security: 'none' } } });
      expect(await security(null)).toMatchObject({ sender: { value: { security: 'starttls' } } });
    });

    it('is what its own transaction sees', async () => {
      await service.changeApp(by, one, 'wishora', { accounts: { email: await add(one, MAIL) } });
      const undone = database.transaction(async ({ db }) => {
        await db.delete(appAccounts);
        expect(await service.mailFor('wishora', db)).toEqual({ state: 'off' });
        throw new Error('undone');
      });
      await expect(undone).rejects.toThrow('undone');
      expect(await service.mailFor('wishora')).toMatchObject({ state: 'on' });
    });
  });

  describe('a saved secret', () => {
    // Whoever can only write to the database must not get it used elsewhere.
    it('a secret copied to another account does not open', async () => {
      for (const [body, of] of [
        [MAIL, 'mailOf'],
        [EXPO, 'pushOf'],
      ] as const) {
        const from = await row(await add(one, body));
        const to = await add(two, body);
        await set(to, { secretSealed: from.secretSealed, keyMark: from.keyMark });
        expect(await service[of](to)).toEqual({ state: 'unreadable' });
        expect(await service[of](from.id)).toMatchObject({ state: 'on' });
      }
    });

    it.each(['host', 'user'] as const)('does not open when the %s was changed in the table', async (field) => {
      const id = await add(one, MAIL);
      await set(id, { settings: { ...(await row(id)).settings, [field]: other[field] } });
      expect(await service.mailOf(id)).toEqual({ state: 'unreadable' });
      // Nor is it sealed for that server with a new key.
      const before = await row(id);
      await withConfig({ settingsKeys: { current: OTHER_KEY, previous: KEY } }).resealAll();
      expect(await row(id)).toEqual(before);
    });

    it.each<[string, Config['settingsKeys']]>([
      ['another key', { current: OTHER_KEY, previous: null }],
      ['no key', null],
    ])('does not open with %s', async (_what, settingsKeys) => {
      const [mail, push] = [await add(one, MAIL), await add(one, EXPO)];
      await service.changeApp(by, one, 'wishora', { accounts: { email: mail } });
      const worker = withConfig({ settingsKeys });
      expect(await worker.mailFor('wishora')).toEqual({ state: 'unreadable' });
      expect(await worker.pushOf(push)).toEqual({ state: 'unreadable' });
    });

    it('is kept only for the same server, port and user', async () => {
      const id = await add(one, MAIL);
      const before = [await row(id), await history()];
      for (const field of ['host', 'port', 'user'] as const) {
        await expect(change(id, { ...saved, [field]: other[field] }), field).rejects.toMatchObject({
          ...passwordNeeded,
          errors: [{ path: 'password' }],
        });
      }
      expect([await row(id), await history()]).toEqual(before);
      for (const field of ['host', 'port', 'user'] as const) {
        await change(id, { ...MAIL, [field]: other[field] });
        expect(await view(id)).toMatchObject({ smtp: { [field]: other[field] } });
      }
    });

    it.each([undefined, ''])('is kept when only the name and sender change (%j)', async (password) => {
      const id = await add(one, MAIL);
      await change(id, { ...saved, name: 'Renamed', from: other.from, password });
      expect(await service.mailOf(id)).toMatchObject({
        sender: { value: { from: other.from, login: { user: 'mailer', password: PASSWORD } } },
      });
      expect(await view(id)).toMatchObject({ name: 'Renamed' });
    });

    it('a new Expo token needs no old one', async () => {
      const id = await add(one, EXPO);
      await change(id, { provider: 'expo', name: 'Renamed' });
      expect(await service.pushOf(id)).toMatchObject({ sender: { value: { accessToken: TOKEN } } });

      await set(id, { keyMark: '00000000' });
      await expect(change(id, { provider: 'expo', name: 'Again' })).rejects.toMatchObject({
        ...passwordNeeded,
        errors: [{ path: 'accessToken' }],
      });
      await change(id, { provider: 'expo', name: 'Renamed', accessToken: 'fake-new-token' });
      expect(await service.pushOf(id)).toMatchObject({ sender: { value: { accessToken: 'fake-new-token' } } });
    });

    it('is needed again when the saved one can not be opened', async () => {
      const id = await add(one, MAIL);
      await set(id, { keyMark: '00000000' });
      await expect(change(id, { ...saved, from: other.from })).rejects.toMatchObject(passwordNeeded);
      await change(id, MAIL);
      expect(await service.mailOf(id)).toMatchObject({ state: 'on' });
    });

    it('is in no readable column', async () => {
      await add(one, MAIL);
      await add(one, EXPO);
      const text = JSON.stringify([
        await database.db.select().from(accounts),
        await service.list(Scope.everything),
        await history(),
      ]);
      expect(text).not.toContain(PASSWORD);
      expect(text).not.toContain(TOKEN);
    });
  });

  // Only by hand or by a mistake of ours: saving checks the settings.
  describe('a damaged account', () => {
    const DAMAGED = { host: 'smtp.example.test', port: 'none' };
    let damaged: string;
    let good: string;

    beforeEach(async () => {
      [damaged, good] = [await add(one, MAIL), await add(two, MAIL)];
      await set(damaged, { settings: DAMAGED });
    });

    it('is unreadable in the list, and the others are as before', async () => {
      expect(await view(damaged)).toMatchObject({ name: 'Mail server', smtp: null, state: 'unreadable' });
      expect(await view(good)).toMatchObject({ smtp: { host: saved.host }, state: 'untested' });
    });

    it('is unreadable for sending, and the others still send', async () => {
      expect(await service.mailOf(damaged)).toEqual({ state: 'unreadable' });
      expect(await service.mailOf(good)).toMatchObject({ state: 'on' });
    });

    it('is repaired by saving it again, with its password', async () => {
      await expect(change(damaged, saved)).rejects.toMatchObject(passwordNeeded);
      await change(damaged, MAIL);
      expect(await service.mailOf(damaged)).toMatchObject({ state: 'on' });
      expect(await view(damaged)).toMatchObject({ smtp: { host: saved.host, port: 587 }, state: 'untested' });
    });

    it('does not stop the others from being encrypted again, and is named in the log', async () => {
      const before = await row(damaged);
      const warned = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
      vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
      await withConfig({ settingsKeys: { current: OTHER_KEY, previous: KEY } }).resealAll();
      expect(await row(damaged)).toEqual(before);
      const onlyNew = withConfig({ settingsKeys: { current: OTHER_KEY, previous: null } });
      expect(await onlyNew.mailOf(good)).toMatchObject({ state: 'on' });
      expect(warned.mock.calls).toEqual([[expect.stringContaining(damaged)]]);
    });
  });

  describe('changing the key', () => {
    const settingsKeys = { current: OTHER_KEY, previous: KEY };

    it('the previous key still opens, and resealAll uses the new one', async () => {
      const ids = [await add(one, MAIL), await add(two, EXPO)] as const;
      const before = [await row(ids[0]), await row(ids[1])];
      const logged = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
      const worker = withConfig({ settingsKeys });
      expect(await worker.mailOf(ids[0])).toMatchObject({ state: 'on' });

      await worker.onModuleInit();
      expect(logged.mock.calls.map(([message]) => message)).toEqual([
        'Encrypted 2 secret(s) of accounts again, with the current key',
      ]);
      const onlyNew = withConfig({ settingsKeys: { current: OTHER_KEY, previous: null } });
      expect(await onlyNew.mailOf(ids[0])).toMatchObject({ sender: { value: { login: { password: PASSWORD } } } });
      expect(await onlyNew.pushOf(ids[1])).toMatchObject({ sender: { value: { accessToken: TOKEN } } });
      // The settings are the same, so what the worker saw of them still counts.
      const after = [await row(ids[0]), await row(ids[1])];
      expect(after.map(({ changedAt }) => changedAt)).toEqual(before.map(({ changedAt }) => changedAt));
    });

    it('leaves alone what is sealed with the current key, and what no key opens', async () => {
      const ids = [await add(one, MAIL), await add(one, EXPO)] as const;
      const before = [await row(ids[0]), await row(ids[1])];
      vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
      for (const keys of [{ current: KEY, previous: null }, { current: OTHER_KEY, previous: null }, null]) {
        await withConfig({ settingsKeys: keys }).resealAll();
      }
      expect([await row(ids[0]), await row(ids[1])]).toEqual(before);

      await set(ids[0], { keyMark: '00000000' });
      vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
      await withConfig({ settingsKeys }).resealAll();
      expect(await row(ids[0])).toEqual({ ...before[0], keyMark: '00000000' });
      expect((await row(ids[1])).keyMark).not.toBe(before[1]!.keyMark);
    });

    it('says when it failed, and the worker starts anyway', async () => {
      const id = await add(one, MAIL);
      const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
      const broken: Database = { db: database.db, transaction: () => Promise.reject(new Error('no connection')) };
      const worker = withConfig({ settingsKeys }, broken);
      await worker.onModuleInit();
      expect(logged.mock.calls.join()).toContain('no connection');
      expect(await worker.mailOf(id)).toMatchObject({ state: 'on' });
    });

    it('one that fails does not stop the others', async () => {
      const ids = [await add(one, MAIL), await add(two, MAIL)];
      const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
      vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
      let calls = 0;
      const failsOnce: Database = {
        db: database.db,
        transaction: (work) => (calls++ ? database.transaction(work) : Promise.reject(new Error('no connection'))),
      };
      await withConfig({ settingsKeys }, failsOnce).resealAll();
      const onlyNew = withConfig({ settingsKeys: { current: OTHER_KEY, previous: null } });
      const states = await Promise.all(ids.map(async (id) => (await onlyNew.mailOf(id)).state));
      expect(states.sort()).toEqual(['on', 'unreadable']);
      expect(logged.mock.calls).toEqual([[expect.stringContaining('no connection')]]);
      expect(ids.some((id) => String(logged.mock.calls[0]).includes(id))).toBe(true);
    });

    it('locks nothing when nothing has to be encrypted again', async () => {
      await add(one, MAIL);
      const transaction = vi.spyOn(database, 'transaction');
      await service.resealAll();
      expect(transaction).not.toHaveBeenCalled();
    });

    it('is the worker’s to do', async () => {
      const id = await add(one, MAIL);
      const before = await row(id);
      await withConfig({ settingsKeys, role: 'admin' }).onModuleInit();
      expect(await row(id)).toEqual(before);
    });
  });

  describe('saving', () => {
    it('refuses a second account with the same name, whatever the case, but not at another customer', async () => {
      await add(one, MAIL);
      const push = await add(one, EXPO);
      const taken = { kind: 'invalid', code: 'name-taken', errors: [{ path: 'name' }] };
      await expect(add(one, { ...EXPO, name: 'MAIL SERVER' })).rejects.toMatchObject(taken);
      await expect(change(push, { ...EXPO, name: 'mail server' })).rejects.toMatchObject(taken);
      await add(two, MAIL);
      expect(await service.list(Scope.everything)).toHaveLength(3);
    });

    it('does not turn a mail server into an Expo account', async () => {
      const id = await add(one, MAIL);
      const before = await row(id);
      await expect(change(id, EXPO)).rejects.toMatchObject({ kind: 'invalid', code: 'wrong-channel' });
      expect(await row(id)).toEqual(before);
    });

    it('a new name alone keeps how it is doing, and anything else does not', async () => {
      const id = await add(one, MAIL);
      const { changedAt } = await row(id);
      await database.db
        .insert(accountStatus)
        .values({ accountId: id, settingsAt: changedAt, lastSuccessAt: changedAt });
      await change(id, { ...saved, name: 'Renamed' });
      expect(await row(id)).toMatchObject({ name: 'Renamed', changedAt });
      expect(await view(id)).toMatchObject({ state: 'working' });
      await change(id, { ...saved, name: 'Renamed', password: 'fake-new-password' });
      expect(await view(id)).toMatchObject({ state: 'untested' });
    });

    it('a change of nothing writes nothing', async () => {
      const [mail, push] = [await add(one, MAIL), await add(one, EXPO)];
      const before = [await row(mail), await row(push), await history()];
      await change(mail, saved);
      await change(mail, MAIL);
      await change(push, EXPO);
      expect([await row(mail), await row(push), await history()]).toEqual(before);
    });

    it('moves its time forward also when the clock went back, in whole milliseconds', async () => {
      const id = await add(one, MAIL);
      const first = (await row(id)).changedAt;
      await change(id, { ...saved, from: other.from });
      expect((await row(id)).changedAt.getTime()).toBeGreaterThan(first.getTime());
      // So a Date finds its row again.
      expect(await database.db.$count(accounts, eq(accounts.changedAt, (await row(id)).changedAt))).toBe(1);

      await set(id, { changedAt: new Date('2100-01-01T00:00:00.000Z') });
      await change(id, saved);
      expect((await row(id)).changedAt).toEqual(new Date('2100-01-01T00:00:00.001Z'));
    });

    it('names in the history what really changed, and no values', async () => {
      const id = await add(one, MAIL);
      await change(id, { ...saved, from: other.from });
      await change(id, { ...saved, from: other.from });
      await change(id, { ...saved, from: other.from, password: 'fake-new-password' });
      await change(id, { ...MAIL, ...other, name: 'Renamed' });
      const push = await add(one, EXPO);
      await change(push, { ...EXPO, accessToken: 'fake-new-token' });
      await service.remove(by, one, push);

      const mail = { customerId: one, object: 'account', subject: 'Mail server' };
      const expo = { ...mail, subject: 'Expo' };
      expect(await history()).toEqual([
        { ...mail, action: 'added', fields: [] },
        { ...mail, action: 'changed', fields: ['from'] },
        { ...mail, action: 'changed', fields: ['password'] },
        {
          ...mail,
          subject: 'Renamed',
          action: 'changed',
          fields: ['name', 'host', 'port', 'user', 'password'],
        },
        { ...expo, action: 'added', fields: [] },
        { ...expo, action: 'changed', fields: ['accessToken'] },
        { ...expo, action: 'removed', fields: [] },
      ]);
      const text = JSON.stringify(await database.db.select().from(adminLog));
      for (const value of [PASSWORD, 'fake-new-password', TOKEN, saved.host, other.host, saved.from, other.from]) {
        expect(text).not.toContain(value);
      }
    });

    it('changes nothing when the history can not be written', async () => {
      const id = await add(one, MAIL);
      const before = await row(id);
      vi.spyOn(AdminLog.prototype, 'add').mockRejectedValue(new Error('no history'));
      await expect(add(one, EXPO)).rejects.toThrow('no history');
      await expect(change(id, { ...MAIL, host: other.host })).rejects.toThrow('no history');
      await expect(service.changeApp(by, one, 'wishora', { accounts: { email: id } })).rejects.toThrow('no history');
      await expect(service.remove(by, one, id)).rejects.toThrow('no history');
      expect(await database.db.select().from(accounts)).toEqual([before]);
      expect(await service.mailFor('wishora')).toEqual({ state: 'off' });
    });
  });

  describe('choosing', () => {
    it('knows no account or app of another customer', async () => {
      const [own, theirs] = [await add(one, MAIL), await add(two, MAIL)];
      await expect(service.changeApp(by, one, 'wishora', { accounts: { email: theirs } })).rejects.toMatchObject(
        missing,
      );
      await expect(service.changeApp(by, one, 'menuqr', { accounts: { email: own } })).rejects.toMatchObject(missing);
      await expect(service.changeApp(by, one, 'menuqr', { accounts: { email: null } })).rejects.toMatchObject(missing);
      await expect(change(theirs, MAIL)).rejects.toMatchObject(missing);
      await expect(service.remove(by, one, theirs)).rejects.toMatchObject(missing);
      await expect(add(NOBODY, MAIL)).rejects.toMatchObject(missing);
      expect(await database.db.$count(appAccounts)).toBe(0);
      expect(await database.db.$count(accounts)).toBe(2);
    });

    it('refuses an account of another channel', async () => {
      const mail = await add(one, MAIL);
      await expect(service.changeApp(by, one, 'wishora', { accounts: { push: mail } })).rejects.toMatchObject({
        kind: 'invalid',
        code: 'wrong-channel',
        errors: [{ path: 'accounts.push' }],
      });
    });

    it('an account in use can not be removed', async () => {
      const id = await add(one, MAIL);
      await service.changeApp(by, one, 'wishora', { accounts: { email: id } });
      await expect(service.remove(by, one, id)).rejects.toMatchObject({ kind: 'invalid', code: 'account-in-use' });
      expect(await service.mailFor('wishora')).toMatchObject({ state: 'on' });
      await service.changeApp(by, one, 'wishora', { accounts: { email: null } });
      await service.remove(by, one, id);
      expect(await service.list(Scope.everything)).toEqual([]);
    });

    it('writes each choice to the history once', async () => {
      const [mail, second, push] = [
        await add(one, MAIL),
        await add(one, { ...MAIL, name: 'Second' }),
        await add(one, EXPO),
      ];
      await database.db.delete(adminLog);
      await service.changeApp(by, one, 'wishora', { accounts: { push: null } });
      for (const id of [mail, mail, second, null, null])
        await service.changeApp(by, one, 'wishora', { accounts: { email: id } });
      await service.changeApp(by, one, 'wishora', { accounts: { push } });
      const entry = { customerId: one, object: 'app', subject: 'wishora', action: 'changed' };
      expect(await history()).toEqual([
        { ...entry, fields: ['email'] },
        { ...entry, fields: ['email'] },
        { ...entry, fields: ['email'] },
        { ...entry, fields: ['push'] },
      ]);
    });

    it('changes the machine user and the accounts of an app together, or nothing', async () => {
      const [mail, push] = [await add(one, MAIL), await add(one, EXPO)];
      const publisherId = async () =>
        (await new AppsService(database).list(Scope.everything)).find(({ app }) => app === 'wishora')?.publisherId;
      const refused = [
        [{ publisherId: '333', accounts: { email: mail, push: mail } }, 'wrong-channel'],
        [{ publisherId: '222', accounts: { email: mail } }, 'publisher-taken'],
      ] as const;
      for (const [body, code] of refused) {
        await expect(service.changeApp(by, one, 'wishora', body)).rejects.toMatchObject({ code });
        expect(await publisherId()).toBe('111');
        expect(await database.db.$count(appAccounts)).toBe(0);
      }
      await service.changeApp(by, one, 'wishora', { publisherId: '333', accounts: { email: mail, push } });
      expect(await publisherId()).toBe('333');
      expect(await view(mail)).toMatchObject({ usedBy: ['wishora'] });
      expect(await view(push)).toMatchObject({ usedBy: ['wishora'] });
      // What is left out stays.
      await service.changeApp(by, one, 'wishora', { accounts: { email: null } });
      expect(await view(mail)).toMatchObject({ usedBy: [] });
      expect(await view(push)).toMatchObject({ usedBy: ['wishora'] });
      await expect(service.changeApp(by, two, 'wishora', {})).rejects.toMatchObject(missing);
    });
  });

  describe('the list', () => {
    it('shows each account by name, with the apps that use it', async () => {
      await customersService().addApp(by, one, { app: 'termini', publisherId: '333' });
      const [mail, push] = [await add(one, { ...MAIL, name: 'zeta' }), await add(one, { ...EXPO, name: 'Alpha' })];
      for (const app of ['wishora', 'termini']) await service.changeApp(by, one, app, { accounts: { email: mail } });
      const untested = { customerId: one, state: 'untested', failure: null, lastSuccessAt: null };
      const changedAt = async (id: string) => (await row(id)).changedAt.toISOString();
      expect(await service.list(Scope.everything)).toStrictEqual([
        {
          ...untested,
          id: push,
          channel: 'push',
          provider: 'expo',
          name: 'Alpha',
          smtp: null,
          changedAt: await changedAt(push),
          usedBy: [],
        },
        {
          ...untested,
          id: mail,
          channel: 'email',
          provider: 'smtp',
          name: 'zeta',
          smtp: { host: saved.host, port: 587, user: 'mailer', from: saved.from },
          changedAt: await changedAt(mail),
          usedBy: ['termini', 'wishora'],
        },
      ]);
    });

    it('finds one account, but not for another customer', async () => {
      const [mail, push] = [await add(one, MAIL), await add(one, EXPO)];
      await service.changeApp(by, one, 'wishora', { accounts: { push } });
      expect(await service.find(one, mail)).toEqual(await view(mail));
      expect(await service.find(one, push)).toMatchObject({ id: push, usedBy: ['wishora'] });
      expect(await service.find(two, mail)).toBeUndefined();
      expect(await service.find(one, NOBODY)).toBeUndefined();
    });

    const at = (minute: number) => new Date(Date.UTC(2026, 11, 29, 12, minute));
    const CHANGED = at(10);
    const worked = { lastSuccessAt: at(20) };
    const failing = { lastFailureAt: at(21), failureCode: 'mail-refused', failingSince: at(21) };
    const failure = { code: 'mail-refused', since: at(21).toISOString() };
    const success = at(20).toISOString();

    it.each<[string, Partial<typeof accountStatus.$inferInsert> | null, object]>([
      ['nothing sent yet', null, { state: 'untested' }],
      ['a success', worked, { state: 'working', lastSuccessAt: success }],
      ['a success before the last change', { ...worked, settingsAt: at(9) }, { state: 'untested' }],
      ['a failure', failing, { state: 'failing', failure }],
      ['a failure before the last change', { ...failing, settingsAt: at(9) }, { state: 'untested' }],
      ['a success, then a failure', { ...worked, ...failing }, { state: 'failing', failure, lastSuccessAt: success }],
      [
        'a failure, then a success',
        { ...failing, failingSince: null, ...worked },
        { state: 'working', lastSuccessAt: success },
      ],
      ['no key opens it', { unreadableOf: CHANGED, ...worked }, { state: 'unreadable', lastSuccessAt: success }],
      ['no key opened what was there before', { unreadableOf: at(9), settingsAt: at(9) }, { state: 'untested' }],
    ])('says how an account is doing: %s', async (_what, status, expected) => {
      const id = await add(one, MAIL);
      await set(id, { changedAt: CHANGED });
      if (status) await database.db.insert(accountStatus).values({ accountId: id, settingsAt: CHANGED, ...status });
      const { state, failure: shown, lastSuccessAt } = await view(id);
      expect({ state, failure: shown, lastSuccessAt }).toEqual({ failure: null, lastSuccessAt: null, ...expected });
    });

    it('forgets how a removed account was doing', async () => {
      const id = await add(one, MAIL);
      await database.db.insert(accountStatus).values({ accountId: id, settingsAt: CHANGED });
      await service.remove(by, one, id);
      expect(await database.db.$count(accountStatus)).toBe(0);
    });
  });
});
