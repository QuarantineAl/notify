import type { AccountState, AccountView } from '../admin/admin.contract.js';
import type { accounts, accountStatus } from '../db/schema.js';
import { PROVIDERS, smtpSettings } from './providers.js';

export type AccountRow = typeof accounts.$inferSelect;
type StatusRow = typeof accountStatus.$inferSelect;

// An account for the page, without its secret. `status`: what the worker
// last wrote, or null.
export function toView(account: AccountRow, status: StatusRow | null, usedBy: string[]): AccountView {
  const { id, channel, provider, name, changedAt } = account;
  // Results from before the last change are of other settings.
  const results = status && status.settingsAt >= changedAt ? status : null;
  const damaged = !PROVIDERS[provider].settings.safeParse(account.settings).success;
  const state = damaged ? 'unreadable' : stateOf(changedAt, status, results);
  return {
    id,
    channel,
    provider,
    name,
    smtp: (provider === 'smtp' && smtpSettings.safeParse(account.settings).data) || null,
    changedAt: changedAt.toISOString(),
    state,
    failure:
      state === 'failing' && results?.failureCode && results.failingSince
        ? { code: results.failureCode, since: results.failingSince.toISOString() }
        : null,
    lastSuccessAt: results?.lastSuccessAt?.toISOString() ?? null,
    usedBy,
  };
}

// Since when an account is failing or unreadable. Nobody keeps since when a
// secret can't be opened. It could when the account last worked, or else when
// it was saved.
export const brokenSince = ({ failure, lastSuccessAt, changedAt }: AccountView): string =>
  failure?.since ?? lastSuccessAt ?? changedAt;

function stateOf(changedAt: Date, status: StatusRow | null, results: StatusRow | null): AccountState {
  if (status?.unreadableOf?.getTime() === changedAt.getTime()) return 'unreadable';
  if (results?.failingSince) return 'failing';
  return results?.lastSuccessAt ? 'working' : 'untested';
}
