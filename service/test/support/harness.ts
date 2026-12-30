import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { type AddressInfo, createServer as createTcpServer, type Server as TcpServer, type Socket } from 'node:net';
import { TLSSocket } from 'node:tls';
import { fileURLToPath } from 'node:url';
import { type INestApplication, RequestMethod, type Type } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { MetadataScanner, ModulesContainer, Reflector } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { exportJWK, generateKeyPair, type JWK, SignJWT } from 'jose';
import pg from 'pg';
import { AccountsService } from '../../src/accounts/accounts.service.js';
import type { AccountChannel, PostAccount } from '../../src/admin/admin.contract.js';
import type { By } from '../../src/admin-log/admin-log.service.js';
import { createApp } from '../../src/app.setup.js';
import { AppsService } from '../../src/apps/apps.service.js';
import { ACCESS, type Access } from '../../src/auth/access.js';
import { type CustomerId, Scope } from '../../src/auth/scope.js';
import type { Config, Role } from '../../src/config.js';
import { CustomersService } from '../../src/customers/customers.service.js';
import type { Database } from '../../src/db/database.js';
import { DATABASE } from '../../src/db/db.module.js';
import { customers } from '../../src/db/schema.js';
import { seedCustomer } from './customers.js';
import type { Certificate } from './network.js';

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

export interface SigningKey {
  kid: string;
  alg: string;
  publicKey: CryptoKey;
  privateKey: CryptoKey;
}

export async function signingKey(alg = 'RS256', kid = randomBytes(4).toString('hex')): Promise<SigningKey> {
  return { kid, alg, ...(await generateKeyPair(alg)) };
}

export interface LoginOptions {
  roles?: string[];
  email?: string;
  emailVerified?: boolean;
  audience?: string[];
  // In seconds; below zero for a token that has expired.
  expiresIn?: number;
  key?: SigningKey;
  // Replaces any claim; undefined leaves it out.
  claims?: Record<string, unknown>;
}

// Zitadel's token introspection, answering for the tokens a test hands out,
// and the keys it signs logins with.
export class FakeZitadel {
  readonly clientId = 'notify-client';
  readonly projectId = '271828182845';
  readonly clientSecret = randomBytes(16).toString('hex');
  readonly tokens = new Map<string, Record<string, unknown>>();
  calls = 0;
  issuer = '';
  // The keys it publishes. Logins are signed with the first.
  readonly keys: SigningKey[] = [];
  keysDown = false;
  private server: Server | null = null;

