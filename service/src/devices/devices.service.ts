import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, ne, notInArray, sql } from 'drizzle-orm';
import type { Person } from '../auth/access.js';
import { DATABASE } from '../db/db.module.js';
import type { Database } from '../db/database.js';
import { devices } from '../db/schema.js';
import type { PutDevice } from './devices.contract.js';

// More than anyone has, and few enough that one person can't fill the queue.
const MAX_PER_PERSON = 20;

@Injectable()
export class DevicesService {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  // One row per installation and one per token. The phone belongs to whoever
  // registered it last, so the person before them gets nothing on it.
  async register(person: Person, id: string, { token, platform, locale }: PutDevice): Promise<void> {
    const { app, sub: recipient } = person;
    await this.database.transaction(async ({ db }) => {
      // Two requests with one token wait for each other; otherwise both
      // could add it and one would fail.
      await db.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`${app}:${token}`}, 0))`);
      await db.delete(devices).where(and(eq(devices.app, app), eq(devices.token, token), ne(devices.id, id)));
      const values = { recipient, token, platform, locale: locale ?? null, lastSeenAt: sql`now()` };
      await db
        .insert(devices)
        .values({ app, id, ...values })
        .onConflictDoUpdate({ target: [devices.app, devices.id], set: values });

      const mine = and(eq(devices.app, app), eq(devices.recipient, recipient));
      const newest = db
        .select({ id: devices.id })
        .from(devices)
        .where(mine)
        .orderBy(desc(devices.lastSeenAt))
        .limit(MAX_PER_PERSON);
      await db.delete(devices).where(and(mine, notInArray(devices.id, newest)));
    });
  }

  // Someone else's phone, or none, is the same as already removed.
  async remove(person: Person, id: string): Promise<void> {
    await this.database.db
      .delete(devices)
      .where(and(eq(devices.app, person.app), eq(devices.recipient, person.sub), eq(devices.id, id)));
  }
}
