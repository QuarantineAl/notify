import type { FailedEvent } from '../../../service/src/admin/admin.contract.js';
import { address } from '../address.js';
import { api } from '../api.js';
import { type EventFilters, inEvents, readFilters } from '../filters.js';
import { createValue } from '../value.js';
import { act, type Action, LEFT, type Outcome } from './act.js';
import type { Said } from './event-words.js';

// Sending events again or discarding them can take several steps, and the
// reader can leave meanwhile. So what goes on is here and not in a component.

// What became of an action that nobody was there to read. `by`: the id of who
// did it, the only one it is shown to.
export const kept = createValue<{ by: string; said: Said } | null>(null);

// Tells one list of failed events from another.
export const listOf = (filters: EventFilters): string => JSON.stringify(filters);

// The one that the address says. Null on every other page.
export function openList(): string | null {
  const { path, search } = address.get();
  return path === '/activity' ? listOf(inEvents(readFilters(search))) : null;
}

let current: AbortController | null = null;

// The step under way ends, and no other one starts. Not because the reader left:
// the address says that first.
export const stopWork = (): void => current?.abort();

export async function work(
  action: Action,
  events: FailedEvent[],
  onProgress?: (finished: number) => void,
): Promise<Outcome> {
  kept.set(null);
  const stop = new AbortController();
  current = stop;
  const list = openList();
  const stopListening = address.subscribe(() => {
    if (openList() !== list) stop.abort(LEFT);
  });
  // The browser asks before the tab is closed or loaded again.
  const ask = (event: Event) => event.preventDefault();
  window.addEventListener('beforeunload', ask);
  try {
    return await act(action, events, api.actOnFailedEvents, onProgress, stop.signal);
  } finally {
    stopListening();
    window.removeEventListener('beforeunload', ask);
  }
}
