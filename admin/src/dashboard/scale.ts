import { number } from '../words.js';

// How high the bars of a chart are.

// Ends of an axis whose half is easy to read too.
const ENDS = [1, 1.2, 1.6, 2, 3, 4, 6, 8];
// Of the bars that stand on each other.
const GAP = 2;
// One of a thousand must still be seen.
const LEAST = 3;
// Of a whole bar.
const LOWEST = 4;

const inShort = new Intl.NumberFormat('en-US', { notation: 'compact' });

// Where the axis ends, and the names of its bottom, middle and end.
export function scaleOf(highest: number): { top: number; ticks: string[] } {
  let size = 1;
  let top: number | undefined;
  while (!top) {
    // Only whole things are sent, so the middle has to be whole too.
    top = ENDS.map((end) => Math.round(end * size * 10) / 10).find((end) => end >= highest && end % 2 === 0);
    size *= 10;
  }
  const format = (tick: number) => (top < 10_000 ? number(tick) : inShort.format(tick));
  return { top, ticks: [0, top / 2, top].map(format) };
}

// What one bar stands for: a day, or the days of a week.
export interface Bar {
  from: string;
  to: string;
  sent: number;
  failed: number;
}

// Between two bars, in pixels.
export const BAR_GAP = 2;
const NARROWEST = 4;
// About what the numbers beside the bars take. A fixed one, so that two charts
// of the same width never differ.
const AXIS = 40;

export const isTooNarrow = (width: number, bars: number): boolean => (width - AXIS) / bars < NARROWEST + BAR_GAP;

// Seven at a time from the last one back, so only the first week can be shorter.
export function inWeeks(days: Bar[]): Bar[] {
  const weeks: Bar[] = [];
  for (let end = days.length; end > 0; end -= 7) {
    const week = days.slice(Math.max(0, end - 7), end);
    const sum = (what: 'sent' | 'failed') => week.reduce((total, day) => total + day[what], 0);
    weeks.unshift({ from: week[0]!.from, to: week.at(-1)!.to, sent: sum('sent'), failed: sum('failed') });
  }
  return weeks;
}

// The heights of a bar's parts in pixels, when `top` is `height` high. Together
// they are as high as all of them. A part that would vanish gets a little of
// the other, but never more than a quarter: a few must not look like half.
export function barsOf({ sent, failed }: { sent: number; failed: number }, top: number, height: number) {
  const all = sent + failed;
  if (!all) return { sent: 0, failed: 0, gap: 0 };
  const both = Math.max(LOWEST, (all / top) * height);
  if (!failed) return { sent: both, failed: 0, gap: 0 };
  if (!sent) return { sent: 0, failed: both, gap: 0 };
  const least = Math.min(LEAST, both / 4);
  // In a very low bar it would take the place of a part.
  const gap = both < 4 * LEAST ? 0 : GAP;
  const high = Math.min(both - gap - least, Math.max(least, (failed / all) * both));
  return { sent: both - gap - high, failed: high, gap };
}
