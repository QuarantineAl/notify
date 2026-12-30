import type { Dashboard } from '../api.js';
import { ago, number, when } from '../words.js';

// How the dashboard says its numbers.

const COUNTED_LATE_MS = 2 * 60 * 60_000;

const oneDecimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const inUtc = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

// "1 push", "2 pushes".
export const counted = (value: number, one: string, several: string): string =>
  `${number(value)} ${value === 1 ? one : several}`;

// "7 more pushes wait for Expo's answer".
export const waitingFor = (pushes: number, more: 'more ' | '' = ''): string =>
  `${number(pushes)} ${more}${pushes === 1 ? 'push waits' : 'pushes wait'} for Expo's answer`;

// Of a `whole` that isn't 0. Never rounded to none or to all of them.
export function share(part: number, whole: number): string {
  const percent = (part / whole) * 100;
  if (percent > 0 && percent < 0.1) return 'under 0.1%';
  if (percent < 100 && percent > 99.9) return 'over 99.9%';
  return `${oneDecimal.format(percent)}%`;
}

export function comparedCount([now, before]: [now: number, before: number]): string {
  if (!now) return before ? `None until today, ${number(before)} before` : 'None before today';
  if (!before) return 'None before';
  if (now === before) return 'As many as before';
  if (now >= 3 * before) return `${number(Math.floor(now / before))} times as many as before`;
  const percent = Math.round((Math.abs(now - before) / before) * 100);
  if (!percent) return 'About as many as before';
  return `${percent}% ${now > before ? 'more' : 'fewer'} than before`;
}

// Of two shares, in points.
export function comparedShare(parts: [now: number, before: number], wholes: [now: number, before: number]): string {
  if (!wholes[0] || !wholes[1]) return 'Nothing to compare with';
  const points = Math.round((parts[0] / wholes[0]) * 100) - Math.round((parts[1] / wholes[1]) * 100);
  if (!points) return 'As much as before';
  const size = Math.abs(points);
  return `${size} ${size === 1 ? 'point' : 'points'} ${points > 0 ? 'more' : 'less'} than before`;
}

// Whether anything was ever counted. Numbers can be older than the note when.
export const isCounted = ({ countedAt, totals }: Dashboard): boolean =>
  countedAt !== null || totals.sent + totals.failed + totals.unanswered + totals.lines > 0;

// `countedAt` can be missing beside numbers: they are from before notify kept it.
export function countedText(countedAt: string | null, now: Date): { text: string; isOld: boolean } {
  if (!countedAt) return { text: 'Counted every hour', isOld: false };
  if (now.getTime() - new Date(countedAt).getTime() > COUNTED_LATE_MS) {
    return { text: `Last counted ${ago(countedAt, now)}, normally every hour`, isOld: true };
  }
  return { text: `Counted every hour, last ${when(countedAt, now).replace('today ', '')}`, isOld: false };
}

// Days are days in UTC, wherever the reader is.
const utcDay = (day: string) => new Date(`${day}T00:00:00Z`);

export const dayName = (day: string): string => inUtc.format(utcDay(day));

// "1 to 29 Dec", "2 Nov to 29 Dec", and one day alone.
export function dayRange(from: string, to: string): string {
  if (from === to) return dayName(to);
  const isOneMonth = from.slice(0, 7) === to.slice(0, 7);
  return `${isOneMonth ? utcDay(from).getUTCDate() : dayName(from)} to ${dayName(to)}`;
}

export function addDays(day: string, days: number): string {
  const at = utcDay(day);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}
