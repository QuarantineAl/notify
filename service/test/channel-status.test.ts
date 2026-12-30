import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import pg from 'pg';
import type { PgBoss } from 'pg-boss';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminLog } from '../src/admin-log/admin-log.service.js';
import { ChannelStatus } from '../src/channel-status/channel-status.service.js';
import { ExpoError, ExpoPush } from '../src/channels/expo.js';
import { PushWorker } from '../src/channels/push.worker.js';
import type { Config } from '../src/config.js';
import type { Database } from '../src/db/database.js';
import { CONFIG, DATABASE } from '../src/db/db.module.js';
import { DigestWorker } from '../src/email/digest.worker.js';
import { Smtp } from '../src/email/smtp.js';
import type { FanOutJob } from '../src/events/fan-out.js';
import { BOSS, FAN_OUT } from '../src/jobs/jobs.module.js';
import { SettingsService } from '../src/settings/settings.service.js';
import {
  call,
  eventually,
  FakeExpo,
  FakeSmtp,
  type Harness,
  PAGE_LOGIN,
  settingsPage,
  startService,
  WISHORA_TYPES,
} from './support/harness.js';

const CHANNELS = '/admin/api/channels';
const NEVER = new Date(0);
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

describe('whether each channel works', () => {
  let service: Harness;
  let expo: FakeExpo;
  let smtp: FakeSmtp;
  let page: Awaited<ReturnType<typeof settingsPage>>;
  let login: string;
  let database: pg.Pool;
  let status: ChannelStatus;

  const rows = async (sql: string, values: unknown[] = []) => (await database.query(sql, values)).rows;
  const channels = async () => (await call(service.url, 'GET', CHANNELS, { bearer: login })).body;
  const channel = async (name: string) =>
    (await channels()).channels.find((one: { channel: string }) => one.channel === name);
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
    ...more,
  });

  beforeAll(async () => {
    expo = await new FakeExpo().start();
    smtp = await new FakeSmtp().start();
    service = await startService('all', undefined, expo, smtp);
    page = await settingsPage(service);
    login = await service.zitadel.loginToken('owner', { roles: ['notify:admin'] });
    database = new pg.Pool({ ...service.database.config });
    status = service.app.get(ChannelStatus);
    const bearer = service.publisher('wishora');
    expect((await call(service.url, 'PUT', '/v1/types', { bearer, body: TYPES })).status).toBe(200);
  });

  beforeEach(async () => {
    for (const table of ['channel_status', 'mail_settings', 'push_settings', 'devices']) {
      await rows(`delete from ${table}`);
    }
    await status.beat();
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

  it('is told to admins only', async () => {
    quiet('warn');
    expect((await call(service.url, 'GET', CHANNELS)).status).toBe(401);
    const bearer = await service.zitadel.loginToken('someone', { roles: [] });
    expect((await call(service.url, 'GET', CHANNELS, { bearer })).status).toBe(403);
  });

  it('starts with the variables, untested, and a bell that works', async () => {
    const nothing = { missing: null, failure: null, lastSuccessAt: null };
    expect(await channels()).toStrictEqual({
      workerSeenAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/),
      channels: [
        { channel: 'bell', state: 'working', source: null, hasVariables: false, ...nothing },
        { channel: 'push', state: 'untested', source: 'variables', hasVariables: true, ...nothing },
        { channel: 'email', state: 'untested', source: 'variables', hasVariables: true, ...nothing },
      ],
    });
  });

  it('says so when no worker was ever seen', async () => {
    await rows('delete from channel_status');
    const answer = await channels();
    expect(answer.workerSeenAt).toBeNull();
    expect(answer.channels.map((one: { state: string }) => one.state)).toEqual(['working', 'off', 'off']);
  });

  describe('email', () => {
    it('fails since the first refused login, until it is saved again', async () => {
      smtp.login = { ...PAGE_LOGIN, password: 'another' };
      await page.saveMail(smtp, 'page@example.test');
      expect(await channel('email')).toMatchObject({ state: 'untested', source: 'page' });

      await expect(email()).rejects.toThrow('mail server');
      const first = await channel('email');
      expect(first).toMatchObject({
        state: 'failing',
        failure: { code: 'mail-login-refused', since: expect.any(String) },
      });
      await expect(email()).rejects.toThrow('mail server');
      await expect(email()).rejects.toThrow('mail server');
      expect(await channel('email')).toEqual(first);

      await page.saveMail(smtp, 'page@example.test');
      expect(await channel('email')).toMatchObject({ state: 'untested', failure: null });

      smtp.login = PAGE_LOGIN;
      await email();
      expect(await channel('email')).toMatchObject({
        state: 'working',
        failure: null,
        lastSuccessAt: expect.any(String),
      });
    });

    it('stays untested when a digest that began with the old account ends after a new one was saved', async () => {
      await page.saveMail(smtp, 'page@example.test');
      const id = await digest();
      vi.spyOn(Smtp.prototype, 'send').mockImplementationOnce(async function (this: Smtp, mail) {
        await page.saveMail(smtp, 'new@example.test');
        // Once, so this is the real one.
        return this.send(mail);
      });
      await email(id);
      expect(await rows('select status from digests where id = $1', [id])).toEqual([{ status: 'sent' }]);
      expect(await channel('email')).toMatchObject({ state: 'untested', lastSuccessAt: null });
    });

    it('starts again when the account is removed', async () => {
      await page.saveMail(smtp, 'page@example.test');
      await email();
      await page.removeMail();
      expect(await channel('email')).toMatchObject({ state: 'untested', source: 'variables', lastSuccessAt: null });
    });

    it('does not count an address that does not exist', async () => {
      smtp.refusals.push('550 5.1.1 no such user');
      quiet('warn');
      await email();
      expect(await channel('email')).toMatchObject({ state: 'untested', failure: null, lastSuccessAt: null });
    });

    it('is still sent when its status cannot be written', async () => {
      const [logged] = quiet('error');
      const id = await digest();
      await rows('alter table channel_status rename to channel_status_away');
      try {
        await email(id);
      } finally {
        await rows('alter table channel_status_away rename to channel_status');
      }
      expect(await rows('select status from digests where id = $1', [id])).toEqual([{ status: 'sent' }]);
      expect(logged).toHaveBeenCalledWith(expect.stringContaining('email'));
    });
  });

  describe('push', () => {
    it('fails when Expo refuses the token, and works again with the right one', async () => {
      await page.savePush('wrong');
      quiet('warn');
      await push('token-1');
      expect(await channel('push')).toMatchObject({
        state: 'failing',
        source: 'page',
        failure: { code: 'AUTHENTICATION_ERROR' },
      });
      await page.savePush(expo.accessToken);
      expect(await channel('push')).toMatchObject({ state: 'untested' });
      await push('token-2');
      expect(await channel('push')).toMatchObject({ state: 'working', failure: null });
    });

    it('fails while Expo is down, also when it will be tried again', async () => {
      expo.failures.push({ status: 503, code: 'DOWN' });
      await expect(push('down')).rejects.toThrow('DOWN');
      expect(await channel('push')).toMatchObject({ state: 'failing', failure: { code: 'DOWN' } });
    });

    it('does not fail for one dead phone', async () => {
      expo.ticketErrors.set(token('dead-1'), 'DeviceNotRegistered').set(token('dead-2'), 'DeviceNotRegistered');
      quiet('warn');
      await push('dead-1');
      expect(await channel('push')).toMatchObject({ state: 'untested', failure: null });
      await push('dead-2', 'alive');
      expect(await channel('push')).toMatchObject({ state: 'working', failure: null });
    });

    it('does not fail for one phone that Expo cannot take', async () => {
      const refused = { status: 400, code: 'VALIDATION_ERROR' };
      quiet('warn');
      expo.failures.push(refused);
      await push('odd-1');
      expect(await channel('push')).toMatchObject({ state: 'untested', failure: null });
      // Both together, then the first of them alone.
      expo.failures.push(refused, refused);
      await push('odd-2', 'fine');
      expect(await channel('push')).toMatchObject({ state: 'working', failure: null });
    });

    it('fails when one ticket says that the app’s keys are wrong', async () => {
      expo.ticketErrors.set(token('keys-1'), 'InvalidCredentials');
      quiet('warn');
      await push('keys-1', 'keys-2');
      expect(await channel('push')).toMatchObject({ state: 'failing', failure: { code: 'InvalidCredentials' } });
    });

    it('fails when a receipt says so', async () => {
      await push('receipt');
      expect(await channel('push')).toMatchObject({ state: 'working' });
      await rows(`update deliveries set updated_at = now() - interval '16 minutes' where recipient = 'receipt'`);
      expo.receipts.set(`ticket-${token('receipt')}-/e`, {
        status: 'error',
        message: 'no',
        details: { error: 'MismatchSenderId' },
      });
      quiet('warn');
      await service.app.get(PushWorker).checkReceipts();
      expect(await channel('push')).toMatchObject({ state: 'failing', failure: { code: 'MismatchSenderId' } });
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
        await page.savePush(expo.accessToken);
        expo.receipts.set(`ticket-${token(name)}-/e`, receipt);
        quiet('warn');
        await service.app.get(PushWorker).checkReceipts();
        expect(await outcome(name)).toEqual(saved);
        expect(await channel('push')).toMatchObject({ state: 'untested', failure: null, lastSuccessAt: null });
      });

      it.each([
        ['since-refused', wrongKeys, { state: 'failing', failure: { code: 'InvalidCredentials' } }],
        ['since-ok', { status: 'ok' }, { state: 'working', failure: null }],
      ])('counts when the push was sent since (%s)', async (name, receipt, expected) => {
        await page.savePush(expo.accessToken);
        await rows(`update push_settings set changed_at = now() - interval '1 hour'`);
        await push(name);
        await age(name);
        // Only the receipt is to say how the channel does.
        await rows('delete from channel_status');
        await status.beat();
        expo.receipts.set(`ticket-${token(name)}-/e`, receipt);
        quiet('warn');
        await service.app.get(PushWorker).checkReceipts();
        expect(await channel('push')).toMatchObject(expected);
      });
    });

    // As when sending: a 400 is about the request.
    it('does not fail when Expo cannot take the question for receipts', async () => {
      await push('odd-receipts');
      await rows(`update deliveries set updated_at = now() - interval '16 minutes' where recipient = 'odd-receipts'`);
      vi.spyOn(ExpoPush.prototype, 'receipts').mockRejectedValue(new ExpoError('VALIDATION_ERROR', 400));
      await expect(service.app.get(PushWorker).checkReceipts()).rejects.toThrow('VALIDATION_ERROR');
      expect(await channel('push')).toMatchObject({ state: 'working', failure: null });
    });

    it('fails when Expo refuses to give the receipts', async () => {
      await push('no-receipts');
      await rows(`update deliveries set updated_at = now() - interval '16 minutes' where recipient = 'no-receipts'`);
      await page.savePush('wrong');
      await expect(service.app.get(PushWorker).checkReceipts()).rejects.toThrow('AUTHENTICATION_ERROR');
      expect(await channel('push')).toMatchObject({ state: 'failing', failure: { code: 'AUTHENTICATION_ERROR' } });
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
      await eventually(async () => (await channel('bell')).state === 'failing');
      expect(await channel('bell')).toMatchObject({ failure: { code: 'event-failed' } });
      // What the code's sentence sends the owner to look for.
      expect(logged).toHaveBeenCalledWith(expect.stringContaining('Event no-uuid'));
      expect(JSON.stringify(logged!.mock.calls)).not.toContain('somebody');

      await boss.send(FAN_OUT, event());
      await eventually(async () => (await channel('bell')).state === 'working');
      expect(await channel('bell')).toMatchObject({ failure: null, lastSuccessAt: expect.any(String) });
    });

    it('does not fail while the event is tried again', async () => {
      const id = await service.app
        .get<PgBoss>(BOSS)
        .send(FAN_OUT, event({ eventId: 'no-uuid' }), { retryLimit: 1, retryDelay: 600 });
      await jobState(id, 'retry');
      expect(await channel('bell')).toMatchObject({ state: 'working', failure: null });
    });
  });

  describe('what is written', () => {
    const at = (minute: number) => new Date(Date.UTC(2026, 11, 1, 12, minute));
    const row = async () => (await rows(`select * from channel_status where channel = 'email'`))[0];
    // Another version of the row, so written.
    const version = async () => (await rows(`select xmin from channel_status where channel = 'email'`))[0].xmin;

    it('ignores a result of older settings', async () => {
      await status.worked('email', at(2));
      const before = await row();
      await status.failed('email', at(1), 'mail-refused');
      await status.worked('email', at(1));
      expect(await row()).toEqual(before);

      await status.failed('email', at(3), 'mail-refused');
      const failing = await row();
      await status.worked('email', at(2));
      expect(await row()).toEqual(failing);
    });

    it('starts afresh with newer settings', async () => {
      await status.worked('email', at(1));
      await status.failed('email', at(2), 'mail-refused');
      // Both failures can happen in the same millisecond.
      await rows(`update channel_status set failing_since = failing_since - interval '1 second'`);
      const failed = await row();
      expect(failed).toMatchObject({ settings_at: at(2), last_success_at: null, failure_code: 'mail-refused' });

      await status.failed('email', at(3), 'mail-unreachable');
      const again = await row();
      expect(again.failing_since.getTime()).toBeGreaterThan(failed.failing_since.getTime());

      await status.worked('email', at(4));
      expect(await row()).toMatchObject({
        settings_at: at(4),
        last_failure_at: null,
        failure_code: null,
        failing_since: null,
      });
    });

    it('keeps the newest code, and since when it fails', async () => {
      await status.failed('email', NEVER, 'mail-unreachable');
      const { failing_since } = await row();
      await status.failed('email', NEVER, 'mail-refused');
      expect(await row()).toMatchObject({ failing_since, failure_code: 'mail-refused' });
    });

    it('writes ten successes in a minute once', async () => {
      await status.worked('email', NEVER);
      const first = await version();
      for (let n = 2; n <= 10; n++) await status.worked('email', NEVER);
      expect(await version()).toBe(first);

      await rows(`update channel_status set last_success_at = last_success_at - interval '61 seconds'`);
      const older = await row();
      await status.worked('email', NEVER);
      expect((await row()).last_success_at.getTime()).toBeGreaterThan(older.last_success_at.getTime());
    });

    it('writes a success at once when the channel was failing', async () => {
      await status.worked('email', NEVER);
      await status.failed('email', NEVER, 'mail-refused');
      await status.worked('email', NEVER);
      expect(await row()).toMatchObject({ failing_since: null });
    });
  });

  describe('the heartbeat', () => {
    // The status of a worker with other variables, on the same tables.
    const other = (variables: Partial<Config>) => {
      const config = { ...service.app.get<Config>(CONFIG), ...variables };
      const db = service.app.get<Database>(DATABASE);
      return new ChannelStatus(config, db, new SettingsService(config, db, new AdminLog(db)));
    };

    it('says that the worker is there, and leaves the results alone', async () => {
      await status.failed('email', NEVER, 'mail-refused');
      await rows(`update channel_status set seen_at = seen_at - interval '1 hour'`);
      const before = await channels();
      await status.beat();
      const after = await channels();
      expect(Date.parse(after.workerSeenAt)).toBeGreaterThan(Date.parse(before.workerSeenAt));
      expect(after.channels).toEqual(before.channels);
    });

    it('says that nothing is set up', async () => {
      await other({ email: null, push: null }).beat();
      expect(await channel('email')).toMatchObject({ state: 'off', source: null, missing: null });
      expect(await channel('push')).toMatchObject({ state: 'off', source: null });
    });

    it('names the variable without which email stays off', async () => {
      await page.saveMail(smtp, 'page@example.test');
      await other({ email: null, mailLinks: null, unsubscribeSecret: null }).beat();
      expect(await channel('email')).toMatchObject({
        state: 'off',
        source: 'page',
        missing: 'NOTIFY_UNSUBSCRIBE_SECRET',
      });
    });

    it('says that a saved secret cannot be opened, until it is saved again', async () => {
      await page.saveMail(smtp, 'page@example.test');
      await page.savePush('token');
      await other({ settingsKeys: null }).beat();
      expect(await channel('email')).toMatchObject({ state: 'unreadable', source: 'page' });
      expect(await channel('push')).toMatchObject({ state: 'unreadable', source: 'page' });
      await page.savePush('token');
      expect(await channel('push')).toMatchObject({ state: 'untested' });
    });

    it('says whether there are variables to go back to, also while the page wins', async () => {
      await page.saveMail(smtp, 'page@example.test');
      expect(await channel('email')).toMatchObject({ source: 'page', hasVariables: true });
      await other({ email: null }).beat();
      expect(await channel('email')).toMatchObject({ source: 'page', hasVariables: false });
    });

    it('is only logged when it cannot be written', async () => {
      const [logged] = quiet('error');
      await rows('alter table channel_status rename to channel_status_away');
      try {
        await status.beat();
      } finally {
        await rows('alter table channel_status_away rename to channel_status');
      }
      expect(logged).toHaveBeenCalledTimes(1);
    });
  });
});

describe('the roles', () => {
  it('the worker reports itself, and only admin tells', async () => {
    const worker = await startService('worker');
    const admin = await startService('admin', worker.database);
    try {
      const bearer = await admin.zitadel.loginToken('owner', { roles: ['notify:admin'] });
      const answer = await call(admin.url, 'GET', CHANNELS, { bearer });
      expect(answer).toMatchObject({ status: 200, body: { workerSeenAt: expect.any(String) } });
      expect((await call(worker.url, 'GET', CHANNELS, { bearer })).status).toBe(404);
    } finally {
      await admin.close();
      await worker.close();
    }
  });
});
