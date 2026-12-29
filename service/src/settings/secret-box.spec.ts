import { describe, expect, it } from 'vitest';
import { SecretBox } from './secret-box.js';

const OLD = 'k'.repeat(32);
const NEW = 'n'.repeat(32);
const box = new SecretBox({ current: OLD, previous: null });

describe('SecretBox', () => {
  it('opens what it sealed', () => {
    const { sealed, keyMark } = box.seal('mail-password', 'pässword 1');
    expect(sealed).not.toContain('ssword');
    expect(box.open('mail-password', sealed, keyMark)).toBe('pässword 1');
    expect(box.isCurrent(keyMark)).toBe(true);
  });

  // Made without this code. If it no longer opens, neither does what
  // installations have saved.
  it('opens the format that is in the databases', () => {
    const sealed = 'AAECAwQFBgcICQoLBlhYuSqLAhmIx3TSNEcvAMI0n5p3NRoeeiQKNTo';
    expect(box.open('mail-password', sealed, '5e318f8c')).toBe('fake-password');
    expect(box.seal('mail-password', 'x').keyMark).toBe('5e318f8c');
  });

  it('seals the same text differently each time', () => {
    expect(box.seal('expo-token', 'same').sealed).not.toBe(box.seal('expo-token', 'same').sealed);
  });

  it('does not open with another key, also when the mark fits', () => {
    const { sealed, keyMark } = box.seal('mail-password', 'secret');
    const other = new SecretBox({ current: NEW, previous: null });
    expect(other.open('mail-password', sealed, keyMark)).toBeNull();
    expect(other.open('mail-password', sealed, other.seal('mail-password', 'x').keyMark)).toBeNull();
  });

  it.each([
    ['nonce', 0],
    ['tag', 12],
    ['text', 28],
  ])('does not open when a byte of the %s changed', (_part, at) => {
    const { sealed, keyMark } = box.seal('mail-password', 'secret');
    const bytes = Buffer.from(sealed, 'base64url');
    bytes.writeUInt8(bytes.readUInt8(at) ^ 1, at);
    expect(box.open('mail-password', bytes.toString('base64url'), keyMark)).toBeNull();
  });

  it.each(['', 'AAAA', 'not base64!'])('does not open "%s"', (sealed) => {
    const { keyMark } = box.seal('mail-password', 'secret');
    expect(box.open('mail-password', sealed, keyMark)).toBeNull();
  });

  it('does not open one secret as the other', () => {
    const { sealed, keyMark } = box.seal('mail-password', 'secret');
    expect(box.open('expo-token', sealed, keyMark)).toBeNull();
  });

  it('opens with the previous key, and says it is not the current one', () => {
    const { sealed, keyMark } = box.seal('mail-password', 'secret');
    const changed = new SecretBox({ current: NEW, previous: OLD });
    expect(changed.open('mail-password', sealed, keyMark)).toBe('secret');
    expect(changed.isCurrent(keyMark)).toBe(false);
    expect(changed.isCurrent(changed.seal('mail-password', 'secret').keyMark)).toBe(true);
  });

  it('without keys opens nothing and refuses to seal', () => {
    const { sealed, keyMark } = box.seal('mail-password', 'secret');
    const none = new SecretBox(null);
    expect(none.open('mail-password', sealed, keyMark)).toBeNull();
    expect(none.isCurrent(keyMark)).toBe(false);
    expect(() => none.seal('mail-password', 'secret')).toThrow('NOTIFY_SETTINGS_KEY');
  });
});
