import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import pg from 'pg';
import type { PgBoss } from 'pg-boss';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PushWorker } from '../src/channels/push.worker.js';
import { FanOutWorker } from '../src/events/fan-out.worker.js';
import type { PushJob } from '../src/channels/push-queue.js';
import { BOSS, PUSH } from '../src/jobs/jobs.module.js';
import {
  accountsOf,
  AppKey,
  call,
  END_RESTS,
  eventually,
  FakeExpo,
  type Harness,
  startService,
  WISHORA_TYPES,
} from './support/harness.js';

describe('phone push', () => {
  let service: Harness;
  let expo: FakeExpo;
  let key: AppKey;
  let database: pg.Pool;

  const token = (name: string) => `ExponentPushToken[${name}]`;
  const rows = async (sql: string, values: unknown[] = []) => (await database.query(sql, values)).rows;
  const register = async (sub: string, name = sub, locale = 'en', id: string = randomUUID()) => {
    const answer = await call(service.url, 'PUT', `/v1/me/devices/${id}`, {
      notifyToken: await key.sign({ sub, app: 'wishora' }),
      body: { token: token(name), platform: 'android', locale },
    });
    expect(answer.status).toBe(204);
    return id;
  };
  const publish = (subs: string[], more: Record<string, unknown> = {}) =>
    call(service.url, 'POST', '/v1/events', {
      bearer: service.publisher('wishora'),
      body: {
        app: 'wishora',
        type: 'gift.reserved',
        href: '/events/e1',
        params: { event: 'Ana’s birthday' },
        recipients: subs.map((sub) => ({ sub })),
        idempotencyKey: randomUUID(),
        ...more,
      },
    });
  const delivery = async (sub: string) =>
    (await rows('select status, error, provider_id from deliveries where recipient = $1', [sub]))[0];
  const settled = (sub: string) =>
    eventually(async () => {
      const found = await delivery(sub);
      return found && found.status !== 'pending' ? found : undefined;
    });
  // Deliveries that wait, and their job, without the queue sending them.
  const waiting = async (subs: string[], more: Partial<PushJob> = {}): Promise<PushJob> => {
    const eventId = randomUUID();
    const made = await rows(
      `insert into deliveries (event_id, app, recipient, channel, token)
       select $1, app, recipient, 'push', token from devices where recipient = any($2) returning id`,
      [eventId, subs],
    );
    return {
      app: 'wishora',
      type: 'gift.reserved',
      href: '/events/e1',
      params: { event: 'E' },
      deliveryIds: made.map((row) => row.id),
      ...more,
    };
  };
  const worker = () => service.app.get(PushWorker);

  beforeAll(async () => {
    expo = await new FakeExpo().start();
    service = await startService('all', undefined, expo);
    key = await AppKey.create();
    database = new pg.Pool({ ...service.database.config });
    await call(service.url, 'PUT', '/v1/types', { bearer: service.publisher('wishora'), body: WISHORA_TYPES });
    await call(service.url, 'PUT', '/v1/keys', {
      bearer: service.publisher('wishora'),
      body: { keys: [key.publicJwk] },
    });
  });

  afterEach(async () => {
    expo.failures.length = 0;
    await database.query(END_RESTS);
  });

  afterAll(async () => {
    await database?.end();
    await service?.close();
    await expo?.stop();
  });

  it('sends each phone the push text in its language, with where to go', async () => {
    await register('ana', 'ana-1', 'en');
    await register('ana', 'ana-2', 'sq');
    await publish(['ana', 'no-phone']);
    await eventually(async () => expo.sentTo(token('ana-1')).length && expo.sentTo(token('ana-2')).length);

    const [notification] = await rows('select id from notifications where recipient = $1', ['ana']);
    expect(expo.sentTo(token('ana-1'))).toEqual([
      {
        to: token('ana-1'),
        title: 'A gift was reserved',
        body: 'For Ana’s birthday',
        sound: 'default',
        priority: 'high',
        data: { notificationId: notification.id, href: '/events/e1' },
        // A newer push about the same line replaces the older one.
        tag: notification.id,
        collapseId: notification.id,
      },
    ]);
    expect(expo.sentTo(token('ana-2'))[0]).toMatchObject({ title: 'U rezervua një dhuratë' });
    expect(await settled('ana')).toMatchObject({ status: 'sent', error: null });
  });

  it('sends nothing for a type or an event that does not allow push', async () => {
    await register('quiet');
    await publish(['quiet'], { type: 'group.chat', params: { actor: 'Ana', group: 'G' } });
    await publish(['quiet'], { channels: { push: false } });
    await eventually(async () => (await rows(`select 1 from notifications where recipient = 'quiet'`)).length === 2);
    expect(await delivery('quiet')).toBeUndefined();
  });

  it('sends nothing to someone who turned pushes off, for all or for this type', async () => {
    const off = { 'off-all': { push: false }, 'off-type': { types: { 'gift.reserved': { push: false } } } };
    for (const [sub, body] of Object.entries(off)) {
      await register(sub);
      const notifyToken = await key.sign({ sub, app: 'wishora' });
      await call(service.url, 'PUT', '/v1/me/preferences', { notifyToken, body });
    }
    await register('still-on');
    await publish(['off-all', 'off-type', 'still-on']);
    await settled('still-on');
    expect(await delivery('off-all')).toBeUndefined();
    expect(await delivery('off-type')).toBeUndefined();
  });

  it.each([true, false])('pushes once when the same fan-out runs twice (in the bell: %s)', async (inApp) => {
    const name = `twice-${inApp}`;
    await register(name);
    const job = {
      eventId: randomUUID(),
      eventSeq: 1,
      app: 'wishora',
      tenant: '',
      type: 'gift.reserved',
      recipients: [name],
      href: '/events/e1',
      params: { event: 'E' },
      collapseKey: null,
      once: false,
      channels: { inApp, push: true, digest: false },
    };
    const fanOut = service.app.get(FanOutWorker);
    await Promise.all([fanOut.fanOut(job), fanOut.fanOut(job)]);
    await fanOut.fanOut(job);
    await settled(name);
    expect(await rows('select 1 from deliveries where recipient = $1', [name])).toHaveLength(1);
    expect(expo.sentTo(token(name))).toHaveLength(1);
  });

  it('pushes without a line in the bell when the event says so', async () => {
    await register('push-only');
    await publish(['push-only'], { channels: { inApp: false } });
    expect(await settled('push-only')).toMatchObject({ status: 'sent' });
    // The event's own id hides a repeat, as the notification's id does.
    const [{ event_id: eventId }] = await rows(`select event_id from deliveries where recipient = 'push-only'`);
    expect(expo.sentTo(token('push-only'))[0]).toMatchObject({
      data: { href: '/events/e1' },
      tag: eventId,
      collapseId: eventId,
    });
    expect(await rows(`select 1 from notifications where recipient = 'push-only'`)).toEqual([]);
  });

  it('refuses "once" without the bell, where the "once" is remembered', async () => {
    const types = structuredClone(WISHORA_TYPES);
    const gift = types.types.find((type) => type.type === 'gift.reserved') as Record<string, unknown>;
    Object.assign(gift, { type: 'gift.once', once: true });
    await call(service.url, 'PUT', '/v1/types', {
      bearer: service.publisher('wishora'),
      body: { ...types, types: [...WISHORA_TYPES.types, gift] },
    });
    const answer = await publish(['x'], { type: 'gift.once', collapseKey: 'k', channels: { inApp: false } });
    expect(answer).toMatchObject({ status: 422, body: { code: 'once-needs-in-app' } });
  });

  it('sends 100 messages at most in one request', async () => {
    const people = Array.from({ length: 130 }, (_, i) => `crowd-${i}`);
    await database.query(
      `insert into devices (app, id, recipient, token, platform)
       select 'wishora', gen_random_uuid(), name, 'ExponentPushToken[' || name || ']', 'ios' from unnest($1::text[]) name`,
      [people],
    );
    const before = expo.requests.length;
    await publish(people);
    await eventually(async () => people.every((name) => expo.sentTo(token(name)).length === 1));
    expect(
      expo.requests
        .slice(before)
        .map((request) => request.length)
        .sort((a, b) => a - b),
    ).toEqual([30, 100]);
    // A job holds what it needs, not everybody the event was for.
    const [job] = await rows(
      `select data from pgboss.job where name = 'push' and jsonb_array_length(data->'deliveryIds') = 100`,
    );
    expect(Object.keys(job.data).sort()).toEqual(['app', 'deliveryIds', 'href', 'params', 'type']);
  });

  it('forgets a phone that Expo no longer knows', async () => {
    await register('uninstalled');
    expo.ticketErrors.set(token('uninstalled'), 'DeviceNotRegistered');
    await publish(['uninstalled']);
    expect(await settled('uninstalled')).toMatchObject({ status: 'failed', error: 'DeviceNotRegistered' });
    // In a step of its own, right after.
    await eventually(async () => !(await rows(`select 1 from devices where recipient = 'uninstalled'`)).length);
  });

  it('keeps one bad token from stopping everyone else’s push', async () => {
    const people = ['mix-1', 'mix-2', 'mix-3', 'mix-4', 'mix-5'];
    for (const name of people) await register(name);
    expo.poison.add(token('mix-3'));
    await worker().send(await waiting(people));
    for (const name of people) expect((await delivery(name)).status).toBe('sent');
  });

  it.each([429, 500, 503])('tries again after %s, and sends each push once', async (status) => {
    const name = `retry-${status}`;
    await register(name);
    const job = await waiting([name]);
    expo.failures.push({ status, code: 'TRY_LATER' });
    await expect(worker().send(job)).rejects.toThrow(/Expo/);
    expect((await delivery(name)).status).toBe('pending');
    await database.query(END_RESTS);
    await worker().send(job);
    await worker().send(job);
    expect(await delivery(name)).toMatchObject({ status: 'sent' });
    // The failed request, then the one that worked.
    expect(expo.sentTo(token(name))).toHaveLength(2);
  });

  it('gives up at once when Expo refuses the request itself', async () => {
    await register('refused');
    expo.failures.push({ status: 401, code: 'UNAUTHORIZED' });
    await worker().send(await waiting(['refused']));
    expect(await delivery('refused')).toMatchObject({ status: 'failed', error: 'UNAUTHORIZED' });
  });

  it('never sends one person’s push to the next person on the phone', async () => {
    const id = await register('before', 'handed-on');
    const job = await waiting(['before']);
    await register('after', 'handed-on', 'en', id);
    await worker().send(job);
    expect(expo.sentTo(token('handed-on'))).toEqual([]);
    expect((await delivery('before')).status).toBe('skipped');
  });

  it('does not push a notification that was deleted meanwhile', async () => {
    await register('late');
    const job = await waiting(['late']);
    await database.query(`update deliveries set notification_id = gen_random_uuid() where recipient = 'late'`);
    await worker().send(job);
    expect(expo.sentTo(token('late'))).toEqual([]);
    expect((await delivery('late')).status).toBe('skipped');
  });

  it('never lets an older push replace a newer one', async () => {
    await register('order');
    const job = await waiting(['order']);
    // Meanwhile a newer event took over the same line in the bell.
    await database.query(
      `with line as (
         insert into notifications (event_id, event_seq, app, recipient, type, href, params, collapse_key)
         values (gen_random_uuid(), 2, 'wishora', 'order', 'gift.reserved', '/newer', '{}', 'k') returning id)
       update deliveries set notification_id = line.id from line where recipient = 'order'`,
    );
    await worker().send(job);
    expect(expo.sentTo(token('order'))).toEqual([]);
    expect((await delivery('order')).status).toBe('skipped');
  });

  it('does not send a push that waited for hours', async () => {
    await register('stale');
    const job = await waiting(['stale']);
    await database.query(`update deliveries set created_at = now() - interval '2 hours' where recipient = 'stale'`);
    await worker().send(job);
    expect(expo.sentTo(token('stale'))).toEqual([]);
    expect((await delivery('stale')).status).toBe('skipped');
  });

  it('says so when the retries run out, and marks the push failed', async () => {
    await register('gave-up');
    const logged = vi.spyOn(Logger.prototype, 'error');
    expo.failures.push({ status: 503, code: 'DOWN' });
    await service.app.get<PgBoss>(BOSS).send(PUSH, await waiting(['gave-up']), { retryLimit: 0 });
    expect(await settled('gave-up')).toMatchObject({ status: 'failed', error: 'DOWN' });
    expect(logged).toHaveBeenCalledWith(expect.stringMatching(/Gave up on 1 push.*gift\.reserved.*wishora/));
    logged.mockRestore();
  });

  it('says why a try failed while it is still tried, until it works', async () => {
    await register('trying-1');
    await register('trying-2');
    const job = await waiting(['trying-1', 'trying-2']);
    expo.failures.push({ status: 503, code: 'DOWN' });
    await expect(worker().send(job)).rejects.toThrow(/Expo/);
    for (const sub of ['trying-1', 'trying-2']) {
      expect(await delivery(sub)).toMatchObject({ status: 'pending', error: 'DOWN' });
    }
    // Meanwhile this one has no phone any more: it isn't a failure.
    await database.query(`delete from devices where recipient = 'trying-2'`);
    await database.query(END_RESTS);
    await worker().send(job);
    expect(await delivery('trying-1')).toMatchObject({ status: 'sent', error: null });
    expect(await delivery('trying-2')).toMatchObject({ status: 'skipped', error: null });
  });

  it('keeps why the first try failed, also when the retries run out', async () => {
    await register('first-reason');
    const job = await waiting(['first-reason']);
    expo.failures.push({ status: 503, code: 'DOWN' }, { status: 429, code: 'TOO_MANY_REQUESTS' });
    await expect(worker().send(job)).rejects.toThrow('DOWN');
    await database.query(END_RESTS);
    const logged = [vi.spyOn(Logger.prototype, 'error'), vi.spyOn(Logger.prototype, 'warn')];
    for (const spy of logged) spy.mockImplementation(() => {});
    await service.app.get<PgBoss>(BOSS).send(PUSH, job, { retryLimit: 0 });
    expect(await settled('first-reason')).toMatchObject({ status: 'failed', error: 'DOWN' });
    expect(JSON.stringify(logged[1]!.mock.calls)).toContain('TOO_MANY_REQUESTS');
    for (const spy of logged) spy.mockRestore();
  });

  it('says only that it gave up when no try had a code', async () => {
    await register('no-code');
    const logged = [vi.spyOn(Logger.prototype, 'error'), vi.spyOn(Logger.prototype, 'warn')];
    for (const spy of logged) spy.mockImplementation(() => {});
    const job = await waiting(['no-code']);
    const broken = vi.spyOn(worker(), 'send').mockRejectedValueOnce(new Error('broken'));
    await service.app.get<PgBoss>(BOSS).send(PUSH, job, { retryLimit: 0 });
    expect(await settled('no-code')).toMatchObject({ status: 'failed', error: 'gave-up' });
    for (const spy of [...logged, broken]) spy.mockRestore();
  });

  it('uses a token changed on the page without a restart', async () => {
    const accounts = await accountsOf(service);
    for (const sub of ['token-wrong', 'token-right']) await register(sub);
    const logged = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    await accounts.savePush('fake-wrong-token');
    await publish(['token-wrong']);
    expect(await settled('token-wrong')).toMatchObject({ status: 'failed', error: 'AUTHENTICATION_ERROR' });
    await eventually(async () => logged.mock.calls.length);
    logged.mockRestore();
    await accounts.savePush(expo.accessToken);
    await publish(['token-right']);
    expect(await settled('token-right')).toMatchObject({ status: 'sent' });
  });

  it('warns about a type that has no push text', async () => {
    await register('no-text');
    const logged = vi.spyOn(Logger.prototype, 'warn');
    await worker().send(await waiting(['no-text'], { type: 'welcome', params: {} }));
    expect((await delivery('no-text')).status).toBe('skipped');
    expect(logged).toHaveBeenCalledWith(expect.stringMatching(/welcome.*wishora.*no push text/));
    logged.mockRestore();
  });

  it('remembers what was sent even when removing a dead phone fails', async () => {
    await register('kept-ok');
    await register('kept-dead');
    expo.ticketErrors.set(token('kept-dead'), 'DeviceNotRegistered');
    const job = await waiting(['kept-ok', 'kept-dead']);
    await database.query(`
      create function refuse() returns trigger language plpgsql as $$ begin raise exception 'refused'; end $$;
      create trigger refuse before delete on devices for each row execute function refuse()`);
    try {
      await expect(worker().send(job)).rejects.toThrow();
    } finally {
      await database.query('drop trigger refuse on devices; drop function refuse()');
    }
    await worker().send(job);
    expect(expo.sentTo(token('kept-ok'))).toHaveLength(1);
  });

  it('reads the receipts 15 minutes later', async () => {
    const people = ['r-ok', 'r-gone', 'r-moved', 'r-again', 'r-big', 'r-none', 'r-young'];
    const ids = new Map<string, string>();
    for (const name of people) ids.set(name, await register(name));
    await worker().send(await waiting(people, { href: '/receipts' }));
    await database.query(
      `update deliveries set updated_at = now() - interval '16 minutes' where recipient like 'r-%' and recipient <> 'r-young'`,
    );
    const receipt = (name: string, value: Record<string, unknown>) =>
      expo.receipts.set(`ticket-${token(name)}-/receipts`, value);
    const failed = (error: string) => ({ status: 'error', message: 'no', details: { error } });
    receipt('r-ok', { status: 'ok' });
    receipt('r-young', { status: 'ok' });
    receipt('r-gone', failed('DeviceNotRegistered'));
    receipt('r-moved', failed('DeviceNotRegistered'));
    receipt('r-again', failed('DeviceNotRegistered'));
    receipt('r-big', failed('MessageTooBig'));
    // Since the push, this phone got a new token: only the old one is dead.
    await register('r-moved', 'r-moved-new', 'en', ids.get('r-moved'));
    // And this one registered the same token again, so it is alive.
    await register('r-again', 'r-again', 'en', ids.get('r-again'));

    await worker().checkReceipts();

    expect(await delivery('r-ok')).toMatchObject({ status: 'delivered' });
    expect(await delivery('r-gone')).toMatchObject({ status: 'failed', error: 'DeviceNotRegistered' });
    expect(await delivery('r-big')).toMatchObject({ status: 'failed', error: 'MessageTooBig' });
    expect(await delivery('r-none')).toMatchObject({ status: 'sent' });
    expect(await delivery('r-young')).toMatchObject({ status: 'sent' });
    const left = await rows(`select recipient from devices where recipient like 'r-%' order by recipient`);
    expect(left.map((row) => row.recipient)).toEqual(['r-again', 'r-big', 'r-moved', 'r-none', 'r-ok', 'r-young']);
  });

  it('forgets what was sent to a deleted account', async () => {
    await register('deleted');
    await publish(['deleted']);
    await settled('deleted');
    await call(service.url, 'DELETE', '/v1/recipients/deleted', { bearer: service.publisher('wishora') });
    expect(await delivery('deleted')).toBeUndefined();
  });
});

