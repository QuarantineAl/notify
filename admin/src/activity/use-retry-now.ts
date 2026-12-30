import { useEffect, useReducer } from 'react';
import type { FailedEvent } from '../../../service/src/admin/admin.contract.js';
import { pushEndsAt } from '../../../service/src/common/retry.js';
import { retryAt } from './event-words.js';

// The events with what a Retry would do at this moment, also when their hour
// passes while they are on the page. `aheadMs`: how far the server's clock is
// ahead of this device's.
export function useRetryNow(events: FailedEvent[], aheadMs: number): FailedEvent[] {
  const [looks, lookAgain] = useReducer((count: number) => count + 1, 0);
  const now = Date.now() + aheadMs;
  const changes = events.filter((event) => retryAt(event, now) !== event.retryOnceOld);
  const next = Math.min(...changes.map(({ publishedAt }) => pushEndsAt(new Date(publishedAt))));
  useEffect(() => {
    if (next === Infinity) return;
    const timer = setTimeout(lookAgain, Math.max(next - Date.now() - aheadMs + 1, 0));
    return () => clearTimeout(timer);
    // `looks`: a timer can ring a moment too early.
  }, [next, aheadMs, looks]);
  return events.map((event) => ({ ...event, retry: retryAt(event, now) }));
}
