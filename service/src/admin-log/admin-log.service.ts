import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, gt, lt, sql } from 'drizzle-orm';
import type { Admin } from '../auth/access.js';
import { DATABASE } from '../db/db.module.js';
import type { Database, Db } from '../db/database.js';
import { adminLog } from '../db/schema.js';

export type AdminAction = 'saved' | 'removed' | 'tested' | 'added' | 'changed' | 'paused' | 'resumed';

export interface AdminLogEntry {
  admin: Admin;
  action: AdminAction;
  object: 'email' | 'push' | 'customer' | 'app' | 'account';
  // Null for what belongs to no customer.
  customerId: string | null;
  // The name of the customer, app or account it was done to.
  subject: string | null;
  // Names of the changed fields, never their values.
  fields?: string[];
  requestId: string;
}

// Who does it: what every change on the page is given.
export type By = Pick<AdminLogEntry, 'admin' | 'requestId'>;

// For the page, which adds the customers' names (HistoryService).
export interface LogPage {
  entries: {
    // In UTC.
    at: string;
    email: string | null;
    action: string;
    object: string;
    customerId: string | null;
    subject: string | null;
    fields: string[];
  }[];
  // Null when there is nothing older.
  next: number | null;
}

const PAGE = 20;

// The history of what admins did. Rows are only added here: there is no
// update or delete (the nightly clean-up removes the old ones).
@Injectable()
export class AdminLog {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  // Takes the caller's `db`, so a change and its row can share a transaction.
  async add(db: Db, entry: AdminLogEntry): Promise<{ id: string }> {
    const [row] = await db
      .insert(adminLog)
      .values({
        adminId: entry.admin.id,
        adminEmail: entry.admin.email,
        action: entry.action,
        object: entry.object,
        customerId: entry.customerId,
        subject: entry.subject,
        fields: entry.fields,
        result: 'ok',
        requestId: entry.requestId,
      })
      .returning({ id: adminLog.id });
    return row!;
  }

  // Newest first; `before` is the `next` of the page before. `customer`:
  // only what was done to that one; null for everything.
  async list({ before, customer }: { before: number | null; customer: string | null }): Promise<LogPage> {
    const rows = await this.database.db
      .select({
        seq: adminLog.seq,
        at: adminLog.at,
        email: adminLog.adminEmail,
        action: adminLog.action,
        object: adminLog.object,
        customerId: adminLog.customerId,
        subject: adminLog.subject,
        fields: adminLog.fields,
      })
      .from(adminLog)
      .where(
        and(
          before === null ? undefined : lt(adminLog.seq, before),
          customer === null ? undefined : eq(adminLog.customerId, customer),
        ),
      )
      .orderBy(desc(adminLog.seq))
      // One more than a page, to know whether older ones are left.
      .limit(PAGE + 1);
    const page = rows.slice(0, PAGE);
    return {
      entries: page.map(({ seq: _seq, at, ...entry }) => ({ at: at.toISOString(), ...entry })),
      next: rows.length > PAGE ? page[PAGE - 1]!.seq : null,
    };
  }

  // How many tests this admin asked for lately, to limit them.
  async testsSince(db: Db, adminId: string, minutes: number): Promise<number> {
    const [row] = await db
      .select({ tests: count() })
      .from(adminLog)
      .where(
        and(
          eq(adminLog.adminId, adminId),
          eq(adminLog.action, 'tested'),
          gt(adminLog.at, sql`now() - make_interval(mins => ${minutes})`),
        ),
      );
    return row!.tests;
  }

  // Whether it was this admin who made the entry `id`.
  async isBy(id: string, adminId: string): Promise<boolean> {
    const own = and(eq(adminLog.id, id), eq(adminLog.adminId, adminId));
    return (await this.database.db.$count(adminLog, own)) > 0;
  }

  // The address of who made the entry `id`: where a test mail goes.
  async adminEmail(id: string): Promise<string | null> {
    const [row] = await this.database.db
      .select({ email: adminLog.adminEmail })
      .from(adminLog)
      .where(eq(adminLog.id, id));
    return row?.email ?? null;
  }
}
