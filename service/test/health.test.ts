import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, type Harness, startService } from './support/harness.js';

describe('GET /v1/health', () => {
  let service: Harness;

  beforeAll(async () => {
    service = await startService();
  });

  afterAll(async () => {
    await service?.close();
  });

  it('answers ok without a token', async () => {
    expect(await call(service.url, 'GET', '/v1/health')).toEqual({ status: 200, body: { status: 'ok' } });
  });

  it('refuses a route that does not exist', async () => {
    expect((await call(service.url, 'GET', '/v1/nothing')).status).toBe(404);
  });
});
