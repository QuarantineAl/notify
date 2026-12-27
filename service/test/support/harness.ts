import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { exportJWK, generateKeyPair, type JWK, SignJWT } from 'jose';
import pg from 'pg';
import { createApp } from '../../src/app.setup.js';
import type { Config, Role } from '../../src/config.js';

// Tests that start the whole service need a real Postgres (pg-boss, LISTEN):
// TEST_DATABASE_URL points at a server where the user may create databases.
// Each test file gets a database of its own.
export function adminUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url)
    throw new Error('TEST_DATABASE_URL is not set: `npm run test:db` needs a Postgres 17 to create databases on');
  return url;
}

export interface TestDatabase {
  config: Config['database'];
  drop(): Promise<void>;
}

export async function createDatabase(): Promise<TestDatabase> {
  const url = new URL(adminUrl());
  const name = `notify_test_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Client({ connectionString: url.toString() });
  await admin.connect();
  await admin.query(`create database ${name}`);
  await admin.end();
  return {
    config: {
      host: url.hostname,
      port: Number(url.port || 5432),
      database: name,
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password) || 'unused',
      poolMax: 10,
    },
    drop: async () => {
      const client = new pg.Client({ connectionString: url.toString() });
      await client.connect();
      await client.query(`drop database if exists ${name} with (force)`);
      await client.end();
    },
  };
}

// Zitadel's token introspection, answering for the tokens a test hands out.
export class FakeZitadel {
  readonly clientId = 'notify-client';
  readonly projectId = '271828182845';
  readonly clientSecret = randomBytes(16).toString('hex');
  readonly tokens = new Map<string, Record<string, unknown>>();
  calls = 0;
  private server: Server | null = null;

  async start(): Promise<string> {
    this.server = createServer((request, response) => {
      let body = '';
      request.on('data', (chunk: Buffer) => (body += chunk.toString()));
      request.on('end', () => {
        this.calls++;
        const expected = `Basic ${Buffer.from(`${this.clientId}:${this.clientSecret}`).toString('base64')}`;
        if (request.url !== '/oauth/v2/introspect' || request.headers.authorization !== expected) {
          response.writeHead(401).end();
          return;
        }
        const token = new URLSearchParams(body).get('token') ?? '';
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify(this.tokens.get(token) ?? { active: false }));
      });
    });
    await new Promise<void>((resolve) => this.server!.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(this.server!.address() as AddressInfo).port}`;
  }

  // A machine user's token, as Zitadel describes it: meant for a project
  // (notify's by default), with or without the publish role there.
  machineToken(userId: string, options: { withRole?: boolean; projectId?: string } = {}): string {
    const project = options.projectId ?? this.projectId;
    const token = randomBytes(24).toString('base64url');
    this.tokens.set(token, {
      active: true,
      sub: userId,
      aud: [project, '999'],
      exp: Math.floor(Date.now() / 1000) + 3600,
      ...(options.withRole === false
        ? {}
        : { [`urn:zitadel:iam:org:project:${project}:roles`]: { 'notify:publish': { '1': 'org' } } }),
    });
    return token;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => this.server?.close(() => resolve()));
  }
}

// An app's ForwardAuth signing key.
export class AppKey {
  private constructor(
    readonly kid: string,
    readonly publicJwk: JWK,
    private readonly privateKey: CryptoKey,
  ) {}

  static async create(kid = randomBytes(4).toString('hex')): Promise<AppKey> {
    const { publicKey, privateKey } = await generateKeyPair('ES256');
    return new AppKey(kid, { ...(await exportJWK(publicKey)), kid, alg: 'ES256', use: 'sig' }, privateKey);
  }

  sign(claims: Record<string, unknown>, options: { expiresIn?: string; issuedAt?: number } = {}): Promise<string> {
    return new SignJWT(claims)
      .setProtectedHeader({ alg: 'ES256', kid: this.kid })
      .setIssuedAt(options.issuedAt)
      .setExpirationTime(options.expiresIn ?? '60s')
      .sign(this.privateKey);
  }
}

export const PUBLISHERS = { wishora: 'machine-wishora', termini: 'machine-termini' } as const;

export interface Harness {
  app: INestApplication;
  url: string;
  zitadel: FakeZitadel;
  database: TestDatabase;
  publisher(app: keyof typeof PUBLISHERS): string;
  close(): Promise<void>;
}

export async function startService(role: Role = 'all', shared?: TestDatabase): Promise<Harness> {
  const database = shared ?? (await createDatabase());
  const zitadel = new FakeZitadel();
  const issuer = await zitadel.start();
  const config: Config = {
    role,
    port: 0,
    database: database.config,
    oidc: { issuer, clientId: zitadel.clientId, clientSecret: zitadel.clientSecret, projectId: zitadel.projectId },
    publishers: new Map(Object.entries(PUBLISHERS).map(([app, user]) => [user, app])),
  };
  // Warnings and errors only, so a failing test's output is readable.
  const app = await createApp(config, ['warn', 'error']);
  await app.listen(0, '127.0.0.1');
  const url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  const tokens = new Map<string, string>();
  return {
    app,
    url,
    zitadel,
    database,
    publisher: (name) => {
      if (!tokens.has(name)) tokens.set(name, zitadel.machineToken(PUBLISHERS[name]));
      return tokens.get(name)!;
    },
    close: async () => {
      await app.close();
      await zitadel.stop();
      if (!shared) await database.drop();
    },
  };
}

// JSON over HTTP, with the machine user or the person's token.
export async function call(
  url: string,
  method: string,
  path: string,
  options: { bearer?: string; notifyToken?: string; body?: unknown } = {},
): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = {};
  if (options.bearer) headers.authorization = `Bearer ${options.bearer}`;
  if (options.notifyToken) headers['x-notify-token'] = options.notifyToken;
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(`${url}${path}`, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

export async function eventually<T>(check: () => Promise<T | undefined | false>, timeoutMs = 10_000): Promise<T> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const result = await check();
    if (result) return result;
    if (Date.now() > until) throw new Error('Timed out waiting');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

// Types most tests use.
export const WISHORA_TYPES = {
  defaultLocale: 'en',
  types: [
    {
      type: 'group.chat',
      params: {
        type: 'object',
        properties: { actor: { type: 'string', maxLength: 50 }, group: { type: 'string', maxLength: 80 } },
        required: ['actor', 'group'],
        additionalProperties: false,
      },
      templates: {
        en: { inApp: { title: '{{actor}} wrote in {{group}}' }, push: { title: 'New message' } },
        sq: { inApp: { title: '{{actor}} shkroi te {{group}}' } },
      },
    },
    {
      type: 'welcome',
      once: true,
      params: { type: 'object', properties: {} },
      templates: { en: { inApp: { title: 'Welcome' } } },
    },
    {
      type: 'silent',
      channels: { inApp: false, email: false, push: false },
      params: { type: 'object', properties: {} },
      templates: { en: { inApp: { title: 'Silent' } } },
    },
  ],
};
