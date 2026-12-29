import type { channelStatus } from '../db/schema.js';
import type { Saved } from '../settings/settings.service.js';

export type StatusRow = typeof channelStatus.$inferSelect;
export type Channel = StatusRow['channel'];
export type ChannelState = 'off' | 'untested' | 'working' | 'failing' | 'unreadable';

// `row`: what the worker last wrote. `saved`: what the admin page changed.
export function channelState(row: StatusRow | null, saved: Saved | null): ChannelState {
  // Not before the worker has looked at what was saved last.
  if (saved?.present && row?.unreadable && row.seenAt && row.seenAt > saved.changedAt) return 'unreadable';
  const failing = row?.failingSince && resultsCount(row, saved);
  // The bell has nothing to set up, so it is never off or untested.
  if (row?.channel === 'bell') return failing ? 'failing' : 'working';
  if (row?.missing || (!saved?.present && !row?.variables)) return 'off';
  if (failing) return 'failing';
  return row?.lastSuccessAt && resultsCount(row, saved) ? 'working' : 'untested';
}

// Results from before the last change are of another account.
export function resultsCount(row: StatusRow, saved: Saved | null): boolean {
  return !saved || row.settingsAt >= saved.changedAt;
}
