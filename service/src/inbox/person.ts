import { and, desc, eq, exists, or, sql } from 'drizzle-orm';
import type { Db } from '../db/database.js';
import { deliveries, devices, digests, emailAddresses, notifications, preferences } from '../db/schema.js';
import { isAfterPlace, placeOf } from '../common/place.js';

// Everything notify holds about a person.
export const OF_A_PERSON = [notifications, devices, deliveries, emailAddresses, preferences, digests] as const;

// Whether notify holds anything about this id in this app, however old.
export async function isKnown(db: Db, app: string, sub: string): Promise<boolean> {
  const held = OF_A_PERSON.map((table) =>
    exists(
      db
        .select({ one: sql`1` })
        .from(table)
        .where(and(eq(table.app, app), eq(table.recipient, sub))),
    ),
  );
  const { rows } = (await db.execute(sql`select ${or(...held)} as known`)) as unknown as { rows: { known: boolean }[] };
  return rows[0]!.known;
}

// Whose lines, in all tenants or in one, and which part of the list.
export interface PersonPage {
  app: string;
  sub: string;
  // Undefined: all. '': what has none.
  tenant: string | undefined;
  days: number;
  before: string | null;
  limit: number;
}

// A person's lines in the bell, the newest first. Newer news on a line gives it
// a new time, and reading it does not.
export async function bellLines(db: Db, { app, sub, tenant, days, before, limit }: PersonPage) {
  return db
    .select({
      place: placeOf(notifications.updatedAt, notifications.id),
      at: notifications.updatedAt,
      eventId: notifications.eventId,
      tenant: notifications.tenant,
      type: notifications.type,
      readAt: notifications.readAt,
    })
    .from(notifications)
    .where(
      and(
        eq(notifications.app, app),
        eq(notifications.recipient, sub),
        tenant === undefined ? undefined : eq(notifications.tenant, tenant),
        sql`${notifications.updatedAt} > now() - make_interval(days => ${days})`,
        isAfterPlace(notifications.updatedAt, notifications.id, before),
      ),
    )
    .orderBy(desc(notifications.updatedAt), desc(notifications.id))
    .limit(limit);
}
