import type { AddressInfo } from 'node:net';
import { All, Controller, type INestApplication, Logger, Module } from '@nestjs/common';
import { APP_FILTER, APP_PIPE, NestFactory } from '@nestjs/core';
import { decodeJwt, exportSPKI, SignJWT } from 'jose';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { putKeysSchema } from '../src/apps/apps.contract.js';
import { AppsService } from '../src/apps/apps.service.js';
import { type Admin, Allow, CurrentAdmin, Needs } from '../src/auth/access.js';
import { AuthModule } from '../src/auth/auth.module.js';
import { JobsModule } from '../src/jobs/jobs.module.js';
import { ErrorFilter } from '../src/common/error.filter.js';
import { validationPipe } from '../src/common/validation.js';
import type { Config, Role } from '../src/config.js';
import { CONFIG, DbModule } from '../src/db/db.module.js';
import {
  AppKey,
  call,
  type FakeZitadel,
  type Harness,
  type LoginOptions,
  PUBLISHERS,
  signingKey,
  startService,
  WISHORA_TYPES,
} from './support/harness.js';

const ME = '/admin/api/me';
const ADMIN = { roles: ['notify:admin'], email: 'owner@example.test' };
const UNAUTHORIZED = { statusCode: 401, code: 'unauthorized', message: 'A login is needed' };
const base64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

const get = (url: string, token?: string, headers: Record<string, string> = {}) =>
  fetch(`${url}${ME}`, { headers: { ...headers, ...(token ? { authorization: `Bearer ${token}` } : {}) } });

