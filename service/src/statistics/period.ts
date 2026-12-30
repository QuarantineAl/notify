const DAY_MS = 86_400_000;

// The days of a period in UTC, both ends included. Today isn't over, so the
// comparison is of the full days with as many before them, from `beforeFrom`.
export function period(
  days: 7 | 30 | 90,
  now: Date,
): { from: string; to: string; fullDays: number; beforeFrom: string } {
  const fullDays = days - 1;
  const dayBefore = (offset: number) => new Date(now.getTime() - offset * DAY_MS).toISOString().slice(0, 10);
  return { from: dayBefore(fullDays), to: dayBefore(0), fullDays, beforeFrom: dayBefore(2 * fullDays) };
}
