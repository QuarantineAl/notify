import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppKey, call, eventually, type Harness, startService, WISHORA_TYPES } from './support/harness.js';

// The platform runs one image twice: ROLE=api and ROLE=worker.
describe('ROLE=api and ROLE=worker', () => {
  let api: Harness;
  let worker: Harness;
  let key: AppKey;

  beforeAll(async () => {
    api = await startService('api');
    worker = await startService('worker', api.database);
    key = await AppKey.create();
    await call(api.url, 'PUT', '/v1/types', { bearer: api.publisher('wishora'), body: WISHORA_TYPES });
    await call(api.url, 'PUT', '/v1/keys', { bearer: api.publisher('wishora'), body: { keys: [key.publicJwk] } });
  });

  afterAll(async () => {
    await worker?.close();
    await api?.close();
  });

  it('the worker serves only its health check', async () => {
    expect((await call(worker.url, 'GET', '/v1/health')).status).toBe(200);
    expect(
      (await call(worker.url, 'POST', '/v1/events', { bearer: worker.publisher('wishora'), body: {} })).status,
    ).toBe(404);
    expect((await call(worker.url, 'GET', '/v1/me/count')).status).toBe(404);
  });

  it('the api takes the event and the worker fans it out', async () => {
    const response = await call(api.url, 'POST', '/v1/events', {
      bearer: api.publisher('wishora'),
      body: {
        app: 'wishora',
        type: 'group.chat',
        recipients: [{ sub: 'split' }],
        idempotencyKey: 'split-1',
        href: '/g',
        params: { actor: 'Ana', group: 'G' },
      },
    });
    expect(response.status).toBe(202);
    const notifyToken = await key.sign({ sub: 'split', app: 'wishora' });
    await eventually(async () => (await call(api.url, 'GET', '/v1/me/count', { notifyToken })).body.unread === 1);
  });

  it('the worker schedules the nightly pruning', async () => {
    const client = new pg.Client({ ...api.database.config });
    await client.connect();
    const { rows } = await client.query(`select cron from pgboss.schedule where name = 'retention'`);
    await client.end();
    expect(rows).toEqual([{ cron: '17 3 * * *' }]);
  });
});
