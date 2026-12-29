import { z } from 'zod';

// Every setting the service reads, checked once at start-up so a wrong value
// stops the process before it serves anything (NEST-07). Secrets have no
// default (SECRET-11).

export type Role = 'api' | 'worker' | 'all';

export interface DatabaseConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  poolMax: number;
}

export interface OidcConfig {
  issuer: string;
  clientId: string;
  clientSecret: string;
  // notify's Zitadel project: a publisher's token must be meant for it and
  // carry its role from it.
  projectId: string;
}

export interface PushConfig {
  accessToken: string;
  url: string;
  // Expo's limit is 600 a second for one Expo project.
  perSecond: number;
}

export interface Config {
  role: Role;
  port: number;
  database: DatabaseConfig;
  // Only the api checks machine users; the worker never needs these.
  oidc: OidcConfig | null;
  // Zitadel machine user id → the one app it may publish as.
  publishers: ReadonlyMap<string, string>;
  // Null without an access token: the worker then sends no pushes.
  push: PushConfig | null;
}

const port = z.coerce.number().int().min(1).max(65535);
const text = z.string().trim().min(1);

const envSchema = z.object({
  ROLE: z.enum(['api', 'worker', 'all']).default('api'),
  PORT: port.default(3000),
  DATABASE_HOST: text,
  DATABASE_PORT: port.default(5432),
  DATABASE_NAME: text,
  DATABASE_USER: text,
  DATABASE_PASSWORD: text,
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  OIDC_ISSUER: z.url().optional(),
  OIDC_CLIENT_ID: text.optional(),
  OIDC_CLIENT_SECRET: text.optional(),
  OIDC_PROJECT_ID: z
    .string()
    .regex(/^[0-9]{1,30}$/, 'Zitadel project id (digits)')
    .optional(),
  NOTIFY_PUBLISHERS: z.string().default(''),
  NOTIFY_EXPO_ACCESS_TOKEN: text.optional(),
  NOTIFY_EXPO_URL: z.url().default('https://exp.host'),
  NOTIFY_EXPO_PER_SECOND: z.coerce.number().int().min(1).max(10_000).default(600),
});

export const APP_NAME = /^[a-z][a-z0-9-]{0,62}$/;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // An empty variable means "not set", as in a compose file with `KEY=`.
  const present = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ''));
  const parsed = envSchema.safeParse(present);
  if (!parsed.success) {
    // Names and reasons only: a value could be a secret.
    const problems = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid settings: ${problems.join('; ')}`);
  }
  const e = parsed.data;
  const servesApi = e.ROLE !== 'worker';
  return {
    role: e.ROLE,
    port: e.PORT,
    database: {
      host: e.DATABASE_HOST,
      port: e.DATABASE_PORT,
      database: e.DATABASE_NAME,
      user: e.DATABASE_USER,
      password: e.DATABASE_PASSWORD,
      poolMax: e.DATABASE_POOL_MAX,
    },
    oidc: servesApi ? readOidc(e.OIDC_ISSUER, e.OIDC_CLIENT_ID, e.OIDC_CLIENT_SECRET, e.OIDC_PROJECT_ID) : null,
    publishers: servesApi ? readPublishers(e.NOTIFY_PUBLISHERS) : new Map(),
    push: e.NOTIFY_EXPO_ACCESS_TOKEN
      ? { accessToken: e.NOTIFY_EXPO_ACCESS_TOKEN, url: e.NOTIFY_EXPO_URL, perSecond: e.NOTIFY_EXPO_PER_SECOND }
      : null,
  };
}

function readOidc(issuer?: string, clientId?: string, clientSecret?: string, projectId?: string): OidcConfig {
  if (!issuer || !clientId || !clientSecret || !projectId) {
    throw new Error(
      'Invalid settings: OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET and OIDC_PROJECT_ID are required for ROLE api or all',
    );
  }
  return { issuer: issuer.replace(/\/+$/, ''), clientId, clientSecret, projectId };
}

// "wishora=123456789,termini=987654321": each machine user publishes as one
// app, so app A can never publish as app B (design, Security and data).
function readPublishers(value: string): Map<string, string> {
  const publishers = new Map<string, string>();
  for (const entry of value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)) {
    const [app, userId, extra] = entry.split('=').map((part) => part.trim());
    if (!app || !userId || extra !== undefined || !APP_NAME.test(app)) {
      throw new Error(`Invalid settings: NOTIFY_PUBLISHERS entry "${entry}" must be <app>=<machine user id>`);
    }
    if (publishers.has(userId)) {
      throw new Error(`Invalid settings: NOTIFY_PUBLISHERS lists machine user ${userId} twice`);
    }
    publishers.set(userId, app);
  }
  return publishers;
}
