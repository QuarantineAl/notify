import { Logger } from '@nestjs/common';
import pg from 'pg';
import type { PgBoss } from 'pg-boss';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountsService } from '../src/accounts/accounts.service.js';
import { WorkerStatus } from '../src/channel-status/worker-status.service.js';
import { CustomersService } from '../src/customers/customers.service.js';
import { PostgresDatabase } from '../src/db/database.js';
import { DATABASE } from '../src/db/db.module.js';
import { DigestWorker } from '../src/email/digest.worker.js';
import { ChannelsHealth } from '../src/health/channels-health.service.js';
import { BOSS, DIGEST, DIGEST_DEAD, FAN_OUT, FAN_OUT_DEAD, PUSH, PUSH_DEAD } from '../src/jobs/jobs.module.js';
import { RetentionWorker } from '../src/retention/retention.worker.js';
import { seedCustomer } from './support/customers.js';
import { accountsOf, call, eventually, FakeSmtp, type Harness, MAIL_LOGIN, startService } from './support/harness.js';
import { captureLogs } from './support/logs.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const OK = { status: 200, body: { status: 'ok' } };
const FAILING = { status: 503, body: { status: 'failing' } };

type Accounts = Awaited<ReturnType<typeof accountsOf>>;

function helpersOf(service: () => Harness, database: () => pg.Pool) {
  const rows = async (sql: string, values: unknown[] = []) => (await database().query(sql, values)).rows;
  // One that has not looked yet, so that nothing is kept from another test.
  const fresh = () => {
    const { app } = service();
    return new ChannelsHealth(
      app.get<PostgresDatabase>(DATABASE),
      app.get(WorkerStatus),
      app.get(CustomersService),
      app.get(AccountsService),
    );
  };
  const isFine = () => fresh().isFine();

  // `due`: when the job is tried next. `created`: when it was asked for.
  const addJob = async (
    queue: string,
    customer: string,
    data: object,
    { due, created = due, state = 'created' }: { due: Date; created?: Date; state?: string },
  ) => {
    const id = await service()
      .app.get<PgBoss>(BOSS)
      .send(queue, data, { group: { id: customer } });
    await rows('update pgboss.job set start_after = $2, created_on = $3, state = $4 where id = $1', [
      id,
      due,
      created,
      state,
    ]);
    return id!;
  };
  const addEvent = (customer: string, app: string, due: Date, state?: string, created?: Date) =>
    addJob(FAN_OUT, customer, { app, type: 'news', recipients: ['SECRET-ana'] }, { due, created, state });
  const addPush = async (app: string, created: Date, status = 'pending'): Promise<string> => {
    const [row] = await rows(
      `insert into deliveries (event_id, app, recipient, channel, token, status, created_at)
       values (gen_random_uuid(), $1, 'SECRET-ana', 'push', 'SECRET-token', $2, $3) returning id`,
      [app, status, created],
    );
    return row.id;
  };
  const addDigest = async (app: string, created: Date, status = 'pending'): Promise<string> => {
    const [row] = await rows(
      `insert into digests (app, recipient, after_seq, upto_seq, status, created_at)
       values ($1, 'SECRET-ana', 0, 1, $2, $3) returning id`,
      [app, status, created],
    );
    return row.id;
  };
  return { rows, fresh, isFine, addJob, addEvent, addPush, addDigest };
}

