import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DigestWorker } from '../src/email/digest.worker.js';
import { AppKey, call, eventually, FakeSmtp, type Harness, startService, WISHORA_TYPES } from './support/harness.js';

const texts = {
  subject: 'What is new',
  intro: 'You have not seen this yet:',
  open: 'Open Wishora',
  reason: 'You get this once a day at most.',
  unsubscribe: 'Stop these emails',
  unsubscribed: 'You will get no more of these emails.',
};
const EMAIL = {
  name: 'Wishora',
  url: 'https://wishora.example.test',
  inboxPath: '/notifications',
  templates: { en: texts, sq: { ...texts, subject: 'Çfarë ka të re' } },
};
const TYPES = {
  ...WISHORA_TYPES,
  email: EMAIL,
  types: WISHORA_TYPES.types.map((type) =>
    type.type === 'gift.reserved' || type.type === 'group.chat'
      ? { ...type, channels: { inApp: true, email: 'digest', push: type.type === 'gift.reserved' } }
      : type,
  ),
};

describe('the email digest', () => {
  let service: Harness;
  let smtp: FakeSmtp;
  let key: AppKey;
  let database: pg.Pool;

  const rows = async (sql: string, values: unknown[] = []) => (await database.query(sql, values)).rows;
  const address = (sub: string) => `${sub}@example.test`;
  const as = (sub: string, claims: Record<string, unknown> = {}) => key.sign({ sub, app: 'wishora', ...claims });
  // The person uses the app: notify learns their address and language.
  const visit = async (sub: string, locale = 'en', email: string | undefined = address(sub)) => {
    const answer = await call(service.url, 'GET', `/v1/me/notifications?locale=${locale}`, {
      notifyToken: await as(sub, { email }),
    });
    expect(answer.status).toBe(200);
    return answer.body;
  };
  const publish = async (sub: string, more: Record<string, unknown> = {}) => {
    const idempotencyKey = randomUUID();
    const answer = await call(service.url, 'POST', '/v1/events', {
      bearer: service.publisher('wishora'),
      body: {
        app: 'wishora',
        type: 'gift.reserved',
        href: '/events/e1?tab=gifts',
        params: { event: 'Ana <3 Bob' },
        recipients: [{ sub }],
        idempotencyKey,
        ...more,
      },
    });
    if (answer.status < 300) {
      await eventually(async () =>
        (await rows('select 1 from notifications where event_id = $1', [answer.body.eventId])).at(0),
      );
    }
    return answer;
  };
  const hoursLater = (sub: string, hours = 5) =>
    rows(
      `update notifications set updated_at = updated_at - make_interval(hours => $2),
         unread_since = unread_since - make_interval(hours => $2) where recipient = $1`,
      [sub, hours],
    );
  // A digest that waits for its turn: the mail server refuses the first try.
  const waiting = async (sub: string) => {
    smtp.refusals.push('451 try later');
    await sweep();
    return eventually(async () => {
      const [found] = await rows('select id from digests where recipient = $1', [sub]);
      return smtp.refusals.length === 0 && (found?.id as string | undefined);
    });
  };
  const nextDay = (sub: string) =>
    rows(`update email_addresses set digest_at = digest_at - interval '25 hours' where recipient = $1`, [sub]);
  const digests = (sub: string) =>
    rows('select status, error from digests where recipient = $1 order by created_at', [sub]);
  const sweep = () => service.app.get(DigestWorker).sweep();
  const settled = (sub: string, count = 1) =>
    eventually(async () => {
      const found = await digests(sub);
      return found.length === count && found.every((digest) => digest.status !== 'pending') && found;
    });
  const link = (source: string) => {
    const url = /^List-Unsubscribe: <([^>]+)>/m.exec(source.replace(/\n[ \t]+/g, ' '))?.[1];
    if (!url) throw new Error('No unsubscribe link');
    const { origin, pathname, search } = new URL(url);
    expect(origin).toBe('https://notify.example.test');
    return `${service.url}${pathname}${search}`;
  };
  const text = (source: string) =>
    source
      .replace(/=\n/g, '')
      .replace(/(=[0-9A-F]{2})+/g, (hex) => Buffer.from(hex.replaceAll('=', ''), 'hex').toString());

  beforeAll(async () => {
    smtp = await new FakeSmtp().start();
    service = await startService('all', undefined, undefined, smtp);
    key = await AppKey.create();
    database = new pg.Pool({ ...service.database.config });
    const bearer = service.publisher('wishora');
    expect((await call(service.url, 'PUT', '/v1/types', { bearer, body: TYPES })).status).toBe(200);
    await call(service.url, 'PUT', '/v1/keys', { bearer, body: { keys: [key.publicJwk] } });
  });

  afterAll(async () => {
    await database?.end();
    await service?.close();
    await smtp?.stop();
  });

  it('sends what is still unread after four hours, in the person’s language', async () => {
    await visit('ana', 'sq');
    await publish('ana');
    await sweep();
    expect(await digests('ana')).toEqual([]);

    await hoursLater('ana');
    await sweep();
    expect(await settled('ana')).toEqual([{ status: 'sent', error: null }]);
    const [mail] = smtp.to(address('ana'));
    const source = text(mail!.source);
    expect(mail!.from).toBe('mail@example.test');
    expect(source).toContain('From: Wishora <mail@example.test>');
    expect(source).toContain('List-Unsubscribe-Post: List-Unsubscribe=One-Click');
    // As plain text and as HTML, where a title can't become markup.
    expect(source).toContain('U rezervua një dhuratë për Ana <3 Bob');
    expect(source).toContain('U rezervua një dhuratë për Ana &lt;3 Bob');
    expect(source).toContain('https://wishora.example.test/events/e1?tab=gifts');
    expect(source).toContain('https://wishora.example.test/notifications');
  });

  it('sends one a day, and nothing twice', async () => {
    await visit('daily');
    await publish('daily');
    await hoursLater('daily');
    await Promise.all([sweep(), sweep(), sweep()]);
    await settled('daily');

    await publish('daily', { type: 'group.chat', params: { actor: 'Bob', group: 'Office' }, href: '/g/1/open' });
    await hoursLater('daily');
    await sweep();
    expect(await digests('daily')).toHaveLength(1);

    await nextDay('daily');
    await sweep();
    await settled('daily', 2);
    const second = text(smtp.to(address('daily'))[1]!.source);
    expect(second).toContain('Bob wrote in Office');
    expect(second).not.toContain('A gift was reserved');

    await nextDay('daily');
    await sweep();
    expect(await digests('daily')).toHaveLength(2);
  });

  it('sends nothing when it was read', async () => {
    await visit('reader');
    await publish('reader');
    await hoursLater('reader');
    await call(service.url, 'POST', '/v1/me/notifications/read', {
      notifyToken: await as('reader'),
      body: { all: true },
    });
    await sweep();
    expect(await digests('reader')).toEqual([]);
  });

  it('sends nothing older than the person’s address, and nothing without one', async () => {
    await publish('late');
    await publish('unconfirmed');
    await hoursLater('late');
    await hoursLater('unconfirmed');
    await visit('late');
    await visit('unconfirmed', 'en', undefined);
    await call(service.url, 'GET', '/v1/me/notifications', { notifyToken: await as('unconfirmed') });
    await sweep();
    expect(await digests('late')).toEqual([]);
    expect(await digests('unconfirmed')).toEqual([]);
  });

  it('sends nothing for a type or an event that does not allow it', async () => {
    await visit('quiet');
    await publish('quiet', { type: 'welcome', params: {}, collapseKey: 'welcome' });
    await publish('quiet', { channels: { email: false } });
    await hoursLater('quiet');
    await sweep();
    expect(await digests('quiet')).toEqual([]);
  });

  it('uses the newest address', async () => {
    await visit('moved', 'en', 'old@example.test');
    await visit('moved', 'en', 'new@example.test');
    await publish('moved');
    await hoursLater('moved');
    await sweep();
    await settled('moved');
    expect(smtp.to('old@example.test')).toEqual([]);
    expect(smtp.to('new@example.test')).toHaveLength(1);
  });

  it('stops with one click, without a login, and starts again from the settings', async () => {
    await visit('leaver');
    await publish('leaver');
    await hoursLater('leaver');
    await sweep();
    await settled('leaver');
    const url = link(smtp.to(address('leaver'))[0]!.source);
    const settings = async (body?: unknown) =>
      (
        await call(service.url, body ? 'PUT' : 'GET', '/v1/me/preferences', {
          notifyToken: await as('leaver'),
          body,
        })
      ).body;

    // Mail programs open links to check them: looking changes nothing.
    const page = await fetch(url);
    expect(page.status).toBe(200);
    expect(page.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(await page.text()).toContain('Stop these emails');
    expect(await settings()).toMatchObject({ email: true });

    const done = await fetch(url, { method: 'POST', body: new URLSearchParams({ 'List-Unsubscribe': 'One-Click' }) });
    expect(done.status).toBe(200);
    expect(await done.text()).toContain('You will get no more of these emails.');
    expect(await settings()).toMatchObject({ email: false });

    await nextDay('leaver');
    await publish('leaver');
    await hoursLater('leaver');
    await sweep();
    expect(await digests('leaver')).toHaveLength(1);

    expect(await settings({ email: true })).toMatchObject({ email: true });
    await sweep();
    await settled('leaver', 2);
  });

  it('refuses an unsubscribe link that was changed', async () => {
    await visit('victim');
    await publish('victim');
    await hoursLater('victim');
    await sweep();
    await settled('victim');
    const url = new URL(link(smtp.to(address('victim'))[0]!.source));
    const [, signature] = url.searchParams.get('t')!.split('.');
    const other = Buffer.from(JSON.stringify(['wishora', '', 'ana'])).toString('base64url');
    for (const t of [`${other}.${signature}`, `${other}.`, 'x', '']) {
      const changed = `${service.url}/v1/unsubscribe?t=${encodeURIComponent(t)}`;
      expect((await fetch(changed)).status).toBe(404);
      expect((await fetch(changed, { method: 'POST' })).status).toBe(404);
    }
  });

  it('tries again when the mail server fails, and sends one email', async () => {
    await visit('retry');
    await publish('retry');
    await hoursLater('retry');
    const digest = service.app.get(DigestWorker);
    // The queue waits a minute before it tries again; here it's done at once.
    const id = await waiting('retry');
    await digest.send(id);
    await digest.send(id);
    expect(await digests('retry')).toEqual([{ status: 'sent', error: null }]);
    expect(smtp.to(address('retry'))).toHaveLength(1);
  });

  it.each([
    ['read it', { path: 'notifications/read', method: 'POST', body: { all: true } }],
    ['turned emails off', { path: 'preferences', method: 'PUT', body: { email: false } }],
    [
      'turned off this type',
      { path: 'preferences', method: 'PUT', body: { types: { 'gift.reserved': { email: false } } } },
    ],
  ])('sends nothing to someone who %s before its turn', async (what, { path, method, body }) => {
    const sub = what.replaceAll(' ', '-');
    await visit(sub);
    await publish(sub);
    await hoursLater(sub);
    const id = await waiting(sub);
    await call(service.url, method, `/v1/me/${path}`, { notifyToken: await as(sub), body });
    await service.app.get(DigestWorker).send(id);
    expect(await digests(sub)).toEqual([{ status: 'skipped', error: null }]);
    expect(smtp.to(address(sub))).toEqual([]);
  });

  it('makes one digest when two sweeps meet', async () => {
    await visit('raced');
    await publish('raced');
    await hoursLater('raced');
    const other = await database.connect();
    await other.query(`begin; select 1 from email_addresses where recipient = 'raced' for update`);
    const sweeps = Promise.all([sweep(), sweep()]);
    // Both found the person and wait for the row.
    await eventually(
      async () =>
        (
          await rows(`select 1 from pg_stat_activity where wait_event_type = 'Lock' and query like '%digest_seq%'
          and datname = current_database()`)
        ).length === 2,
    );
    await other.query('commit');
    other.release();
    await sweeps;
    expect(await digests('raced')).toHaveLength(1);
    await settled('raced');
  });

  it('says it the next day when the mail server stayed down', async () => {
    await visit('outage');
    await publish('outage');
    await hoursLater('outage');
    const id = await waiting('outage');
    const digest = service.app.get(DigestWorker);
    await digest.giveUp(id);
    await digest.giveUp(id);
    expect(await digests('outage')).toEqual([{ status: 'failed', error: 'gave-up' }]);
    await sweep();
    expect(await digests('outage')).toHaveLength(1);

    await nextDay('outage');
    await sweep();
    await eventually(async () => smtp.to(address('outage')).length === 1);
  });

  it('leaves out what is a week old, also beside something new', async () => {
    await visit('back');
    await publish('back', { params: { event: 'Old party' } });
    await hoursLater('back', 24 * 8);
    await sweep();
    expect(await digests('back')).toEqual([]);

    await publish('back', { params: { event: 'New party' } });
    await hoursLater('back');
    await sweep();
    await settled('back');
    const source = text(smtp.to(address('back'))[0]!.source);
    expect(source).toContain('New party');
    expect(source).not.toContain('Old party');
  });

  it('counts a busy chat from its first unread message', async () => {
    const message = () =>
      publish('chatter', {
        type: 'group.chat',
        params: { actor: 'Bob', group: 'Office' },
        href: '/g/1',
        collapseKey: 'chat',
      });
    await visit('chatter');
    await message();
    await hoursLater('chatter', 3);
    await message();
    await sweep();
    expect(await digests('chatter')).toEqual([]);
    await hoursLater('chatter', 2);
    await message();
    await sweep();
    await settled('chatter');

    // Read, and new again: the wait starts over.
    await call(service.url, 'POST', '/v1/me/notifications/read', {
      notifyToken: await as('chatter'),
      body: { all: true },
    });
    await message();
    await nextDay('chatter');
    await sweep();
    expect(await digests('chatter')).toHaveLength(1);
  });

  it('keeps an address when it is the sender that is refused', async () => {
    await visit('fine');
    await publish('fine');
    await hoursLater('fine');
    smtp.refusals.push('550 5.1.8 <mail@example.test>: Sender address rejected');
    await sweep();
    await eventually(async () => smtp.refusals.length === 0 && (await digests('fine')).length === 1);
    expect(await rows(`select 1 from email_addresses where recipient = 'fine'`)).toHaveLength(1);
    expect(await digests('fine')).toEqual([{ status: 'pending', error: null }]);
  });

  it('forgets an address that does not exist', async () => {
    await visit('typo');
    await publish('typo');
    await hoursLater('typo');
    smtp.refusals.push('550 5.1.1 no such user');
    await sweep();
    expect(await settled('typo')).toEqual([{ status: 'failed', error: 'no-such-address' }]);
    expect(await rows(`select 1 from email_addresses where recipient = 'typo'`)).toEqual([]);
  });

  it('forgets everything about a deleted account', async () => {
    await visit('gone');
    await publish('gone');
    await hoursLater('gone');
    await sweep();
    await settled('gone');
    await call(service.url, 'PUT', '/v1/me/preferences', { notifyToken: await as('gone'), body: { email: false } });
    await call(service.url, 'DELETE', '/v1/recipients/gone', { bearer: service.publisher('wishora') });
    for (const table of ['email_addresses', 'preferences', 'digests']) {
      expect(await rows(`select 1 from ${table} where recipient = 'gone'`)).toEqual([]);
    }
  });

  it('refuses types it can’t email', async () => {
    const put = (body: unknown) =>
      call(service.url, 'PUT', '/v1/types', { bearer: service.publisher('termini'), body });
    const withEmail = (email: string) => ({
      ...WISHORA_TYPES,
      types: [{ ...WISHORA_TYPES.types[0], channels: { inApp: true, email, push: false } }],
    });
    expect(await put(withEmail('digest'))).toMatchObject({ status: 422, body: { code: 'email-not-set-up' } });
    expect(await put({ ...withEmail('immediate'), email: EMAIL })).toMatchObject({
      status: 422,
      body: { code: 'immediate-not-supported' },
    });
    expect(
      await put({ ...withEmail('digest'), email: { ...EMAIL, url: 'https://wishora.example.test/path' } }),
    ).toMatchObject({ status: 400 });
    expect(
      await put({
        ...WISHORA_TYPES,
        email: EMAIL,
        types: [{ ...WISHORA_TYPES.types[0], channels: { inApp: false, email: 'digest', push: false } }],
      }),
    ).toMatchObject({ status: 422, body: { code: 'digest-needs-in-app' } });
    expect(await publish('quiet', { channels: { inApp: false, email: 'digest' } })).toMatchObject({
      status: 422,
      body: { code: 'digest-needs-in-app' },
    });
    // Only the type asks for email: the event still goes out.
    const pushOnly = await call(service.url, 'POST', '/v1/events', {
      bearer: service.publisher('wishora'),
      body: {
        app: 'wishora',
        type: 'gift.reserved',
        href: '/',
        params: { event: 'Party' },
        recipients: [{ sub: 'quiet' }],
        idempotencyKey: randomUUID(),
        channels: { inApp: false },
      },
    });
    expect(pushOnly.status).toBe(202);
  });
});

describe('/v1/me/preferences', () => {
  let service: Harness;
  let key: AppKey;
  const settings = async (sub: string, body?: unknown) =>
    call(service.url, body ? 'PUT' : 'GET', '/v1/me/preferences', {
      notifyToken: await key.sign({ sub, app: 'wishora' }),
      body,
    });

  beforeAll(async () => {
    service = await startService('api');
    key = await AppKey.create();
    const bearer = service.publisher('wishora');
    await call(service.url, 'PUT', '/v1/types', { bearer, body: TYPES });
    await call(service.url, 'PUT', '/v1/keys', { bearer, body: { keys: [key.publicJwk] } });
  });
  afterAll(() => service?.close());

  it('starts with everything the app allows, and keeps what the person turns off', async () => {
    expect(await settings('new')).toMatchObject({
      status: 200,
      body: { email: true, push: true, types: { 'gift.reserved': { email: true }, 'group.chat': { email: true } } },
    });
    const changed = await settings('new', { push: false, types: { 'group.chat': { email: false } } });
    expect(changed.body).toMatchObject({
      email: true,
      push: false,
      types: { 'gift.reserved': { email: true }, 'group.chat': { email: false } },
    });
    expect((await settings('new')).body).toEqual(changed.body);
    expect((await settings('someone-else')).body).toMatchObject({ push: true });
  });

  it('refuses a type the app does not have', async () => {
    expect(await settings('new', { types: { nope: { email: false } } })).toMatchObject({
      status: 422,
      body: { code: 'unknown-type' },
    });
  });
});
