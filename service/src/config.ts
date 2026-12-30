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
  login: { user: string; password: string };
  // The address emails come from; each app adds its own name.
  from: string;
  // Whether it may have a private address: it had one when the owner saved
  // it. Any other server must be on the internet.
  privateAllowed: boolean;
}

export interface Config {
  role: Role;
  port: number;
  database: DatabaseConfig;
  // The api checks machine users and the page checks logins; the worker never
  // needs these.
  oidc: OidcConfig | null;
  expo: ExpoConfig;
  // NOTIFY_SMTP_SECURITY=none: a mail server on this machine is reached
  // without encryption (savedMailSecurity).
  smtpSecurity: 'none' | null;
  // Signs the unsubscribe links (worker) and checks them (api).
  unsubscribeSecret: string | null;
  // notify's own public address, without a trailing slash. The unsubscribe
  // links lead there (worker), and only from there the page may change
  // something (admin).
  publicUrl: string | null;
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
  NOTIFY_EXPO_URL: z.url().default('https://exp.host'),
  NOTIFY_EXPO_PER_SECOND: z.coerce.number().int().min(1).max(10_000).default(600),
  NOTIFY_SMTP_SECURITY: z.literal('none').optional(),
  NOTIFY_PUBLIC_URL: z.url({ protocol: /^https?$/ }).optional(),
  NOTIFY_UNSUBSCRIBE_SECRET: z.string().min(32).optional(),
  NOTIFY_SETTINGS_KEY: z.string().min(32).optional(),
  NOTIFY_SETTINGS_KEY_PREVIOUS: z.string().min(32).optional(),
});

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
  const missing = neededBy(e.ROLE).filter((name) => !e[name]);
  if (missing.length) throw new Error(`Invalid settings: ${missing.join(', ')}: needed for ROLE=${e.ROLE}`);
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
    expo: { url: e.NOTIFY_EXPO_URL, perSecond: e.NOTIFY_EXPO_PER_SECOND },
    smtpSecurity: e.NOTIFY_SMTP_SECURITY ?? null,
    unsubscribeSecret: e.NOTIFY_UNSUBSCRIBE_SECRET ?? null,
    publicUrl: e.NOTIFY_PUBLIC_URL?.replace(/\/+$/, '') ?? null,
    settingsKeys: e.NOTIFY_SETTINGS_KEY
      ? { current: e.NOTIFY_SETTINGS_KEY, previous: e.NOTIFY_SETTINGS_KEY_PREVIOUS ?? null }
      : null,
  };
}

// A password never crosses a network unencrypted, so `none` is only for these.
const isThisMachine = (host: string): boolean => ['127.0.0.1', '::1', 'localhost'].includes(host);
const securityOfPort = (smtpPort: number): MailSecurity => (smtpPort === 465 ? 'tls' : 'starttls');

// How to reach an account's mail server: encrypted, except for one on this
// machine when the variable says `none` (development and tests).
export function savedMailSecurity(host: string, smtpPort: number, variable: Config['smtpSecurity']): MailSecurity {
  return variable === 'none' && isThisMachine(host) ? 'none' : securityOfPort(smtpPort);
}

// Without them the worker could not open a secret or link to unsubscribing,
// and would only say so once something is to be sent.
function neededBy(role: Role) {
  return [
    ...(works(role) || servesAdmin(role) ? (['NOTIFY_PUBLIC_URL'] as const) : []),
    ...(works(role) ? (['NOTIFY_UNSUBSCRIBE_SECRET'] as const) : []),
    ...(works(role) || servesAdmin(role) ? (['NOTIFY_SETTINGS_KEY'] as const) : []),
  ];
}

function readOidc(issuer?: string, clientId?: string, clientSecret?: string, projectId?: string): OidcConfig {
  if (!issuer || !clientId || !clientSecret || !projectId) {
    throw new Error(
      'Invalid settings: OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET and OIDC_PROJECT_ID are required for ROLE api, admin or all',
    );
  }
  return { issuer: issuer.replace(/\/+$/, ''), clientId, clientSecret, projectId };
}
