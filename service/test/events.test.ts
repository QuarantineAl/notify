import { Logger } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppKey, call, eventually, type Harness, startService, WISHORA_TYPES } from './support/harness.js';

describe('POST /v1/events', () => {
  let service: Harness;
  let key: AppKey;
  let n = 0;

  const event = (overrides: Record<string, unknown> = {}) => ({
    app: 'wishora',
    type: 'group.chat',
    recipients: [{ sub: 'ana' }, { sub: 'ben' }],
    idempotencyKey: `group.chat:g1:${++n}`,
    href: '/secret-santa/groups/g1/open?tab=chat',
    params: { actor: 'Ana', group: 'Office Santa' },
    ...overrides,
  });
  const publish = (body: unknown, app: 'wishora' | 'termini' = 'wishora') =>
    call(service.url, 'POST', '/v1/events', { bearer: service.publisher(app), body });
  const tokenFor = (sub: string, tenant: string | null = null) => key.sign({ sub, app: 'wishora', tenant });
  const list = async (sub: string, tenant: string | null = null) =>
    (await call(service.url, 'GET', '/v1/me/notifications', { notifyToken: await tokenFor(sub, tenant) })).body;
  const unread = async (sub: string) =>
    (await call(service.url, 'GET', '/v1/me/count', { notifyToken: await tokenFor(sub) })).body.unread as number;

  beforeAll(async () => {
    service = await startService();
    key = await AppKey.create();
    await call(service.url, 'PUT', '/v1/types', { bearer: service.publisher('wishora'), body: WISHORA_TYPES });
    await call(service.url, 'PUT', '/v1/keys', {
      bearer: service.publisher('wishora'),
      body: { keys: [key.publicJwk] },
    });
  });

  afterAll(async () => {
    await service?.close();
  });

  it('accepts an event and gives each recipient a notification', async () => {
    const response = await publish(event({ recipients: [{ sub: 'p1' }, { sub: 'p2' }, { sub: 'p1' }] }));
    expect(response.status).toBe(202);
    expect(response.body).toMatchObject({ duplicate: false });
    const page = await eventually(async () => {
      const body = await list('p1');
      return body.items.length ? body : undefined;
    });
    expect(page.items).toEqual([
      expect.objectContaining({
        type: 'group.chat',
        title: 'Ana wrote in Office Santa',
        href: '/secret-santa/groups/g1/open?tab=chat',
        read: false,
      }),
    ]);
    expect(await eventually(async () => (await unread('p2')) === 1)).toBe(true);
  });

  // `termini` sends its types only in a later test.
  it('asks an app to try again until it has sent its types, without an error in the log', async () => {
    const logged = (['error', 'warn'] as const).map((level) =>
      vi.spyOn(Logger.prototype, level).mockImplementation(() => {}),
    );
    const early = event({ app: 'termini', recipients: [{ sub: 'early' }] });
    const answer = await publish(early, 'termini');
    const lines = logged.flatMap((spy) => spy.mock.calls);
    vi.restoreAllMocks();
    expect(answer).toMatchObject({ status: 503, body: { statusCode: 503, code: 'no-types-yet' } });
    expect(lines).toEqual([]);

    await call(service.url, 'PUT', '/v1/types', { bearer: service.publisher('termini'), body: WISHORA_TYPES });
    expect(await publish(early, 'termini')).toMatchObject({ status: 202, body: { duplicate: false } });
    // One that isn't among them stays wrong, however often it is sent.
    expect(await publish(event({ app: 'termini', type: 'nope' }), 'termini')).toMatchObject({
      status: 422,
      body: { code: 'unknown-type' },
    });
  });

  it('lands the same idempotency key once', async () => {
    const body = event({ recipients: [{ sub: 'once-ana' }] });
    expect((await publish(body)).body.duplicate).toBe(false);
    expect((await publish(body)).body).toEqual({ eventId: null, duplicate: true });
    await eventually(async () => (await unread('once-ana')) === 1);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(await unread('once-ana')).toBe(1);
  });

  it('keeps idempotency keys per app', async () => {
    await call(service.url, 'PUT', '/v1/types', { bearer: service.publisher('termini'), body: WISHORA_TYPES });
    const body = event();
    expect((await publish(body)).body.duplicate).toBe(false);
    expect((await publish({ ...body, app: 'termini' }, 'termini')).body.duplicate).toBe(false);
  });

  it('refuses an event for another app', async () => {
    expect(await publish(event({ app: 'termini' }))).toMatchObject({ status: 403, body: { code: 'app-mismatch' } });
  });

  it('refuses an unknown type', async () => {
    expect(await publish(event({ type: 'nope' }))).toMatchObject({ status: 422, body: { code: 'unknown-type' } });
  });

  it('refuses params the type does not declare, so no personal data slips in', async () => {
    const response = await publish(event({ params: { actor: 'Ana', group: 'G', email: 'ana@example.com' } }));
    expect(response).toMatchObject({ status: 422, body: { code: 'invalid-params' } });
  });

  it('refuses an href that leaves the app', async () => {
    for (const href of [
      '//evil.example',
      'https://evil.example/',
      '/\\evil.example',
      '/\t/evil.example/x',
      '/\n/evil',
      '/\r\\evil',
    ]) {
      expect((await publish(event({ href }))).status, JSON.stringify(href)).toBe(400);
    }
    expect((await publish(event({ href: '/a/b?tab=chat#top' }))).status).toBe(202);
  });

  it('refuses contacts until email exists', async () => {
    const response = await publish(event({ recipients: [{ contact: { email: 'guest@example.com' } }] }));
    expect(response).toMatchObject({ status: 422, body: { code: 'contacts-not-supported' } });
  });

  it('collapses events with the same key into one line, back to unread and to the top', async () => {
    await publish(
      event({ recipients: [{ sub: 'c1' }], collapseKey: 'group.chat:g1', params: { actor: 'Ana', group: 'G' } }),
    );
    await eventually(async () => (await unread('c1')) === 1);
    await publish(event({ recipients: [{ sub: 'c1' }], type: 'welcome', params: {}, collapseKey: 'w' }));
    await eventually(async () => (await unread('c1')) === 2);
    await call(service.url, 'POST', '/v1/me/notifications/read', {
      notifyToken: await tokenFor('c1'),
      body: { all: true },
    });
    await publish(
      event({ recipients: [{ sub: 'c1' }], collapseKey: 'group.chat:g1', params: { actor: 'Ben', group: 'G' } }),
    );
    const page = await eventually(async () => {
      const body = await list('c1');
      return body.items[0]?.title === 'Ben wrote in G' ? body : undefined;
    });
    expect(page.items).toHaveLength(2);
    expect(page.items[0]).toMatchObject({ title: 'Ben wrote in G', read: false });
    expect(page.items[1]).toMatchObject({ title: 'Welcome', read: true });
  });

  it('keeps collapse keys per recipient and tenant', async () => {
    await publish(event({ recipients: [{ sub: 'k1' }, { sub: 'k2' }], collapseKey: 'same' }));
    await publish(event({ recipients: [{ sub: 'k1' }], tenant: 'salon', collapseKey: 'same' }));
    await eventually(async () => (await unread('k2')) === 1);
    await eventually(async () => (await list('k1', 'salon')).items.length === 1);
    expect((await list('k1')).items).toHaveLength(1);
  });

  it('sends a one-time type once per recipient and key, ever', async () => {
    await publish(event({ type: 'welcome', params: {}, recipients: [{ sub: 'w1' }], collapseKey: 'welcome' }));
    await eventually(async () => (await unread('w1')) === 1);
    await call(service.url, 'POST', '/v1/me/notifications/read', {
      notifyToken: await tokenFor('w1'),
      body: { all: true },
    });
    await publish(
      event({ type: 'welcome', params: {}, recipients: [{ sub: 'w1' }, { sub: 'w2' }], collapseKey: 'welcome' }),
    );
    await eventually(async () => (await unread('w2')) === 1);
    expect(await unread('w1')).toBe(0);
    expect((await list('w1')).items).toHaveLength(1);
  });

  it('needs a collapse key for a one-time type', async () => {
    const response = await publish(event({ type: 'welcome', params: {} }));
    expect(response).toMatchObject({ status: 422, body: { code: 'collapse-key-needed' } });
  });

  it('adds nothing to the bell for a type or event without in-app', async () => {
    expect((await publish(event({ type: 'silent', params: {}, recipients: [{ sub: 's1' }] }))).status).toBe(202);
    expect((await publish(event({ recipients: [{ sub: 's1' }], channels: { inApp: false } }))).status).toBe(202);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(await unread('s1')).toBe(0);
  });

  it('fans one event out to thousands in one job', async () => {
    const recipients = Array.from({ length: 2_500 }, (_, i) => ({ sub: `many-${i}` }));
    expect((await publish(event({ recipients }))).status).toBe(202);
    await eventually(async () => (await unread('many-2499')) === 1, 15_000);
    expect(await unread('many-0')).toBe(1);
  });

  it('forgets a person when the app deletes the account', async () => {
    await publish(event({ recipients: [{ sub: 'gone' }] }));
    await eventually(async () => (await unread('gone')) === 1);
    const response = await call(service.url, 'DELETE', '/v1/recipients/gone', { bearer: service.publisher('wishora') });
    expect(response.status).toBe(204);
    expect(await unread('gone')).toBe(0);
  });

  describe('POST /v1/notifications/delete', () => {
    const chat = (group: string, actor: string, to: string) =>
      publish(
        event({
          href: `/secret-santa/groups/${group}/open?tab=chat`,
          params: { actor, group: 'Office' },
          recipients: [{ sub: to }],
        }),
      );
    const remove = (body: unknown, app: 'wishora' | 'termini' = 'wishora') =>
      call(service.url, 'POST', '/v1/notifications/delete', { bearer: service.publisher(app), body });

    it('deletes what names someone in one place, for everyone, and nothing else', async () => {
      await chat('d1', 'Irina', 'd-ana');
      await chat('d1', 'Irina', 'd-ben');
      await chat('d1', 'John', 'd-ana');
      await chat('d12', 'Irina', 'd-ana');
      await eventually(async () => (await unread('d-ana')) === 3 && (await unread('d-ben')) === 1);

      const irina = { hrefPrefix: '/secret-santa/groups/d1/', params: { actor: 'Irina' } };
      expect(await remove(irina, 'termini')).toMatchObject({ status: 200, body: { deleted: 0 } });
      expect(await remove(irina)).toMatchObject({ status: 200, body: { deleted: 2 } });
      expect(await unread('d-ben')).toBe(0);
      const left = (await list('d-ana')).items.map((item: { title: string; href: string }) => [item.title, item.href]);
      expect(left).toEqual([
        ['Irina wrote in Office', '/secret-santa/groups/d12/open?tab=chat'],
        ['John wrote in Office', '/secret-santa/groups/d1/open?tab=chat'],
      ]);

      expect(await remove({ hrefPrefix: '/secret-santa/groups/d1/' })).toMatchObject({ body: { deleted: 1 } });
      expect(await remove({ hrefPrefix: '/secret-santa/groups/d1/' })).toMatchObject({ body: { deleted: 0 } });
    });

    it('deletes one line by its collapse key', async () => {
      await publish(event({ recipients: [{ sub: 'ck' }], collapseKey: 'group.joined:p1' }));
      await publish(event({ recipients: [{ sub: 'ck' }], collapseKey: 'group.joined:p2' }));
      await eventually(async () => (await unread('ck')) === 2);
      expect(await remove({ collapseKey: 'group.joined:p1' })).toMatchObject({ body: { deleted: 1 } });
      expect(await unread('ck')).toBe(1);
    });

    it.each([[{}], [{ params: { actor: 'Irina' } }], [{ hrefPrefix: '/' }], [{ hrefPrefix: 'x' }], [{ all: true }]])(
      'refuses %j, which says no place',
      async (body) => {
        expect((await remove(body)).status).toBe(400);
      },
    );

    it('is only for apps', async () => {
      const response = await call(service.url, 'POST', '/v1/notifications/delete', {
        notifyToken: await tokenFor('d-ana'),
        body: { hrefPrefix: '/secret-santa/' },
      });
      expect(response.status).toBe(401);
    });
  });
});
