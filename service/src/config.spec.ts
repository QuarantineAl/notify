import { describe, expect, it } from 'vitest';
import { type Config, loadConfig, type Role, savedMailSecurity, servesAdmin, servesApi, works } from './config.js';

const base = {
  DATABASE_HOST: 'localhost',
  DATABASE_NAME: 'notify',
  DATABASE_USER: 'notify',
  DATABASE_PASSWORD: 'fake-password',
  OIDC_ISSUER: 'https://auth.example.test/',
  OIDC_CLIENT_ID: 'client',
  OIDC_CLIENT_SECRET: 'fake-secret',
  OIDC_PROJECT_ID: '123456',
};

// What the worker needs besides.
const worksWith = {
  NOTIFY_PUBLIC_URL: 'https://notify.example.test/',
  NOTIFY_UNSUBSCRIBE_SECRET: 'x'.repeat(32),
  NOTIFY_SETTINGS_KEY: 'k'.repeat(32),
};

describe('loadConfig', () => {
  it('uses the defaults', () => {
    const config = loadConfig(base);
    expect(config.role).toBe('api');
    expect(config.port).toBe(3000);
    expect(config.database.port).toBe(5432);
    expect(config.oidc?.issuer).toBe('https://auth.example.test');
  });

  it('reads PORT', () => {
    expect(loadConfig({ ...base, PORT: '8080' }).port).toBe(8080);
  });

  it.each(['abc', '0', '70000', '3.5'])('refuses PORT=%s', (value) => {
    expect(() => loadConfig({ ...base, PORT: value })).toThrow(/PORT/);
  });

  it('needs the database settings', () => {
    expect(() => loadConfig({ ...base, DATABASE_PASSWORD: '' })).toThrow(/DATABASE_PASSWORD/);
  });

  it('never puts a value in the error', () => {
    expect(() => loadConfig({ ...base, DATABASE_PORT: 'secret-looking' })).toThrow(/^(?!.*secret-looking)/);
  });

  it('needs OIDC for the api but not for the worker', () => {
    expect(() => loadConfig({ ...base, OIDC_CLIENT_SECRET: '' })).toThrow(/OIDC/);
    expect(() => loadConfig({ ...base, OIDC_PROJECT_ID: '' })).toThrow(/OIDC_PROJECT_ID/);
    expect(() => loadConfig({ ...base, OIDC_PROJECT_ID: 'abc' })).toThrow(/OIDC_PROJECT_ID/);
    const worker = loadConfig({ ...base, ...worksWith, ROLE: 'worker', OIDC_CLIENT_SECRET: '' });
    expect(worker.oidc).toBeNull();
  });

  it("knows Expo's address and pace", () => {
    expect(loadConfig(base).expo).toEqual({ url: 'https://exp.host', perSecond: 600 });
    const changed = { ...base, NOTIFY_EXPO_URL: 'http://localhost:8081', NOTIFY_EXPO_PER_SECOND: '300' };
    expect(loadConfig(changed).expo).toEqual({ url: 'http://localhost:8081', perSecond: 300 });
  });

  it.each(['0', '-5', 'fast'])('refuses NOTIFY_EXPO_PER_SECOND=%s', (value) => {
    expect(() => loadConfig({ ...base, NOTIFY_EXPO_PER_SECOND: value })).toThrow(/NOTIFY_EXPO_PER_SECOND/);
  });

  it('knows one word for the encryption of mail: none, for a server on this machine', () => {
    expect(loadConfig(base).smtpSecurity).toBeNull();
    expect(loadConfig({ ...base, NOTIFY_SMTP_SECURITY: 'none' }).smtpSecurity).toBe('none');
    expect(() => loadConfig({ ...base, NOTIFY_SMTP_SECURITY: 'starttls' })).toThrow(/NOTIFY_SMTP_SECURITY/);
  });

  it.each<[string, number, Config['smtpSecurity'], string]>([
    ['smtp.example.test', 465, null, 'tls'],
    ['smtp.example.test', 587, null, 'starttls'],
    ['smtp.example.test', 2525, null, 'starttls'],
    // Only for a server on this machine.
    ['127.0.0.1', 587, 'none', 'none'],
    ['localhost', 465, 'none', 'none'],
    ['::1', 2525, 'none', 'none'],
    ['smtp.example.test', 587, 'none', 'starttls'],
    ['localhost.example.test', 465, 'none', 'tls'],
    ['localhost', 587, null, 'starttls'],
  ])('an account: %s:%s with %s is sent with %s', (host, port, variable, security) => {
    expect(savedMailSecurity(host, port, variable)).toBe(security);
  });

  it.each<[Role, boolean, boolean, boolean]>([
    ['api', true, false, false],
    ['worker', false, true, false],
    ['admin', false, false, true],
    ['all', true, true, true],
  ])('ROLE=%s: serves the api %s, works jobs %s, serves the page %s', (role, api, jobs, admin) => {
    expect([servesApi(role), works(role), servesAdmin(role)]).toEqual([api, jobs, admin]);
  });

  const page = {
    ...base,
    ROLE: 'admin',
    NOTIFY_SETTINGS_KEY: 'k'.repeat(32),
    NOTIFY_PUBLIC_URL: 'https://notify.example.test/',
  };

  it('the page needs its key, its address and the login, and no unsubscribe secret', () => {
    expect(() => loadConfig({ ...page, NOTIFY_SETTINGS_KEY: '', NOTIFY_PUBLIC_URL: '' })).toThrow(
      'Invalid settings: NOTIFY_PUBLIC_URL, NOTIFY_SETTINGS_KEY: needed for ROLE=admin',
    );
    expect(() => loadConfig({ ...page, OIDC_CLIENT_SECRET: '' })).toThrow(/OIDC/);
    const config = loadConfig(page);
    expect(config.settingsKeys).toEqual({ current: 'k'.repeat(32), previous: null });
    expect(config.publicUrl).toBe('https://notify.example.test');
    expect(config.oidc).not.toBeNull();
    expect(config.unsubscribeSecret).toBeNull();
  });

  it.each(['worker', 'all'])(
    'the worker does not start without its key, its address or the unsubscribe secret (ROLE=%s)',
    (role) => {
      expect(() => loadConfig({ ...base, ROLE: role })).toThrow(
        `Invalid settings: NOTIFY_PUBLIC_URL, NOTIFY_UNSUBSCRIBE_SECRET, NOTIFY_SETTINGS_KEY: needed for ROLE=${role}`,
      );
      for (const name of Object.keys(worksWith)) {
        expect(() => loadConfig({ ...base, ...worksWith, ROLE: role, [name]: '' })).toThrow(
          `Invalid settings: ${name}: needed for ROLE=${role}`,
        );
      }
      const config = loadConfig({ ...base, ...worksWith, ROLE: role });
      expect(config.unsubscribeSecret).toBe('x'.repeat(32));
    },
  );

  it('the api needs none of them', () => {
    expect(loadConfig(base)).toMatchObject({ settingsKeys: null, publicUrl: null, unsubscribeSecret: null });
  });

  it('reads the previous settings key, for changing the key', () => {
    const config = loadConfig({ ...page, NOTIFY_SETTINGS_KEY_PREVIOUS: 'p'.repeat(32) });
    expect(config.settingsKeys?.previous).toBe('p'.repeat(32));
  });

  it.each(['NOTIFY_SETTINGS_KEY', 'NOTIFY_SETTINGS_KEY_PREVIOUS'])('refuses a short %s', (name) => {
    expect(() => loadConfig({ ...page, [name]: 'short' })).toThrow(name);
  });
});
