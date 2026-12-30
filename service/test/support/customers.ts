import { eq, sql } from 'drizzle-orm';
import type { PgBoss } from 'pg-boss';
import type { CustomerId } from '../../src/auth/scope.js';
import type { Database } from '../../src/db/database.js';
import { DATABASE } from '../../src/db/db.module.js';
import { apps, bellStatus, customers } from '../../src/db/schema.js';
import { BOSS, FAN_OUT_DEAD } from '../../src/jobs/jobs.module.js';
import type { Harness } from './harness.js';

// A customer with its apps, straight into the tables: for tests that need
// apps to exist, not for those about adding them.
export async function seedCustomer(
  database: Database,
  { name, apps: owned }: { name: string; apps: { app: string; publisherId: string }[] },
): Promise<CustomerId> {
  return database.transaction(async ({ db }) => {
    const [customer] = await db.insert(customers).values({ name }).returning({ id: customers.id });
    const customerId = customer!.id;
    if (owned.length) await db.insert(apps).values(owned.map((app) => ({ ...app, customerId })));
    return customerId as CustomerId;
  });
}

// A bell that fails: the worker wrote so, and an event that failed is left.
export async function breakBellOf({ app: service }: Harness, app: string, since = new Date()): Promise<void> {
  const { db } = service.get<Database>(DATABASE);
  await db.insert(bellStatus).values({ app, lastFailureAt: since, failureCode: 'event-failed', failingSince: since });
  const [row] = await db.select().from(apps).where(eq(apps.app, app));
  const event = { app, type: 'news', recipients: ['somebody'], channels: { inApp: true, push: true, digest: false } };
  const id = await service.get<PgBoss>(BOSS).send(FAN_OUT_DEAD, event, { group: { id: row!.customerId } });
  await db.execute(sql`update pgboss.job set created_on = ${since.toISOString()} where id = ${id}`);
}
