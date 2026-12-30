import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FAILURES, failureMeaning, failureOf } from './failures.js';

const UNKNOWN = "notify does not know this code. Look it up in the worker's log.";

describe('the failure codes', () => {
  it('say what a code means and what to do', () => {
    expect(failureMeaning('mail-login-refused')).toBe(
      'The mail server refused the user or the password. Enter them again.',
    );
    expect(failureMeaning('AUTHENTICATION_ERROR')).toBe(failureMeaning('UNAUTHORIZED'));
    expect(failureOf('unreadable')).toEqual({
      meaning:
        "The worker can't open the saved secret. Enter it again. If that doesn't help, notify-admin and notify-worker have different keys (NOTIFY_SETTINGS_KEY).",
      channelDown: false,
    });
    // Also for a test to the admin's own address, which notify doesn't forget.
    expect(failureMeaning('no-such-address')).toBe('The mail server says this address does not exist.');
  });

  it.each(['http-500', 'http-503', 'http-5xx'])('have one sentence for %s', (code) => {
    expect(failureMeaning(code)).toBe("Expo doesn't answer. notify tries again by itself.");
  });

  // The codes come from outside: a name every object has is no known one.
  it.each(['', 'PUSH_NEW_CODE', 'http-400', 'http-5000', 'constructor', '__proto__'])(
    'have a sentence for "%s", which nobody knows',
    (code) => {
      expect(failureMeaning(code)).toBe(UNKNOWN);
    },
  );

  it.each([
    ['http-503', true],
    ['UNAUTHORIZED', true],
    ['MessageTooBig', false],
    ['PUSH_NEW_CODE', false],
    ['constructor', false],
  ])('say for any code whether the channel is down (%s: %s)', (code, channelDown) => {
    expect(failureOf(code)).toEqual({ meaning: failureMeaning(code), channelDown });
  });

  it('tell a broken channel from one phone or address', () => {
    const down = Object.keys(FAILURES).filter((code) => FAILURES[code]?.channelDown);
    expect(down.sort()).toEqual([
      'AUTHENTICATION_ERROR',
      'InvalidCredentials',
      'MismatchSenderId',
      'UNAUTHORIZED',
      'event-failed',
      'http-5xx',
      'mail-address-private',
      'mail-login-refused',
      'mail-refused',
      'mail-unconfirmed',
      'mail-unreachable',
      'unreachable',
    ]);
  });

  // The page will use the list too, and the service's code can't go there.
  it('stand in a file without imports', () => {
    expect(readFileSync(new URL('./failures.ts', import.meta.url), 'utf8')).not.toMatch(/^import /m);
  });
});
