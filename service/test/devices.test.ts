import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppKey, call, type Harness, startService } from './support/harness.js';

describe('/v1/me/devices', () => {
  let service: Harness;
  let key: AppKey;
  let database: pg.Pool;

  const as = (sub: string) => key.sign({ sub, app: 'wishora' });
  const put = async (sub: string, id: string, body: unknown) =>
    call(service.url, 'PUT', `/v1/me/devices/${id}`, { notifyToken: await as(sub), body });
  const remove = async (sub: string, id: string) =>
    call(service.url, 'DELETE', `/v1/me/devices/${id}`, { notifyToken: await as(sub) });
  const phone = (name: string) => ({ token: `ExponentPushToken[${name}]`, platform: 'ios', locale: 'sq' });
  const devices = async (sub: string) =>
    (await database.query('select id, token, platform, locale from devices where recipient = $1 order by token', [sub]))
      .rows;

  beforeAll(async () => {
    service = await startService('api');
    key = await AppKey.create();
    database = new pg.Pool({ ...service.database.config });
    await call(service.url, 'PUT', '/v1/keys', {
      bearer: service.publisher('wishora'),
      body: { keys: [key.publicJwk] },
    });
  });

  afterAll(async () => {
    await database?.end();
    await service?.close();
  });

  it('keeps one row per installation and replaces its token', async () => {
    const id = randomUUID();
    expect((await put('ana', id, phone('a1'))).status).toBe(204);
    expect((await put('ana', id, { ...phone('a2'), locale: 'en' })).status).toBe(204);
    expect(await devices('ana')).toEqual([{ id, token: 'ExponentPushToken[a2]', platform: 'ios', locale: 'en' }]);
  });

  it('gives the phone to whoever logged in on it last', async () => {
    const id = randomUUID();
    await put('first', id, phone('shared'));
    await put('second', id, phone('shared'));
    expect(await devices('first')).toEqual([]);
    expect(await devices('second')).toHaveLength(1);
  });

  it('keeps a token once when the app was reinstalled', async () => {
    const id = randomUUID();
    await put('reinstall', randomUUID(), phone('same'));
    await put('reinstall', id, phone('same'));
    expect(await devices('reinstall')).toMatchObject([{ id }]);
  });

  it('takes the same registration sent several times at once', async () => {
    const ids = Array.from({ length: 6 }, () => randomUUID());
    const answers = await Promise.all(ids.map((id) => put('busy', id, phone('busy'))));
    expect(answers.map((answer) => answer.status)).toEqual(ids.map(() => 204));
    expect(await devices('busy')).toHaveLength(1);
  });

  it('removes only the person’s own phone', async () => {
    const id = randomUUID();
    await put('owner', id, phone('own'));
    expect((await remove('stranger', id)).status).toBe(204);
    expect(await devices('owner')).toHaveLength(1);
    expect((await remove('owner', id)).status).toBe(204);
    expect((await remove('owner', id)).status).toBe(204);
    expect(await devices('owner')).toEqual([]);
  });

  it('keeps a person’s 20 newest phones', async () => {
    for (let i = 0; i < 22; i++) await put('many', randomUUID(), phone(`many-${String(i).padStart(2, '0')}`));
    const kept = (await devices('many')).map((device: { token: string }) => device.token);
    expect(kept).toHaveLength(20);
    expect(kept[0]).toBe('ExponentPushToken[many-02]');
  });

  it('forgets the phones when the account is deleted', async () => {
    await put('gone', randomUUID(), phone('gone'));
    await call(service.url, 'DELETE', '/v1/recipients/gone', { bearer: service.publisher('wishora') });
    expect(await devices('gone')).toEqual([]);
  });

  it('refuses what is not a phone, and nobody', async () => {
    const id = randomUUID();
    expect((await put('ana', 'not-an-id', phone('x'))).status).toBe(400);
    expect((await put('ana', id, { ...phone('x'), token: 'https://evil.example' })).status).toBe(400);
    expect((await put('ana', id, { ...phone('x'), platform: 'fridge' })).status).toBe(400);
    expect((await call(service.url, 'PUT', `/v1/me/devices/${id}`, { body: phone('x') })).status).toBe(401);
  });
});
