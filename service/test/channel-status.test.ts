import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import pg from 'pg';
import type { PgBoss } from 'pg-boss';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountsService } from '../src/accounts/accounts.service.js';
import type { AccountView, AppView, CustomersView } from '../src/admin/admin.contract.js';
import { AdminLog } from '../src/admin-log/admin-log.service.js';
import { AppsService } from '../src/apps/apps.service.js';
import { AccountStatus } from '../src/channel-status/account-status.service.js';
import { BellStatus } from '../src/channel-status/bell-status.service.js';
import { WorkerStatus } from '../src/channel-status/worker-status.service.js';
import { ExpoError, ExpoPush } from '../src/channels/expo.js';
import { PushWorker } from '../src/channels/push.worker.js';
import type { Config } from '../src/config.js';
import { CustomersService } from '../src/customers/customers.service.js';
import type { Database } from '../src/db/database.js';
import { CONFIG, DATABASE } from '../src/db/db.module.js';
import { DigestWorker } from '../src/email/digest.worker.js';
import { Smtp } from '../src/email/smtp.js';
import type { FanOutJob } from '../src/events/fan-out.js';
import { BOSS, FAN_OUT } from '../src/jobs/jobs.module.js';
import {
  accountsOf,
  call,
  END_RESTS,
  eventually,
  FakeExpo,
  FakeSmtp,
  type Harness,
  MAIL_LOGIN,
  startService,
  WISHORA_TYPES,
} from './support/harness.js';

const CUSTOMERS = '/admin/api/customers';
const OTHER_TOKEN = 'fake-other-token';
const texts = {
  subject: 'What is new',
  intro: 'You have not seen this yet:',
  open: 'Open Wishora',
  reason: 'You get this once a day at most.',
  unsubscribe: 'Stop these emails',
  unsubscribed: 'You will get no more of these emails.',
};
const TYPES = {
  ...WISHORA_TYPES,
  email: {
    name: 'Wishora',
    url: 'https://wishora.example.test',
    inboxPath: '/notifications',
    templates: { en: texts },
  },
};

