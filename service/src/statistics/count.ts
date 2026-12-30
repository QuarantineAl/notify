import { sql } from 'drizzle-orm';
import type { Db } from '../db/database.js';

// A push's result takes up to a day, and people read the bell days later.
// After that a day's numbers stay as they are.
const DAYS = 8;
// Any key, as long as no other code in this database uses it.
const COUNT_LOCK = 7_316_202_613;

// Counts an app's today and the days before it again, from the rows
// themselves, and replaces what `daily_counts` had for them. So a missed run repairs itself
// and a second one changes nothing. Days are in UTC, whatever the time zone
// of the database.
export async function countDays(db: Db, today: Date, app: string): Promise<void> {
  const midnight = (offset: number) =>
    new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + offset)).toISOString();
  const start = midnight(1 - DAYS);
  const end = midnight(1);
  const counted = sql`app = ${app} and created_at >= ${start}::timestamptz and created_at < ${end}::timestamptz`;
  // An event's lines and pushes count on its day and under its type, which
  // only its key knows. Keys from before 0.5.0 have no type.
  const events = sql`(
    select id, app, type, recipients, (created_at at time zone 'utc')::date as day
    from idempotency_keys
    where ${counted} and type is not null
  ) as event`;

  await db.transaction(async (tx) => {
    // Two counts at once would write the same rows.
    await tx.execute(sql`select pg_advisory_xact_lock(${COUNT_LOCK})`);
    await tx.execute(
      sql`delete from daily_counts where app = ${app} and day >= ${start.slice(0, 10)}::date and day < ${end.slice(0, 10)}::date`,
    );
    await tx.execute(sql`
      insert into daily_counts (day, app, type, channel, outcome, number)
      select day, app, type, 'event', outcome, sum(amount)
      from ${events}
      cross join lateral (values ('events', 1), ('people', recipients)) as part (outcome, amount)
      group by day, app, type, outcome`);
    await tx.execute(sql`
      insert into daily_counts (day, app, type, channel, outcome, number)
      select event.day, event.app, event.type, 'bell', outcome, count(*)
      from ${events}
      join notifications as line on line.event_id = event.id
      cross join lateral (values ('lines', true), ('read', line.read_at is not null)) as part (outcome, applies)
      where applies
      group by event.day, event.app, event.type, outcome`);
    await tx.execute(sql`
      insert into daily_counts (day, app, type, channel, outcome, number)
      select event.day, event.app, event.type, 'push', push.status, count(*)
      from ${events}
      join deliveries as push on push.event_id = event.id and push.channel = 'push'
      where push.status <> 'pending'
      group by event.day, event.app, event.type, push.status`);
    // A digest holds several types, so it has none.
    await tx.execute(sql`
      insert into daily_counts (day, app, type, channel, outcome, number)
      select (created_at at time zone 'utc')::date as sent_on, app, '', 'email', status, count(*)
      from digests
      where ${counted} and status <> 'pending'
      group by sent_on, app, status`);
  });
}
