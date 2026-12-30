import { describe, expect, it } from 'vitest';
import { type Secret, SecretBox } from './secret-box.js';

const OLD = 'k'.repeat(32);
const NEW = 'n'.repeat(32);
const MAIL: Secret = { name: 'mail-password', host: 'smtp.example.test', user: 'mailer' };
const PUSH: Secret = { name: 'expo-token' };
const ACCOUNT = '00000000-0000-4000-8000-000000000001';
const MAIL_OF: Secret = { ...MAIL, account: ACCOUNT };
const PUSH_OF: Secret = { ...PUSH, account: ACCOUNT };
const box = new SecretBox({ current: OLD, previous: null });

describe('SecretBox', () => {
  it('opens what it sealed', () => {
    const { sealed, keyMark } = box.seal(MAIL, 'pässword 1');
    expect(sealed).not.toContain('ssword');
    expect(box.open(MAIL, sealed, keyMark)).toBe('pässword 1');
    expect(box.isCurrent(keyMark)).toBe(true);
  });

  // Made without this code. If it no longer opens, neither does what
  // installations have saved.
  it('opens the format that is in the databases', () => {
    const sealed = 'AAECAwQFBgcICQoL9pKZrSFybcD1Dj7Qcao8kcI0n5p3NRoeeiQKNTo';
    expect(box.open(MAIL, sealed, '5e318f8c')).toBe('fake-password');
    expect(box.seal(MAIL, 'x').keyMark).toBe('5e318f8c');
  });

  // These too.
  it.each<[Secret, string, string]>([
    [MAIL_OF, 'AAECAwQFBgcICQoLhij_ERPRrVjyZ4qf_yXVKMI0n5p3NRoeeiQKNTo', 'fake-password'],
    [PUSH_OF, 'AAECAwQFBgcICQoLoFcn7epllVxN2i7CjeBJUsI0n5p3MRQGbD0', 'fake-token'],
  ])('opens the format of an account’s secret: $name', (secret, sealed, plain) => {
    expect(box.open(secret, sealed, '5e318f8c')).toBe(plain);
  });

  it.each([MAIL_OF, PUSH_OF])('does not open an account’s $name for another account, or for none', (secret) => {
    const { sealed, keyMark } = box.seal(secret, 'secret');
    expect(box.open(secret, sealed, keyMark)).toBe('secret');
    expect(box.open({ ...secret, account: ACCOUNT.replace('1', '2') }, sealed, keyMark)).toBeNull();
    const { account: _account, ...withoutAccount } = secret as Extract<Secret, { account: string }>;
    expect(box.open(withoutAccount, sealed, keyMark)).toBeNull();
  });

  it('seals the same text differently each time', () => {
    expect(box.seal(PUSH, 'same').sealed).not.toBe(box.seal(PUSH, 'same').sealed);
  });

  it('does not open with another key, also when the mark fits', () => {
    const { sealed, keyMark } = box.seal(MAIL, 'secret');
    const other = new SecretBox({ current: NEW, previous: null });
    expect(other.open(MAIL, sealed, keyMark)).toBeNull();
    expect(other.open(MAIL, sealed, other.seal(MAIL, 'x').keyMark)).toBeNull();
  });

  it.each([
    ['nonce', 0],
    ['tag', 12],
    ['text', 28],
  ])('does not open when a byte of the %s changed', (_part, at) => {
    const { sealed, keyMark } = box.seal(MAIL, 'secret');
    const bytes = Buffer.from(sealed, 'base64url');
    bytes.writeUInt8(bytes.readUInt8(at) ^ 1, at);
    expect(box.open(MAIL, bytes.toString('base64url'), keyMark)).toBeNull();
  });

  it.each(['', 'AAAA', 'not base64!'])('does not open "%s"', (sealed) => {
    const { keyMark } = box.seal(MAIL, 'secret');
    expect(box.open(MAIL, sealed, keyMark)).toBeNull();
  });

  it('does not open one secret as the other', () => {
    const { sealed, keyMark } = box.seal(MAIL, 'secret');
    expect(box.open(PUSH, sealed, keyMark)).toBeNull();
    const token = box.seal(PUSH, 'secret');
    expect(box.open(MAIL, token.sealed, token.keyMark)).toBeNull();
    expect(box.open(PUSH, token.sealed, token.keyMark)).toBe('secret');
  });

  it.each<[string, Secret]>([
    ['another server', { ...MAIL, host: 'smtp.other.test' }],
    ['another user', { ...MAIL, user: 'someone' }],
    // The same letters, divided differently.
    ['a shifted border', { ...MAIL, host: 'smtp.example.testm', user: 'ailer' }],
  ])('does not open a mail password for %s', (_what, secret) => {
    const { sealed, keyMark } = box.seal(MAIL, 'secret');
    expect(box.open(secret, sealed, keyMark)).toBeNull();
  });

  it('opens with the previous key, and says it is not the current one', () => {
    const { sealed, keyMark } = box.seal(MAIL, 'secret');
    const changed = new SecretBox({ current: NEW, previous: OLD });
    expect(changed.open(MAIL, sealed, keyMark)).toBe('secret');
    expect(changed.isCurrent(keyMark)).toBe(false);
    expect(changed.isCurrent(changed.seal(MAIL, 'secret').keyMark)).toBe(true);
  });

  it('without keys opens nothing and refuses to seal', () => {
    const { sealed, keyMark } = box.seal(MAIL, 'secret');
    const none = new SecretBox(null);
    expect(none.open(MAIL, sealed, keyMark)).toBeNull();
    expect(none.isCurrent(keyMark)).toBe(false);
    expect(() => none.seal(MAIL, 'secret')).toThrow('NOTIFY_SETTINGS_KEY');
  });
});