describe('without a push account', () => {
  it('fills the bell and sends no push', async () => {
    const service = await startService();
    const database = new pg.Client({ ...service.database.config });
    await database.connect();
    try {
      await call(service.url, 'PUT', '/v1/types', { bearer: service.publisher('wishora'), body: WISHORA_TYPES });
      await database.query(
        `insert into devices (app, id, recipient, token, platform) values ('wishora', gen_random_uuid(), 'ana', 'ExponentPushToken[a]', 'ios')`,
      );
      await call(service.url, 'POST', '/v1/events', {
        bearer: service.publisher('wishora'),
        body: {
          app: 'wishora',
          type: 'gift.reserved',
          href: '/',
          params: { event: 'E' },
          recipients: [{ sub: 'ana' }],
          idempotencyKey: 'off',
        },
      });
      await eventually(async () => (await database.query('select 1 from notifications')).rows.length);
      expect((await database.query('select 1 from deliveries')).rows).toEqual([]);
    } finally {
      await database.end();
      await service.close();
    }
  });
});

describe('while pushes are off', () => {
  let service: Harness;
  let expo: FakeExpo;
  let database: pg.Pool;
  let accounts: Awaited<ReturnType<typeof accountsOf>>;

  const rows = async (sql: string, values: unknown[] = []) => (await database.query(sql, values)).rows;
  const deliveries = () => rows('select status, error from deliveries');
  const worker = () => service.app.get(PushWorker);
  const fanOut = (target = service) =>
    target.app.get(FanOutWorker).fanOut({
      eventId: randomUUID(),
      eventSeq: 1,
      app: 'wishora',
      tenant: '',
      type: 'gift.reserved',
      recipients: ['ana'],
      href: '/',
      params: { event: 'E' },
      collapseKey: null,
      once: false,
      channels: { inApp: true, push: true, digest: false },
    });
  // A push whose turn comes when the test says so.
  const waiting = async (): Promise<PushJob> => {
    const [{ id }] = await rows(
      `insert into deliveries (event_id, app, recipient, channel, token)
       values (gen_random_uuid(), 'wishora', 'ana', 'push', 'ExponentPushToken[a]') returning id`,
    );
    return { app: 'wishora', type: 'gift.reserved', href: '/', params: { event: 'E' }, deliveryIds: [id] };
  };
  const off = [
    ['off', () => accounts.switchOff('push')],
    ['unreadable', () => rows(`update accounts set key_mark = '00000000'`)],
    ['paused', () => accounts.pause(true)],
  ] as const;
  const turnOn = async () => {
    await accounts.pause(false);
    await accounts.savePush(expo.accessToken);
  };

  beforeAll(async () => {
    expo = await new FakeExpo().start();
    service = await startService('all', undefined, expo);
    database = new pg.Pool({ ...service.database.config });
    accounts = await accountsOf(service);
    await call(service.url, 'PUT', '/v1/types', { bearer: service.publisher('wishora'), body: WISHORA_TYPES });
    await rows(
      `insert into devices (app, id, recipient, token, platform) values ('wishora', gen_random_uuid(), 'ana', 'ExponentPushToken[a]', 'ios')`,
    );
  });

  beforeEach(async () => {
    await rows('truncate deliveries');
    await rows(END_RESTS);
    expo.requests.length = 0;
    expo.failures.length = 0;
    await turnOn();
  });

  afterAll(async () => {
    await database?.end();
    await service?.close();
    await expo?.stop();
  });

  it.each(off)('makes none for an event (%s), and again once they are on', async (_state, turnOff) => {
    await turnOff();
    await fanOut();
    expect(await deliveries()).toEqual([]);
    await turnOn();
    await fanOut();
    await eventually(async () => (await deliveries())[0]?.status === 'sent');
    expect(expo.requests).toHaveLength(1);
  });

  it.each(off)('skips one that waits (%s), also after a failed try', async (_state, turnOff) => {
    const job = await waiting();
    expo.failures.push({ status: 503, code: 'DOWN' });
    await expect(worker().send(job)).rejects.toThrow('DOWN');
    expect(await deliveries()).toEqual([{ status: 'pending', error: 'DOWN' }]);
    await turnOff();
    await worker().send(job);
    expect(await deliveries()).toEqual([{ status: 'skipped', error: null }]);
    await turnOn();
    await rows(END_RESTS);
    await worker().send(job);
    expect(expo.requests).toHaveLength(1);
  });

  // What was sent has a result, whatever the app sends with now.
  it.each([off[0], off[2]])('still asks for the receipts of what was sent (%s)', async (_state, turnOff) => {
    await worker().send(await waiting());
    await rows(`update deliveries set updated_at = now() - interval '16 minutes'`);
    expo.receipts.set('ticket-ExponentPushToken[a]-/', { status: 'ok' });
    await turnOff();
    await worker().checkReceipts();
    expect(await deliveries()).toEqual([{ status: 'delivered', error: null }]);
  });

  // With one connection for everything, a second one inside the event's
  // transaction would never come.
  it('needs no second connection to ask for the token', async () => {
    const small = await startService('worker', service.database, expo, undefined, {
      database: { ...service.database.config, poolMax: 1 },
    });
    try {
      await fanOut(small);
      await eventually(async () => (await deliveries())[0]?.status === 'sent');
    } finally {
      await small.close();
    }
  });
});
