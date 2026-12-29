import { z } from 'zod';

// Every setting the service reads, checked once at start-up so a wrong value
// stops the process before it serves anything (NEST-07). Secrets have no
// default (SECRET-11).

export type Role = 'api' | 'worker' | 'admin' | 'all';

// Ask what a role does, never which role it isn't: the next role would slip in.
export const servesApi = (role: Role): boolean => ['api', 'all'].includes(role);
export const works = (role: Role): boolean => ['worker', 'all'].includes(role);
export const servesAdmin = (role: Role): boolean => ['admin', 'all'].includes(role);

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

export interface ExpoConfig {
  url: string;
  // Expo's limit is 600 a second for one Expo project.
  perSecond: number;
}

// All that sending a push needs.
export interface PushConfig extends ExpoConfig {
  accessToken: string;
}

// tls: encrypted from the start (port 465). starttls: must switch to it (port
// 587). none: only for a server on this machine, in tests.
export type MailSecurity = 'tls' | 'starttls' | 'none';

export interface EmailConfig {
  host: string;
  port: number;
  security: MailSecurity;
  login: { user: string; password: string } | null;
  // The address emails come from; each app adds its own name.
  from: string;
}

export interface Config {
  role: Role;
  port: number;
  database: DatabaseConfig;
  // The api checks machine users and the page checks logins; the worker never
  // needs these.
  oidc: OidcConfig | null;
  // Zitadel machine user id → the one app it may publish as.
  publishers: ReadonlyMap<string, string>;
  // The access token in the variables, or null. One saved on the page wins.
  push: { accessToken: string } | null;
  // Always there: the token may also be saved on the page.
  expo: ExpoConfig;
  // The mail account in the variables, or null. One saved on the page wins.
  email: EmailConfig | null;
  // What NOTIFY_SMTP_SECURITY says. For an account saved on the page only
  // `none` matters (savedMailSecurity).
  smtpSecurity: MailSecurity | null;
  // Signs the unsubscribe links (worker) and checks them (api).
  unsubscribeSecret: string | null;
  // notify's own public address, without a trailing slash.
  publicUrl: string | null;
  // What an unsubscribe link is made of. Null when either part is missing.
  mailLinks: { publicUrl: string; unsubscribeSecret: string } | null;
  // Encrypt the secrets entered on the page. The previous key is only set
  // while the key is being changed (ADR 0005).
  settingsKeys: { current: string; previous: string | null } | null;
}

const port = z.coerce.number().int().min(1).max(65535);
const text = z.string().trim().min(1);

