import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, gt, lt, sql } from 'drizzle-orm';
import type { Admin } from '../auth/access.js';
import type { Scope } from '../auth/scope.js';
import { DATABASE } from '../db/db.module.js';
import type { Database, Db } from '../db/database.js';
import { adminLog } from '../db/schema.js';

export type AdminAction =
  'removed' | 'tested' | 'added' | 'changed' | 'paused' | 'resumed' | 'retried' | 'discarded' | 'looked-up';

export interface AdminLogEntry {
  admin: Admin;
  action: AdminAction;
  object: 'customer' | 'app' | 'account' | 'person' | 'event';
  // Null for what belongs to no customer.
  customerId: string | null;
  // The name of the customer, app or account it was done to. Of a person:
  // their address, or their id when that isn't known. Of events, and when
  // someone was looked up: the app, and never whom.
  subject: string | null;
  // Names of the changed fields, never their values.
  fields?: string[];
  // How many events.
  number?: number;
  requestId: string;
}

// Who does it: what every change on the page is given.
export type By = Pick<AdminLogEntry, 'admin' | 'requestId'>;

// For the page, which adds the customers' names (HistoryService).
export interface LogPage {
  entries: {
    // In UTC.
    at: string;
    // The team has no address for a customer's people.
    by: { team: boolean; email: string | null };
    action: string;
    object: string;
    customerId: string | null;
    subject: string | null;
    fields: string[];
    number: number | null;
  }[];
  // Null when there is nothing older.
  next: number | null;
}

const PAGE = 20;
const MAX_REFUSED = 10;

// The history of what was done on the page. Rows are only added here: there
// is no update or delete (the nightly clean-up removes the old ones).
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
        byTeam: entry.admin.isOwner,
        action: entry.action,
        object: entry.object,
        customerId: entry.customerId,
        subject: entry.subject,
        fields: entry.fields,
        number: entry.number,
        result: 'ok',
        requestId: entry.requestId,
      })
      .returning({ id: adminLog.id });
    return row!;
  }

  // A request that was refused, by its method and route. Of no customer, so
  // only the owner sees it: nobody else learns whom others asked for. At most
  // 10 an hour for each login, so that nobody can fill the history; the log
  // has all of them.
  async addRefused({ admin, requestId }: By, request: string): Promise<void> {
    await this.database.transaction(async ({ db }) => {
      // One at a time for each login, or several at once would get past it.
      await db.execute(sql`select pg_advisory_xact_lock(hashtextextended(${admin.id}, 0))`);
      if ((await this.since(db, admin.id, 'refused', 60)) >= MAX_REFUSED) return;
      await db.insert(adminLog).values({
        adminId: admin.id,
        adminEmail: admin.email,
        byTeam: admin.isOwner,
        action: 'refused',
        object: 'request',
        subject: request,
        result: 'refused',
        requestId,
      });
    });
  }

  // Newest first; `before` is the `next` of the page before. `customer`:
  // only what was done to that one; null for all in the scope.
  async list(scope: Scope, { before, customer }: { before: number | null; customer: string | null }): Promise<LogPage> {
    const rows = await this.database.db
      .select({
        seq: adminLog.seq,
        at: adminLog.at,
        team: adminLog.byTeam,
        email: adminLog.adminEmail,
        action: adminLog.action,
        object: adminLog.object,
        customerId: adminLog.customerId,
        subject: adminLog.subject,
        fields: adminLog.fields,
        number: adminLog.number,
      })
      .from(adminLog)
      .where(
        and(
          scope.within(adminLog.customerId),
          before === null ? undefined : lt(adminLog.seq, before),
          customer === null ? undefined : eq(adminLog.customerId, customer),
        ),
      )
      .orderBy(desc(adminLog.seq))
      // One more than a page, to know whether older ones are left.
      .limit(PAGE + 1);
    const page = rows.slice(0, PAGE);
    return {
      entries: page.map(({ seq: _seq, at, team, email, ...entry }) => ({
        at: at.toISOString(),
        by: { team, email: team && !scope.isOwner ? null : email },
        ...entry,
      })),
      next: rows.length > PAGE ? page[PAGE - 1]!.seq : null,
    };
  }

  // How many tests this admin asked for lately, to limit them.
  testsSince(db: Db, adminId: string, minutes: number): Promise<number> {
    return this.since(db, adminId, 'tested', minutes);
  }

  private async since(db: Db, adminId: string, action: string, minutes: number): Promise<number> {
    const [row] = await db
      .select({ entries: count() })
      .from(adminLog)
      .where(
        and(
          eq(adminLog.adminId, adminId),
          eq(adminLog.action, action),
          gt(adminLog.at, sql`now() - make_interval(mins => ${minutes})`),
        ),
      );
    return row!.entries;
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
