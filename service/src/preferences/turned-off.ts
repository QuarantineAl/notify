import { type SQL, sql } from 'drizzle-orm';

export type PreferenceChannel = 'email' | 'push';

// A condition for a query that picks people to reach: true unless the
// person turned the channel off, for everything or for this type.
export function notTurnedOff(
  channel: PreferenceChannel,
  of: { app: SQL; tenant: SQL; recipient: SQL; type: SQL },
): SQL {
  return sql`not exists (
    select 1 from preferences p
    where p.app = ${of.app} and p.tenant = ${of.tenant} and p.recipient = ${of.recipient}
      and p.channel = ${channel} and p.type in ('', ${of.type}) and not p.enabled)`;
}
