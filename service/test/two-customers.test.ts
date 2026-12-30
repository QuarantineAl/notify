import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import pg from 'pg';
import type { PgBoss } from 'pg-boss';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountsService } from '../src/accounts/accounts.service.js';
import { ExpoPush } from '../src/channels/expo.js';
import { PushWorker } from '../src/channels/push.worker.js';
import type { Database } from '../src/db/database.js';
import { DATABASE } from '../src/db/db.module.js';
import { DigestWorker } from '../src/email/digest.worker.js';
import { BOSS, DIGEST_SWEEP, PUSH_RECEIPTS } from '../src/jobs/jobs.module.js';
import { seedCustomer } from './support/customers.js';
import {
  accountsOf,
  call,
  eventually,
  FakeExpo,
  FakeSmtp,
  type Harness,
  startService,
  WISHORA_TYPES,
} from './support/harness.js';

const texts = {
  subject: 'What is new',
  intro: 'You have not seen this yet:',
  open: 'Open it',
  reason: 'You get this once a day at most.',
  unsubscribe: 'Stop these emails',
  unsubscribed: 'You will get no more of these emails.',
};
const TYPES = {
  ...WISHORA_TYPES,
  email: { name: 'News', url: 'https://app.example.test', inboxPath: '/n', templates: { en: texts } },
  types: WISHORA_TYPES.types
    .filter(({ type }) => type === 'gift.reserved')
    .map((type) => ({ ...type, channels: { inApp: true, email: 'digest', push: true } })),
};
const OWNER = { admin: { id: 'owner', email: null, isOwner: true }, requestId: 'r' };
// Someone waits for a lock in this database.
const WAITING = `select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`;
const token = (name: string) => `ExponentPushToken[${name}]`;

