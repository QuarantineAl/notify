import { and, asc, desc, eq, inArray, notExists, sql } from 'drizzle-orm';
import type { PersonPage } from '../common/person-page.js';
import { isAfterPlace, placeOf } from '../common/place.js';
import type { Db } from '../db/database.js';
import { deliveries, idempotencyKeys, notifications } from '../db/schema.js';

// The events that reached a person's phones and are not in their bell: never
// were, or were withdrawn. Not those whose line shows newer news by now. One
// row per event, the newest first.
export async function pushesOutsideBell(db: Db, { app, sub, tenant, days, before, limit }: PersonPage) {
  const line = db
    .select({ one: sql`1` })
    .from(notifications)
    .where(eq(notifications.id, deliveries.notificationId));
  // The first of an event's pushes gives the place: it stays when a retry adds
  // another, and its id is not the event's, which must not be in an answer.
  const event = db
    .selectDistinctOn([deliveries.eventId], {
      id: deliveries.id,
      eventId: deliveries.eventId,
      at: deliveries.createdAt,
      tenant: deliveries.tenant,
    })
    .from(deliveries)
    .where(
      and(
        eq(deliveries.app, app),
        eq(deliveries.recipient, sub),
        tenant === undefined ? undefined : eq(deliveries.tenant, tenant),
        notExists(line),
      ),
    )
    .orderBy(deliveries.eventId, deliveries.createdAt, deliveries.id)
    .as('event');
  return (
    db
      .select({
        place: placeOf(event.at, event.id),
        at: event.at,
        eventId: event.eventId,
        tenant: event.tenant,
        type: idempotencyKeys.type,
      })
      .from(event)
      // Only this knows the type. It is deleted after 30 days, with the pushes.
      .innerJoin(idempotencyKeys, eq(idempotencyKeys.id, event.eventId))
      .where(and(sql`${event.at} > now() - make_interval(days => ${days})`, isAfterPlace(event.at, event.id, before)))
      .orderBy(desc(event.at), desc(event.id))
      .limit(limit)
  );
}

// What became of these events' pushes to this person, one per phone.
export async function pushesOf(db: Db, app: string, sub: string, eventIds: string[]) {
  return db
    .select({ eventId: deliveries.eventId, status: deliveries.status, error: deliveries.error })
    .from(deliveries)
    .where(and(inArray(deliveries.eventId, eventIds), eq(deliveries.app, app), eq(deliveries.recipient, sub)))
    .orderBy(asc(deliveries.createdAt), asc(deliveries.id));
}
