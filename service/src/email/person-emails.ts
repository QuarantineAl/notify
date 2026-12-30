import { and, desc, eq, sql } from 'drizzle-orm';
import type { PersonPage } from '../common/person-page.js';
import { isAfterPlace, placeOf } from '../common/place.js';
import type { Db } from '../db/database.js';
import { digests, emailAddresses } from '../db/schema.js';

const MAX_PEOPLE = 100;

const inTenant = (table: typeof digests | typeof emailAddresses, tenant: string | undefined) =>
  tenant === undefined ? undefined : eq(table.tenant, tenant);

// Whose address this is in the app, in any case, the last seen first. One
// person can be there once for each tenant, but never in place of another one.
export async function peopleWithAddress(db: Db, app: string, address: string, tenant: string | undefined) {
  const { recipient, lastSeenAt } = emailAddresses;
  const people = db
    .select({ id: recipient, tenant: emailAddresses.tenant, seenAt: lastSeenAt })
    .from(emailAddresses)
    .where(
      and(
        eq(emailAddresses.app, app),
        sql`lower(${emailAddresses.email}) = lower(${address})`,
        inTenant(emailAddresses, tenant),
      ),
    )
    // Everybody's newest first, then everybody's second, so that the limit
    // cuts tenants before people.
    .orderBy(
      sql`row_number() over (partition by ${recipient} order by ${lastSeenAt} desc, ${emailAddresses.tenant})`,
      desc(lastSeenAt),
      recipient,
    )
    .limit(MAX_PEOPLE)
    .as('people');
  return db.select().from(people).orderBy(desc(people.seenAt), people.id, people.tenant);
}

export async function hasAddress(db: Db, app: string, sub: string, tenant: string | undefined): Promise<boolean> {
  const theirs = and(eq(emailAddresses.app, app), eq(emailAddresses.recipient, sub), inTenant(emailAddresses, tenant));
  return (await db.$count(emailAddresses, theirs)) > 0;
}

// A person's daily emails, the newest first.
export async function dailyEmails(db: Db, { app, sub, tenant, days, before, limit }: PersonPage) {
  return db
    .select({
      place: placeOf(digests.createdAt, digests.id),
      at: digests.createdAt,
      tenant: digests.tenant,
      status: digests.status,
      error: digests.error,
    })
    .from(digests)
    .where(
      and(
        eq(digests.app, app),
        eq(digests.recipient, sub),
        inTenant(digests, tenant),
        sql`${digests.createdAt} > now() - make_interval(days => ${days})`,
        isAfterPlace(digests.createdAt, digests.id, before),
      ),
    )
    .orderBy(desc(digests.createdAt), desc(digests.id))
    .limit(limit);
}
