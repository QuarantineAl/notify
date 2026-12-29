import type { AddressInfo } from 'node:net';
import { All, Controller, type INestApplication, Logger, Module } from '@nestjs/common';
import { APP_FILTER, APP_PIPE, NestFactory } from '@nestjs/core';
import { decodeJwt, exportSPKI, SignJWT } from 'jose';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { type Admin, Allow, CurrentAdmin } from '../src/auth/access.js';
import { AuthModule } from '../src/auth/auth.module.js';
import { ErrorFilter } from '../src/common/error.filter.js';
import { validationPipe } from '../src/common/validation.js';
import type { Role } from '../src/config.js';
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
    expect(await response.json()).toEqual({ email: 'owner@example.test' });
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
    expect(await response.json()).toEqual({ email: null });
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
      expect(await response.json()).toMatchObject({ code: 'admin-role-needed' });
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
    // Zitadel knows the token and its user is in NOTIFY_PUBLISHERS: only the publish role is missing.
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
  admin(@CurrentAdmin() admin: Admin): Admin {
    return admin;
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
        imports: [DbModule.forRoot(service.app.get(CONFIG)), AuthModule.forRole(role)],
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

    beforeAll(async () => {
      url = await probe('admin');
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
      expect(await response.json()).toEqual({ id: 'admin-1', email: ADMIN.email });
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

    it.each(['GET', 'HEAD'])('%s changes nothing, so it needs neither', async (method) => {
      expect((await send(method, {})).status).toBe(200);
    });

    it('needs a login first', async () => {
      const headers = { authorization: '', origin: ORIGIN, 'content-type': 'application/json' };
      expect((await send('POST', headers, '{}')).status).toBe(401);
    });
  });

  // The api doesn't have the admin check, nor the admin role the other two.
  it.each<[Role, string[]]>([
    ['admin', ['publisher', 'person', 'forgotten']],
    ['api', ['admin', 'forgotten']],
  ])('ROLE=%s refuses a route it has no check for', async (role, routes) => {
    const url = await probe(role);
    const headers = { authorization: `Bearer ${login}`, 'x-notify-token': login };
    for (const route of routes) {
      expect([401, 403], route).toContain((await fetch(`${url}/${route}`, { headers })).status);
    }
  });
});
