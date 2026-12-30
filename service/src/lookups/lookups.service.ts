import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { LookupView, PersonLine, PostLookup } from '../admin/admin.contract.js';
import { AdminLog, type By } from '../admin-log/admin-log.service.js';
import { AppsService } from '../apps/apps.service.js';
import type { CustomerId } from '../auth/scope.js';
import { pushesOf, pushesOutsideBell } from '../channels/person-pushes.js';
import { knownCode } from '../common/failures.js';
import { byPlace } from '../common/place.js';
import { CustomersService } from '../customers/customers.service.js';
import { DATABASE } from '../db/db.module.js';
import type { Database, Db } from '../db/database.js';
import { phonesOf } from '../devices/person-phones.js';
import { dailyEmails, hasAddress, peopleWithAddress } from '../email/person-emails.js';
import { bellLines, isKnown, type PersonPage } from '../inbox/person.js';
import { turnedOffBy } from '../preferences/turned-off.js';
import { outcomeOf } from '../statistics/outcomes.js';

const PAGE = 50;
const DAYS = 30;

type News = Extract<PersonLine, { kind: 'news' }>;
type Line = { place: string } & (
  { eventId: string; news: Omit<News, 'pushes'> } | { eventId: null; email: PersonLine }
);

// What someone was sent in an app, for whoever they ask why nothing came.
@Injectable()
export class Lookups {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly customers: CustomersService,
    private readonly apps: AppsService,
    private readonly log: AdminLog,
  ) {}

  async find(by: By, id: CustomerId, app: string, asked: PostLookup): Promise<LookupView> {
    const { person, tenant, before = null } = asked;
    await this.database.transaction(async ({ db }) => {
      await this.customers.requireUnremoved(id, db);
      await this.apps.requireOf(id, app, db);
      // That someone was looked up, and never whom. Once for all pages.
      if (before === null) {
        await this.log.add(db, { ...by, customerId: id, subject: app, action: 'looked-up', object: 'person' });
      }
    });
    return this.database.transaction(async ({ db }) => {
      // All queries see the same moment, so that no line is there twice or
      // missing because it changed in between.
      await db.execute(sql`set transaction isolation level repeatable read, read only`);
      // An id comes first: whoever chose one of several people sends theirs.
      if (await isKnown(db, app, person)) return this.view(db, app, person, tenant, before);
      const people = await peopleWithAddress(db, app, person, tenant);
      const [first] = people;
      if (!first) return { found: 'none' };
      if (people.some((other) => other.id !== first.id)) {
        return {
          found: 'several',
          people: people.map((one) => ({ id: one.id, tenant: one.tenant, seenAt: one.seenAt.toISOString() })),
        };
      }
      return this.view(db, app, first.id, tenant, before);
    });
  }

  private async view(
    db: Db,
    app: string,
    sub: string,
    tenant: string | undefined,
    before: string | null,
  ): Promise<LookupView> {
    const phones = await phonesOf(db, app, sub);
    // One more than a page, to know whether older ones are left.
    const found = await newestLines(db, { app, sub, tenant, days: DAYS, before, limit: PAGE + 1 });
    const page = found.slice(0, PAGE);
    return {
      found: 'one',
      id: sub,
      hasAddress: await hasAddress(db, app, sub, tenant),
      phones: phones.map(({ platform, seenAt }) => ({ platform, seenAt: seenAt.toISOString() })),
      turnedOff: await turnedOffBy(db, app, sub, tenant),
      lines: await withPushes(db, app, sub, page),
      next: found.length > PAGE ? page.at(-1)!.place : null,
    };
  }
}

// From three tables. Each gives its own newest ones, as many as are needed at
// most, so the newest of all are among them.
async function newestLines(db: Db, page: PersonPage): Promise<Line[]> {
  const bell = await bellLines(db, page);
  const pushes = await pushesOutsideBell(db, page);
  const emails = await dailyEmails(db, page);
  return [
    ...bell.map(({ place, eventId, at, tenant, type, readAt }): Line => {
      return {
        place,
        eventId,
        news: { kind: 'news', at: at.toISOString(), tenant, type, bell: readAt ? 'read' : 'unread' },
      };
    }),
    ...pushes.map(({ place, eventId, at, tenant, type }): Line => {
      return { place, eventId, news: { kind: 'news', at: at.toISOString(), tenant: tenant ?? '', type, bell: null } };
    }),
    ...emails.map(({ place, at, tenant, status, error }): Line => {
      return {
        place,
        eventId: null,
        email: { kind: 'email', at: at.toISOString(), tenant, ...became('email', status, error) },
      };
    }),
  ]
    .sort(byPlace)
    .slice(0, page.limit);
}

async function withPushes(db: Db, app: string, sub: string, lines: Line[]): Promise<PersonLine[]> {
  const eventIds = lines.flatMap(({ eventId }) => eventId ?? []);
  const pushes = eventIds.length ? await pushesOf(db, app, sub, eventIds) : [];
  return lines.map((line) => {
    if (line.eventId === null) return line.email;
    const own = pushes.filter(({ eventId }) => eventId === line.eventId);
    return { ...line.news, pushes: own.map(({ status, error }) => became('push', status, error)) };
  });
}

// The saved error can hold anything, so only a known code goes out.
const became = (channel: 'push' | 'email', status: string, error: string | null) => ({
  outcome: outcomeOf(channel, status),
  code: error === null ? null : knownCode(error),
});
