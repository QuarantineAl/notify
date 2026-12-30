import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FAILURES, failureMeaning, failureOf, knownCode, type Reader } from './failures.js';

const UNKNOWN = "notify does not know this code. Look it up in the worker's log.";

describe('the failure codes', () => {
  it.each([
    ['mail-refused', 'mail-refused'],
    ['http-503', 'http-503'],
    ['constructor', 'unknown'],
    ['', 'unknown'],
  ])('%j is passed on as %s', (code, passed) => {
    expect(knownCode(code)).toBe(passed);
  });

  it('say what a code means and what to do', () => {
    expect(failureMeaning('AUTHENTICATION_ERROR', 'team')).toBe(failureMeaning('UNAUTHORIZED', 'team'));
    // Also for a test to the admin's own address, which notify doesn't forget.
    expect(failureMeaning('no-such-address', 'team')).toBe('The mail server says this address does not exist.');
  });

  it.each<[string, Reader, string]>([
    ['mail-login-refused', 'team', 'The mail server refused the user or the password. Enter them again.'],
    ['mail-login-refused', 'manager', 'The mail server refused the user or the password. Enter them again.'],
    [
      'mail-login-refused',
      'viewer',
      'The mail server refused the user or the password. Someone who can change settings has to enter them again.',
    ],
    ['event-failed', 'team', "An event could not be put in the bell. Look in the worker's log."],
    ['event-failed', 'manager', "An event could not be put in the bell. Tell notify's team."],
    ['event-failed', 'viewer', "An event could not be put in the bell. Tell notify's team."],
    [
      'unreadable',
      'team',
      "The saved secret can't be opened. Enter it again. If that doesn't help, notify-admin and notify-worker have different keys (NOTIFY_SETTINGS_KEY).",
    ],
    [
      'unreadable',
      'manager',
      "The saved secret can't be opened. Enter it again. If that doesn't help, tell notify's team.",
    ],
    [
      'unreadable',
      'viewer',
      "The saved secret can't be opened. Someone who can change settings has to enter it again. If that doesn't help, tell notify's team.",
    ],
    [
      'mail-address-private',
      'team',
      'The mail server has a private address, so notify does not connect to it. Enter one that can be reached from the internet, or save it again if it should be private.',
    ],
    [
      'mail-address-private',
      'manager',
      "The mail server has a private address, so notify does not connect to it. Enter one that can be reached from the internet, or ask notify's team to save it if it should be private.",
    ],
    [
      'mail-address-private',
      'viewer',
      "The mail server has a private address, so notify does not connect to it. Someone who can change settings has to enter one that can be reached from the internet, or ask notify's team to save it if it should be private.",
    ],
  ])('say what to do about %s to the %s', (code, reader, text) => {
    expect(failureMeaning(code, reader)).toBe(text);
  });

  describe.each([...Object.keys(FAILURES), 'nobody-knows'])('%s', (code) => {
    const [team, manager, viewer] = (['team', 'manager', 'viewer'] as const).map((reader) =>
      failureMeaning(code, reader),
    );
    const forTeam = /\blogs?\b|worker|notify-admin|NOTIFY_/;

    it("tells a customer's people nothing that only notify's team can use", () => {
      for (const text of [manager, viewer]) {
        expect(text).not.toMatch(forTeam);
        if (forTeam.test(team!)) expect(text).toMatch(/[Tt]ell notify's team\.$/);
      }
    });

    it('tells nobody to change something who can only look', () => {
      const order = /(^|\. )(Enter|Check)\b/;
      expect(viewer).not.toMatch(order);
      expect(viewer!.includes('Someone who can change settings has to')).toBe(order.test(manager!));
    });
  });

  it.each(['http-500', 'http-503', 'http-5xx'])('have one sentence for %s', (code) => {
    expect(failureMeaning(code, 'manager')).toBe("Expo doesn't answer. notify tries again by itself.");
  });

  // The codes come from outside: a name every object has is no known one.
  it.each(['', 'PUSH_NEW_CODE', 'http-400', 'http-5000', 'constructor', '__proto__'])(
    'have a sentence for "%s", which nobody knows',
    (code) => {
      expect(failureMeaning(code, 'team')).toBe(UNKNOWN);
    },
  );

  it.each([
    ['http-503', true],
    ['UNAUTHORIZED', true],
    ['MessageTooBig', false],
    ['PUSH_NEW_CODE', false],
    ['constructor', false],
  ])('say for any code whether the channel is down (%s: %s)', (code, channelDown) => {
    expect(failureOf(code).channelDown).toBe(channelDown);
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
