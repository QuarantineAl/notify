import { describe, expect, it } from 'vitest';
import { FAILURES } from '../../service/src/common/failures.js';
import { ago, failureText, time, when, workerOf } from './words.js';

const now = new Date('2026-12-29T12:00:00Z');
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();

const view = (workerSeenAt: string | null) => ({ workerSeenAt, answeredAt: now, customers: [] });

describe('the worker', () => {
  it.each([
    [null, 'never seen'],
    [minutesAgo(5), 'seen'],
    [minutesAgo(5.1), 'gone'],
  ])('last seen at %s: %s', (at, expected) => {
    expect(workerOf(view(at))).toBe(expected);
  });
});

describe('a failure', () => {
  it("doesn't say the day of a failure of today", () => {
    const since = new Date();
    const failure = { code: 'mail-refused', since: since.toISOString() };
    expect(failureText(failure)).toBe(`Since ${time(since)}. ${FAILURES['mail-refused']!.meaning}`);
  });

  it('has a sentence for a code it does not know', () => {
    expect(failureText({ code: 'Strange', since: minutesAgo(30) })).toContain('does not know this code');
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
