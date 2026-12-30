import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq, getTableName, inArray, isNull, notInArray, type SQL, sql } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { DATABASE } from '../db/db.module.js';
import type { Database, Db, Tx } from '../db/database.js';
import {
  accounts,
  adminLog,
  appAccounts,
  apps,
  bellStatus,
  customers,
  dailyCounts,
  deliveries,
  devices,
  digests,
  emailAddresses,
  eventTypes,
  idempotencyKeys,
  members,
  notifications,
  preferences,
  retiredApps,
} from '../db/schema.js';
import { BOSS, type Boss, deleteJobsOf, deleteRemovalJobsOf, jobRunsFor } from '../jobs/jobs.module.js';

// In one transaction, so that no lock is held for long.
const ROWS = 1_000;

// Every table whose rows name an app. A new one belongs here too: until then
// the database refuses to delete the app, and removal.test.ts says so.
const OF_AN_APP = [
  notifications,
  deliveries,
  devices,
  emailAddresses,
  preferences,
  digests,
  idempotencyKeys,
  dailyCounts,
  bellStatus,
  eventTypes,
  appAccounts,
];

// The line of the request to remove it (CustomersService.askRemoval).
const REQUEST = and(eq(adminLog.action, 'removed'), eq(adminLog.object, 'customer'));

// Deletes all that belongs to a customer, in small steps that can stop
// anywhere. This is the one place that deletes from everybody's tables, as
// retention prunes them.
@Injectable()
export class Removal {
  private readonly logger = new Logger('Removal');

  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(BOSS) private readonly boss: Boss,
  ) {}

  // One transaction. True while something is left, also when a job of the
  // customer still runs: no row is deleted before that has ended.
  async step(customerId: string): Promise<boolean> {
    const { more, removed } = await this.database.transaction(async (tx) => {
      const { db } = tx;
      // Held, so that two workers can't be at it at once.
      const [customer] = await db
        .select({ since: customers.removingSince })
        .from(customers)
        .where(eq(customers.id, customerId))
        .for('update');
      if (!customer) return { more: false };
      if (!customer.since) throw new Error(`Customer ${customerId} is not to be removed`);

      if (await this.deleteSome(tx, customerId)) return { more: true };
      // It looks empty. A request that had passed the check before the removal
      // began may still be writing: this lock waits for it, and after it the
      // database refuses rows of these apps. So what the second look doesn't
      // find can't come any more.
      const owned = await db
        .select({ app: apps.app })
        .from(apps)
        .where(eq(apps.customerId, customerId))
        .orderBy(apps.app)
        .for('update');
      if (await this.deleteSome(tx, customerId)) return { more: true };
      await this.finish(
        tx,
        customerId,
        owned.map(({ app }) => app),
      );
      return { more: false, removed: owned.length };
    });
    if (removed !== undefined) this.logger.log(`Removed customer ${customerId} with ${removed} app(s)`);
    return more;
  }

  // Whether the next step has to wait for a job of the customer that runs.
  async waitsForAJob(customerId: string): Promise<boolean> {
    return this.database.transaction(({ sql: executor }) => jobRunsFor(executor, customerId));
  }

  // Deletes jobs first and then rows, children before what they belong to.
  // False when there was nothing left to delete.
  private async deleteSome({ db, sql: executor }: Tx, customerId: string): Promise<boolean> {
    const jobs = await deleteJobsOf(this.boss, executor, customerId, ROWS);
    if (jobs.deleted || !jobs.none) return true;

    const itsApps = db.select({ app: apps.app }).from(apps).where(eq(apps.customerId, customerId));
    const parts: [PgTable, SQL | undefined][] = [
      ...OF_AN_APP.map((table): [PgTable, SQL] => [table, inArray(table.app, itsApps)]),
      // Their account_status goes with them.
      [accounts, eq(accounts.customerId, customerId)],
      // Before the two that say who its people are.
      [adminLog, refusedToItsPeople(db, customerId)],
      [adminLog, and(eq(adminLog.customerId, customerId), sql`not (${REQUEST})`)],
      [members, eq(members.customerId, customerId)],
    ];
    // Removing an account also changes its deliveries. The nightly clean-up and
    // the receipts lock those too, in another order. So a deadlock is possible,
    // but rare: Postgres ends one of the two, and it is tried again.
    let left = ROWS;
    for (const [table, which] of parts) {
      left -= await deleteRows(db, table, which, left);
      if (left <= 0) break;
    }
    return left < ROWS;
  }

  private async finish({ db, sql: executor }: Tx, customerId: string, owned: string[]): Promise<void> {
    if (owned.length) await db.insert(retiredApps).values(owned.map((app) => ({ app })));
    await db.delete(apps).where(eq(apps.customerId, customerId));
    // Only the request is left. It stays, for the owner.
    await db.update(adminLog).set({ customerId: null }).where(eq(adminLog.customerId, customerId));
    await db.delete(customers).where(eq(customers.id, customerId));
    await deleteRemovalJobsOf(this.boss, executor, customerId);
  }
}

// A refused request is of no customer, but has the address of who asked. So
// those of the customer's people go too, unless they are on another
// customer's list or in its history. Its people: those on its list, who else
// did something for it, and who we added to it and took off again.
function refusedToItsPeople(db: Db, customerId: string): SQL | undefined {
  const onItsList = db.select({ id: members.userId }).from(members).where(eq(members.customerId, customerId));
  const inItsHistory = db
    .select({ id: sql<string>`log.admin_id` })
    .from(sql`${adminLog} log`)
    .where(sql`log.customer_id = ${customerId} and not log.by_team`);
  // The subject of such a line is their id.
  const addedToIt = db
    .select({ id: sql<string>`log.subject` })
    .from(sql`${adminLog} log`)
    .where(sql`log.customer_id = ${customerId} and log.action = 'added' and log.object = 'person'`);
  const ofOthers = db
    .select({ id: members.userId })
    .from(members)
    .where(sql`${members.customerId} <> ${customerId}`);
  const inOtherHistory = db
    .select({ id: sql<string>`log.admin_id` })
    .from(sql`${adminLog} log`)
    .where(sql`log.customer_id <> ${customerId} and not log.by_team`);
  return and(
    isNull(adminLog.customerId),
    eq(adminLog.action, 'refused'),
    eq(adminLog.byTeam, false),
    inArray(adminLog.adminId, onItsList.union(inItsHistory).union(addedToIt)),
    notInArray(adminLog.adminId, ofOthers.union(inOtherHistory)),
  );
}

async function deleteRows(db: Db, table: PgTable, which: SQL | undefined, limit: number): Promise<number> {
  const some = db
    .select({ ctid: sql`${sql.identifier(getTableName(table))}.ctid` })
    .from(table)
    .where(which)
    .limit(limit);
  const { rowCount } = (await db.execute(sql`delete from ${table} where ctid in ${some}`)) as unknown as {
    rowCount: number | null;
  };
  return rowCount ?? 0;
}
