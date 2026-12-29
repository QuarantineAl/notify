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

describe('loadConfig', () => {
  it('uses the defaults', () => {
    const config = loadConfig(base);
    expect(config.role).toBe('api');
    expect(config.port).toBe(3000);
    expect(config.database.port).toBe(5432);
    expect(config.oidc?.issuer).toBe('https://auth.example.test');
    expect(config.publishers.size).toBe(0);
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
    const worker = loadConfig({ ...base, ROLE: 'worker', OIDC_CLIENT_SECRET: '' });
    expect(worker.oidc).toBeNull();
  });

  it('maps each machine user to one app', () => {
    const config = loadConfig({ ...base, NOTIFY_PUBLISHERS: 'wishora=111, termini=222' });
    expect(config.publishers.get('111')).toBe('wishora');
    expect(config.publishers.get('222')).toBe('termini');
  });

  it.each(['wishora', 'wishora=1=2', 'Bad=1', 'a=1,b=1'])('refuses NOTIFY_PUBLISHERS=%s', (value) => {
    expect(() => loadConfig({ ...base, NOTIFY_PUBLISHERS: value })).toThrow(/NOTIFY_PUBLISHERS/);
  });

  it('keeps pushes off until there is an Expo access token', () => {
    expect(loadConfig(base).push).toBeNull();
    expect(loadConfig({ ...base, NOTIFY_EXPO_ACCESS_TOKEN: 'fake-token' }).push).toEqual({ accessToken: 'fake-token' });
  });

  it("knows Expo's address and pace also without a token, which the page may give later", () => {
    expect(loadConfig(base).expo).toEqual({ url: 'https://exp.host', perSecond: 600 });
    const changed = { ...base, NOTIFY_EXPO_URL: 'http://localhost:8081', NOTIFY_EXPO_PER_SECOND: '300' };
    expect(loadConfig(changed).expo).toEqual({ url: 'http://localhost:8081', perSecond: 300 });
  });

  it.each(['0', '-5', 'fast'])('refuses NOTIFY_EXPO_PER_SECOND=%s', (value) => {
    expect(() => loadConfig({ ...base, NOTIFY_EXPO_PER_SECOND: value })).toThrow(/NOTIFY_EXPO_PER_SECOND/);
  });

  const mail = {
    ...base,
    ROLE: 'worker',
    NOTIFY_SMTP_HOST: 'smtp.example.test',
    NOTIFY_SMTP_FROM: 'mail@example.test',
    NOTIFY_PUBLIC_URL: 'https://notify.example.test/',
    NOTIFY_UNSUBSCRIBE_SECRET: 'x'.repeat(32),
  };

  it('sends emails only with a mail server, always encrypted', () => {
    expect(loadConfig({ ...base, ROLE: 'worker' }).email).toBeNull();
    expect(loadConfig(mail).email).toEqual({
      host: 'smtp.example.test',
      port: 587,
      security: 'starttls',
      login: null,
      from: 'mail@example.test',
    });
    expect(loadConfig({ ...mail, NOTIFY_SMTP_PORT: '465' }).email?.security).toBe('tls');
    expect(() => loadConfig({ ...mail, NOTIFY_SMTP_SECURITY: 'none' })).toThrow(/NOTIFY_SMTP_SECURITY/);
  });

  it('says which encryption the variable asks for, also without a mail server', () => {
    expect(loadConfig(base).smtpSecurity).toBeNull();
    expect(loadConfig({ ...base, NOTIFY_SMTP_SECURITY: 'none' }).smtpSecurity).toBe('none');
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
    // Otherwise the port decides, whatever the variable says.
    ['smtp.example.test', 587, 'tls', 'starttls'],
    ['smtp.example.test', 465, 'starttls', 'tls'],
  ])('an account saved on the page: %s:%s with %s is sent with %s', (host, port, variable, security) => {
    expect(savedMailSecurity(host, port, variable)).toBe(security);
  });

  it.each(['NOTIFY_SMTP_FROM', 'NOTIFY_PUBLIC_URL', 'NOTIFY_UNSUBSCRIBE_SECRET'])('needs %s to send emails', (name) => {
    expect(() => loadConfig({ ...mail, [name]: '' })).toThrow(name);
  });

  it('refuses a mail user without a password, and never says the password', () => {
    expect(() => loadConfig({ ...mail, NOTIFY_SMTP_USER: 'me' })).toThrow(/go together/);
    expect(() => loadConfig({ ...mail, NOTIFY_SMTP_PASSWORD: 'fake-password' })).toThrow(
      expect.not.objectContaining({ message: expect.stringContaining('fake-password') }),
    );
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
    NOTIFY_SETTINGS_KEY: 'k'.repeat(32),
    NOTIFY_PUBLIC_URL: 'https://notify.example.test/',
  };

  it.each(['admin', 'all'])('needs the settings key and the public address for ROLE=%s', (role) => {
    const env = { ...page, ROLE: role };
    expect(() => loadConfig({ ...env, NOTIFY_SETTINGS_KEY: '' })).toThrow(/NOTIFY_SETTINGS_KEY/);
    expect(() => loadConfig({ ...env, NOTIFY_PUBLIC_URL: '' })).toThrow(/NOTIFY_PUBLIC_URL/);
    expect(() => loadConfig({ ...env, OIDC_CLIENT_SECRET: '' })).toThrow(/OIDC/);
    const config = loadConfig(env);
    expect(config.settingsKeys).toEqual({ current: 'k'.repeat(32), previous: null });
    expect(config.publicUrl).toBe('https://notify.example.test');
    expect(config.oidc).not.toBeNull();
    // The unsubscribe secret stays optional: only the links need it.
    expect(config.mailLinks).toBeNull();
  });

  it('leaves the new settings out for the api and the worker', () => {
    for (const role of ['api', 'worker']) {
      const config = loadConfig({ ...base, ROLE: role });
      expect(config.settingsKeys).toBeNull();
      expect(config.publicUrl).toBeNull();
      expect(config.mailLinks).toBeNull();
    }
  });

  it.each([
    [['NOTIFY_PUBLIC_URL'], 'NOTIFY_PUBLIC_URL is required'],
    [['NOTIFY_SETTINGS_KEY'], 'NOTIFY_SETTINGS_KEY is required'],
    [['NOTIFY_PUBLIC_URL', 'NOTIFY_SETTINGS_KEY'], 'NOTIFY_PUBLIC_URL and NOTIFY_SETTINGS_KEY are required'],
  ])('names what is missing for the page, and only that: %j', (names, problem) => {
    const missing = Object.fromEntries(names.map((name) => [name, '']));
    expect(() => loadConfig({ ...page, ROLE: 'admin', ...missing })).toThrow(
      `Invalid settings: ${problem} for ROLE admin or all`,
    );
  });

  it('reads the previous settings key, for changing the key', () => {
    const config = loadConfig({ ...page, ROLE: 'admin', NOTIFY_SETTINGS_KEY_PREVIOUS: 'p'.repeat(32) });
    expect(config.settingsKeys?.previous).toBe('p'.repeat(32));
  });

  it.each(['NOTIFY_SETTINGS_KEY', 'NOTIFY_SETTINGS_KEY_PREVIOUS'])('refuses a short %s', (name) => {
    expect(() => loadConfig({ ...page, ROLE: 'admin', [name]: 'short' })).toThrow(name);
  });

  it('makes mail links only with both the address and the secret', () => {
    const secret = 'x'.repeat(32);
    expect(loadConfig({ ...page, NOTIFY_UNSUBSCRIBE_SECRET: secret }).mailLinks).toEqual({
      publicUrl: 'https://notify.example.test',
      unsubscribeSecret: secret,
    });
    expect(loadConfig({ ...base, NOTIFY_UNSUBSCRIBE_SECRET: secret }).mailLinks).toBeNull();
    expect(loadConfig(page).mailLinks).toBeNull();
  });
});
