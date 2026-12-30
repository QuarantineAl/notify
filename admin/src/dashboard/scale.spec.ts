import { describe, expect, it } from 'vitest';
import { barsOf, scaleOf } from './scale.js';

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

  it('stand on each other with a gap', () => {
    expect(bars(50, 20)).toEqual({ sent: 50, failed: 20, gap: 2 });
  });

  it('are not there for nothing', () => {
    expect(bars(0, 0)).toEqual({ sent: 0, failed: 0, gap: 0 });
    expect(bars(0, 20)).toEqual({ sent: 0, failed: 20, gap: 0 });
  });

  it('can be seen, however few they are', () => {
    expect(barsOf({ sent: 900, failed: 1 }, 1_000, 100)).toEqual({ sent: 90, failed: 3, gap: 2 });
  });
});
