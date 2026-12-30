// How high the bars of a chart are.

// Ends of an axis whose half is easy to read too.
const ENDS = [1, 1.2, 1.6, 2, 3, 4, 6, 8];
// Of the bars that stand on each other.
const GAP = 2;
// One of a thousand must still be seen.
const LEAST = 3;

const inFull = new Intl.NumberFormat('en-US');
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
  const format = top < 10_000 ? inFull : inShort;
  return { top, ticks: [0, top / 2, top].map((tick) => format.format(tick)) };
}

// The heights of a day's bars in pixels, when `top` is `height` high.
export function barsOf({ sent, failed }: { sent: number; failed: number }, top: number, height: number) {
  const high = (value: number) => (value ? Math.max(LEAST, (value / top) * height) : 0);
  return { sent: high(sent), failed: high(failed), gap: sent && failed ? GAP : 0 };
}