  async start(): Promise<string> {
    this.keys.push(await signingKey());
    this.server = createServer((request, response) => {
      if (request.method === 'GET' && request.url === '/oauth/v2/keys') {
        void this.publishedKeys().then((keys) =>
          response
            .writeHead(this.keysDown ? 503 : 200, { 'content-type': 'application/json' })
            .end(JSON.stringify(this.keysDown ? {} : { keys })),
        );
        return;
      }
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
    this.issuer = `http://127.0.0.1:${(this.server!.address() as AddressInfo).port}`;
    return this.issuer;
  }

  // The ID token of someone who signed in, as the login proxy passes it on.
  loginToken(id: string, options: LoginOptions = {}): Promise<string> {
    const key = options.key ?? this.keys[0]!;
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({
      iss: this.issuer,
      sub: id,
      aud: options.audience ?? [this.clientId, this.projectId],
      azp: this.clientId,
      iat: now,
      exp: now + (options.expiresIn ?? 3600),
      ...(options.email === undefined ? {} : { email: options.email, email_verified: options.emailVerified ?? true }),
      ...(options.roles
        ? {
            [`urn:zitadel:iam:org:project:${this.projectId}:roles`]: Object.fromEntries(
              options.roles.map((role) => [role, { '1': 'org' }]),
            ),
          }
        : {}),
      ...options.claims,
    })
      .setProtectedHeader({ alg: key.alg, kid: key.kid })
      .sign(key.privateKey);
  }

  private publishedKeys(): Promise<JWK[]> {
    return Promise.all(
      this.keys.map(async ({ kid, alg, publicKey }) => ({ ...(await exportJWK(publicKey)), kid, alg, use: 'sig' })),
    );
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

// Expo's push service. Accepts every message unless a test says otherwise.
export class FakeExpo {
  readonly accessToken = randomBytes(16).toString('hex');
  // Tokens of other accounts that it takes too.
  readonly otherTokens = new Set<string>();
  // Which token asked for what, in order: the phones or the receipts.
  readonly asked: { accessToken: string; about: string[] }[] = [];
  // Every send request, in order: its messages.
  readonly requests: Record<string, any>[][] = [];
  // Answers waiting to be used once instead of accepting, oldest first.
  readonly failures: { status: number; code: string }[] = [];
  // Tokens refused with a ticket error (their code), and tokens that make
  // Expo refuse the whole request, like one of another Expo project.
  readonly ticketErrors = new Map<string, string>();
  readonly poison = new Set<string>();
  // Ticket id → receipt. An accepted message has none until a test adds it.
  readonly receipts = new Map<string, Record<string, unknown>>();
  // Requests with these access tokens wait here for answerAll().
  readonly silentFor = new Set<string>();
  readonly unanswered: (() => void)[] = [];
  url = '';
  private server: Server | null = null;

  async start(): Promise<this> {
    this.server = createServer((request, response) => {
      let body = '';
      request.on('data', (chunk: Buffer) => (body += chunk.toString()));
      request.on('end', () => {
        const { authorization } = request.headers;
        const say = () => {
          const [status, answer] = this.answer(request.url ?? '', authorization, JSON.parse(body));
          response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(answer));
        };
        if (this.silentFor.has(authorization?.replace('Bearer ', '') ?? '')) this.unanswered.push(say);
        else say();
      });
    });
    await new Promise<void>((resolve) => this.server!.listen(0, '127.0.0.1', resolve));
    this.url = `http://127.0.0.1:${(this.server!.address() as AddressInfo).port}`;
    return this;
  }

  answerAll(): void {
    this.silentFor.clear();
    for (const say of this.unanswered.splice(0)) say();
  }

  sentTo(token: string): Record<string, any>[] {
    return this.requests.flat().filter((message) => message.to === token);
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
  }

  private answer(path: string, authorization: string | undefined, body: any): [number, unknown] {
    const refused = (status: number, code: string): [number, unknown] => [
      status,
      { errors: [{ code, message: code }] },
    ];
    const accessToken = authorization?.replace('Bearer ', '') ?? '';
    if (accessToken !== this.accessToken && !this.otherTokens.has(accessToken)) {
      return refused(401, 'AUTHENTICATION_ERROR');
    }
    this.asked.push({ accessToken, about: body.ids ?? body.map((message: any) => message.to) });
    if (path === '/--/api/v2/push/getReceipts') {
      const known = (body.ids as string[]).filter((id) => this.receipts.has(id));
      return [200, { data: Object.fromEntries(known.map((id) => [id, this.receipts.get(id)])) }];
    }
    if (path !== '/--/api/v2/push/send') return refused(404, 'NOT_FOUND');
    this.requests.push(body);
    const failure = this.failures.shift();
    if (failure) return refused(failure.status, failure.code);
    if (body.length > 1 && body.some((message: any) => this.poison.has(message.to))) {
      return refused(400, 'PUSH_TOO_MANY_EXPERIENCE_IDS');
    }
    return [
      200,
      {
        data: body.map((message: any) => {
          const error = this.ticketErrors.get(message.to);
          return error
            ? { status: 'error', message: 'refused', details: { error } }
            : { status: 'ok', id: `ticket-${message.to}-${message.data.href}` };
        }),
      },
    ];
  }
}

// A mail server, without encryption when it has no certificate. Takes every
// mail unless a test says otherwise.
export class FakeSmtp {
  readonly mails: { from: string; to: string; source: string }[] = [];
  // Answers to the next mails' recipient instead of taking them, oldest first.
  readonly refusals: string[] = [];
  // The only login it takes. Without one it asks for none, also not for the account's.
  login: { user: string; password: string } | null = null;
  // How long it takes for each answer.
  slowMs = 0;
  // Greets, and then says nothing any more. DATA: only when it is to get the mail.
  silent: boolean | 'DATA' = false;
  // Takes each mail, but never says so.
  confirms = true;
  // For STARTTLS, or with `encrypted` from the start (as on port 465).
  certificate: Certificate | null = null;
  encrypted = false;
  // The names that clients asked for when they started to encrypt.
  readonly askedFor: (string | false | null)[] = [];
  // Connections it ever had.
  opened = 0;
  port = 0;
  private server: TcpServer | null = null;
  private readonly sockets = new Set<Socket>();

  async start(port = 0): Promise<this> {
    this.server = createTcpServer((socket) => {
      this.sockets.add(socket);
      this.opened++;
      socket.on('close', () => this.sockets.delete(socket)).on('error', () => {});
      this.talk(this.encrypted ? this.encrypt(socket) : socket, '220 fake');
    });
    await new Promise<void>((resolve) => this.server!.listen(port, '127.0.0.1', resolve));
    this.port = (this.server!.address() as AddressInfo).port;
    return this;
  }

  to(address: string): { from: string; to: string; source: string }[] {
    return this.mails.filter((mail) => mail.to === address);
  }

  // How many talk to it now.
  get open(): number {
    return this.sockets.size;
  }

  hangUp(): void {
    for (const socket of this.sockets) socket.destroy();
  }

  async stop(): Promise<void> {
    this.hangUp();
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
  }

  private encrypt(socket: Socket): Socket {
    const encrypted = new TLSSocket(socket, { isServer: true, ...this.certificate });
    encrypted.on('error', () => {}).on('secure', () => this.askedFor.push(encrypted.servername));
    return encrypted;
  }

  private talk(socket: Socket, greeting?: string): void {
    const write = (line: string) => socket.write(`${line}\r\n`);
    const say = (line: string) => (this.slowMs ? setTimeout(write, this.slowMs, line) : write(line));
    let from = '';
    let to = '';
    let source: string[] | null = null;
    let rest = '';
    const read = (line: string) => {
      if (this.silent === true) return;
      if (source) {
        if (line !== '.') {
          source.push(line.startsWith('..') ? line.slice(1) : line);
          return;
        }
        this.mails.push({ from, to, source: source.join('\n') });
        source = null;
        if (this.confirms) say('250 taken');
        return;
      }
      const address = /<([^>]*)>/.exec(line)?.[1] ?? '';
      const command = line.slice(0, 4).toUpperCase();
      if (command === 'STAR') {
        if (!this.certificate) return void say('502 no encryption here');
        socket.removeAllListeners('data');
        write('220 go on');
        return this.talk(this.encrypt(socket));
      }
      if (command === 'EHLO' && this.login) {
        say('250-fake');
        return void say('250 AUTH PLAIN');
      }
      if (command === 'AUTH' && this.login) {
        const { user, password } = this.login;
        const right = `AUTH PLAIN ${Buffer.from(`\0${user}\0${password}`).toString('base64')}`;
        return void say(line === right ? '235 welcome' : '535 5.7.8 wrong user or password');
      }
      if (command === 'MAIL') from = address;
      if (command === 'RCPT') {
        to = address;
        const refusal = this.refusals.shift();
        if (refusal) return void say(refusal);
      }
      if (command === 'DATA') {
        if (this.silent) return;
        source = [];
        return void say('354 go on');
      }
      say(command === 'QUIT' ? '221 bye' : '250 ok');
    };
    if (greeting) say(greeting);
    socket.on('data', (chunk) => {
      rest += chunk.toString();
      const lines = rest.split('\r\n');
      rest = lines.pop() ?? '';
      lines.forEach(read);
    });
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

const UNSUBSCRIBE_SECRET = randomBytes(32).toString('hex');
// One for all roles of a run, as they share it in a real installation.
const SETTINGS_KEY = randomBytes(32).toString('hex');
// Only goes into links: the service's real port is not known yet here.
export const PUBLIC_URL = 'https://notify.example.test';

// A page of two files: most tests don't need the built one.
const TEST_PAGE = fileURLToPath(new URL('./page', import.meta.url));

export interface Harness {
  app: INestApplication;
  url: string;
  zitadel: FakeZitadel;
  database: TestDatabase;
  publisher(app: keyof typeof PUBLISHERS): string;
  close(): Promise<void>;
}

export async function startService(
  role: Role = 'all',
  shared?: TestDatabase,
  // The accounts of the customer Test, which has both apps. Without them,
  // pushes and emails are off.
  expo?: FakeExpo,
  smtp?: FakeSmtp,
  // Settings that differ from the usual ones.
  overrides: Partial<Config> = {},
  // What it serves as the owner's page.
  pageFolder = TEST_PAGE,
): Promise<Harness> {
  const database = shared ?? (await createDatabase());
  const zitadel = new FakeZitadel();
  const issuer = await zitadel.start();
  const config: Config = {
    role,
    port: 0,
    database: database.config,
    oidc: { issuer, clientId: zitadel.clientId, clientSecret: zitadel.clientSecret, projectId: zitadel.projectId },
    // Never the real Expo: without a fake one, nobody listens there.
    expo: { url: expo?.url ?? 'http://127.0.0.1:1', perSecond: 600 },
    // FakeSmtp has no encryption.
    smtpSecurity: 'none',
    unsubscribeSecret: UNSUBSCRIBE_SECRET,
    publicUrl: PUBLIC_URL,
    settingsKeys: { current: SETTINGS_KEY, previous: null },
    ...overrides,
  };
  // Warnings and errors only, so a failing test's output is readable.
  const app = await createApp(config, { logLevels: ['warn', 'error'], pageFolder });
  const tables = app.get<Database>(DATABASE);
  // Once per database: several services may share one.
  if ((await tables.db.$count(customers)) === 0) {
    const apps = Object.entries(PUBLISHERS).map(([name, publisherId]) => ({ app: name, publisherId }));
    await seedCustomer(tables, { name: 'Test', apps });
    const accounts = expo || smtp ? await accountsOf({ app }) : null;
    if (expo) await accounts!.savePush(expo.accessToken);
    if (smtp) await accounts!.saveMail(smtp);
  }
  await app.listen(config.port, '127.0.0.1');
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

// The login of every mail account here.
export const MAIL_LOGIN = { user: 'mailer', password: 'fake-mail-password' };

const OWNER: By = { admin: { id: 'owner', email: 'owner@example.test', isOwner: true }, requestId: 'setup' };

// A customer's accounts, one for each channel, that all its apps use. Not
// over HTTP: the page takes only real mail ports, and the fake one has any.
export async function accountsOf({ app }: Pick<Harness, 'app'>, customer = 'Test') {
  const accounts = app.get(AccountsService);
  const customersService = app.get(CustomersService);
  const { id } = (await customersService.list(Scope.everything)).find(({ name }) => name === customer)!;
  const customerId = id as CustomerId;
  const find = async (channel: AccountChannel) =>
    (await accounts.list(Scope.everything)).find(
      (account) => account.customerId === customerId && account.channel === channel,
    );
  const use = async (channel: AccountChannel, accountId: string | null) => {
    const apps = (await app.get(AppsService).list(Scope.everything)).filter((one) => one.customerId === customerId);
    for (const one of apps)
      await accounts.changeApp(OWNER, customerId, one.app, { accounts: { [channel]: accountId } });
  };
  // Changes the account when there is one.
  const save = async (channel: AccountChannel, body: PostAccount) => {
    const saved = await find(channel);
    if (saved) await accounts.change(OWNER, customerId, saved.id, body);
    const { id } = saved ?? (await accounts.add(OWNER, customerId, body));
    await use(channel, id);
    return id;
  };
  return {
    customerId,
    find,
    saveMail: ({ port }: { port: number }, from = 'mail@example.test') => {
      const account = { provider: 'smtp', name: 'Mail server', host: '127.0.0.1', port, from, ...MAIL_LOGIN };
      return save('email', account as PostAccount);
    },
    savePush: (accessToken: string) => save('push', { provider: 'expo', name: 'Expo', accessToken }),
    switchOff: (channel: AccountChannel) => use(channel, null),
    pause: (paused: boolean) => customersService.change(OWNER, customerId, { paused }),
  };
}

// Every route of the admin page, as "GET /admin/api/me". From Nest's own
// router, so that a test can't forget a new one.
export function adminRoutes({ app }: Harness): string[] {
  return (app as NestExpressApplication)
    .getHttpAdapter()
    .getInstance()
    .router.stack.flatMap(({ route }: any) =>
      route?.path.startsWith('/admin/api')
        ? Object.keys(route.methods).map((method) => `${method.toUpperCase()} ${route.path}`)
        : [],
    )
    .sort() as string[];
}

// Every route with this @Allow, wherever it is, written like adminRoutes. From
// the controllers, since the router doesn't know who may call a route.
export function routesAllowing({ app }: Harness, access: Access): string[] {
  const reflector = new Reflector();
  const controllers = [...app.get(ModulesContainer).values()].flatMap((module) =>
    [...module.controllers.values()].map(({ metatype }) => metatype as Type),
  );
  return controllers
    .flatMap((controller) =>
      new MetadataScanner().getAllMethodNames(controller.prototype).flatMap((name) => {
        const handler = controller.prototype[name];
        const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
        if (method === undefined || reflector.getAllAndOverride(ACCESS, [handler, controller]) !== access) return [];
        const parts = [controller, handler].map((target) => Reflect.getMetadata(PATH_METADATA, target) as string);
        const path = parts.flatMap((part) => part.split('/')).filter(Boolean);
        return [`${RequestMethod[method]} /${path.join('/')}`];
      }),
    )
    .sort();
}

// JSON over HTTP, with the machine user or the person's token.
export async function call(
  url: string,
  method: string,
  path: string,
  options: { bearer?: string; notifyToken?: string; origin?: string; body?: unknown } = {},
): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = {};
  if (options.bearer) headers.authorization = `Bearer ${options.bearer}`;
  if (options.notifyToken) headers['x-notify-token'] = options.notifyToken;
  if (options.origin) headers.origin = options.origin;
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

// For what is asked again before the account's rest is over.
export const END_RESTS = 'update account_status set rest_until = null';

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
      type: 'gift.reserved',
      channels: { inApp: true, email: false, push: true },
      params: {
        type: 'object',
        properties: { event: { type: 'string', maxLength: 80 } },
        required: ['event'],
        additionalProperties: false,
      },
      pushParams: ['event'],
      templates: {
        en: {
          inApp: { title: 'A gift was reserved for {{event}}' },
          push: { title: 'A gift was reserved', body: 'For {{event}}' },
        },
        sq: {
          inApp: { title: 'U rezervua një dhuratë për {{event}}' },
          push: { title: 'U rezervua një dhuratë', body: 'Për {{event}}' },
        },
      },
    },
    {
      type: 'silent',
      channels: { inApp: false, email: false, push: false },
      params: { type: 'object', properties: {} },
      templates: { en: { inApp: { title: 'Silent' } } },
    },
  ],
};
