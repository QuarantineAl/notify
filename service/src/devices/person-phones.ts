import { and, desc, eq } from 'drizzle-orm';
import type { Db } from '../db/database.js';
import { devices } from '../db/schema.js';

// The phones a person has now, the last seen first. Never their tokens.
export async function phonesOf(db: Db, app: string, sub: string) {
  return db
    .select({ platform: devices.platform, seenAt: devices.lastSeenAt })
    .from(devices)
    .where(and(eq(devices.app, app), eq(devices.recipient, sub)))
    .orderBy(desc(devices.lastSeenAt), devices.id);
}
