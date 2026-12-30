import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import pg from 'pg';
import type { PgBoss } from 'pg-boss';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountView } from '../src/admin/admin.contract.js';
import { AccountStatus } from '../src/channel-status/account-status.service.js';
import { MAIL_REST_SECONDS, PUSH_REST_SECONDS } from '../src/channel-status/rest.js';
import { ChannelTests } from '../src/channel-tests/channel-tests.service.js';
import { ChannelTestWorker } from '../src/channel-tests/channel-tests.worker.js';
import { type PushJob, PushQueue } from '../src/channels/push-queue.js';
import { PushWorker } from '../src/channels/push.worker.js';
import type { Database } from '../src/db/database.js';
import { DATABASE } from '../src/db/db.module.js';
import { DigestWorker } from '../src/email/digest.worker.js';
import { FanOutWorker } from '../src/events/fan-out.worker.js';
import { BOSS, DIGEST, DIGEST_DEAD, FAN_OUT, PUSH, PUSH_DEAD } from '../src/jobs/jobs.module.js';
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
// More than one worker has places in a queue (4): with a job of each customer
// running at once, both workers must be at it.
const APPS = ['one', 'two', 'three', 'four', 'five', 'six'];

// Each app has a customer of its own, named like it, with its own mail server
// and Expo token.
describe('one customer’s trouble', () => {
  let service: Harness;
  let expo: FakeExpo;
  let database: pg.Pool;
  const smtp: Record<string, FakeSmtp> = {};
  const accounts: Record<string, Awaited<ReturnType<typeof accountsOf>>> = {};

  const rows = async (sql: string, values: unknown[] = []) => (await database.query(sql, values)).rows;
  const pushToken = (app: string) => `fake-token-of-${app}`;
  const phone = (sub: string) => `ExponentPushToken[${sub}]`;
  const address = (sub: string) => `${sub}@example.test`;
  const people = (app: string, count: number) => Array.from({ length: count }, (_, n) => `${app}-${n}-${randomUUID()}`);

  const addPhones = (app: string, subs: string[]) =>
    rows(
      `insert into devices (app, id, recipient, token, platform)
       select $1, gen_random_uuid(), sub, 'ExponentPushToken[' || sub || ']', 'ios' from unnest($2::text[]) sub`,
      [app, subs],
    );
  // Each has something unread long enough for a digest.
  const addUnread = async (app: string, subs: string[]) => {
    await rows(
      `insert into email_addresses (app, recipient, email, digest_seq)
       select $1, sub, sub || '@example.test', 0 from unnest($2::text[]) sub`,
      [app, subs],
    );
    await rows(
      `insert into notifications (event_id, event_seq, app, recipient, type, href, params, digest, unread_since)
       select gen_random_uuid(), 1, $1, sub, 'gift.reserved', '/e', '{"event":"E"}', true, now() - interval '5 hours'
       from unnest($2::text[]) sub`,
      [app, subs],
    );
  };
  const publish = async (app: string, sub: string) => {
    const body = {
      app,
      type: 'gift.reserved',
      href: '/e',
      params: { event: 'E' },
      recipients: [{ sub }],
      idempotencyKey: randomUUID(),
    };
    const bearer = service.zitadel.machineToken(`machine-${app}`);
    expect((await call(service.url, 'POST', '/v1/events', { bearer, body })).status).toBe(202);
  };
  const sweep = () => service.app.get(DigestWorker).sweep();
  const quiet = () => vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  const noJobsLeft = () =>
    eventually(
      async () =>
        !(
          await rows(
            `select 1 from pgboss.job where state in ('created', 'active')
             and name in ('fan-out', 'push', 'digest', 'channel-test', 'push-dead', 'digest-dead')`,
          )
        ).length,
    );

  beforeAll(async () => {
    expo = await new FakeExpo().start();
    service = await startService('all', undefined, expo);
    database = new pg.Pool({ ...service.database.config });
    for (const app of APPS) {
      await seedCustomer(service.app.get<Database>(DATABASE), {
        name: app,
        apps: [{ app, publisherId: `machine-${app}` }],
      });
      smtp[app] = await new FakeSmtp().start();
      accounts[app] = await accountsOf(service, app);
      expo.otherTokens.add(pushToken(app));
      await accounts[app].saveMail(smtp[app]);
      await accounts[app].savePush(pushToken(app));
      const bearer = service.zitadel.machineToken(`machine-${app}`);
      expect((await call(service.url, 'PUT', '/v1/types', { bearer, body: TYPES })).status).toBe(200);
    }
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rows('truncate deliveries, digests, email_addresses, notifications, devices, account_status');
    await rows(`delete from pgboss.job where state in ('retry', 'failed')`);
  });

  afterAll(async () => {
    await database?.end();
    await service?.close();
    for (const server of Object.values(smtp)) await server.stop();
    await expo?.stop();
  });

  it('two customers with hanging mail servers and full queues: a third’s email and push arrive within 5 seconds', async () => {
    quiet();
    const hanging = ['one', 'two'];
    try {
      for (const app of hanging) {
        smtp[app]!.silent = true;
        expo.silentFor.add(pushToken(app));
        const subs = people(app, 10);
        await addPhones(app, subs);
        for (const sub of subs) await publish(app, sub);
        await addUnread(app, people(app, 10));
      }
      await sweep();
      await eventually(async () => hanging.every((app) => smtp[app]!.open > 0) && expo.unanswered.length >= 2);

      const [ana] = people('three', 1) as [string];
      const [ben] = people('three', 1) as [string];
      await addPhones('three', [ana]);
      await addUnread('three', [ben]);
      await publish('three', ana);
      await sweep();
      await eventually(
        async () => expo.sentTo(phone(ana)).length === 1 && smtp.three!.to(address(ben)).length === 1,
        5_000,
      );

      // The others still hang, and each holds one place only.
      expect(hanging.map((app) => smtp[app]!.open)).toEqual([1, 1]);
      expect(expo.unanswered).toHaveLength(2);
    } finally {
      for (const app of hanging) {
        smtp[app]!.silent = false;
        smtp[app]!.hangUp();
      }
      expo.answerAll();
    }
    await noJobsLeft();
  });

  describe('with two workers', () => {
    let second: Harness;

    beforeAll(async () => {
      second = await startService('worker', service.database, expo);
    });
    afterAll(() => second?.close());

    // How each queue is filled with a customer's jobs, what works them, and
    // whose job it was.
    const customersApp = (customerId: string) => APPS.find((app) => accounts[app]!.customerId === customerId)!;
    const queues = {
      'fan-out': {
        fill: (app: string, subs: string[]) => Promise.all(subs.map((sub) => publish(app, sub))),
        worker: FanOutWorker,
        method: 'fanOut',
        appOf: async (job: { app: string }) => job.app,
      },
      push: {
        fill: async (app: string, subs: string[]) => {
          await addPhones(app, subs);
          const event = { app, tenant: '', type: 'gift.reserved', href: '/e', params: { event: 'E' } };
          for (const sub of subs) {
            await service.app
              .get<Database>(DATABASE)
              .transaction((tx) => service.app.get(PushQueue).add(tx, { ...event, eventId: randomUUID() }, [sub]));
          }
        },
        worker: PushWorker,
        method: 'send',
        appOf: async (job: { app: string }) => job.app,
      },
      digest: {
        fill: addUnread,
        worker: DigestWorker,
        method: 'send',
        appOf: async (id: string) => (await rows('select app from digests where id = $1', [id]))[0].app as string,
      },
      'channel-test': {
        fill: async (app: string, subs: string[]) => {
          const { customerId, find } = accounts[app]!;
          const { id } = (await find('push'))!;
          for (const sub of subs) {
            const by = { admin: { id: sub, email: null, isOwner: true }, requestId: 'r' };
            await service.app.get(ChannelTests).ask(by, customerId, id);
          }
        },
        worker: ChannelTestWorker,
        method: 'test',
        appOf: async (job: { customerId: string }) => customersApp(job.customerId),
      },
    };
    const JOBS = 5;

    it.each(Object.keys(queues) as (keyof typeof queues)[])(
      'one customer never has two jobs of a queue at once, also with two workers: %s',
      async (name) => {
        const { fill, worker, method, appOf } = queues[name];
        const running = new Map<string, number>(APPS.map((app) => [app, 0]));
        const most = new Map(running);
        let done = 0;
        let open!: () => void;
        const gate = new Promise<void>((resolve) => (open = resolve));
        const work = async (job: any) => {
          const app = await appOf(job);
          running.set(app, running.get(app)! + 1);
          most.set(app, Math.max(most.get(app)!, running.get(app)!));
          await gate;
          // Long enough for the other places to look for a job meanwhile.
          await new Promise((resolve) => setTimeout(resolve, 20));
          running.set(app, running.get(app)! - 1);
          done++;
          return null;
        };
        for (const { app } of [service, second]) vi.spyOn(app.get<any>(worker), method).mockImplementation(work);

        try {
          for (const app of APPS) await fill(app, people(app, JOBS));
          if (name === 'digest') await sweep();
          await eventually(async () => [...running.values()].every((count) => count > 0), 15_000);
        } finally {
          open();
        }
        await eventually(async () => done === APPS.length * JOBS, 15_000);
        expect([...most.values()]).toEqual(APPS.map(() => 1));
        await noJobsLeft();
      },
    );
  });

  describe('an account that rests', () => {
    const APP = 'one';
    const rest = async () =>
      (
        await rows(
          `select failure_code, extract(epoch from rest_until - now())::float as seconds from account_status where account_id = $1`,
          [(await account('email')).id],
        )
      )[0];
    const account = async (channel: 'email' | 'push'): Promise<AccountView> => (await accounts[APP]!.find(channel))!;
    const restIsOver = () => rows(`update account_status set rest_until = now() - interval '1 second'`);
    const digests = () => rows('select status, error from digests');
    const deliveries = () => rows('select status, error from deliveries');

    // Both wait without a job, so that the test takes their turn itself.
    const digest = async (): Promise<string> => {
      const [sub] = people(APP, 1) as [string];
      await addUnread(APP, [sub]);
      const [made] = await rows(
        `insert into digests (app, recipient, after_seq, upto_seq)
         select app, recipient, 0, seq from notifications where recipient = $1 returning id`,
        [sub],
      );
      return made.id;
    };
    const push = async (sub = people(APP, 1)[0]!): Promise<PushJob> => {
      await addPhones(APP, [sub]);
      const [made] = await rows(
        `insert into deliveries (event_id, app, recipient, channel, token)
         values (gen_random_uuid(), $1, $2, 'push', $3) returning id`,
        [APP, sub, phone(sub)],
      );
      return { app: APP, type: 'gift.reserved', href: '/e', params: { event: 'E' }, deliveryIds: [made.id] };
    };
    const send = {
      digest: (id: string) => service.app.get(DigestWorker).send(id),
      push: (job: PushJob) => service.app.get(PushWorker).send(job),
    };
    // Until the mail server is there again.
    const mailIsDown = async () => {
      const { port } = smtp[APP]!;
      await smtp[APP]!.stop();
      return () => smtp[APP]!.start(port);
    };

    beforeEach(() => {
      smtp[APP]!.mails.length = 0;
      expo.asked.length = 0;
      expo.failures.length = 0;
      expo.requests.length = 0;
    });

    it('is not asked, and is asked again after the rest: email', async () => {
      const back = await mailIsDown();
      const id = await digest();
      try {
        await expect(send.digest(id)).rejects.toThrow('ESOCKET');
      } finally {
        await back();
      }
      expect(await rest()).toMatchObject({ failure_code: 'mail-unreachable' });
      await expect(send.digest(id)).rejects.toThrow(/rests/);
      expect(smtp[APP]!.mails).toEqual([]);
      expect(await digests()).toEqual([{ status: 'pending', error: 'mail-unreachable' }]);

      await restIsOver();
      await send.digest(id);
      expect(await digests()).toEqual([{ status: 'sent', error: null }]);
      expect(await rest()).toMatchObject({ seconds: null });
    });

    it('is not asked, and is asked again after the rest: push and its receipts', async () => {
      const [first, next] = [await push(), await push()];
      expo.failures.push({ status: 503, code: 'DOWN' });
      await expect(send.push(first)).rejects.toThrow('DOWN');
      await expect(send.push(next)).rejects.toThrow(/rests/);
      await rows(
        `update deliveries set status = 'sent', provider_id = 't', updated_at = now() - interval '16 minutes',
        account_id = (select account_id from account_status) where id = $1`,
        [first.deliveryIds[0]],
      );
      await service.app.get(PushWorker).checkReceipts();
      expect(expo.asked).toHaveLength(1);

      await restIsOver();
      await send.push(next);
      await service.app.get(PushWorker).checkReceipts();
      expect(expo.asked).toHaveLength(3);
    });

    it('is asked again at once when it was changed', async () => {
      expo.failures.push({ status: 503, code: 'DOWN' });
      const job = await push();
      await expect(send.push(job)).rejects.toThrow('DOWN');
      expo.otherTokens.add('fake-new-token');
      await accounts[APP]!.savePush('fake-new-token');
      try {
        await send.push(job);
        expect(expo.asked.at(-1)).toMatchObject({ accessToken: 'fake-new-token' });
      } finally {
        await accounts[APP]!.savePush(pushToken(APP));
      }
    });

    it('is asked by a test, and success ends the rest', async () => {
      const { id: accountId, changedAt } = await account('push');
      const status = service.app.get(AccountStatus);
      const settingsAt = new Date(changedAt);
      await status.failed(accountId, settingsAt, 'unreachable', { restAtMostSeconds: PUSH_REST_SECONDS });
      expect(await status.restReason(accountId, settingsAt)).toBe('unreachable');
      const job = { logId: randomUUID(), customerId: accounts[APP]!.customerId, accountId };
      expect(await service.app.get(ChannelTestWorker).test(job)).toBeNull();
      expect(expo.asked).toHaveLength(1);
      expect(await status.restReason(accountId, settingsAt)).toBeNull();
    });

    it('is never one whose iPhone key is missing: Android goes on', async () => {
      quiet();
      const [iphone, android] = people(APP, 2) as [string, string];
      expo.ticketErrors.set(phone(iphone), 'InvalidCredentials');
      await send.push(await push(iphone));
      expect(await account('push')).toMatchObject({ state: 'failing', failure: { code: 'InvalidCredentials' } });
      await send.push(await push(android));
      expect(expo.sentTo(phone(android))).toHaveLength(1);
    });

    it.each(['push', 'digest'] as const)('is the reason when the last try of a %s meets the rest', async (queue) => {
      quiet();
      vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
      const { id: accountId, changedAt } = await account(queue === 'push' ? 'push' : 'email');
      const code = queue === 'push' ? 'unreachable' : 'mail-unreachable';
      await service.app
        .get(AccountStatus)
        .failed(accountId, new Date(changedAt), code, { restAtMostSeconds: PUSH_REST_SECONDS });
      const job = queue === 'push' ? await push() : { digestId: await digest() };
      await service.app.get<PgBoss>(BOSS).send(queue, job, { retryLimit: 0, group: { id: 'any' } });
      const ended = await eventually(async () => {
        const [row] = queue === 'push' ? await deliveries() : await digests();
        return row.status !== 'pending' && row;
      });
      expect(ended).toEqual({ status: 'failed', error: code });
      expect(expo.asked).toEqual([]);
      expect(smtp[APP]!.mails).toEqual([]);
    });

    // A rest can be renewed by another job just before its end. The last try
    // must come after both.
    it.each([
      [PUSH, PUSH_REST_SECONDS],
      [DIGEST, MAIL_REST_SECONDS],
    ])('rests shorter than a %s is tried, also twice in a row', async (name, restSeconds) => {
      const queue = (await service.app.get<PgBoss>(BOSS).getQueue(name))!;
      expect(queue.retryBackoff).toBe(true);
      // pg-boss doubles the delay each time and adds up to as much again.
      const atLeast = Array.from({ length: queue.retryLimit! }, (_, n) =>
        Math.min(queue.retryDelay! * 2 ** n, queue.retryDelayMax ?? Infinity),
      ).reduce((sum, seconds) => sum + seconds, 0);
      expect(2 * restSeconds).toBeLessThan(atLeast);
    });
  });

  // Each queue has one place for all customers.
  it.each([PUSH_DEAD, DIGEST_DEAD])('%s works all that waits, not one job at each look', async (queue) => {
    const boss = service.app.get<PgBoss>(BOSS);
    const digestId = randomUUID();
    const ids = await boss.insert(
      queue,
      Array.from({ length: 5 }, () => ({ data: queue === PUSH_DEAD ? { deliveryIds: [] } : { digestId } })),
      { returnId: true },
    );
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const [took] = await eventually(async () => {
      const done = await rows(
        `select count(*)::int as count, extract(epoch from max(completed_on) - min(started_on))::float as seconds
         from pgboss.job where id = any($1) and state = 'completed'`,
        [ids],
      );
      return done[0].count === 5 && done;
    }, 15_000);
    // Less than the time between two looks.
    expect(took.seconds).toBeLessThan(2);
  });

  // Killed: it says nothing more, and its job still looks as if it ran.
  it.each([FAN_OUT, PUSH, DIGEST])(
    'a dead worker’s job is taken from it, and its customer goes on: %s',
    async (queue) => {
      quiet();
      const boss = service.app.get<PgBoss>(BOSS);
      // Nothing to do for either.
      const channels = { inApp: true, push: false, digest: false };
      const job = { app: 'two', recipients: [], channels, deliveryIds: [], digestId: randomUUID() };
      const options = { group: { id: 'customer' } };
      const left = await boss.send(queue, job, { ...options, startAfter: 3_600 });
      await rows(
        `update pgboss.job set state = 'active', started_on = now() - interval '31 seconds',
         heartbeat_on = now() - interval '31 seconds' where id = $1`,
        [left],
      );
      const next = await boss.send(queue, job, options);

      // As pg-boss does by itself once a minute.
      await rows('update pgboss.queue set monitor_on = null, monitor_claim_on = null');
      await boss.supervise(queue);
      const stateOf = async (id: string | null) =>
        (await rows('select state from pgboss.job where id = $1', [id]))[0].state;
      await eventually(async () => (await stateOf(next)) === 'completed', 15_000);
      // It is tried again, not lost.
      expect(await stateOf(left)).not.toBe('failed');
    },
  );

  // The other half: whoever only takes long keeps its job. It says so often
  // enough that some of it may get lost.
  it('a worker that is alive says so every few seconds', async () => {
    const [sub] = people('two', 1) as [string];
    await addPhones('two', [sub]);
    expo.silentFor.add(pushToken('two'));
    try {
      await publish('two', sub);
      await eventually(async () => expo.unanswered.length === 1);
      const beats = `select 1 from pgboss.job where name = 'push' and state = 'active' and heartbeat_on > started_on`;
      await eventually(async () => (await rows(beats)).length === 1, 8_000);
    } finally {
      expo.answerAll();
    }
    await noJobsLeft();
  });

  // As in a deploy. A job left active would hold up its customer until the
  // worker counts as dead.
  it('a worker that is stopped finishes its job first', async () => {
    const stopping = await startService('worker', service.database, expo);
    // Only the stopping one works this queue.
    await service.app.get<PgBoss>(BOSS).offWork(PUSH);
    const [sub] = people('two', 1) as [string];
    await addPhones('two', [sub]);
    expo.silentFor.add(pushToken('two'));
    await publish('two', sub);
    await eventually(async () => expo.unanswered.length === 1);

    const stopped = stopping.close();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expo.answerAll();
    await stopped;
    expect(await rows('select status from deliveries')).toEqual([{ status: 'sent' }]);
    expect(await rows(`select state from pgboss.job where name = 'push' and state <> 'completed'`)).toEqual([]);
  });
});
