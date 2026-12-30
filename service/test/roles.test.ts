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
    expect((await call(worker.url, 'GET', '/admin/api/history')).status).toBe(404);
    expect((await call(worker.url, 'GET', '/admin/api/customers')).status).toBe(404);
  });

  it('neither has the check for Uptime Kuma', async () => {
    expect((await call(api.url, 'GET', '/health/channels')).status).toBe(404);
    expect((await call(worker.url, 'GET', '/health/channels')).status).toBe(404);
  });

  it.each(['/', '/assets/app-1234.js'])('neither serves the owner’s page: %s', async (path) => {
    expect((await call(api.url, 'GET', path)).status).toBe(404);
    expect((await call(worker.url, 'GET', path)).status).toBe(404);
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

// The page's own container: it serves no part of the API and works no jobs.
// No worker runs here, so a job that moved was taken by the admin role.
describe('ROLE=admin beside the api', () => {
  let api: Harness;
  let admin: Harness;

  beforeAll(async () => {
    api = await startService('api');
    admin = await startService('admin', api.database);
    await call(api.url, 'PUT', '/v1/types', { bearer: api.publisher('wishora'), body: WISHORA_TYPES });
  });

  afterAll(async () => {
    await admin?.close();
    await api?.close();
  });

  it('the admin role serves its health check and nothing else of /v1', async () => {
    expect((await call(admin.url, 'GET', '/v1/health')).status).toBe(200);
    expect((await call(admin.url, 'GET', '/v1/me/count')).status).toBe(404);
    expect((await call(admin.url, 'POST', '/v1/events', { body: {} })).status).toBe(404);
  });

  it('the admin role has the check for Uptime Kuma, without a login', async () => {
    // It has no worker here.
    expect(await call(admin.url, 'GET', '/health/channels')).toEqual({ status: 503, body: { status: 'failing' } });
  });

  it('the admin role works no jobs', async () => {
    const response = await call(api.url, 'POST', '/v1/events', {
      bearer: api.publisher('wishora'),
      body: {
        app: 'wishora',
        type: 'group.chat',
        recipients: [{ sub: 'waits' }],
        idempotencyKey: 'waits-1',
        href: '/g',
        params: { actor: 'Ana', group: 'G' },
      },
    });
    expect(response.status).toBe(202);
    // A worker takes a job within a second, so give one the chance to.
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    const client = new pg.Client({ ...api.database.config });
    await client.connect();
    const { rows } = await client.query(
      `select state from pgboss.job where name = 'fan-out' and data->>'eventId' = $1`,
      [response.body.eventId],
    );
    await client.end();
    expect(rows).toEqual([{ state: 'created' }]);
  });
});

describe('ROLE=all', () => {
  it('has the check for Uptime Kuma, and all is well at the start', async () => {
    const all = await startService();
    try {
      expect(await call(all.url, 'GET', '/health/channels')).toEqual({ status: 200, body: { status: 'ok' } });
    } finally {
      await all.close();
    }
  });
});
