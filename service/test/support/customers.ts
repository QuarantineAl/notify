import type { CustomerId } from '../../src/auth/scope.js';
import type { Database } from '../../src/db/database.js';
import { apps, customers } from '../../src/db/schema.js';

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
