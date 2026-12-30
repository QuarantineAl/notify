import { describe, expect, it } from 'vitest';
import { comparedCount, comparedShare, countedText, dayName, dayRange, share } from './number-words.js';
import { number } from '../words.js';

const now = new Date(2026, 11, 30, 14, 20);
const before = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();

describe('numbers', () => {
  it('have a comma for thousands', () => {
    expect(number(9470)).toBe('9,470');
  });

  it.each([
    [124, 9594, '1.3%'],
    [0, 10, '0%'],
    [5, 10, '50%'],
    [10, 10, '100%'],
    // Neither none nor all of them.
    [1, 10_000, 'under 0.1%'],
    [9_999, 10_000, 'over 99.9%'],
  ])('%i of %i is %s', (part, whole, text) => {
    expect(share(part, whole)).toBe(text);
  });
});

describe('compared with before', () => {
  it.each([
    [[112, 100], '12% more than before'],
    [[88, 100], '12% fewer than before'],
    [[100, 100], 'As many as before'],
    [[1001, 1000], 'About as many as before'],
    [[1240, 100], '12 times as many as before'],
    [[0, 100], 'None until today, 100 before'],
    [[5, 0], 'None before'],
    [[0, 0], 'None before today'],
  ] as const)('%j: %s', ([after, earlier], text) => {
    expect(comparedCount([after, earlier])).toBe(text);
  });

  it.each([
    [[62, 59], [100, 100], '3 points more than before'],
    [[58, 59], [100, 100], '1 point less than before'],
    [[59, 118], [100, 200], 'As much as before'],
    [[5, 0], [10, 0], 'Nothing to compare with'],
    [[0, 5], [0, 10], 'Nothing to compare with'],
  ] as const)('read %j of %j: %s', (read, lines, text) => {
    expect(comparedShare([...read], [...lines])).toBe(text);
  });
});

describe('when it was counted', () => {
  it.each([
    [before(20), 'Counted every hour, last at 14:00', false],
    [before(120), 'Counted every hour, last at 12:20', false],
    [before(121), 'Last counted 2 h ago, normally every hour', true],
    [before(3 * 1440), 'Last counted 3 days ago, normally every hour', true],
    [null, 'Counted every hour', false],
  ])('%s: %s', (countedAt, text, isOld) => {
    expect(countedText(countedAt, now)).toEqual({ text, isOld });
  });

  it('names yesterday', () => {
    expect(countedText(new Date(2026, 11, 29, 23, 30).toISOString(), new Date(2026, 11, 30, 0, 10)).text).toBe(
      'Counted every hour, last yesterday at 23:30',
    );
  });
});

describe('days', () => {
  it('are the same everywhere, since they are days in UTC', () => {
    expect(dayName('2026-12-29')).toBe('29 Dec');
    expect(dayRange('2026-12-01', '2026-12-29')).toBe('1 to 29 Dec');
    expect(dayRange('2026-11-02', '2026-12-29')).toBe('2 Nov to 29 Dec');
  });
});
