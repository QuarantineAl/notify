import { describe, expect, it } from 'vitest';
import { period } from './period.js';

describe('period', () => {
  it.each(['2026-12-29T00:00:01Z', '2026-12-29T23:59:59Z'])('7 days end today, in UTC (%s)', (now) => {
    expect(period(7, new Date(now))).toEqual({
      from: '2026-12-23',
      to: '2026-12-29',
      fullDays: 6,
      beforeFrom: '2026-12-17',
    });
  });

  it('goes over a new year', () => {
    expect(period(30, new Date('2027-01-10T12:00:00Z'))).toEqual({
      from: '2026-12-12',
      to: '2027-01-10',
      fullDays: 29,
      beforeFrom: '2026-11-13',
    });
  });

  it('counts the 29 February', () => {
    expect(period(7, new Date('2028-03-02T12:00:00Z'))).toEqual({
      from: '2028-02-25',
      to: '2028-03-02',
      fullDays: 6,
      beforeFrom: '2028-02-19',
    });
    expect(period(90, new Date('2028-03-02T12:00:00Z'))).toMatchObject({
      from: '2027-12-04',
      beforeFrom: '2027-09-06',
    });
  });
});