// Someone waits for a lock in this database.
const WAITING = `select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`;
describe('how the accounts, the bells and the worker are doing', () => {
  let service: Harness;
  let expo: FakeExpo;
  let smtp: FakeSmtp;
  let accounts: Awaited<ReturnType<typeof accountsOf>>;
  let login: string;
  let database: pg.Pool;
  let status: AccountStatus;

  const rows = async (sql: string, values: unknown[] = []) => (await database.query(sql, values)).rows;
  const view = async () => (await call(service.url, 'GET', CUSTOMERS, { bearer: login })).body as CustomersView;
  const account = async (channel: 'email' | 'push'): Promise<AccountView> =>
    (await view()).customers[0]!.accounts.find((one) => one.channel === channel)!;
  const bell = async (app = 'wishora'): Promise<AppView['bell']> =>
    (await view()).customers[0]!.apps.find((one) => one.app === app)!.bell;
  const quiet = (...levels: ('warn' | 'error')[]) =>
    levels.map((level) => vi.spyOn(Logger.prototype, level).mockImplementation(() => {}));

  // A digest that waits, without a job that sends it by itself.
  const digest = async (): Promise<string> => {
    const sub = randomUUID();
    const [line] = await rows(
      `insert into notifications (event_id, event_seq, app, recipient, type, href, params, digest)
       values (gen_random_uuid(), 1, 'wishora', $1, 'gift.reserved', '/e', '{"event":"E"}', true) returning seq`,
      [sub],
    );
    await rows(
      `insert into email_addresses (app, recipient, email, digest_seq) values ('wishora', $1, $1 || '@example.test', $2)`,
      [sub, line.seq],
    );
    const [made] = await rows(
      `insert into digests (app, recipient, after_seq, upto_seq) values ('wishora', $1, $2::bigint - 1, $2) returning id`,
      [sub, line.seq],
    );
    return made.id;
  };
  const email = async (id?: string) => service.app.get(DigestWorker).send(id ?? (await digest()));

  const token = (name: string) => `ExponentPushToken[${name}]`;
  // Sends one push to each of these new phones, as one job.
  const push = async (...names: string[]) => {
    const made = await rows(
      `with phones as (
         insert into devices (app, id, recipient, token, platform)
         select 'wishora', gen_random_uuid(), name, 'ExponentPushToken[' || name || ']', 'ios' from unnest($1::text[]) name
         returning recipient, token)
       insert into deliveries (event_id, app, recipient, channel, token)
       select gen_random_uuid(), 'wishora', recipient, 'push', token from phones returning id`,
      [names],
    );
    await service.app.get(PushWorker).send({
      app: 'wishora',
      type: 'gift.reserved',
      href: '/e',
      params: { event: 'E' },
      deliveryIds: made.map((row) => row.id),
    });
  };

  const event = (more: Partial<FanOutJob> = {}): FanOutJob => ({
    eventId: randomUUID(),
    eventSeq: 1,
    app: 'wishora',
    tenant: '',
    type: 'welcome',
    recipients: ['ana'],
    href: '/e',
    params: {},
    collapseKey: null,
    once: false,
    channels: { inApp: true, push: false, digest: false },
    ...more,
  });

  beforeAll(async () => {
    expo = await new FakeExpo().start();
    smtp = await new FakeSmtp().start();
    service = await startService('all', undefined, expo, smtp);
    expo.otherTokens.add(OTHER_TOKEN);
    accounts = await accountsOf(service);
    login = await service.zitadel.loginToken('owner', { roles: ['notify:admin'] });
    database = new pg.Pool({ ...service.database.config });
    status = service.app.get(AccountStatus);
    const bearer = service.publisher('wishora');
    expect((await call(service.url, 'PUT', '/v1/types', { bearer, body: TYPES })).status).toBe(200);
  });

  beforeEach(async () => {
    for (const table of ['app_accounts', 'accounts', 'bell_status', 'devices']) await rows(`delete from ${table}`);
    await accounts.saveMail(smtp);
    await accounts.savePush(expo.accessToken);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    smtp.login = null;
    smtp.refusals.length = 0;
    expo.failures.length = 0;
    expo.ticketErrors.clear();
  });

  afterAll(async () => {
    await database?.end();
    await service?.close();
    await smtp?.stop();
    await expo?.stop();
  });

  it('starts untested, with bells that work', async () => {
    const nothing = { failure: null, lastSuccessAt: null };
    expect(await account('email')).toMatchObject({ state: 'untested', ...nothing });
    expect(await account('push')).toMatchObject({ state: 'untested', ...nothing });
    expect(await bell()).toStrictEqual({ state: 'working', failure: null });
  });

  describe('email', () => {
    it('fails since the first refused login, until it is changed', async () => {
      smtp.login = { ...MAIL_LOGIN, password: 'another' };
      await expect(email()).rejects.toThrow('mail server');
      const first = await account('email');
      expect(first).toMatchObject({
        state: 'failing',
        failure: { code: 'mail-login-refused', since: expect.any(String) },
      });
      await rows(END_RESTS);
      await expect(email()).rejects.toThrow('mail server');
      await rows(END_RESTS);
      await expect(email()).rejects.toThrow('mail server');
      expect(await account('email')).toEqual(first);

      await accounts.saveMail(smtp, 'new@example.test');
      expect(await account('email')).toMatchObject({ state: 'untested', failure: null });

      smtp.login = MAIL_LOGIN;
      await email();
      expect(await account('email')).toMatchObject({
        state: 'working',
        failure: null,
        lastSuccessAt: expect.any(String),
      });
    });

    it('an old job’s result does not speak for a changed account', async () => {
      const id = await digest();
      vi.spyOn(Smtp.prototype, 'send').mockImplementationOnce(async function (this: Smtp, mail) {
        await accounts.saveMail(smtp, 'new@example.test');
        // Once, so this is the real one.
        return this.send(mail);
      });
      await email(id);
      expect(await rows('select status from digests where id = $1', [id])).toEqual([{ status: 'sent' }]);
      expect(await account('email')).toMatchObject({ state: 'untested', lastSuccessAt: null });
    });

    it('does not count an address that does not exist', async () => {
      smtp.refusals.push('550 5.1.1 no such user');
      quiet('warn');
      await email();
      expect(await account('email')).toMatchObject({ state: 'untested', failure: null, lastSuccessAt: null });
    });

    it('is still sent when its status cannot be written', async () => {
      const [logged] = quiet('error');
      const id = await digest();
      await rows('alter table account_status rename to account_status_away');
      try {
        await email(id);
      } finally {
        await rows('alter table account_status_away rename to account_status');
      }
      expect(await rows('select status from digests where id = $1', [id])).toEqual([{ status: 'sent' }]);
      expect(logged).toHaveBeenCalledWith(expect.stringMatching(/^Whether account .* rests could not be read/));
      expect(logged).toHaveBeenCalledWith(expect.stringMatching(/^That account .* works could not be saved/));
    });
  });

  describe('push', () => {
    it('fails when Expo refuses the token, and works again with the right one', async () => {
      await accounts.savePush('wrong');
      quiet('warn');
      await push('token-1');
      expect(await account('push')).toMatchObject({
        state: 'failing',
        failure: { code: 'AUTHENTICATION_ERROR' },
      });
      await accounts.savePush(expo.accessToken);
      expect(await account('push')).toMatchObject({ state: 'untested' });
      await push('token-2');
      expect(await account('push')).toMatchObject({ state: 'working', failure: null });
    });

    it('fails while Expo is down, also when it will be tried again', async () => {
      expo.failures.push({ status: 503, code: 'DOWN' });
      await expect(push('down')).rejects.toThrow('DOWN');
      expect(await account('push')).toMatchObject({ state: 'failing', failure: { code: 'DOWN' } });
    });

    it('does not fail for one dead phone', async () => {
      expo.ticketErrors.set(token('dead-1'), 'DeviceNotRegistered').set(token('dead-2'), 'DeviceNotRegistered');
      quiet('warn');
      await push('dead-1');
      expect(await account('push')).toMatchObject({ state: 'untested', failure: null });
      await push('dead-2', 'alive');
      expect(await account('push')).toMatchObject({ state: 'working', failure: null });
    });

    it('does not fail for one phone that Expo cannot take', async () => {
      const refused = { status: 400, code: 'VALIDATION_ERROR' };
      quiet('warn');
      expo.failures.push(refused);
      await push('odd-1');
      expect(await account('push')).toMatchObject({ state: 'untested', failure: null });
      // Both together, then the first of them alone.
      expo.failures.push(refused, refused);
      await push('odd-2', 'fine');
      expect(await account('push')).toMatchObject({ state: 'working', failure: null });
    });

    it('fails when one ticket says that the app’s keys are wrong', async () => {
      expo.ticketErrors.set(token('keys-1'), 'InvalidCredentials');
      quiet('warn');
      await push('keys-1', 'keys-2');
      expect(await account('push')).toMatchObject({ state: 'failing', failure: { code: 'InvalidCredentials' } });
    });

    it('fails when a receipt says so', async () => {
      await rows(`update accounts set changed_at = now() - interval '1 hour'`);
      await push('receipt');
      expect(await account('push')).toMatchObject({ state: 'working' });
      await rows(`update deliveries set updated_at = now() - interval '16 minutes' where recipient = 'receipt'`);
      expo.receipts.set(`ticket-${token('receipt')}-/e`, {
        status: 'error',
        message: 'no',
        details: { error: 'MismatchSenderId' },
      });
      quiet('warn');
      await service.app.get(PushWorker).checkReceipts();
      expect(await account('push')).toMatchObject({ state: 'failing', failure: { code: 'MismatchSenderId' } });
    });

    describe('a receipt after the token was changed', () => {
      const wrongKeys = { status: 'error', message: 'no', details: { error: 'InvalidCredentials' } };
      const age = (name: string) =>
        rows(`update deliveries set updated_at = now() - interval '16 minutes' where recipient = $1`, [name]);
      const outcome = async (name: string) =>
        (await rows('select status, error from deliveries where recipient = $1', [name]))[0];

      it.each([
        ['old-refused', wrongKeys, { status: 'failed', error: 'InvalidCredentials' }],
        ['old-ok', { status: 'ok' }, { status: 'delivered', error: null }],
      ])('is saved, but says nothing about the new token when the push is older (%s)', async (name, receipt, saved) => {
        await push(name);
        await age(name);
        await accounts.savePush(OTHER_TOKEN);
        expo.receipts.set(`ticket-${token(name)}-/e`, receipt);
        quiet('warn');
        await service.app.get(PushWorker).checkReceipts();
        expect(await outcome(name)).toEqual(saved);
        expect(await account('push')).toMatchObject({ state: 'untested', failure: null, lastSuccessAt: null });
      });

      it.each([
        ['since-refused', wrongKeys, { state: 'failing', failure: { code: 'InvalidCredentials' } }],
        ['since-ok', { status: 'ok' }, { state: 'working', failure: null }],
      ])('counts when the push was sent since (%s)', async (name, receipt, expected) => {
        await rows(`update accounts set changed_at = now() - interval '1 hour'`);
        await push(name);
        await age(name);
        // Only the receipt is to say how the account does.
        await rows('delete from account_status');
        expo.receipts.set(`ticket-${token(name)}-/e`, receipt);
        quiet('warn');
        await service.app.get(PushWorker).checkReceipts();
        expect(await account('push')).toMatchObject(expected);
      });
    });

    // As when sending: a 400 is about the request.
    it('does not fail when Expo cannot take the question for receipts', async () => {
      await push('odd-receipts');
      await rows(`update deliveries set updated_at = now() - interval '16 minutes' where recipient = 'odd-receipts'`);
      vi.spyOn(ExpoPush.prototype, 'receipts').mockRejectedValue(new ExpoError('VALIDATION_ERROR', 400));
      const [warned] = quiet('warn');
      await expect(service.app.get(PushWorker).checkReceipts()).rejects.toThrow('1 of 1');
      expect(warned).toHaveBeenCalledWith(expect.stringContaining('VALIDATION_ERROR'));
      expect(await account('push')).toMatchObject({ state: 'working', failure: null });
    });

    it('fails when Expo refuses to give the receipts', async () => {
      await push('no-receipts');
      await rows(`update deliveries set updated_at = now() - interval '16 minutes' where recipient = 'no-receipts'`);
      await accounts.savePush('wrong');
      quiet('warn');
      await expect(service.app.get(PushWorker).checkReceipts()).rejects.toThrow('1 of 1');
      expect(await account('push')).toMatchObject({ state: 'failing', failure: { code: 'AUTHENTICATION_ERROR' } });
    });
  });

  describe('the bell', () => {
    const jobState = (id: string | null, state: string) =>
      eventually(async () => (await rows('select 1 from pgboss.job where id = $1 and state = $2', [id, state])).length);

    it('fails when an event failed for the last time, and works with the next', async () => {
      const [logged] = quiet('error');
      const boss = service.app.get<PgBoss>(BOSS);
      const broken = event({ eventId: 'no-uuid', recipients: ['somebody'] });
      await boss.send(FAN_OUT, broken, { retryLimit: 0 });
      await eventually(async () => (await bell()).state === 'failing');
      expect(await bell()).toEqual({
        state: 'failing',
        failure: { code: 'event-failed', since: expect.any(String) },
      });
      // Only for its own app.
      expect(await bell('termini')).toEqual({ state: 'working', failure: null });
      // What the code's sentence sends the owner to look for.
      expect(logged).toHaveBeenCalledWith(expect.stringContaining('Event no-uuid'));
      expect(JSON.stringify(logged!.mock.calls)).not.toContain('somebody');

      await boss.send(FAN_OUT, event());
      await eventually(async () => (await bell()).state === 'working');
      expect(await bell()).toEqual({ state: 'working', failure: null });
    });

    it('does not fail while the event is tried again', async () => {
      const id = await service.app
        .get<PgBoss>(BOSS)
        .send(FAN_OUT, event({ eventId: 'no-uuid' }), { retryLimit: 1, retryDelay: 600 });
      await jobState(id, 'retry');
      expect(await bell()).toMatchObject({ state: 'working', failure: null });
    });
  });

  describe('the bell’s row', () => {
    const row = async () => (await rows(`select *, xmin from bell_status where app = 'wishora'`))[0];

    it('is written once a minute, and at once when the bell was failing', async () => {
      const bells = service.app.get(BellStatus);
      await bells.worked('wishora');
      const first = await row();
      for (let n = 2; n <= 10; n++) await bells.worked('wishora');
      expect(await row()).toEqual(first);

      await bells.failed('wishora', 'event-failed');
      const { failing_since } = await row();
      await bells.failed('wishora', 'event-failed');
      expect(await row()).toMatchObject({ failing_since, last_success_at: first.last_success_at });
      await bells.worked('wishora');
      expect(await row()).toMatchObject({ failing_since: null });
    });
  });

  describe('what is written', () => {
    const NEVER = new Date(0);
    let id: string;
    beforeEach(async () => {
      id = (await account('email')).id;
    });

    const at = (minute: number) => new Date(Date.UTC(2026, 11, 1, 12, minute));
    const row = async () => (await rows('select * from account_status where account_id = $1', [id]))[0];
    // Another version of the row, so written.
    const version = async () => (await rows('select xmin from account_status where account_id = $1', [id]))[0].xmin;

    it('ignores a result of older settings', async () => {
      await status.worked(id, at(2));
      const before = await row();
      await status.failed(id, at(1), 'mail-refused');
      await status.worked(id, at(1));
      expect(await row()).toEqual(before);

      await status.failed(id, at(3), 'mail-refused');
      const failing = await row();
      await status.worked(id, at(2));
      expect(await row()).toEqual(failing);
    });

    it('starts afresh with newer settings', async () => {
      await status.worked(id, at(1));
      await status.failed(id, at(2), 'mail-refused');
      // Both failures can happen in the same millisecond.
      await rows(`update account_status set failing_since = failing_since - interval '1 second'`);
      const failed = await row();
      expect(failed).toMatchObject({ settings_at: at(2), last_success_at: null, failure_code: 'mail-refused' });

      await status.failed(id, at(3), 'mail-unreachable');
      const again = await row();
      expect(again.failing_since.getTime()).toBeGreaterThan(failed.failing_since.getTime());

      await status.worked(id, at(4));
      expect(await row()).toMatchObject({
        settings_at: at(4),
        last_failure_at: null,
        failure_code: null,
        failing_since: null,
      });
    });

    describe('its rest', () => {
      const MAX = { restAtMostSeconds: 900 };
      const fail = (minute: number, limits = MAX) => status.failed(id, at(minute), 'mail-unreachable', limits);
      const seconds = async () =>
        (await rows('select extract(epoch from rest_until - last_failure_at)::int as s from account_status'))[0].s;

      it.each([
        ['at least 30 seconds', '1 second', 30],
        ['as long as it has been failing', '5 minutes', 300],
        ['at most the number given', '1 day', 900],
      ])('is %s', async (_what, failingFor, expected) => {
        await fail(1);
        expect(await seconds()).toBe(30);
        await rows('update account_status set failing_since = now() - $1::interval', [failingFor]);
        await fail(1);
        expect(Math.abs((await seconds()) - expected)).toBeLessThanOrEqual(5);
      });

      it('is only for the settings that failed', async () => {
        await fail(2);
        expect(await status.restReason(id, at(2))).toBe('mail-unreachable');
        expect(await status.restReason(id, at(3))).toBeNull();
        expect(await status.restReason(id, at(1))).toBeNull();
      });

      it('is never set or ended by a result of older settings', async () => {
        await fail(2);
        const resting = await row();
        await status.worked(id, at(1));
        await status.failed(id, at(1), 'mail-refused');
        await fail(1);
        expect(await row()).toEqual(resting);
        await status.worked(id, at(2));
        await fail(1);
        expect(await row()).toMatchObject({ rest_until: null });
      });

      it('starts afresh with newer settings', async () => {
        await fail(2);
        await rows(`update account_status set failing_since = now() - interval '1 day'`);
        await fail(3);
        expect(await seconds()).toBe(30);
        await status.worked(id, at(4));
        expect(await row()).toMatchObject({ rest_until: null });
      });

      it('ends when the server answers, also with a refusal', async () => {
        await fail(2);
        await status.failed(id, at(2), 'mail-refused');
        expect(await row()).toMatchObject({ failure_code: 'mail-refused', rest_until: null });
      });
    });

    it('keeps the newest code, and since when it fails', async () => {
      await status.failed(id, NEVER, 'mail-unreachable');
      const { failing_since } = await row();
      await status.failed(id, NEVER, 'mail-refused');
      expect(await row()).toMatchObject({ failing_since, failure_code: 'mail-refused' });
    });

    it('writes ten successes in a minute once', async () => {
      await status.worked(id, NEVER);
      const first = await version();
      for (let n = 2; n <= 10; n++) await status.worked(id, NEVER);
      expect(await version()).toBe(first);

      await rows(`update account_status set last_success_at = last_success_at - interval '61 seconds'`);
      const older = await row();
      await status.worked(id, NEVER);
      expect((await row()).last_success_at.getTime()).toBeGreaterThan(older.last_success_at.getTime());
    });

    it('writes a success at once when the account was failing', async () => {
      await status.worked(id, NEVER);
      await status.failed(id, NEVER, 'mail-refused');
      await status.worked(id, NEVER);
      expect(await row()).toMatchObject({ failing_since: null });
    });
  });

  describe('the heartbeat', () => {
    it('says when the worker was last there, and null when there never was one', async () => {
      const worker = service.app.get(WorkerStatus);
      await rows('delete from worker_status');
      expect((await view()).workerSeenAt).toBeNull();
      await worker.beat();
      expect((await view()).workerSeenAt).toMatch(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/);
      await rows(`update worker_status set seen_at = seen_at - interval '1 hour'`);
      const before = (await view()).workerSeenAt!;
      await worker.beat();
      expect(Date.parse((await view()).workerSeenAt!)).toBeGreaterThan(Date.parse(before));
    });

    it('is only logged when it cannot be written', async () => {
      const [logged] = quiet('error');
      await rows('alter table worker_status rename to worker_status_away');
      await rows('alter table account_status rename to account_status_away');
      try {
        await service.app.get(WorkerStatus).beat();
        await withKeys(null).checkSecrets();
      } finally {
        await rows('alter table worker_status_away rename to worker_status');
        await rows('alter table account_status_away rename to account_status');
      }
      expect(logged).toHaveBeenCalledTimes(2);
    });
  });

  // The status as a worker with other keys sees it.
  const withKeys = (settingsKeys: Config['settingsKeys']) => {
    const config = { ...service.app.get<Config>(CONFIG), settingsKeys };
    const db = service.app.get<Database>(DATABASE);
    const { app } = service;
    const others = [app.get(CustomersService), app.get(AppsService), app.get(AdminLog)] as const;
    return new AccountStatus(db, new AccountsService(config, db, ...others));
  };

  // Its settings were read before that, by a job or by the check itself.
  describe('an account that was removed meanwhile', () => {
    it('has no status, and that is no error', async () => {
      const [logged] = quiet('error');
      const gone = randomUUID();
      await status.worked(gone, new Date());
      await status.failed(gone, new Date(), 'mail-login-refused');
      expect(await rows('select * from account_status')).toEqual([]);
      expect(logged).not.toHaveBeenCalled();
    });

    it('is no error either while the removal is not done yet', async () => {
      const [logged] = quiet('error');
      const { id } = await account('email');
      await accounts.switchOff('email');
      const removal = await database.connect();
      try {
        await removal.query('begin');
        await removal.query('delete from accounts where id = $1', [id]);
        const written = status.worked(id, new Date());
        await eventually(async () => (await rows(WAITING)).length);
        await removal.query('commit');
        await written;
      } finally {
        removal.release();
      }
      expect(await rows('select * from account_status')).toEqual([]);
      expect(logged).not.toHaveBeenCalled();
    });

    it('does not keep the others from being checked', async () => {
      const [logged] = quiet('error');
      const accountsService = service.app.get(AccountsService);
      const settingsAt = new Date();
      const others = (await accountsService.checkSecrets()).map((one) => ({ ...one, readable: false }));
      vi.spyOn(accountsService, 'checkSecrets').mockResolvedValue([
        { accountId: randomUUID(), settingsAt, readable: false },
        ...others,
      ]);
      await status.checkSecrets();
      expect(await account('email')).toMatchObject({ state: 'unreadable' });
      expect(await account('push')).toMatchObject({ state: 'unreadable' });
      expect(logged).not.toHaveBeenCalled();
    });
  });

  describe('secrets that cannot be opened', () => {
    it('are said, until they are entered again', async () => {
      await withKeys(null).checkSecrets();
      expect(await account('email')).toMatchObject({ state: 'unreadable' });
      expect(await account('push')).toMatchObject({ state: 'unreadable' });
      await accounts.savePush(OTHER_TOKEN);
      expect(await account('push')).toMatchObject({ state: 'untested' });
    });

    // Saving the same again changes nothing, so it can't clear it.
    it('are fine again by themselves once the worker has the key', async () => {
      await email();
      await withKeys(null).checkSecrets();
      await accounts.saveMail(smtp);
      expect(await account('email')).toMatchObject({ state: 'unreadable' });
      await status.checkSecrets();
      expect(await account('email')).toMatchObject({ state: 'working', lastSuccessAt: expect.any(String) });
      expect(await account('push')).toMatchObject({ state: 'untested' });
    });

    it('do not hide what the account does after it was changed', async () => {
      await withKeys(null).checkSecrets();
      await accounts.saveMail(smtp, 'new@example.test');
      await email();
      expect(await account('email')).toMatchObject({ state: 'working' });
    });

    it('are written once, and not for accounts that can be read', async () => {
      const written = () => rows('select account_id, xmin from account_status order by account_id');
      await status.checkSecrets();
      expect(await written()).toEqual([]);
      await withKeys(null).checkSecrets();
      const first = await written();
      expect(first).toHaveLength(2);
      await withKeys(null).checkSecrets();
      expect(await written()).toEqual(first);
    });
  });
});

describe('the roles', () => {
  it('the worker reports itself, and only admin tells', async () => {
    const worker = await startService('worker');
    const admin = await startService('admin', worker.database);
    try {
      const bearer = await admin.zitadel.loginToken('owner', { roles: ['notify:admin'] });
      const answer = await call(admin.url, 'GET', CUSTOMERS, { bearer });
      expect(answer).toMatchObject({ status: 200, body: { workerSeenAt: expect.any(String) } });
      expect((await call(worker.url, 'GET', CUSTOMERS, { bearer })).status).toBe(404);
    } finally {
      await admin.close();
      await worker.close();
    }
  });
});