// Test has the app wishora, Second has menuqr. Each has a person with a phone
// and an address, named like the app.
describe('two customers', () => {
  const apps = ['wishora', 'menuqr'] as const;
  const SECOND_TOKEN = 'fake-second-token';
  let service: Harness;
  let expo: FakeExpo;
  let smtp: Record<(typeof apps)[number], FakeSmtp>;
  let first: Awaited<ReturnType<typeof accountsOf>>;
  let second: Awaited<ReturnType<typeof accountsOf>>;
  let database: pg.Pool;

  const rows = async (sql: string, values: unknown[] = []) => (await database.query(sql, values)).rows;
  const publish = async (app: (typeof apps)[number]) => {
    const bearer = service.zitadel.machineToken(`machine-${app}`);
    const body = {
      app,
      type: 'gift.reserved',
      href: '/e',
      params: { event: 'E' },
      recipients: [{ sub: app }],
      idempotencyKey: randomUUID(),
    };
    expect((await call(service.url, 'POST', '/v1/events', { bearer, body })).status).toBe(202);
    await eventually(async () => (await rows('select 1 from notifications where app = $1', [app])).length);
  };
  const hoursLater = () => rows(`update notifications set unread_since = unread_since - interval '5 hours'`);
  const sweep = () => service.app.get(DigestWorker).sweep();
  const pushes = () => rows('select app, status, error from deliveries order by app desc');
  const digests = () => rows('select app, status from digests order by app desc, created_at');
  const settled = (table: 'deliveries' | 'digests', count: number) =>
    eventually(async () => {
      const found = await rows(`select status from ${table}`);
      return found.length === count && found.every(({ status }) => status !== 'pending');
    });

  beforeAll(async () => {
    expo = await new FakeExpo().start();
    expo.otherTokens.add(SECOND_TOKEN);
    smtp = { wishora: await new FakeSmtp().start(), menuqr: await new FakeSmtp().start() };
    service = await startService('all', undefined, expo, smtp.wishora);
    database = new pg.Pool({ ...service.database.config });
    await seedCustomer(service.app.get<Database>(DATABASE), {
      name: 'Second',
      apps: [{ app: 'menuqr', publisherId: 'machine-menuqr' }],
    });
    first = await accountsOf(service);
    second = await accountsOf(service, 'Second');
    for (const app of apps) {
      const bearer = service.zitadel.machineToken(`machine-${app}`);
      expect((await call(service.url, 'PUT', '/v1/types', { bearer, body: TYPES })).status).toBe(200);
      await rows(
        `insert into devices (app, id, recipient, token, platform) values ($1, gen_random_uuid(), $1, $2, 'ios')`,
        [app, token(app)],
      );
    }
  });

  beforeEach(async () => {
    await rows('truncate deliveries, digests, email_addresses, notifications');
    for (const app of apps) {
      await rows(`insert into email_addresses (app, recipient, email, digest_seq) values ($1, $1, $2, 0)`, [
        app,
        `${app}@example.test`,
      ]);
      smtp[app].mails.length = 0;
    }
    expo.asked.length = 0;
    expo.receipts.clear();
    await first.pause(false);
    await first.savePush(expo.accessToken);
    await first.saveMail(smtp.wishora);
    await second.savePush(SECOND_TOKEN);
    await second.saveMail(smtp.menuqr);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await database?.end();
    await service?.close();
    await smtp?.wishora.stop();
    await smtp?.menuqr.stop();
    await expo?.stop();
  });

  it('two customers: each one’s push goes out with its own token, and each email through its own server', async () => {
    for (const app of apps) await publish(app);
    await settled('deliveries', 2);
    await hoursLater();
    await sweep();
    await settled('digests', 2);

    expect(expo.asked).toHaveLength(2);
    expect(expo.asked).toEqual(
      expect.arrayContaining([
        { accessToken: expo.accessToken, about: [token('wishora')] },
        { accessToken: SECOND_TOKEN, about: [token('menuqr')] },
      ]),
    );
    for (const app of apps) expect(smtp[app].mails.map(({ to }) => to)).toEqual([`${app}@example.test`]);
  });

  it('no account: nothing goes out through the other customer’s', async () => {
    await second.switchOff('push');
    await second.switchOff('email');
    for (const app of apps) await publish(app);
    await settled('deliveries', 1);
    await hoursLater();
    await sweep();
    await settled('digests', 1);

    expect(await pushes()).toEqual([{ app: 'wishora', status: 'sent', error: null }]);
    expect(await digests()).toEqual([{ app: 'wishora', status: 'sent' }]);
    expect(expo.asked).toEqual([{ accessToken: expo.accessToken, about: [token('wishora')] }]);
    expect(smtp.wishora.mails.map(({ to }) => to)).toEqual(['wishora@example.test']);
    expect(smtp.menuqr.mails).toEqual([]);
  });

  it('a paused customer: the bell fills, nothing is sent, and after resuming a digest still says it', async () => {
    await first.pause(true);
    for (const app of apps) await publish(app);
    await settled('deliveries', 1);
    await hoursLater();
    await sweep();
    await settled('digests', 1);
    expect(await pushes()).toMatchObject([{ app: 'menuqr' }]);
    expect(await digests()).toMatchObject([{ app: 'menuqr' }]);

    await first.pause(false);
    await sweep();
    await settled('digests', 2);
    expect(smtp.wishora.mails.map(({ to }) => to)).toEqual(['wishora@example.test']);
  });

  describe('receipts', () => {
    const sendBoth = async () => {
      for (const app of apps) await publish(app);
      await settled('deliveries', 2);
      for (const app of apps) expo.receipts.set(`ticket-${token(app)}-/e`, { status: 'ok' });
      await rows(`update deliveries set updated_at = now() - interval '16 minutes'`);
      expo.asked.length = 0;
    };
    const checkReceipts = () => service.app.get(PushWorker).checkReceipts();

    it('a push sent before the app changed its account has its receipt asked for with the old token', async () => {
      await sendBoth();
      const accounts = service.app.get(AccountsService);
      expo.otherTokens.add('fake-new-token');
      const old = (await first.find('push'))!.id;
      const { id } = await accounts.add(OWNER, first.customerId, {
        provider: 'expo',
        name: 'New',
        accessToken: 'fake-new-token',
      });
      await accounts.changeApp(OWNER, first.customerId, 'wishora', { accounts: { push: id } });
      try {
        await checkReceipts();
      } finally {
        await accounts.changeApp(OWNER, first.customerId, 'wishora', { accounts: { push: old } });
        await accounts.remove(OWNER, first.customerId, id);
      }
      expect(expo.asked).toHaveLength(2);
      expect(expo.asked).toContainEqual({ accessToken: expo.accessToken, about: [`ticket-${token('wishora')}-/e`] });
      expect(await pushes()).toMatchObject([{ status: 'delivered' }, { status: 'delivered' }]);
    });

    it.each(apps)('one account with a refused token does not stop the other accounts’ receipts (%s)', async (app) => {
      await sendBoth();
      const warned = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
      const broken = app === 'wishora' ? first : second;
      await broken.savePush('fake-refused-token');
      await expect(checkReceipts()).rejects.toThrow('1 of 2');
      expect(await rows('select app, status from deliveries')).toEqual(
        expect.arrayContaining([
          { app, status: 'sent' },
          { app: apps.find((other) => other !== app), status: 'delivered' },
        ]),
      );
      expect(JSON.stringify(warned.mock.calls)).toContain('AUTHENTICATION_ERROR');

      // Asked again the next time.
      await broken.savePush(app === 'wishora' ? expo.accessToken : SECOND_TOKEN);
      await checkReceipts();
      expect(await pushes()).toMatchObject([{ status: 'delivered' }, { status: 'delivered' }]);
    });

    it('an account whose secret cannot be opened is left out, and asked for again once it can', async () => {
      await sendBoth();
      const [{ key_mark: mark }] = await rows('select key_mark from accounts limit 1');
      await rows(`update accounts set key_mark = '00000000' where customer_id = $1`, [first.customerId]);
      await checkReceipts();
      expect(await pushes()).toMatchObject([{ status: 'sent' }, { status: 'delivered' }]);
      await rows('update accounts set key_mark = $1', [mark]);
      await checkReceipts();
      expect(await pushes()).toMatchObject([{ status: 'delivered' }, { status: 'delivered' }]);
    });

    // Otherwise it would look unsent, and be sent again.
    it('a push counts as sent also when its account is removed meanwhile', async () => {
      const id = (await first.find('push'))!.id;
      vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
      vi.spyOn(ExpoPush.prototype, 'send').mockImplementationOnce(async function (this: ExpoPush, messages) {
        await first.switchOff('push');
        await service.app.get(AccountsService).remove(OWNER, first.customerId, id);
        // Once, so this is the real one.
        return this.send(messages);
      });
      await publish('wishora');
      await settled('deliveries', 1);
      expect(await rows('select status, account_id from deliveries')).toEqual([{ status: 'sent', account_id: null }]);
      expect(expo.asked).toHaveLength(1);
      // Nobody can ask what became of it.
      await rows(`update deliveries set updated_at = now() - interval '16 minutes'`);
      await checkReceipts();
      expect(expo.asked).toHaveLength(1);
    });
  });

  // The app has another account by then, so a second try would really send.
  it('a push goes out once also when its account is just being removed', async () => {
    const accounts = service.app.get(AccountsService);
    const old = (await first.find('push'))!.id;
    const { id } = await accounts.add(OWNER, first.customerId, {
      provider: 'expo',
      name: 'New',
      accessToken: SECOND_TOKEN,
    });
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const removal = await database.connect();
    let removed: Promise<unknown> | undefined;
    try {
      vi.spyOn(ExpoPush.prototype, 'send').mockImplementationOnce(async function (this: ExpoPush, messages) {
        // Once, so this is the real one.
        const tickets = await this.send(messages);
        await first.switchOff('push');
        await accounts.changeApp(OWNER, first.customerId, 'wishora', { accounts: { push: id } });
        await removal.query('begin');
        await removal.query('delete from accounts where id = $1', [old]);
        // Not done before the worker waits for it.
        removed = eventually(async () => (await rows(WAITING)).length).finally(() => removal.query('commit'));
        return tickets;
      });
      await publish('wishora');
      await settled('deliveries', 1);
      await removed;
      expect(expo.asked).toEqual([{ accessToken: expo.accessToken, about: [token('wishora')] }]);
      expect(await rows('select status, account_id from deliveries')).toEqual([{ status: 'sent', account_id: null }]);
    } finally {
      await removed?.catch(() => {});
      removal.release();
      await first.switchOff('push');
      await accounts.remove(OWNER, first.customerId, id);
    }
  });

  it.each([DIGEST_SWEEP, PUSH_RECEIPTS])('the job %s fails when a part of it did', async (queue) => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    if (queue === PUSH_RECEIPTS) {
      await publish('wishora');
      await settled('deliveries', 1);
      await rows(`update deliveries set updated_at = now() - interval '16 minutes'`);
    }
    const accounts = service.app.get(AccountsService);
    vi.spyOn(accounts, 'mailFor').mockRejectedValue(new Error('broken'));
    vi.spyOn(accounts, 'pushOf').mockRejectedValue(new Error('broken'));
    const id = await service.app.get<PgBoss>(BOSS).send(queue, null, { retryLimit: 0 });
    await eventually(async () => {
      const [job] = await rows('select state from pgboss.job where id = $1', [id]);
      return job?.state === 'failed';
    });
  });

  it('one app that fails does not stop the digests of the others', async () => {
    for (const app of apps) await publish(app);
    await hoursLater();
    const warned = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const accounts = service.app.get(AccountsService);
    const mailFor = accounts.mailFor.bind(accounts);
    // The first by name, so that others come after it.
    vi.spyOn(accounts, 'mailFor').mockImplementation(async (app, db) => {
      if (app === 'menuqr') throw new Error('broken');
      return mailFor(app, db);
    });
    await expect(sweep()).rejects.toThrow('1 of 3');
    await settled('digests', 1);
    expect(await digests()).toEqual([{ app: 'wishora', status: 'sent' }]);
    expect(JSON.stringify(warned.mock.calls)).toContain('menuqr');
  });
});
