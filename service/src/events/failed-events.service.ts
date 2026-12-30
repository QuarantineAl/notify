import { Inject, Injectable } from '@nestjs/common';
import { inArray } from 'drizzle-orm';
import type {
  FailedEvent,
  FailedEventsDone,
  FailedEventsPage,
  FailedEventsQuery,
  PostFailedEvents,
} from '../admin/admin.contract.js';
import { AdminLog, type By } from '../admin-log/admin-log.service.js';
import type { CustomerId, Scope } from '../auth/scope.js';
import { BellStatus } from '../channel-status/bell-status.service.js';
import { CustomersService } from '../customers/customers.service.js';
import { DATABASE } from '../db/db.module.js';
import type { Database, Db, Tx } from '../db/database.js';
import { idempotencyKeys } from '../db/schema.js';
import {
  BOSS,
  type Boss,
  countDeadEvents,
  deadEvents,
  type DeadFilter,
  DONE_JOB_SECONDS,
  FAN_OUT,
  FAN_OUT_DEAD,
  holdDeadEvents,
} from '../jobs/jobs.module.js';
import type { FanOutJob } from './fan-out.js';

const PAGE = 50;
// After this long a push is old news, and phones would ring for it.
const PUSH_MS = 3_600_000;

type Filters = Omit<FailedEventsQuery, 'before'>;

// Events that could not be put in the bell, after all tries. They wait in
// pg-boss's dead-letter queue until someone sends them again or discards them.
@Injectable()
export class FailedEvents {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(BOSS) private readonly boss: Boss,
    private readonly customers: CustomersService,
    private readonly log: AdminLog,
    private readonly bell: BellStatus,
  ) {}

  async list(scope: Scope, { before, ...filters }: FailedEventsQuery): Promise<FailedEventsPage> {
    const filter = await this.within(scope, filters);
    return this.database.transaction(async ({ db, sql }) => {
      // One more than a page, to know whether older ones are left.
      const found = await deadEvents(sql, filter, { before: before ?? null, limit: PAGE + 1 });
      const counts = await countDeadEvents(sql, filter);
      const page = found.slice(0, PAGE);
      const published = await publishedAt(db, page);
      return {
        events: page.map(({ id, customerId, app, type, people, failedAt, eventId, channels }): FailedEvent => {
          const at = published.get(eventId);
          return {
            id,
            customerId,
            app,
            type,
            people,
            publishedAt: (at ?? failedAt).toISOString(),
            failedAt: failedAt.toISOString(),
            // The only one the worker has for an event (FanOutWorker).
            code: 'event-failed',
            retry: retryOf(channels, at),
          };
        }),
        total: counts.reduce((total, { number }) => total + number, 0),
        next: found.length > PAGE ? page.at(-1)!.place : null,
      };
    });
  }

  // How many each customer has, and since when. The longest first.
  async summary(scope: Scope, filters: Filters = {}): Promise<{ customerId: string; number: number; since: Date }[]> {
    const filter = await this.within(scope, filters);
    return this.database.transaction(({ sql }) => countDeadEvents(sql, filter));
  }

  // Sends them again, or deletes them. Safe to ask twice, also at once: whoever
  // comes second finds them gone.
  async act(id: CustomerId, { action, ids }: PostFailedEvents, by: By): Promise<FailedEventsDone> {
    const asked = [...new Set(ids)];
    return this.database.transaction(async (tx) => {
      await this.customers.requireUnremoved(id, tx.db);
      const held = await holdDeadEvents(tx.sql, id, asked);
      const again = action === 'retry' ? await this.sendAgain(tx, id, held) : held;
      const done = again.map((event) => event.id);
      if (done.length) {
        await this.boss.deleteJob(FAN_OUT_DEAD, done, { db: tx.sql });
        await this.record(tx, id, by, action, again);
      }
      return { done: done.length, gone: asked.length - held.length, tooOld: held.length - done.length };
    });
  }

  // As the same event with its old number, so nobody gets it twice and newer
  // news on the same line stays. Returns those that were not too old.
  private async sendAgain({ db, sql }: Tx, customerId: string, held: DeadJob[]): Promise<DeadJob[]> {
    const published = await publishedAt(
      db,
      held.map(({ data }) => data),
    );
    const again = held.flatMap(({ id, data }) => {
      const retry = retryOf(data.channels, published.get(data.eventId));
      if (retry === 'no') return [];
      return [{ id, data: retry === 'yes' ? data : { ...data, channels: { ...data.channels, push: false } } }];
    });
    const group = { id: customerId };
    const jobs = again.map(({ data }) => ({ data, group, deleteAfterSeconds: DONE_JOB_SECONDS }));
    if (jobs.length) await this.boss.insert(FAN_OUT, jobs, { db: sql });
    return again;
  }

  // One line in the history for each app. And an app without any failed event
  // left has a bell that works, as far as anybody knows: if one that was sent
  // again fails again, the worker says so.
  private async record(
    { db, sql }: Tx,
    customerId: CustomerId,
    by: By,
    action: PostFailedEvents['action'],
    events: DeadJob[],
  ): Promise<void> {
    const apps = [...new Set(events.map(({ data }) => data.app))].sort();
    for (const app of apps) {
      const number = events.filter(({ data }) => data.app === app).length;
      const done = action === 'retry' ? 'retried' : 'discarded';
      await this.log.add(db, { ...by, customerId, subject: app, action: done, object: 'event', number });
      if (!(await countDeadEvents(sql, { customerIds: [customerId], app })).length) {
        await this.bell.nothingFailed(db, app);
      }
    }
  }

  private async within(scope: Scope, { customer, app, type }: Filters): Promise<DeadFilter> {
    const { customers } = await this.customers.withApps(scope, { customer, app });
    const customerIds = customers.map(({ id }) => id).filter((id) => !customer || id === customer);
    return { customerIds, app, type };
  }
}

type DeadJob = Awaited<ReturnType<typeof holdDeadEvents>>[number];

// When the apps sent these events. One that was cleaned up since is missing.
async function publishedAt(db: Db, events: { eventId: string }[]): Promise<Map<string, Date>> {
  const ids = events.map(({ eventId }) => eventId);
  const rows = await db
    .select({ id: idempotencyKeys.id, at: idempotencyKeys.createdAt })
    .from(idempotencyKeys)
    .where(inArray(idempotencyKeys.id, ids));
  return new Map(rows.map(({ id, at }) => [id, at]));
}

function retryOf({ inApp, push }: FanOutJob['channels'], published: Date | undefined): FailedEvent['retry'] {
  const isOld = !published || Date.now() - published.getTime() > PUSH_MS;
  if (!push || !isOld) return 'yes';
  return inApp ? 'no-push' : 'no';
}
