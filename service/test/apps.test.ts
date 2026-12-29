import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppKey, call, type Harness, startService, WISHORA_TYPES } from './support/harness.js';

describe('PUT /v1/types and PUT /v1/keys', () => {
  let service: Harness;

  beforeAll(async () => {
    service = await startService();
  });

  afterAll(async () => {
    await service?.close();
  });

  describe('machine users', () => {
    it('refuses a request without a token', async () => {
      const response = await call(service.url, 'PUT', '/v1/types', { body: WISHORA_TYPES });
      expect(response).toMatchObject({ status: 401, body: { code: 'unauthorized' } });
    });

    it('refuses a token Zitadel does not know', async () => {
      const response = await call(service.url, 'PUT', '/v1/types', { bearer: 'unknown', body: WISHORA_TYPES });
      expect(response.status).toBe(401);
    });

    it('refuses a machine user without the notify:publish role', async () => {
      const bearer = service.zitadel.machineToken('machine-wishora', { withRole: false });
      expect((await call(service.url, 'PUT', '/v1/types', { bearer, body: WISHORA_TYPES })).status).toBe(401);
    });

    it('refuses a token meant for another project, even with a role of that name there', async () => {
      const bearer = service.zitadel.machineToken('machine-wishora', { projectId: '161803398874' });
      expect((await call(service.url, 'PUT', '/v1/types', { bearer, body: WISHORA_TYPES })).status).toBe(401);
    });

    it('refuses a machine user that is not mapped to an app', async () => {
      const bearer = service.zitadel.machineToken('machine-unknown');
      expect((await call(service.url, 'PUT', '/v1/types', { bearer, body: WISHORA_TYPES })).status).toBe(401);
    });

    it('asks Zitadel once per token, not on every request', async () => {
      const bearer = service.zitadel.machineToken('machine-wishora');
      const before = service.zitadel.calls;
      await call(service.url, 'PUT', '/v1/types', { bearer, body: WISHORA_TYPES });
      await call(service.url, 'PUT', '/v1/types', { bearer, body: WISHORA_TYPES });
      expect(service.zitadel.calls - before).toBe(1);
    });
  });

  describe('types', () => {
    it('saves the types', async () => {
      const response = await call(service.url, 'PUT', '/v1/types', {
        bearer: service.publisher('wishora'),
        body: WISHORA_TYPES,
      });
      expect(response).toEqual({ status: 200, body: { types: WISHORA_TYPES.types.length } });
    });

    it('refuses a broken template, naming where', async () => {
      const body = structuredClone(WISHORA_TYPES);
      body.types[0]!.templates.en.inApp.title = '{{actor}} wrote to {{email}}';
      const response = await call(service.url, 'PUT', '/v1/types', { bearer: service.publisher('wishora'), body });
      expect(response.status).toBe(422);
      expect(response.body.code).toBe('invalid-templates');
      expect(response.body.errors).toContainEqual({
        path: 'types.0.templates.en.inApp.title',
        message: 'Unknown param {{email}}',
      });
    });

    it('refuses a push text that shows params not in pushParams', async () => {
      const body = structuredClone(WISHORA_TYPES);
      body.types[0]!.templates.en.push!.title = '{{actor}} wrote';
      const response = await call(service.url, 'PUT', '/v1/types', { bearer: service.publisher('wishora'), body });
      expect(response.status).toBe(422);
    });

    it('refuses texts without the default language', async () => {
      const body = { ...structuredClone(WISHORA_TYPES), defaultLocale: 'de' };
      expect((await call(service.url, 'PUT', '/v1/types', { bearer: service.publisher('wishora'), body })).status).toBe(
        422,
      );
    });

    it('refuses a body that does not match the contract, with each problem', async () => {
      const response = await call(service.url, 'PUT', '/v1/types', {
        bearer: service.publisher('wishora'),
        body: { defaultLocale: 'en', types: [{ type: 'Bad Name', params: {}, templates: {} }], extra: 1 },
      });
      expect(response.status).toBe(400);
      expect(response.body.code).toBe('invalid-request');
      expect(response.body.errors.length).toBeGreaterThan(1);
    });
  });

  describe('keys', () => {
    it('saves public keys', async () => {
      const [a, b] = await Promise.all([AppKey.create('a'), AppKey.create('b')]);
      const response = await call(service.url, 'PUT', '/v1/keys', {
        bearer: service.publisher('wishora'),
        body: { keys: [a.publicJwk, b.publicJwk] },
      });
      expect(response).toEqual({ status: 200, body: { keys: 2 } });
    });

    it('refuses a private key', async () => {
      const key = await AppKey.create();
      const response = await call(service.url, 'PUT', '/v1/keys', {
        bearer: service.publisher('wishora'),
        body: { keys: [{ ...key.publicJwk, d: 'secret-part' }] },
      });
      expect(response.status).toBe(400);
    });

    it('refuses a key that is not one', async () => {
      const response = await call(service.url, 'PUT', '/v1/keys', {
        bearer: service.publisher('wishora'),
        body: { keys: [{ kty: 'EC', kid: 'x', crv: 'P-256', x: 'bad', y: 'bad' }] },
      });
      expect(response).toMatchObject({ status: 422, body: { code: 'invalid-keys' } });
    });
  });
});