describe('GET /admin/api/me', () => {
  let service: Harness;
  let zitadel: FakeZitadel;

  beforeAll(async () => {
    service = await startService('admin');
    zitadel = service.zitadel;
  });

  afterAll(async () => {
    await service?.close();
  });

  const admin = (options: LoginOptions = {}) => zitadel.loginToken('admin-1', { ...ADMIN, ...options });

  it('lets a person with notify:admin in', async () => {
    const response = await get(service.url, await admin());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ id: 'admin-1', email: 'owner@example.test', owner: true, customers: [] });
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('accepts the role in the claim that names no project', async () => {
    const claims = { 'urn:zitadel:iam:org:project:roles': { 'notify:admin': { '1': 'org' } } };
    expect((await get(service.url, await admin({ roles: undefined, claims }))).status).toBe(200);
  });

  it('accepts a token without azp', async () => {
    expect((await get(service.url, await admin({ claims: { azp: undefined } }))).status).toBe(200);
  });

  it.each<[string, LoginOptions]>([
    ['is not confirmed', { emailVerified: false }],
    ['is only said to be confirmed', { claims: { email_verified: 'true' } }],
    ['is missing', { email: undefined }],
  ])('leaves out an address that %s', async (_name, options) => {
    const response = await get(service.url, await admin(options));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ email: null });
  });

  // Each token is an admin's valid one with exactly one thing wrong.
  it.each<[string, () => Promise<string | undefined>]>([
    ['no token', async () => undefined],
    ['garbage', async () => 'garbage'],
    ['an expired token', () => admin({ expiresIn: -60 })],
    ['a token that never expires', () => admin({ claims: { exp: undefined } })],
    ['a token that does not say when it was made', () => admin({ claims: { iat: undefined } })],
    ['a token for nobody', () => admin({ claims: { sub: '' } })],
    ['a token for another client', () => admin({ audience: ['other-client', zitadel.projectId] })],
    ['a token from another issuer', () => admin({ claims: { iss: 'https://login.example.test' } })],
    ['a token another client asked for', () => admin({ claims: { azp: 'other-client' } })],
    ['a signature by an unknown key', async () => admin({ key: await signingKey('RS256', zitadel.keys[0]!.kid) })],
    ['a key id Zitadel does not have', async () => admin({ key: { ...zitadel.keys[0]!, kid: 'unknown' } })],
    [
      'changed claims under the old signature',
      async () => {
        const [header, , signature] = (await zitadel.loginToken('person-1')).split('.');
        return [header, (await admin()).split('.')[1], signature].join('.');
      },
    ],
    [
      'alg none',
      async () => `${base64url({ alg: 'none', kid: zitadel.keys[0]!.kid })}.${(await admin()).split('.')[1]}.`,
    ],
    [
      'HS256 signed with the public key',
      async () =>
        new SignJWT(decodeJwt(await admin()))
          .setProtectedHeader({ alg: 'HS256', kid: zitadel.keys[0]!.kid })
          .sign(new TextEncoder().encode(await exportSPKI(zitadel.keys[0]!.publicKey))),
    ],
  ])('refuses %s', async (_name, token) => {
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const response = await get(service.url, await token());
    const errors = logged.mock.calls.length;
    logged.mockRestore();
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual(UNAUTHORIZED);
    expect(response.headers.get('cache-control')).toBe('no-store');
    // Anyone can send a bad token: only a problem with the keys is an error.
    expect(errors).toBe(0);
  });

  // Other containers can reach this process and send any header they like.
  it.each<[string, string, () => Promise<string>]>([
    ['an address in X-Forwarded-Email', 'x-forwarded-email', async () => ADMIN.email],
    ['a valid login in X-Forwarded-Email', 'x-forwarded-email', () => admin()],
    ['a valid login in X-Notify-Token', 'x-notify-token', () => admin()],
  ])('refuses %s without Authorization', async (_name, header, value) => {
    const response = await get(service.url, undefined, { [header]: await value() });
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual(UNAUTHORIZED);
  });

  it('answers no-store also when there is no such route or the body is broken', async () => {
    const missing = await fetch(`${service.url}/admin/api/nothing`);
    expect([missing.status, missing.headers.get('cache-control')]).toEqual([404, 'no-store']);
    const broken = await fetch(`${service.url}${ME}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{',
    });
    expect([broken.status, broken.headers.get('cache-control')]).toEqual([400, 'no-store']);
  });

  describe('without the role', () => {
    let warned: MockInstance;

    beforeEach(() => {
      warned = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    });

    afterEach(() => {
      warned.mockRestore();
    });

    it.each<[string, LoginOptions]>([
      ['a person without a role', { roles: undefined }],
      ['a machine user with notify:publish', { roles: ['notify:publish'] }],
      [
        'an admin of another project',
        { roles: undefined, claims: { 'urn:zitadel:iam:org:project:161803398874:roles': { 'notify:admin': {} } } },
      ],
    ])('refuses %s', async (_name, options) => {
      const response = await get(service.url, await admin(options));
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ code: 'role-needed' });
      expect(response.headers.get('cache-control')).toBe('no-store');
    });

    it('logs who was refused by id, with the request id and no address', async () => {
      const token = await zitadel.loginToken('person-7', { email: 'ana@example.test' });
      await get(service.url, token, { 'x-request-id': 'request-7' });
      expect(warned).toHaveBeenCalledOnce();
      const line = String(warned.mock.calls[0]);
      expect(line).toContain('person-7');
      expect(line).toContain('request-7');
      expect(line).not.toContain('ana@example.test');
      expect(line).not.toContain(token);
    });

    it('logs what was refused, without the query', async () => {
      const token = await zitadel.loginToken('person-8');
      await fetch(`${service.url}${ME}?q=in-the-query`, { headers: { authorization: `Bearer ${token}` } });
      const line = String(warned.mock.calls[0]);
      expect(line).toContain(`GET ${ME}`);
      expect(line).toContain('role-needed');
      expect(line).not.toContain('in-the-query');
    });
  });
});

describe("when Zitadel's keys are not the usual ones", () => {
  let service: Harness;

  beforeEach(async () => {
    service = await startService('admin');
  });

  afterEach(async () => {
    await service?.close();
  });

  it('refuses everyone while they cannot be fetched, says so, and recovers', async () => {
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const token = await service.zitadel.loginToken('admin-1', ADMIN);
    service.zitadel.keysDown = true;
    const response = await get(service.url, token);
    const lines = logged.mock.calls.map(String);
    logged.mockRestore();
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual(UNAUTHORIZED);
    expect(lines).toEqual([expect.stringContaining('keys')]);
    for (const secret of [token, 'admin-1', ADMIN.email]) expect(lines[0]).not.toContain(secret);

    service.zitadel.keysDown = false;
    expect((await get(service.url, token)).status).toBe(200);
  });

  it('says why they cannot be fetched', async () => {
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const token = await service.zitadel.loginToken('admin-1', ADMIN);
    await service.zitadel.stop();
    const response = await get(service.url, token);
    const lines = logged.mock.calls.map(String);
    logged.mockRestore();
    expect(response.status).toBe(401);
    expect(lines).toEqual([expect.stringMatching(/keys.*fetch failed.*ECONNREFUSED/)]);
  });

  // The key is right here; only the fixed algorithm refuses the token.
  it('refuses another algorithm, even with a key Zitadel publishes', async () => {
    const key = await signingKey('ES256');
    service.zitadel.keys.push(key);
    expect((await get(service.url, await service.zitadel.loginToken('admin-1', { ...ADMIN, key }))).status).toBe(401);
  });
});

describe('ROLE=all: each login opens only its own routes', () => {
  let service: Harness;
  let key: AppKey;
  let login: string;

  beforeAll(async () => {
    service = await startService('all');
    key = await AppKey.create();
    await call(service.url, 'PUT', '/v1/types', { bearer: service.publisher('wishora'), body: WISHORA_TYPES });
    await call(service.url, 'PUT', '/v1/keys', {
      bearer: service.publisher('wishora'),
      body: { keys: [key.publicJwk] },
    });
    login = await service.zitadel.loginToken(PUBLISHERS.wishora, ADMIN);
  });

  afterAll(async () => {
    await service?.close();
  });

  it('each opens its own', async () => {
    const notifyToken = await key.sign({ sub: 'p1', app: 'wishora' });
    const types = { bearer: service.publisher('wishora'), body: WISHORA_TYPES };
    expect((await call(service.url, 'PUT', '/v1/types', types)).status).toBe(200);
    expect((await call(service.url, 'GET', '/v1/me/count', { notifyToken })).status).toBe(200);
    expect((await call(service.url, 'GET', ME, { bearer: login })).status).toBe(200);
  });

  it("a publisher's or a person's token opens no admin route", async () => {
    const person = await key.sign({ sub: 'p1', app: 'wishora' });
    for (const options of [{ bearer: service.publisher('wishora') }, { bearer: person }, { notifyToken: person }]) {
      expect((await call(service.url, 'GET', ME, options)).status).toBe(401);
    }
  });

  it("an admin's login opens no publisher or person route", async () => {
    // Zitadel knows the token and its user is an app's machine user: only the publish role is missing.
    service.zitadel.tokens.set(login, { active: true, ...decodeJwt(login) });
    const types = { bearer: login, body: WISHORA_TYPES };
    expect((await call(service.url, 'PUT', '/v1/types', types)).status).toBe(401);
    expect((await call(service.url, 'GET', '/v1/me/count', { notifyToken: login })).status).toBe(401);
    expect((await call(service.url, 'GET', '/v1/me/count', { bearer: login })).status).toBe(401);
  });
});

@Controller('probe')
class ProbeController {
  @All('admin')
  @Allow('admin')
  @Needs('see')
  admin(@CurrentAdmin() admin: Admin): Admin {
    return admin;
  }

  @All('needless')
  @Allow('admin')
  needless(): string {
    return 'in';
  }

  // Of a customer, but its address says none.
  @All('unnamed')
  @Allow('admin')
  @Needs('manage')
  unnamed(): string {
    return 'in';
  }

  @All('publisher')
  @Allow('publisher')
  publisher(): string {
    return 'in';
  }

  @All('person')
  @Allow('person')
  person(): string {
    return 'in';
  }

  @All('forgotten')
  forgotten(): string {
    return 'in';
  }
}

@Module({})
class ProbeModule {}

describe('the guard, on routes of a test', () => {
  const ORIGIN = 'https://notify.example.test';
  const CHANGES = ['POST', 'PUT', 'PATCH', 'DELETE'];
  let service: Harness;
  let login: string;
  const probes: INestApplication[] = [];

  // The real checks of a role around the probe's routes.
  async function probe(role: Role): Promise<string> {
    const app = await NestFactory.create(
      {
        module: ProbeModule,
        imports: [
          DbModule.forRoot(service.app.get(CONFIG)),
          JobsModule.forRoot(service.app.get(CONFIG)),
          AuthModule.forRole(role),
        ],
        controllers: [ProbeController],
        providers: [
          { provide: APP_PIPE, useFactory: validationPipe },
          { provide: APP_FILTER, useClass: ErrorFilter },
        ],
      },
      { logger: ['warn', 'error'] },
    );
    probes.push(app);
    await app.listen(0, '127.0.0.1');
    return `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/probe`;
  }

  beforeAll(async () => {
    service = await startService('admin');
    login = await service.zitadel.loginToken('admin-1', ADMIN);
  });

  afterAll(async () => {
    for (const app of probes) await app.close();
    await service?.close();
  });

  describe('a request that changes something', () => {
    let url: string;
    let warned: MockInstance;

    beforeAll(async () => {
      url = await probe('admin');
    });

    beforeEach(() => {
      warned = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    });

    afterEach(() => {
      warned.mockRestore();
    });

    // A Buffer, because fetch adds a Content-Type of its own to a text.
    const send = (method: string, headers: Record<string, string>, body?: string) =>
      fetch(`${url}/admin`, {
        method,
        headers: { authorization: `Bearer ${login}`, ...headers },
        body: body === undefined ? undefined : Buffer.from(body),
      });

    it.each(CHANGES)('%s passes from the page itself, as JSON', async (method) => {
      const response = await send(method, { origin: ORIGIN, 'content-type': 'application/json' }, '{}');
      expect(response.status).toBeLessThan(300);
      expect(await response.json()).toEqual({ id: 'admin-1', email: ADMIN.email, isOwner: true });
    });

    it('passes with a charset, and without a body', async () => {
      const headers = { origin: ORIGIN, 'content-type': 'application/json; charset=utf-8' };
      expect((await send('PUT', headers, '{}')).status).toBe(200);
      expect((await send('DELETE', headers)).status).toBe(200);
    });

    it.each(CHANGES)('%s is refused without an Origin', async (method) => {
      const response = await send(method, { 'content-type': 'application/json' }, '{}');
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ code: 'wrong-origin' });
    });

    it.each([
      'https://evil.example.test',
      'http://notify.example.test',
      `${ORIGIN}.evil.test`,
      `${ORIGIN}:8443`,
      'null',
    ])('is refused from %s', async (origin) => {
      const response = await send('POST', { origin, 'content-type': 'application/json' }, '{}');
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ code: 'wrong-origin' });
    });

    it.each([
      [undefined, '{}'],
      [undefined, undefined],
      ['text/plain', '{}'],
      ['text/plain; application/json', '{}'],
      ['application/x-www-form-urlencoded', 'a=1'],
      ['multipart/form-data; boundary=x', '--x--'],
      ['application/jsonp', '{}'],
    ])('is refused with the type %s and the body %s', async (type, body) => {
      const response = await send('POST', { origin: ORIGIN, ...(type ? { 'content-type': type } : {}) }, body);
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ code: 'wrong-origin' });
    });

    it('logs who was refused and which origin was expected, not the one that came', async () => {
      await fetch(`${url}/admin?q=in-the-query`, {
        method: 'DELETE',
        headers: {
          authorization: `Bearer ${login}`,
          origin: 'https://evil.example.test',
          'content-type': 'application/json',
          'x-request-id': 'request-9',
        },
      });
      expect(warned).toHaveBeenCalledOnce();
      const line = String(warned.mock.calls[0]);
      for (const part of ['admin-1', 'DELETE /probe/admin', 'wrong-origin', ORIGIN, 'request-9']) {
        expect(line).toContain(part);
      }
      for (const part of ['in-the-query', 'evil.example.test', ADMIN.email, login]) expect(line).not.toContain(part);
    });

    it.each(['GET', 'HEAD'])('%s changes nothing, so it needs neither', async (method) => {
      expect((await send(method, {})).status).toBe(200);
    });

    it('needs a login first', async () => {
      const headers = { authorization: '', origin: ORIGIN, 'content-type': 'application/json' };
      expect((await send('POST', headers, '{}')).status).toBe(401);
    });
  });

  it('refuses a route of the page that does not say what it needs, also to the owner', async () => {
    const headers = { authorization: `Bearer ${login}` };
    expect((await fetch(`${await probe('admin')}/needless`, { headers })).status).toBe(403);
  });

  it('refuses a member a route that needs more than to see, but names no customer', async () => {
    const warned = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const url = `${await probe('admin')}/unnamed`;
    const as = async (bearer: string) => (await fetch(url, { headers: { authorization: `Bearer ${bearer}` } })).status;
    expect(await as(await service.zitadel.loginToken('member-1', { roles: ['notify:member'] }))).toBe(403);
    expect(await as(login)).toBe(200);
    warned.mockRestore();
  });

  it('ROLE=api refuses a route it has no check for', async () => {
    const url = await probe('api');
    const headers = { authorization: `Bearer ${login}` };
    expect((await fetch(`${url}/admin`, { headers })).status).toBe(401);
    expect((await fetch(`${url}/forgotten`, { headers })).status).toBe(403);
  });

  it("ROLE=admin refuses a publisher's and a person's token that the api accepts", async () => {
    const api = await probe('api');
    const key = await AppKey.create();
    const bearer = service.publisher('wishora');
    await service.app.get(AppsService).putKeys('wishora', putKeysSchema.parse({ keys: [key.publicJwk] }));
    const headers = {
      authorization: `Bearer ${bearer}`,
      'x-notify-token': await key.sign({ sub: 'p1', app: 'wishora' }),
    };
    const answers = async (url: string) => ({
      publisher: (await fetch(`${url}/publisher`, { headers })).status,
      person: (await fetch(`${url}/person`, { headers })).status,
      forgotten: (await fetch(`${url}/forgotten`, { headers })).status,
    });
    expect(await answers(api)).toEqual({ publisher: 200, person: 200, forgotten: 403 });
    expect(await answers(await probe('admin'))).toEqual({ publisher: 401, person: 401, forgotten: 403 });
  });

  // The whole worker, with the probe's routes added to it.
  it('ROLE=worker has the guard too, and serves only its health check', async () => {
    const config: Config = { ...service.app.get<Config>(CONFIG), role: 'worker', oidc: null, publicUrl: null };
    const app = await NestFactory.create(
      { module: ProbeModule, imports: [AppModule.forRoot(config)], controllers: [ProbeController] },
      { logger: ['warn', 'error'] },
    );
    probes.push(app);
    await app.listen(0, '127.0.0.1');
    const url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    const status = async (path: string, token: string, method = 'GET') =>
      (await fetch(`${url}${path}`, { method, headers: { authorization: `Bearer ${token}` } })).status;
    const publisher = service.publisher('wishora');
    expect(await status('/probe/forgotten', publisher)).toBe(403);
    expect(await status('/probe/publisher', publisher)).toBe(401);
    expect(await status('/probe/admin', login)).toBe(401);
    expect(await status('/v1/health', '')).toBe(200);
    expect(await status('/v1/types', publisher, 'PUT')).toBe(404);
  });
});
