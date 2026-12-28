import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppKey, call, eventually, type Harness, startService, WISHORA_TYPES } from './support/harness.js';

describe('/v1/me with the app token', () => {
  let service: Harness;
  let current: AppKey;
  let next: AppKey;

  const count = (notifyToken?: string) => call(service.url, 'GET', '/v1/me/count', { notifyToken });

  beforeAll(async () => {
    service = await startService();
    [current, next] = await Promise.all([AppKey.create('current'), AppKey.create('next')]);
    await call(service.url, 'PUT', '/v1/types', { bearer: service.publisher('wishora'), body: WISHORA_TYPES });
    await call(service.url, 'PUT', '/v1/keys', {
      bearer: service.publisher('wishora'),
      body: { keys: [current.publicJwk] },
    });
  });

  afterAll(async () => {
    await service?.close();
  });

  it('accepts a token signed by the app’s key', async () => {
    expect(await count(await current.sign({ sub: 'ana', app: 'wishora' }))).toEqual({
      status: 200,
      body: { unread: 0 },
    });
  });

  it('refuses no token, a broken one, and one signed by another key', async () => {
    const stranger = await AppKey.create('current');
    expect((await count()).status).toBe(401);
    expect((await count('not.a.token')).status).toBe(401);
    expect((await count(await stranger.sign({ sub: 'ana', app: 'wishora' }))).status).toBe(401);
  });

  it('refuses an expired token and an old one', async () => {
    const now = Math.floor(Date.now() / 1000);
    expect((await count(await current.sign({ sub: 'ana', app: 'wishora' }, { expiresIn: '-1m' }))).status).toBe(401);
    expect(
      (await count(await current.sign({ sub: 'ana', app: 'wishora' }, { issuedAt: now - 600, expiresIn: '1h' })))
        .status,
    ).toBe(401);
  });

  it('refuses a token for an app that has no keys, and one without a person', async () => {
    expect((await count(await current.sign({ sub: 'ana', app: 'termini' }))).status).toBe(401);
    expect((await count(await current.sign({ app: 'wishora' }))).status).toBe(401);
  });

  it('never takes a machine user token for a person', async () => {
    const response = await call(service.url, 'GET', '/v1/me/count', { bearer: service.publisher('wishora') });
    expect(response.status).toBe(401);
  });

  it('rotates keys: add the new one, sign with it, drop the old one', async () => {
    const put = (keys: AppKey[]) =>
      call(service.url, 'PUT', '/v1/keys', {
        bearer: service.publisher('wishora'),
        body: { keys: keys.map((key) => key.publicJwk) },
      });
    await put([current, next]);
    expect((await count(await current.sign({ sub: 'ana', app: 'wishora' }))).status).toBe(200);
    expect((await count(await next.sign({ sub: 'ana', app: 'wishora' }))).status).toBe(200);
    await put([next]);
    expect((await count(await current.sign({ sub: 'ana', app: 'wishora' }))).status).toBe(401);
    expect((await count(await next.sign({ sub: 'ana', app: 'wishora' }))).status).toBe(200);
  });

  it('lists, counts and marks read', async () => {
    const token = await next.sign({ sub: 'reader', app: 'wishora' });
    for (let i = 0; i < 3; i++) {
      await call(service.url, 'POST', '/v1/events', {
        bearer: service.publisher('wishora'),
        body: {
          app: 'wishora',
          type: 'group.chat',
          recipients: [{ sub: 'reader' }],
          idempotencyKey: `read-${i}`,
          href: `/g/${i}`,
          params: { actor: 'Ana', group: `G${i}` },
        },
      });
      // The worker fans out two events at once, so wait for each before the next to fix the order.
      await eventually(async () => (await count(token)).body.unread === i + 1);
    }
    const page = await call(service.url, 'GET', '/v1/me/notifications?limit=2&locale=sq', { notifyToken: token });
    expect(page.status).toBe(200);
    expect(page.body.items.map((item: { title: string }) => item.title)).toEqual([
      'Ana shkroi te G2',
      'Ana shkroi te G1',
    ]);
    const rest = await call(service.url, 'GET', `/v1/me/notifications?cursor=${page.body.nextCursor}`, {
      notifyToken: token,
    });
    expect(rest.body).toMatchObject({ items: [{ href: '/g/0' }], nextCursor: null });

    const read = await call(service.url, 'POST', '/v1/me/notifications/read', {
      notifyToken: token,
      body: { ids: [page.body.items[0].id] },
    });
    expect(read).toEqual({ status: 200, body: { unread: 2 } });
    expect(
      (await call(service.url, 'POST', '/v1/me/notifications/read', { notifyToken: token, body: { all: true } })).body,
    ).toEqual({ unread: 0 });
  });

  it('checks the query and the body', async () => {
    const token = await next.sign({ sub: 'reader', app: 'wishora' });
    expect((await call(service.url, 'GET', '/v1/me/notifications?limit=500', { notifyToken: token })).status).toBe(400);
    expect((await call(service.url, 'GET', '/v1/me/notifications?cursor=abc', { notifyToken: token })).status).toBe(
      400,
    );
    expect(
      (await call(service.url, 'POST', '/v1/me/notifications/read', { notifyToken: token, body: { ids: ['x'] } }))
        .status,
    ).toBe(400);
  });
});
