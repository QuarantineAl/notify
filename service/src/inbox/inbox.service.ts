import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, inArray, isNull, lt, sql } from 'drizzle-orm';
import { AppsService, type EventType } from '../apps/apps.service.js';
import { pickLocale, render } from '../apps/templates.js';
import type { Person } from '../auth/access.js';
import { signal } from '../common/signals.js';
import { DATABASE } from '../db/db.module.js';
import type { Database, Db } from '../db/database.js';
import { deliveries, devices, digests, emailAddresses, notifications, preferences } from '../db/schema.js';
import { BOSS, type Boss, forgetEvents, forgetRecipient } from '../jobs/jobs.module.js';
import type { DeleteNotifications, ListQuery, MarkRead, NotificationPage, NotificationView } from './inbox.contract.js';

type Row = typeof notifications.$inferSelect;

// A person's notifications in one app (and tenant): the list, the unread
// count, and marking read. Every query is limited to that person (AUTHZ-05).
@Injectable()
export class InboxService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(BOSS) private readonly boss: Boss,
    private readonly apps: AppsService,
  ) {}

  // Newest first, in the language asked for. The cursor is the place in the
  // list, so a line that comes back to the top is not shown twice.
  async list(person: Person, query: ListQuery): Promise<NotificationPage> {
    const rows = await this.database.db
      .select()
      .from(notifications)
      .where(and(mine(person), query.cursor ? lt(notifications.seq, query.cursor) : undefined))
      .orderBy(desc(notifications.seq))
      .limit(query.limit + 1);
    const page = rows.slice(0, query.limit);
    const texts = await this.apps.textsFor(
      person.app,
      page.map((row) => row.type),
    );
    return {
      items: page.map((row) => view(row, texts.types.get(row.type), query.locale, texts.defaultLocale)),
      nextCursor: rows.length > query.limit ? String(page.at(-1)?.seq) : null,
    };
  }

  async unread(person: Person, db: Db = this.database.db): Promise<number> {
    const [row] = await db
      .select({ unread: count() })
      .from(notifications)
      .where(and(mine(person), isNull(notifications.readAt)));
    return row?.unread ?? 0;
  }

  // Ids that aren't the person's are ignored, the same as ids that don't
  // exist. The person's other devices hear that the count changed.
  async markRead(person: Person, request: MarkRead): Promise<{ unread: number }> {
    return this.database.transaction(async ({ db }) => {
      const updated = await db
        .update(notifications)
        .set({ readAt: sql`now()` })
        .where(
          and(
            mine(person),
            isNull(notifications.readAt),
            'ids' in request ? inArray(notifications.id, request.ids) : undefined,
          ),
        )
        .returning({ id: notifications.id });
      if (updated.length) await signal(db, person.app, person.tenant, [person.sub]);
      return { unread: await this.unread(person, db) };
    });
  }

  // For the stream: what changed after the last id it sent, oldest first.
  async after(person: Person, seq: number, limit: number): Promise<{ id: string; seq: number }[]> {
    return this.database.db
      .select({ id: notifications.id, seq: notifications.seq })
      .from(notifications)
      .where(and(mine(person), sql`${notifications.seq} > ${seq}`))
      .orderBy(notifications.seq)
      .limit(limit);
  }

  // For the stream: rows changed in the last seconds at or below an id it
  // already passed. A row's id is taken when it is written but shows only
  // when its transaction commits, so a lower id can appear after a higher
  // one; this finds those.
  async recent(person: Person, upToSeq: number, seconds: number): Promise<{ id: string; seq: number }[]> {
    return this.database.db
      .select({ id: notifications.id, seq: notifications.seq })
      .from(notifications)
      .where(
        and(
          mine(person),
          sql`${notifications.seq} <= ${upToSeq}`,
          sql`${notifications.updatedAt} > now() - make_interval(secs => ${seconds})`,
        ),
      )
      .orderBy(notifications.seq)
      .limit(500);
  }

  async lastSeq(person: Person): Promise<number> {
    const [row] = await this.database.db
      .select({ seq: sql<string | null>`max(${notifications.seq})` })
      .from(notifications)
      .where(mine(person));
    return row?.seq ? Number(row.seq) : 0;
  }

  // An account was deleted in the app: everything notify holds about the
  // person in that app goes, in every tenant. First out of the events that are
  // not done: what one of those has just written is then deleted below.
  async forget(app: string, sub: string): Promise<void> {
    await this.database.transaction(async ({ db, sql: executor }) => {
      await forgetRecipient(this.boss, executor, app, sub);
      for (const table of [notifications, devices, deliveries, emailAddresses, preferences, digests]) {
        await db.delete(table).where(and(eq(table.app, app), eq(table.recipient, sub)));
      }
    });
  }

  // In every tenant. Returns how many went; whoever had one hears that
  // their count changed. Events that are not in the bell yet go too, first as
  // in `forget`, and aren't counted.
  async deleteMatching(app: string, { hrefPrefix, collapseKey, params }: DeleteNotifications): Promise<number> {
    return this.database.transaction(async ({ db, sql: executor }) => {
      await forgetEvents(this.boss, executor, app, { hrefPrefix, collapseKey, params });
      const deleted = await db
        .delete(notifications)
        .where(
          and(
            eq(notifications.app, app),
            hrefPrefix ? sql`starts_with(${notifications.href}, ${hrefPrefix})` : undefined,
            collapseKey ? eq(notifications.collapseKey, collapseKey) : undefined,
            params ? sql`${notifications.params} @> ${JSON.stringify(params)}::jsonb` : undefined,
          ),
        )
        .returning({ tenant: notifications.tenant, recipient: notifications.recipient });
      for (const tenant of new Set(deleted.map((row) => row.tenant))) {
        const people = new Set(deleted.filter((row) => row.tenant === tenant).map((row) => row.recipient));
        await signal(db, app, tenant, [...people]);
      }
      return deleted.length;
    });
  }
}

function mine(person: Person) {
  return and(
    eq(notifications.app, person.app),
    eq(notifications.tenant, person.tenant),
    eq(notifications.recipient, person.sub),
  );
}

function view(row: Row, type: EventType | undefined, asked: string | undefined, fallback: string): NotificationView {
  let title = row.type;
  let body: string | null = null;
  if (type) {
    const locale = pickLocale(Object.keys(type.templates), asked, fallback);
    const texts = type.templates[locale]?.inApp;
    if (texts) {
      title = render(texts.title, row.params);
      body = texts.body ? render(texts.body, row.params) : null;
    }
  }
  return {
    id: row.id,
    type: row.type,
    title,
    body,
    href: row.href,
    read: row.readAt !== null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
