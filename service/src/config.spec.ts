import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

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
    expect(loadConfig({ ...base, NOTIFY_EXPO_ACCESS_TOKEN: 'fake-token' }).push).toEqual({
      accessToken: 'fake-token',
      url: 'https://exp.host',
      perSecond: 600,
    });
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
      publicUrl: 'https://notify.example.test',
    });
    expect(loadConfig({ ...mail, NOTIFY_SMTP_PORT: '465' }).email?.security).toBe('tls');
    expect(() => loadConfig({ ...mail, NOTIFY_SMTP_SECURITY: 'none' })).toThrow(/NOTIFY_SMTP_SECURITY/);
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
});
