import { randomUUID } from 'node:crypto';
import tls from 'node:tls';
import { eq, sql } from 'drizzle-orm';
import type { PgBoss } from 'pg-boss';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountsService } from '../src/accounts/accounts.service.js';
import type { AccountChannel, AccountView, PutAccount } from '../src/admin/admin.contract.js';
import { AdminLog, type By } from '../src/admin-log/admin-log.service.js';
import type { CustomerId } from '../src/auth/scope.js';
import { AccountStatus } from '../src/channel-status/account-status.service.js';
import { ChannelTestWorker } from '../src/channel-tests/channel-tests.worker.js';
import type { Database } from '../src/db/database.js';
import { DATABASE } from '../src/db/db.module.js';
import { accounts as accountsTable, accountStatus, adminLog } from '../src/db/schema.js';
import { BOSS } from '../src/jobs/jobs.module.js';
import { seedCustomer } from './support/customers.js';
import {
  accountsOf,
  call,
  eventually,
  FakeExpo,
  FakeSmtp,
  type Harness,
  MAIL_LOGIN,
  PUBLIC_URL,
  startService,
} from './support/harness.js';
import { captureLogs } from './support/logs.js';
import { certificateFor, type FakeNetwork, fakeNetwork } from './support/network.js';

// As the platform runs it: admin asks, the worker tests.
describe('the tests an admin can start', () => {
  const OWNER = 'owner@example.test';
  let worker: Harness;
  let admin: Harness;
  let expo: FakeExpo;
  let smtp: FakeSmtp;
  let accounts: Awaited<ReturnType<typeof accountsOf>>;
  let ids: Record<AccountChannel, string>;
  let login: string;
  let database: Database;

  const signIn = (id: string, email?: string) => admin.zitadel.loginToken(id, { roles: ['notify:admin'], email });
  const customer = (id = accounts.customerId) => `/admin/api/customers/${id}`;
  const askAt = (path: string, bearer = login) =>
    call(admin.url, 'POST', `${path}/tests`, { bearer, origin: PUBLIC_URL, body: {} });
  const ask = (channel: AccountChannel, bearer = login) => askAt(`${customer()}/accounts/${ids[channel]}`, bearer);
  const look = (id: string, bearer = login) => call(admin.url, 'GET', `${customer()}/tests/${id}`, { bearer });
  const result = (id: string, bearer = login) =>
    eventually(async () => {
      const { status, body } = await look(id, bearer);
      expect(status).toBe(200);
      return body.state === 'done' && body;
    });
  // Asks for a test and waits for its answer.
  const run = async (channel: AccountChannel, bearer = login) => {
    const asked = await ask(channel, bearer);
    expect(asked).toStrictEqual({ status: 202, body: { id: expect.any(String) } });
    return { id: asked.body.id as string, ...(await result(asked.body.id, bearer)) };
  };
  const account = async (channel: AccountChannel): Promise<AccountView> => (await accounts.find(channel))!;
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
    accounts = await accountsOf(admin);
    login = await signIn('admin-1', OWNER);
    database = admin.app.get<Database>(DATABASE);
  });

  beforeEach(async () => {
    await accounts.saveMail(smtp);
    await accounts.savePush(expo.accessToken);
    ids = { email: (await account('email')).id, push: (await account('push')).id };
    for (const table of [adminLog, accountStatus]) await database.db.delete(table);
    await database.db.execute(sql`delete from pgboss.job where name = 'channel-test'`);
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
    expect(await account('email')).toMatchObject({ state: 'untested' });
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
    expect(await account('email')).toMatchObject({ state: 'working' });
  });

  it('reads an odd address as one, not as a list', async () => {
    const odd = '"a,b"@example.test';
    expect(await run('email', await signIn('admin-odd', odd))).toMatchObject({ code: null });
    expect(smtp.mails.map(({ to }) => to)).toEqual([odd]);
  });

  it('uses the account as it is now, and says why it is refused', async () => {
    smtp.login = { ...MAIL_LOGIN, password: 'another' };
    await accounts.saveMail(smtp, 'changed@example.test');
    const logs = captureLogs();
    expect(await run('email')).toMatchObject({ code: 'mail-login-refused' });
    expect(await account('email')).toMatchObject({ state: 'failing', failure: { code: 'mail-login-refused' } });
    expect(logs()).toContain('EAUTH, 535');
    expect(logs()).not.toContain(OWNER);
    expect(logs()).not.toContain(MAIL_LOGIN.password);
    smtp.login = MAIL_LOGIN;
    expect(await run('email')).toMatchObject({ code: null });
    expect(smtp.mails).toMatchObject([{ from: 'changed@example.test', to: OWNER }]);
    expect(await account('email')).toMatchObject({ state: 'working' });
  });

  it('does not call email failing when only the admin’s address does not exist', async () => {
    smtp.refusals.push('550 5.1.1 no such user');
    captureLogs();
    expect(await run('email')).toMatchObject({ code: 'no-such-address' });
    expect(await account('email')).toMatchObject({ state: 'untested', failure: null });
  });

  it('hangs up on a mail server that is slow at every step', async () => {
    const { id: logId } = await new AdminLog(database).add(database.db, {
      customerId: accounts.customerId,
      subject: 'Mail server',
      admin: { id: 'admin-1', email: OWNER, isOwner: true },
      action: 'tested',
      object: 'account',
      requestId: 'request-1',
    });
    const logs = captureLogs();
    smtp.slowMs = 60;
    const tests = worker.app.get(ChannelTestWorker);
    expect(
      await tests.test(
        { logId, customerId: accounts.customerId, accountId: ids.email },
        { answerMs: 5_000, totalMs: 150 },
      ),
    ).toBe('mail-unreachable');
    expect(logs()).toContain(`Test ${logId} of account ${ids.email} failed`);
    expect(await account('email')).toMatchObject({ state: 'failing', failure: { code: 'mail-unreachable' } });
    await eventually(async () => smtp.open === 0);
    expect(smtp.mails).toEqual([]);
  });

  it('says when the mail server took the mail but did not confirm it, and lets the account not rest', async () => {
    const { id: logId } = await run('email');
    captureLogs();
    smtp.confirms = false;
    const job = { logId, customerId: accounts.customerId, accountId: ids.email };
    try {
      expect(await worker.app.get(ChannelTestWorker).test(job, { answerMs: 5_000, totalMs: 150 })).toBe(
        'mail-unconfirmed',
      );
    } finally {
      smtp.confirms = true;
    }
    expect(await account('email')).toMatchObject({ state: 'failing', failure: { code: 'mail-unconfirmed' } });
    expect(await database.db.select({ until: accountStatus.restUntil }).from(accountStatus)).toEqual([{ until: null }]);
  });

  it('checks the Expo token without sending anything, also for an admin without an address', async () => {
    const bearer = await signIn('admin-no-address');
    expect(await run('push', bearer)).toMatchObject({ code: null });
    expect(await account('push')).toMatchObject({ state: 'working' });
    await accounts.savePush('fake-wrong-token');
    const logs = captureLogs();
    expect(await run('push', bearer)).toMatchObject({ code: 'AUTHENTICATION_ERROR' });
    expect(await account('push')).toMatchObject({ state: 'failing', failure: { code: 'AUTHENTICATION_ERROR' } });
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

  it('refuses an account whose secret cannot be opened', async () => {
    await database.db.update(accountsTable).set({ keyMark: '00000000' });
    await worker.app.get(AccountStatus).checkSecrets();
    for (const channel of ['email', 'push'] as const) {
      expect(await ask(channel)).toMatchObject({ status: 422, body: { code: 'unreadable' } });
    }
    expect(await jobs()).toEqual([]);
  });

  it.each(['email', 'push'] as const)('says so when the worker cannot open the secret of %s', async (channel) => {
    // The worker has not reported it yet, so asking is still allowed.
    await database.db.update(accountsTable).set({ keyMark: '00000000' });
    expect(await run(channel)).toMatchObject({ code: 'unreadable' });
    expect(smtp.mails).toEqual([]);
  });

  it('says so when the account is gone by the time the worker looks', async () => {
    vi.spyOn(worker.app.get(AccountsService), 'find').mockResolvedValue(undefined);
    for (const channel of ['email', 'push'] as const) expect(await run(channel)).toMatchObject({ code: 'channel-off' });
    expect(smtp.mails).toEqual([]);
  });

  describe('with a mail server whose name moves', () => {
    const HOST = 'smtp.example.test';
    const owner: By = { admin: { id: 'admin-1', email: OWNER, isOwner: true }, requestId: 'r' };
    const manager: By = { admin: { id: '77', email: 'ana@bistro.test', isOwner: false }, requestId: 'r' };
    // Every CA that is trusted without this test's.
    const trusted = tls.getCACertificates('default');
    let network: FakeNetwork;
    // Not over HTTP, which takes only the usual ports.
    const save = (by: By) =>
      admin.app.get(AccountsService).change(by, accounts.customerId, ids.email, {
        provider: 'smtp',
        name: 'Mail server',
        host: HOST,
        port: smtp.port,
        from: 'mail@example.test',
        ...MAIL_LOGIN,
      } as PutAccount);

    beforeEach(() => {
      network = fakeNetwork({ [HOST]: ['8.8.8.8'] });
      smtp.certificate = certificateFor(`DNS:${HOST}`);
      tls.setDefaultCACertificates([smtp.certificate.cert]);
    });

    afterEach(() => {
      smtp.certificate = null;
      tls.setDefaultCACertificates(trusted);
    });

    // The fake mail server is inside: at 127.0.0.1.
    it.each([
      ['a manager', manager],
      ['the owner', owner],
    ])('a name that turns private after saving is not connected to (saved by %s)', async (_who, by) => {
      await save(by);
      expect(await run('email')).toMatchObject({ code: null });
      expect(network.connections).toEqual(['8.8.8.8']);
      network.names[HOST] = ['127.0.0.1'];
      const opened = smtp.opened;
      const logs = captureLogs();
      expect(await run('email')).toMatchObject({ code: 'mail-address-private' });
      expect(await account('email')).toMatchObject({ state: 'failing', failure: { code: 'mail-address-private' } });
      expect(smtp.opened).toBe(opened);
      expect(network.connections).toEqual(['8.8.8.8']);
      expect(logs()).not.toContain('127.0.0.1');
    });

    it('the owner adds a private one, and it works', async () => {
      network.names[HOST] = ['127.0.0.1'];
      await save(owner);
      expect(await run('email')).toMatchObject({ code: null });
      expect(smtp.mails).toHaveLength(1);
    });

    it('it works once the owner saves a manager’s server again after its name became private', async () => {
      await save(manager);
      network.names[HOST] = ['127.0.0.1'];
      captureLogs();
      expect(await run('email')).toMatchObject({ code: 'mail-address-private' });
      await save(owner);
      expect(await account('email')).toMatchObject({ state: 'untested' });
      expect(await run('email')).toMatchObject({ code: null });
      expect(smtp.mails).toHaveLength(1);
    });
  });

  describe('of another customer', () => {
    let two: CustomerId;

    beforeAll(async () => {
      two = await seedCustomer(database, { name: 'Two', apps: [] });
    });

    // The message tells it from a route that doesn't exist.
    it('every test route answers 404 for another customer’s test', async () => {
      const { id } = await run('push');
      const before = await database.db.$count(adminLog);
      expect(await askAt(`${customer(two)}/accounts/${ids.push}`)).toMatchObject({
        status: 404,
        body: { code: 'not-found', message: 'There is no such account' },
      });
      expect(await call(admin.url, 'GET', `${customer(two)}/tests/${id}`, { bearer: login })).toMatchObject({
        status: 404,
        body: { code: 'not-found', message: 'There is no such test' },
      });
      expect(await database.db.$count(adminLog)).toBe(before);
    });

    it('the worker sends nothing with an account that is not that customer’s', async () => {
      const { id: logId } = await run('email');
      smtp.mails.length = 0;
      const tests = worker.app.get(ChannelTestWorker);
      expect(await tests.test({ logId, customerId: two, accountId: ids.email })).toBe('channel-off');
      expect(smtp.mails).toEqual([]);
    });
  });

  it('works while the customer is paused', async () => {
    await accounts.pause(true);
    try {
      expect(await run('email')).toMatchObject({ code: null });
    } finally {
      await accounts.pause(false);
    }
  });

  it('allows five in ten minutes, both channels together, for each admin', async () => {
    for (const channel of ['email', 'push', 'email', 'push', 'email'] as const) await run(channel);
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
    expect(entry).toMatchObject({
      id,
      adminId: 'admin-1',
      byTeam: true,
      adminEmail: OWNER,
      action: 'tested',
      object: 'account',
      customerId: accounts.customerId,
      subject: 'Mail server',
    });
    const [job] = await jobs();
    expect(job).toMatchObject({
      id,
      data: { logId: id, customerId: accounts.customerId, accountId: ids.email },
      retry_limit: 0,
      expire_seconds: 60,
    });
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
      await accounts.savePush('fake-other-token');
      const [saving] = await database.db.select().from(adminLog);
      expect(await look(saving!.id, await signIn('owner'))).toMatchObject({ status: 404 });
    });

    it('needs an id', async () => {
      expect(await look('no-uuid')).toMatchObject({ status: 400, body: { code: 'invalid-request' } });
    });

    it('is test-failed when the test itself broke', async () => {
      const logs = captureLogs();
      vi.spyOn(worker.app.get(AccountsService), 'pushOf').mockRejectedValue(new Error('broken'));
      expect(await run('push')).toMatchObject({ code: 'test-failed' });
      expect(logs()).toContain('broken');
      // pg-boss keeps the error for an hour, and any error can hold values.
      const [job] = await jobs();
      expect(job).toMatchObject({ state: 'failed', output: { message: 'test-failed' } });
      expect(JSON.stringify(job)).not.toContain('broken');
      expect(await account('push')).toMatchObject({ state: 'untested' });
    });

    it.each(['created', 'active', 'retry'])('is waiting while the job is %s', async (state) => {
      const { id } = await run('push');
      await database.db.execute(sql`update pgboss.job set state = ${state} where id = ${id}`);
      expect(await look(id)).toStrictEqual({ status: 200, body: { state: 'waiting' } });
    });
  });
});