describe('GET /health/channels', () => {
  let service: Harness;
  let database: pg.Pool;
  let first: Accounts;
  let second: Accounts;
  let mail: string;
  let push: string;
  const { rows, fresh, isFine, addJob, addEvent, addPush, addDigest } = helpersOf(
    () => service,
    () => database,
  );

  // The time stands still, except when a test moves it.
  const NOW = Date.now();
  const ago = (ms: number) => new Date(NOW - ms);
  const get = () => call(service.url, 'GET', '/health/channels');
  const seenWorker = (at: Date) =>
    rows('insert into worker_status (seen_at) values ($1) on conflict (id) do update set seen_at = $1', [at]);
  const counted = (at: Date | null) => rows('update worker_status set counted_at = $1', [at]);
  const worked = (accountId: string, at: Date) =>
    rows(
      `insert into account_status (account_id, settings_at, last_success_at)
       select id, changed_at, $2 from accounts where id = $1
       on conflict (account_id) do update set last_success_at = $2, failing_since = null`,
      [accountId, at],
    );
  // As the worker writes it.
  const fail = (accountId: string, at: Date, since = at) =>
    rows(
      `insert into account_status (account_id, settings_at, last_failure_at, failure_code, failing_since)
       select id, changed_at, $2, 'mail-login-refused', $3 from accounts where id = $1
       on conflict (account_id) do update set last_failure_at = $2, failing_since = $3`,
      [accountId, at, since],
    );

  beforeAll(async () => {
    // Nobody works the jobs here.
    service = await startService('admin');
    database = new pg.Pool(service.database.config);
    await seedCustomer(service.app.get<PostgresDatabase>(DATABASE), {
      name: 'SECRET-second',
      apps: [{ app: 'menuqr', publisherId: '300' }],
    });
    first = await accountsOf(service);
    second = await accountsOf(service, 'SECRET-second');
    mail = await first.saveMail({ port: 587 });
    push = await first.savePush('fake-token');
    await second.saveMail({ port: 587 });
  });

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    await rows('truncate deliveries, digests, account_status');
    await rows('delete from pgboss.job');
    await rows('update customers set removing_since = null, paused_at = null');
    await seenWorker(ago(0));
    await counted(null);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await database?.end();
    await service?.close();
  });

  it('needs no login, and says only that all is well', async () => {
    const response = await fetch(`${service.url}/health/channels`);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('{"status":"ok"}');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('or only that something is not', async () => {
    vi.setSystemTime(NOW + HOUR);
    const response = await fetch(`${service.url}/health/channels`);
    expect(response.status).toBe(503);
    expect(await response.text()).toBe('{"status":"failing"}');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  describe('the worker', () => {
    it('may be silent for 5 minutes', async () => {
      await seenWorker(ago(5 * MINUTE));
      expect(await isFine()).toBe(true);
      await seenWorker(ago(5 * MINUTE + 1));
      expect(await isFine()).toBe(false);
    });

    it('was never there', async () => {
      await rows('delete from worker_status');
      expect(await isFine()).toBe(false);
    });
  });

  describe('the hourly count', () => {
    it('may be 3 hours old', async () => {
      await counted(ago(3 * HOUR));
      expect(await isFine()).toBe(true);
      await counted(ago(3 * HOUR + 1));
      expect(await isFine()).toBe(false);
    });

    it('is no problem of its own while no worker is there', async () => {
      const logs = captureLogs();
      await counted(ago(5 * HOUR));
      await seenWorker(ago(5 * HOUR));
      expect(await isFine()).toBe(false);
      expect(logs()).toContain('No worker is there');
      expect(logs()).not.toContain('counted');
    });
  });

  describe('an account whose secret can not be opened', () => {
    const unreadable = () =>
      rows(
        `insert into account_status (account_id, settings_at, unreadable_of)
         select id, 'epoch', changed_at from accounts where id = $1`,
        [mail],
      );

    it('counts at once, until it is saved again', async () => {
      await unreadable();
      expect(await isFine()).toBe(false);
      await rows(`update account_status set unreadable_of = unreadable_of - interval '1 second'`);
      expect(await isFine()).toBe(true);
    });

    it('does not count when no app uses it, or its customer is paused or being removed', async () => {
      await unreadable();
      await first.switchOff('email');
      expect(await isFine()).toBe(true);
      await first.saveMail({ port: 587 });
      expect(await isFine()).toBe(false);
      for (const column of ['paused_at', 'removing_since']) {
        await rows(`update customers set ${column} = now() where id = $1`, [first.customerId]);
        expect(await isFine()).toBe(true);
        await rows(`update customers set ${column} = null`);
      }
    });
  });

  describe('an event', () => {
    it.each(['created', 'retry', 'active'])('may be 10 minutes late for the bell: %s', async (state) => {
      const id = await addEvent(first.customerId, 'wishora', ago(10 * MINUTE), state);
      expect(await isFine()).toBe(true);
      await rows('update pgboss.job set start_after = $2 where id = $1', [id, ago(10 * MINUTE + 1)]);
      expect(await isFine()).toBe(false);
    });

    it('that is tried again later is not late, however old it is', async () => {
      await addEvent(first.customerId, 'wishora', ago(-MINUTE), 'retry', ago(HOUR));
      expect(await isFine()).toBe(true);
    });

    it('that is in the bell does not count', async () => {
      await addEvent(first.customerId, 'wishora', ago(HOUR), 'completed');
      expect(await isFine()).toBe(true);
    });

    it('that failed for good counts at once, until it is gone', async () => {
      const id = await addJob(FAN_OUT_DEAD, first.customerId, { app: 'wishora', type: 'news' }, { due: ago(0) });
      expect(await isFine()).toBe(false);
      await rows('delete from pgboss.job where id = $1', [id]);
      expect(await isFine()).toBe(true);
    });
  });

  describe.each([
    ['push', PUSH, PUSH_DEAD, 'deliveries', addPush, (id: string) => ({ deliveryIds: [id] })],
    ['daily email', DIGEST, DIGEST_DEAD, 'digests', addDigest, (id: string) => ({ digestId: id })],
  ] as const)('a %s', (what, queue, deadQueue, table, add, dataOf) => {
    const accountId = () => (what === 'push' ? push : mail);
    const otherAccountId = () => (what === 'push' ? mail : push);
    // One that waits, with its job.
    const addWaiting = async (due: Date, { created = due, state = 'created', name = queue as string } = {}) => {
      const id = await add('wishora', created);
      await addJob(name, first.customerId, dataOf(id), { due, created, state });
      return id;
    };

    it.each(['created', 'retry', 'active'])('may be 30 minutes late: %s', async (state) => {
      const created = ago(5 * HOUR);
      await addWaiting(ago(30 * MINUTE), { created, state });
      expect(await isFine()).toBe(true);
      await addWaiting(ago(30 * MINUTE + 1), { created, state });
      expect(await isFine()).toBe(false);
    });

    it('that is tried again later is not late, however old it is', async () => {
      await addWaiting(ago(-HOUR), { created: ago(5 * HOUR), state: 'retry' });
      expect(await isFine()).toBe(true);
    });

    it('that is done does not count, also when its job is still there', async () => {
      const id = await add('wishora', ago(HOUR), 'sent');
      await addJob(queue, first.customerId, dataOf(id), { due: ago(HOUR) });
      expect(await isFine()).toBe(true);
    });

    it('that was given up counts while nobody writes that down', async () => {
      await addWaiting(ago(30 * MINUTE), { created: ago(5 * HOUR), name: deadQueue });
      expect(await isFine()).toBe(true);
      await addWaiting(ago(30 * MINUTE + 1), { created: ago(5 * HOUR), name: deadQueue });
      expect(await isFine()).toBe(false);
    });

    it('without a job was due when it was made', async () => {
      await add('wishora', ago(30 * MINUTE));
      expect(await isFine()).toBe(true);
      await add('wishora', ago(30 * MINUTE + 1));
      expect(await isFine()).toBe(false);
    });

    it('is its account’s matter for 30 minutes after that failed', async () => {
      await addWaiting(ago(HOUR));
      await fail(accountId(), ago(30 * MINUTE), ago(5 * HOUR));
      expect(await isFine()).toBe(true);
      // It still counts as failing, but nobody has asked it since.
      await fail(accountId(), ago(30 * MINUTE + 1), ago(5 * HOUR));
      expect(await isFine()).toBe(false);
    });

    it('is not late while its account works: it goes out one at a time', async () => {
      await addWaiting(ago(HOUR));
      await worked(accountId(), ago(30 * MINUTE));
      expect(await isFine()).toBe(true);
      await worked(accountId(), ago(30 * MINUTE + 1));
      expect(await isFine()).toBe(false);
    });

    describe('that notify gave up', () => {
      const addFailed = async (error: string, at: Date, app = 'wishora') => {
        const id = await add(app, ago(5 * HOUR), 'failed');
        await rows(`update ${table} set error = $2, updated_at = $3 where id = $1`, [id, error, at]);
      };

      it('counts for an hour, also when its account works', async () => {
        await worked(accountId(), ago(0));
        await addFailed('gave-up', ago(HOUR + 1));
        expect(await isFine()).toBe(true);
        await addFailed('gave-up', ago(HOUR));
        expect(await isFine()).toBe(false);
      });

      it('does not count when its account was the reason', async () => {
        await addFailed(what === 'push' ? 'unreachable' : 'mail-unreachable', ago(0));
        expect(await isFine()).toBe(true);
      });

      it('does not count for a customer that is paused or being removed', async () => {
        await addFailed('gave-up', ago(0), 'menuqr');
        for (const column of ['paused_at', 'removing_since']) {
          await rows(`update customers set ${column} = now() where id = $1`, [second.customerId]);
          expect(await isFine()).toBe(true);
          await rows(`update customers set ${column} = null`);
        }
        expect(await isFine()).toBe(false);
      });
    });

    it('is not the matter of the other channel’s account', async () => {
      await addWaiting(ago(HOUR));
      await fail(otherAccountId(), ago(0));
      expect(await isFine()).toBe(false);
    });
  });

  it('a customer that is being removed or paused doesn’t count', async () => {
    const late = ago(24 * HOUR);
    await addPush('menuqr', late);
    await addDigest('menuqr', late);
    expect(await isFine()).toBe(false);
    await rows('update customers set paused_at = now() where id = $1', [second.customerId]);
    expect(await isFine()).toBe(true);

    // Its events still go in the bell.
    const waits = await addEvent(second.customerId, 'menuqr', late);
    expect(await isFine()).toBe(false);
    await rows('delete from pgboss.job where id = $1', [waits]);
    await addJob(FAN_OUT_DEAD, second.customerId, { app: 'menuqr', type: 'news' }, { due: late });
    expect(await isFine()).toBe(false);

    await addEvent(second.customerId, 'menuqr', late);
    await rows('update customers set removing_since = now(), paused_at = null where id = $1', [second.customerId]);
    expect(await isFine()).toBe(true);
    await addPush('wishora', late);
    expect(await isFine()).toBe(false);
  });

  it('ten requests at once ask the database once, and the answer is kept for 10 seconds', async () => {
    // Nothing is kept from an earlier test after this.
    vi.setSystemTime(NOW + 24 * HOUR);
    await seenWorker(new Date());
    const start = Date.now();
    const look = vi.spyOn(service.app.get<PostgresDatabase>(DATABASE), 'look');
    expect(await Promise.all(Array.from({ length: 10 }, get))).toEqual(Array(10).fill(OK));
    expect(look).toHaveBeenCalledTimes(1);

    await seenWorker(ago(0));
    vi.setSystemTime(start + 9_999);
    expect(await get()).toEqual(OK);
    expect(look).toHaveBeenCalledTimes(1);
    vi.setSystemTime(start + 10_000);
    expect(await get()).toEqual(FAILING);
    expect(look).toHaveBeenCalledTimes(2);

    // One that is failing too.
    await seenWorker(new Date());
    vi.setSystemTime(start + 19_999);
    expect(await get()).toEqual(FAILING);
    vi.setSystemTime(start + 20_000);
    expect(await get()).toEqual(OK);
    expect(look).toHaveBeenCalledTimes(3);
  });

  describe('the log', () => {
    // Lets the kept answer run out.
    const later = (health: ChannelsHealth) => {
      vi.setSystemTime(Date.now() + 10_000);
      return health.isFine();
    };

    it('names each problem once when it starts and once when it ends, and since when', async () => {
      const said = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
      const over = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
      const health = fresh();
      expect(await health.isFine()).toBe(true);
      expect([...said.mock.calls, ...over.mock.calls]).toEqual([]);

      await addEvent(second.customerId, 'menuqr', ago(HOUR));
      await addPush('menuqr', ago(2 * HOUR));
      expect(await later(health)).toBe(false);
      expect(await later(health)).toBe(false);
      expect(said.mock.calls.map(([text]) => text)).toEqual([
        `Events are not put in the bell, since ${ago(HOUR).toISOString()}`,
        `Pushes are not sent, since ${ago(2 * HOUR).toISOString()}`,
      ]);

      await rows('delete from pgboss.job');
      await addDigest('menuqr', ago(3 * HOUR));
      expect(await later(health)).toBe(false);
      expect(said.mock.calls.slice(2)).toEqual([[`Daily emails are not sent, since ${ago(3 * HOUR).toISOString()}`]]);
      expect(over.mock.calls).toEqual([['Over: Events are not put in the bell']]);

      await rows('truncate deliveries, digests');
      expect(await later(health)).toBe(true);
      expect(await later(health)).toBe(true);
      expect(over.mock.calls.slice(1)).toEqual([['Over: Pushes are not sent'], ['Over: Daily emails are not sent']]);
    });

    it('names the others too, and never whose they are', async () => {
      const logs = captureLogs();
      await seenWorker(ago(HOUR));
      await addJob(
        FAN_OUT_DEAD,
        second.customerId,
        { app: 'menuqr', recipients: ['SECRET-ana'] },
        { due: ago(MINUTE), created: ago(MINUTE) },
      );
      await addEvent(second.customerId, 'menuqr', ago(HOUR));
      await addPush('menuqr', ago(HOUR));
      await addDigest('menuqr', ago(HOUR));
      await addPush('menuqr', ago(HOUR), 'failed');
      await addDigest('menuqr', ago(HOUR), 'failed');
      for (const table of ['deliveries', 'digests'])
        await rows(`update ${table} set error = 'gave-up', updated_at = $1 where status = 'failed'`, [ago(MINUTE)]);
      const account = (await second.find('email'))!;
      await rows(
        `insert into account_status (account_id, settings_at, unreadable_of)
         select id, 'epoch', changed_at from accounts where id = $1`,
        [account.id],
      );
      expect(await isFine()).toBe(false);
      expect(logs()).toContain(`Pushes were given up, since ${ago(MINUTE).toISOString()}`);
      expect(logs()).toContain(`Daily emails were given up, since ${ago(MINUTE).toISOString()}`);
      expect(logs()).toContain(`The secret of an account can not be opened, since ${account.changedAt}`);
      expect(logs()).toContain(`No worker is there, since ${ago(HOUR).toISOString()}`);
      expect(logs()).toContain(`Events failed for good, since ${ago(MINUTE).toISOString()}`);
      for (const secret of ['SECRET', 'menuqr', second.customerId, account.id, '@'])
        expect(logs()).not.toContain(secret);
    });

    it('a worker that never was has no time', async () => {
      const logs = captureLogs();
      await rows('delete from worker_status');
      expect(await isFine()).toBe(false);
      expect(logs()).toContain('No worker is there, and none ever was');
    });
  });

  describe('a database that does not answer', () => {
    // Every query that the check asks first waits for this lock.
    const block = async () => {
      const client = new pg.Client(service.database.config);
      await client.connect();
      await client.query('begin; lock table worker_status, customers in access exclusive mode');
      return () => client.end();
    };
    const connections = async () =>
      (
        await rows(
          `select state from pg_stat_activity
           where datname = current_database() and application_name = 'notify-health'`,
        )
      ).length;

    it('is waited for 5 seconds, and nothing of the question is left behind', async () => {
      // This one really waits: only the server can show that nothing is left.
      vi.useRealTimers();
      const logs = captureLogs();
      const pool = service.app.get<PostgresDatabase>(DATABASE).pool;
      const before = pool.totalCount - pool.idleCount;
      const health = fresh();
      const release = await block();
      try {
        const start = performance.now();
        const answers = Promise.all([health.isFine(), health.isFine()]);
        await eventually(async () => (await connections()) === 1);
        expect(await answers).toEqual([false, false]);
        const took = performance.now() - start;
        expect(took).toBeGreaterThan(4_900);
        expect(took).toBeLessThan(6_000);
        // Also while the lock is still there.
        await eventually(async () => (await connections()) === 0, 2_000);
        expect(pool.totalCount - pool.idleCount).toBe(before);
        expect(pool.waitingCount).toBe(0);
      } finally {
        await release();
      }
      expect(logs()).toMatch(/The database does not answer, since .*: No answer within 5000 ms/);
      vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 10_000 });
      expect(await health.isFine()).toBe(true);
      expect(logs()).toContain('Over: The database does not answer');
    });

    it('says nothing about the other problems, which go on', async () => {
      const said = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
      const over = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
      const health = fresh();
      await addPush('wishora', ago(HOUR));
      expect(await health.isFine()).toBe(false);
      // Nobody listens there. This name has two addresses, so Node's error has no message.
      const nowhere = new PostgresDatabase({ ...service.database.config, host: 'localhost', port: 1 });
      const look = vi
        .spyOn(service.app.get<PostgresDatabase>(DATABASE), 'look')
        .mockImplementation((ms, work) => nowhere.look(ms, work));
      vi.setSystemTime(NOW + 10_000);
      expect(await health.isFine()).toBe(false);
      look.mockRestore();
      vi.setSystemTime(NOW + 20_000);
      expect(await health.isFine()).toBe(false);
      expect(said.mock.calls.flat().filter((text) => String(text).startsWith('Pushes'))).toHaveLength(1);
      expect(over.mock.calls).toEqual([['Over: The database does not answer']]);
      expect(said.mock.calls.flat().join()).toContain('ECONNREFUSED');
    });

    it('is also one that ends the connection', async () => {
      const logs = captureLogs();
      vi.useRealTimers();
      const release = await block();
      try {
        const answer = isFine();
        await eventually(async () => (await connections()) === 1);
        await eventually(
          async () =>
            (
              await rows(
                `select pg_terminate_backend(pid) from pg_stat_activity
                 where datname = current_database() and application_name = 'notify-health' and wait_event_type = 'Lock'`,
              )
            ).length,
        );
        expect(await answer).toBe(false);
      } finally {
        await release();
      }
      expect(logs()).toContain('The database does not answer');
    });
  });

  it('a check that fails for another reason does not blame the database', async () => {
    const logs = captureLogs();
    const health = fresh();
    await rows('alter table digests rename to gone');
    try {
      expect(await health.isFine()).toBe(false);
    } finally {
      await rows('alter table gone rename to digests');
    }
    expect(logs()).toMatch(/The check could not be made, since .*"digests" does not exist/);
    expect(logs()).not.toContain('The database does not answer');
    vi.setSystemTime(NOW + 10_000);
    expect(await health.isFine()).toBe(true);
    expect(logs()).toContain('Over: The check could not be made');
  });
});

