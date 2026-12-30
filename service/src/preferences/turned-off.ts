import { and, eq, type SQL, sql } from 'drizzle-orm';
import type { Db } from '../db/database.js';
import { preferences } from '../db/schema.js';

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

// What a person has turned off now. Type '': all types.
export async function turnedOffBy(db: Db, app: string, sub: string, tenant: string | undefined) {
  return db
    .select({ tenant: preferences.tenant, type: preferences.type, channel: preferences.channel })
    .from(preferences)
    .where(
      and(
        eq(preferences.app, app),
        eq(preferences.recipient, sub),
        tenant === undefined ? undefined : eq(preferences.tenant, tenant),
        eq(preferences.enabled, false),
      ),
    )
    .orderBy(preferences.tenant, preferences.type, preferences.channel);
}
