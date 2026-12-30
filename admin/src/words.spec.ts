import { describe, expect, it } from 'vitest';
import type { ChannelState, ChannelView, HistoryEntry } from '../../service/src/admin/admin.contract.js';
import { FAILURES } from '../../service/src/common/failures.js';
import { ago, failureText, headline, historyText, missingText, time, when } from './words.js';

const now = new Date('2026-12-29T12:00:00Z');
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();

const channel = (name: ChannelView['channel'], state: ChannelState, more: Partial<ChannelView> = {}): ChannelView => ({
  channel: name,
  state,
  source: 'page',
  hasVariables: false,
  missing: null,
  failure: null,
  lastSuccessAt: null,
  ...more,
});
const failing = (name: ChannelView['channel'], code: string) =>
  channel(name, 'failing', { failure: { code, since: minutesAgo(30) } });
const view = (push: ChannelView, email: ChannelView, workerSeenAt: string | null = minutesAgo(1)) =>
  headline({ workerSeenAt, answeredAt: now, channels: [channel('bell', 'working'), push, email] });

describe('the first line of the Overview', () => {
  const works = channel('push', 'working');
  const mailWorks = channel('email', 'working');

  it.each<[string, ReturnType<typeof headline>, string, boolean]>([
    ['all channels work', view(works, mailWorks), 'Everything is working', false],
    ['one is off', view(works, channel('email', 'off')), 'Everything that is set up is working', false],
    ['one was never tried', view(works, channel('email', 'untested')), 'Nothing is failing', false],
    ['one fails', view(failing('push', 'UNAUTHORIZED'), mailWorks), 'Push is failing', true],
    [
      'two fail',
      view(failing('push', 'unreachable'), failing('email', 'mail-refused')),
      'Push and email are failing',
      true,
    ],
    ['one is unreadable', view(works, channel('email', 'unreadable')), "Email can't be sent", true],
    [
      'one fails and one is unreadable',
      view(channel('push', 'unreadable'), failing('email', 'mail-refused')),
      "Push and email can't be sent",
      true,
    ],
    [
      'one is saved, but a variable is missing',
      view(works, channel('email', 'off', { missing: 'NOTIFY_PUBLIC_URL' })),
      "Email can't be sent",
      true,
    ],
    [
      'a variable is missing, but nothing is saved',
      view(works, channel('email', 'off', { missing: 'NOTIFY_PUBLIC_URL', source: null })),
      'Everything that is set up is working',
      false,
    ],
    ['the worker was just seen', view(works, mailWorks, minutesAgo(5)), 'Everything is working', false],
    ['the worker is gone', view(works, mailWorks, minutesAgo(5.1)), 'The worker does not answer', true],
    ['there never was one', view(works, mailWorks, null), 'Waiting for the worker', false],
  ])('when %s', (_what, { title, bad }, expected, isBad) => {
    expect({ title, bad }).toEqual({ title: expected, bad: isBad });
  });

  it('says what a failure means, and what to press', () => {
    expect(view(failing('push', 'UNAUTHORIZED'), mailWorks).problems).toEqual([
      { channel: 'push', text: expect.stringContaining(FAILURES.UNAUTHORIZED!.meaning), action: 'Replace the token' },
    ]);
    expect(view(works, failing('email', 'mail-refused')).problems).toMatchObject([
      { action: 'Check the mail account' },
    ]);
  });

  it('names the variable that is missing', () => {
    expect(view(works, channel('email', 'off', { missing: 'NOTIFY_PUBLIC_URL' })).problems).toEqual([
      { channel: 'email', text: missingText('email', 'NOTIFY_PUBLIC_URL'), action: null },
    ]);
  });

  it("doesn't say the day of a failure of today", () => {
    const since = new Date();
    const failure = { code: 'mail-refused', since: since.toISOString() };
    expect(failureText(failure)).toBe(`Since ${time(since)}. ${FAILURES['mail-refused']!.meaning}`);
  });

  it('offers nothing where Settings would not help', () => {
    expect(view(failing('push', 'http-503'), mailWorks).problems).toMatchObject([{ action: null }]);
  });

  it('has a sentence for a code it does not know', () => {
    expect(view(failing('push', 'Strange'), mailWorks).problems[0]!.text).toContain('does not know this code');
  });
});

describe('the history', () => {
  const text = (action: string, object: string, fields: string[] = []) =>
    historyText({
      at: minutesAgo(1),
      email: null,
      action,
      object,
      customer: null,
      subject: null,
      fields,
    } satisfies HistoryEntry);

  it.each([
    [text('saved', 'email', ['host', 'port', 'user', 'password', 'from']), 'Saved the mail account'],
    [text('saved', 'email', ['password']), 'Changed the mail password'],
    [text('saved', 'email', ['host', 'port', 'from']), 'Changed the mail server, port and sender'],
    [text('saved', 'email'), 'Saved the mail account, nothing changed'],
    [text('saved', 'push', ['accessToken']), 'Saved the Expo token'],
    [text('removed', 'email'), 'Removed the mail account'],
    [text('removed', 'push'), 'Removed the Expo token'],
    [text('tested', 'email'), 'Tested email'],
    [text('tested', 'push'), 'Tested push'],
    [text('retried', 'event'), 'retried event'],
  ])('%s', (written, expected) => {
    expect(written).toBe(expected);
  });
});

describe('times', () => {
  // Noon on this device, wherever it is.
  const noon = new Date(2026, 11, 29, 12, 0);

  it.each([
    [new Date(2026, 11, 29, 9, 5), 'today at 09:05'],
    [new Date(2026, 11, 28, 23, 59), 'yesterday at 23:59'],
    [new Date(2026, 11, 27, 10, 12), '27 Dec at 10:12'],
    [new Date(2025, 11, 29, 10, 12), '29 Dec 2025 at 10:12'],
  ])('%s', (at, expected) => {
    expect(when(at.toISOString(), noon)).toBe(expected);
  });

  it.each([
    [-3, '0 s ago'],
    [20, '20 s ago'],
    [60, '1 min ago'],
    [3_599, '59 min ago'],
    [7_200, '2 h ago'],
    [90_000, '1 day ago'],
    [180_000, '2 days ago'],
  ])('%i seconds', (seconds, expected) => {
    expect(ago(new Date(now.getTime() - seconds * 1_000).toISOString(), now)).toBe(expected);
  });
});