// With what the worker really writes.
describe('one customer’s mail server, seen by the health check', () => {
  let service: Harness;
  let database: pg.Pool;
  let smtp: FakeSmtp;
  let first: Accounts;
  const { rows, isFine, addJob, addPush, addDigest } = helpersOf(
    () => service,
    () => database,
  );
  const ago = (ms: number) => new Date(Date.now() - ms);

  // An email that should have gone out long ago, with its job.
  const addLate = async (app: string, customer: string) => {
    const id = await addDigest(app, ago(5 * HOUR));
    await rows(
      `insert into email_addresses (app, recipient, email, digest_seq) values ($1, 'SECRET-ana', 'a@example.test', 0)
       on conflict do nothing`,
      [app],
    );
    await rows(
      `insert into notifications (event_id, event_seq, app, recipient, type, href, params, digest, seq)
       values (gen_random_uuid(), 1, $1, 'SECRET-ana', 'news', '/', '{}', true, 1) on conflict do nothing`,
      [app],
    );
    await addJob(DIGEST, customer, { digestId: id }, { due: ago(HOUR), created: ago(5 * HOUR) });
    return id;
  };
  const send = (id: string) => service.app.get(DigestWorker).send(id, { answerMs: 200, totalMs: 300 });

  beforeAll(async () => {
    smtp = await new FakeSmtp().start();
    service = await startService('all', undefined, undefined, smtp);
    database = new pg.Pool(service.database.config);
    first = await accountsOf(service);
    const texts = { subject: 's', intro: 'i', open: 'o', reason: 'r', unsubscribe: 'u', unsubscribed: 'd' };
    const types = {
      defaultLocale: 'en',
      email: { name: 'News', url: 'https://app.example.test', inboxPath: '/n', templates: { en: texts } },
      types: [
        {
          type: 'news',
          channels: { inApp: true, email: 'digest', push: false },
          params: { type: 'object', properties: {} },
          templates: { en: { inApp: { title: 'News' } } },
        },
      ],
    };
    const bearer = service.publisher('wishora');
    expect((await call(service.url, 'PUT', '/v1/types', { bearer, body: types })).status).toBe(200);
    // The queue stands still: the tests take the jobs' turns themselves.
    await service.app.get<PgBoss>(BOSS).offWork(DIGEST);
  });

  beforeEach(async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    smtp.silent = false;
    smtp.login = null;
    await rows('truncate deliveries, digests, notifications, email_addresses, account_status');
    await rows(`delete from pgboss.job where name in ('digest', 'push')`);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await database?.end();
    await service?.close();
    await smtp?.stop();
  });

  it('one customer’s wrong password keeps it green', async () => {
    const id = await addLate('wishora', first.customerId);
    expect(await isFine()).toBe(false);
    smtp.login = { ...MAIL_LOGIN, password: 'another' };
    await expect(send(id)).rejects.toThrow('EAUTH');
    expect(await isFine()).toBe(true);
  });

  it('a hanging mail server of one customer keeps it green, and a stuck queue beside it turns it red', async () => {
    const id = await addLate('wishora', first.customerId);
    smtp.silent = true;
    await expect(send(id)).rejects.toThrow('did not take or confirm');
    expect(await isFine()).toBe(true);

    const other = await seedCustomer(service.app.get<PostgresDatabase>(DATABASE), {
      name: 'Beside',
      apps: [{ app: 'menuqr', publisherId: '300' }],
    });
    const beside = await addLate('menuqr', other);
    expect(await isFine()).toBe(false);
    await rows(`update digests set status = 'sent' where id = $1`, [beside]);
    expect(await isFine()).toBe(true);

    // Its own queue is stuck: the server is the same, but nobody asks it.
    await rows(`update account_status set last_failure_at = last_failure_at - interval '31 minutes'`);
    expect(await isFine()).toBe(false);
  });

  it('an email that was given up: red when it was notify, green when it was the server', async () => {
    const worker = service.app.get(DigestWorker);
    const theirs = await addLate('wishora', first.customerId);
    smtp.silent = true;
    await expect(send(theirs)).rejects.toThrow('did not take or confirm');
    await worker.giveUp(theirs);
    expect(await rows('select status, error from digests')).toEqual([{ status: 'failed', error: 'mail-unreachable' }]);
    expect(await isFine()).toBe(true);
    await worker.giveUp(await addLate('wishora', first.customerId));
    expect(await isFine()).toBe(false);
  });

  describe('the nightly clean-up', () => {
    const DAY = 24 * HOUR;
    const cleanUp = () => service.app.get(RetentionWorker).cleanUp();
    const states = async (table: string) =>
      Object.fromEntries(
        (await rows(`select id, status, error from ${table}`)).map(({ id, status, error }) => [id, [status, error]]),
      );
    // The queue of pushes too stands still.
    beforeAll(async () => {
      await service.app.get<PgBoss>(BOSS).offWork(PUSH);
    });

    it.each([
      ['deliveries', PUSH, addPush, (id: string) => ({ deliveryIds: [id] })],
      ['digests', DIGEST, addDigest, (id: string) => ({ digestId: id })],
    ] as const)('gives up what waits in %s for more than a day without a job', async (table, queue, add, dataOf) => {
      const old = ago(DAY + MINUTE);
      const lost = await add('wishora', old);
      const lostWithReason = await add('wishora', old);
      await rows(`update ${table} set error = 'DOWN' where id = $1`, [lostWithReason]);
      const young = await add('wishora', ago(DAY - MINUTE));
      const waits = await add('wishora', old);
      await addJob(queue, first.customerId, dataOf(waits), { due: old });
      const triedAgain = await add('wishora', old);
      await addJob(queue, first.customerId, dataOf(triedAgain), { due: ago(-HOUR), created: old, state: 'retry' });
      const runs = await add('wishora', old);
      await addJob(queue, first.customerId, dataOf(runs), { due: old, state: 'active' });
      const done = await add('wishora', old);
      await addJob(queue, first.customerId, dataOf(done), { due: old, state: 'failed' });

      await cleanUp();
      expect(await states(table)).toEqual({
        [lost]: ['failed', 'gave-up'],
        [lostWithReason]: ['failed', 'DOWN'],
        [young]: ['pending', null],
        [waits]: ['pending', null],
        [triedAgain]: ['pending', null],
        [runs]: ['pending', null],
        [done]: ['failed', 'gave-up'],
      });
    });

    it('a lost email gives its news back, and the check says it once', async () => {
      const id = await addDigest('wishora', ago(DAY + MINUTE));
      await rows(
        `insert into email_addresses (app, recipient, email, digest_seq) values ('wishora', 'SECRET-ana', 'a@example.test', 1)`,
      );
      await cleanUp();
      expect(await states('digests')).toEqual({ [id]: ['failed', 'gave-up'] });
      expect(await rows('select digest_seq from email_addresses')).toEqual([{ digest_seq: '0' }]);
      expect(await isFine()).toBe(false);
      await rows(`update digests set updated_at = now() - interval '61 minutes'`);
      expect(await isFine()).toBe(true);
    });
  });
});
