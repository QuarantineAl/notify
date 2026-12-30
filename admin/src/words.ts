import type { AccountState, AccountView } from '../../service/src/admin/admin.contract.js';
import { failureMeaning } from '../../service/src/common/failures.js';
import type { Customers } from './api.js';

const WORKER_GONE_MS = 5 * 60_000;

// How much the accounts' states say: the worker writes them.
export type Worker = 'never seen' | 'seen' | 'gone';

export function workerOf({ workerSeenAt, answeredAt }: Customers): Worker {
  if (!workerSeenAt) return 'never seen';
  return answeredAt.getTime() - new Date(workerSeenAt).getTime() > WORKER_GONE_MS ? 'gone' : 'seen';
}

export const STATE_NAMES: Record<AccountState, string> = {
  untested: 'Untested',
  working: 'Working',
  failing: 'Failing',
  unreadable: 'Unreadable',
};

// ---- Times, in the reader's own time zone ----

const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
const dayAndMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const wholeDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export const time = (at: Date): string => clock.format(at);

// "today at 09:15", "27 Dec at 10:12".
export function when(iso: string, now = new Date()): string {
  const at = new Date(iso);
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const day =
    at.toDateString() === now.toDateString()
      ? 'today'
      : at.toDateString() === yesterday.toDateString()
        ? 'yesterday'
        : (at.getFullYear() === now.getFullYear() ? dayAndMonth : wholeDate).format(at);
  return `${day} at ${time(at)}`;
}

export function ago(iso: string, now: Date): string {
  const seconds = Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 1_000));
  if (seconds < 60) return `${seconds} s ago`;
  if (seconds < 3_600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3_600)} h ago`;
  const days = Math.floor(seconds / 86_400);
  return `${days} ${days === 1 ? 'day' : 'days'} ago`;
}

// Since when it fails, and what that means.
export function failureText(failure: AccountView['failure']): string {
  if (!failure) return '';
  const since = when(failure.since).replace('today at ', '');
  return `Since ${since}. ${failureMeaning(failure.code)}`;
}