const envSchema = z.object({
  ROLE: z.enum(['api', 'worker', 'admin', 'all']).default('api'),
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
  NOTIFY_SMTP_HOST: text.optional(),
  NOTIFY_SMTP_PORT: port.default(587),
  NOTIFY_SMTP_SECURITY: z.enum(['tls', 'starttls', 'none']).optional(),
  NOTIFY_SMTP_USER: text.optional(),
  NOTIFY_SMTP_PASSWORD: z.string().optional(),
  NOTIFY_SMTP_FROM: z.email().optional(),
  NOTIFY_PUBLIC_URL: z.url({ protocol: /^https?$/ }).optional(),
  NOTIFY_UNSUBSCRIBE_SECRET: z.string().min(32).optional(),
  NOTIFY_SETTINGS_KEY: z.string().min(32).optional(),
  NOTIFY_SETTINGS_KEY_PREVIOUS: z.string().min(32).optional(),
});
type Env = z.infer<typeof envSchema>;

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
  if (servesAdmin(e.ROLE)) {
    const missing = (['NOTIFY_PUBLIC_URL', 'NOTIFY_SETTINGS_KEY'] as const).filter((name) => !e[name]);
    if (missing.length) {
      const required = `${missing.join(' and ')} ${missing.length > 1 ? 'are' : 'is'} required`;
      throw new Error(`Invalid settings: ${required} for ROLE admin or all`);
    }
  }
  const publicUrl = e.NOTIFY_PUBLIC_URL?.replace(/\/+$/, '') ?? null;
  const unsubscribeSecret = e.NOTIFY_UNSUBSCRIBE_SECRET ?? null;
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
    oidc:
      servesApi(e.ROLE) || servesAdmin(e.ROLE)
        ? readOidc(e.OIDC_ISSUER, e.OIDC_CLIENT_ID, e.OIDC_CLIENT_SECRET, e.OIDC_PROJECT_ID)
        : null,
    publishers: servesApi(e.ROLE) ? readPublishers(e.NOTIFY_PUBLISHERS) : new Map(),
    push: e.NOTIFY_EXPO_ACCESS_TOKEN ? { accessToken: e.NOTIFY_EXPO_ACCESS_TOKEN } : null,
    expo: { url: e.NOTIFY_EXPO_URL, perSecond: e.NOTIFY_EXPO_PER_SECOND },
    email: works(e.ROLE) ? readEmail(e) : null,
    smtpSecurity: e.NOTIFY_SMTP_SECURITY ?? null,
    unsubscribeSecret,
    publicUrl,
    mailLinks: publicUrl && unsubscribeSecret ? { publicUrl, unsubscribeSecret } : null,
    settingsKeys: e.NOTIFY_SETTINGS_KEY
      ? { current: e.NOTIFY_SETTINGS_KEY, previous: e.NOTIFY_SETTINGS_KEY_PREVIOUS ?? null }
      : null,
  };
}

// A password never crosses a network unencrypted, so `none` is only for these.
const isThisMachine = (host: string): boolean => ['127.0.0.1', '::1', 'localhost'].includes(host);
const securityOfPort = (smtpPort: number): MailSecurity => (smtpPort === 465 ? 'tls' : 'starttls');

// How to reach the mail server of an account saved on the page: encrypted,
// except for one on this machine when the variable says `none` (development
// and tests).
export function savedMailSecurity(host: string, smtpPort: number, variable: MailSecurity | null): MailSecurity {
  return variable === 'none' && isThisMachine(host) ? 'none' : securityOfPort(smtpPort);
}

function readEmail(e: Env): EmailConfig | null {
  const host = e.NOTIFY_SMTP_HOST;
  if (!host) return null;
  if (!e.NOTIFY_SMTP_FROM || !e.NOTIFY_PUBLIC_URL || !e.NOTIFY_UNSUBSCRIBE_SECRET) {
    throw new Error(
      'Invalid settings: NOTIFY_SMTP_FROM, NOTIFY_PUBLIC_URL and NOTIFY_UNSUBSCRIBE_SECRET are required with NOTIFY_SMTP_HOST',
    );
  }
  if (!e.NOTIFY_SMTP_USER !== !e.NOTIFY_SMTP_PASSWORD) {
    throw new Error('Invalid settings: NOTIFY_SMTP_USER and NOTIFY_SMTP_PASSWORD go together');
  }
  const security = e.NOTIFY_SMTP_SECURITY ?? securityOfPort(e.NOTIFY_SMTP_PORT);
  if (security === 'none' && !isThisMachine(host)) {
    throw new Error('Invalid settings: NOTIFY_SMTP_SECURITY=none is only for a mail server on this machine');
  }
  return {
    host,
    port: e.NOTIFY_SMTP_PORT,
    security,
    login:
      e.NOTIFY_SMTP_USER && e.NOTIFY_SMTP_PASSWORD
        ? { user: e.NOTIFY_SMTP_USER, password: e.NOTIFY_SMTP_PASSWORD }
        : null,
    from: e.NOTIFY_SMTP_FROM,
  };
}

function readOidc(issuer?: string, clientId?: string, clientSecret?: string, projectId?: string): OidcConfig {
  if (!issuer || !clientId || !clientSecret || !projectId) {
    throw new Error(
      'Invalid settings: OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET and OIDC_PROJECT_ID are required for ROLE api, admin or all',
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
