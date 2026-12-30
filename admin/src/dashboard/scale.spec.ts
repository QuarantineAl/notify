import { describe, expect, it } from 'vitest';
import { barsOf, inWeeks, scaleOf } from './scale.js';

describe('the scale of a chart', () => {
  it.each([
    [0, 2, ['0', '1', '2']],
    [1, 2, ['0', '1', '2']],
    [3, 4, ['0', '2', '4']],
    [11, 12, ['0', '6', '12']],
    [164, 200, ['0', '100', '200']],
    [1_201, 1_600, ['0', '800', '1,600']],
    [14_000, 16_000, ['0', '8K', '16K']],
    [2_900_000, 3_000_000, ['0', '1.5M', '3M']],
  ])('for %i ends at %i, with whole numbers', (highest, top, ticks) => {
    expect(scaleOf(highest)).toEqual({ top, ticks });
  });
});

describe('the bars of a day', () => {
  // 100 px for 100.
  const bars = (sent: number, failed: number) => barsOf({ sent, failed }, 100, 100);

  it('are together as high as all of them, and the gap is part of the sent ones', () => {
    expect(bars(50, 20)).toEqual({ sent: 48, failed: 20, gap: 2 });
  });

  it('are not there for nothing', () => {
    expect(bars(0, 0)).toEqual({ sent: 0, failed: 0, gap: 0 });
    expect(bars(0, 20)).toEqual({ sent: 0, failed: 20, gap: 0 });
    expect(bars(20, 0)).toEqual({ sent: 20, failed: 0, gap: 0 });
  });

  it('can be seen, however few they are', () => {
    expect(barsOf({ sent: 899, failed: 1 }, 1_000, 100)).toEqual({ sent: 85, failed: 3, gap: 2 });
    expect(barsOf({ sent: 1, failed: 0 }, 1_000_000, 100).sent).toBeGreaterThanOrEqual(3);
    expect(barsOf({ sent: 1, failed: 899 }, 1_000, 100).sent).toBe(3);
  });

  it.each([1, 5, 40, 100, 200, 1_000])('a tenth that failed never looks like half, with %i of a thousand', (all) => {
    const { sent, failed, gap } = barsOf({ sent: all * 0.9, failed: all * 0.1 }, 1_000, 140);
    expect(failed).toBeGreaterThanOrEqual(1);
    expect(failed / (sent + failed + gap)).toBeLessThanOrEqual(0.25);
  });
});

describe('days in weeks', () => {
  const days = (count: number) =>
    Array.from({ length: count }, (_, index) => ({ from: `d${index}`, to: `d${index}`, sent: 2, failed: 1 }));

  it('end with the last day, so only the first can be shorter', () => {
    const weeks = inWeeks(days(90));
    expect(weeks).toHaveLength(13);
    expect(weeks[0]).toEqual({ from: 'd0', to: 'd5', sent: 12, failed: 6 });
    expect(weeks[1]).toEqual({ from: 'd6', to: 'd12', sent: 14, failed: 7 });
    expect(weeks.at(-1)).toEqual({ from: 'd83', to: 'd89', sent: 14, failed: 7 });
  });
});
