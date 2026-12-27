import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Job, PgBoss } from 'pg-boss';
import { signal } from '../common/signals.js';
import { DATABASE } from '../db/db.module.js';
import type { Database } from '../db/database.js';
import { notifications } from '../db/schema.js';
import { BOSS, FAN_OUT } from '../jobs/jobs.module.js';
import { BATCH, type FanOutJob } from './fan-out.js';

// Works fan-out jobs (ROLE worker or all).
@Injectable()
export class FanOutWorker implements OnApplicationBootstrap {
  private readonly logger = new Logger('FanOut');

  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(BOSS) private readonly boss: PgBoss,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const options = {
      // One event per job, so a failing event retries alone.
      batchSize: 1,
      localConcurrency: 2,
      // Sending a job wakes the worker (useListenNotify); after a job it
      // fetches again at once until the queue is empty, instead of waiting
      // for the next poll. The polls only back that up.
      burstWhenBatchFull: true,
      pollingIntervalSeconds: 1,
      notifyPollingIntervalSeconds: 10,
    };
    await this.boss.work<FanOutJob>(FAN_OUT, options, async (jobs: Job<FanOutJob>[]) => {
      for (const job of jobs) await this.fanOut(job.data);
    });
  }

  // Each batch writes its rows and their signal in one transaction, so a
  // stream never hears of rows that aren't there. Safe to run again: a
  // retried batch adds nothing (IDEM-05).
  async fanOut(job: FanOutJob): Promise<void> {
    // Every transaction takes recipients' rows in the same order, so two
    // events on one collapse key can't deadlock.
    const recipients = [...job.recipients].sort();
    for (let start = 0; start < recipients.length; start += BATCH) {
      const batch = recipients.slice(start, start + BATCH);
      await this.database.transaction(async ({ db }) => {
        const rows = batch.map((recipient) => ({
          eventId: job.eventId,
          eventSeq: job.eventSeq,
          app: job.app,
          tenant: job.tenant,
          recipient,
          type: job.type,
          href: job.href,
          params: job.params,
          collapseKey: job.collapseKey,
        }));
        const insert = db.insert(notifications).values(rows);
        const changed = !job.collapseKey
          ? await insert.onConflictDoNothing({ target: [notifications.eventId, notifications.recipient] }).returning({
              recipient: notifications.recipient,
            })
          : job.once
            ? await insert
                .onConflictDoNothing({
                  target: [notifications.app, notifications.tenant, notifications.recipient, notifications.collapseKey],
                  where: sql`collapse_key is not null`,
                })
                .returning({ recipient: notifications.recipient })
            : // A newer event with the same key updates the recipient's line:
              // back to unread, back to the top. The same event again (a
              // retry) or an older one (jobs out of order) changes nothing.
              await insert
                .onConflictDoUpdate({
                  target: [notifications.app, notifications.tenant, notifications.recipient, notifications.collapseKey],
                  targetWhere: sql`collapse_key is not null`,
                  set: {
                    eventId: sql`excluded.event_id`,
                    eventSeq: sql`excluded.event_seq`,
                    type: sql`excluded.type`,
                    href: sql`excluded.href`,
                    params: sql`excluded.params`,
                    readAt: null,
                    seq: sql`nextval('notification_seq')`,
                    updatedAt: sql`now()`,
                  },
                  setWhere: sql`${notifications.eventSeq} < excluded.event_seq`,
                })
                .returning({ recipient: notifications.recipient });
        if (changed.length) {
          await signal(
            db,
            job.app,
            job.tenant,
            changed.map((row) => row.recipient),
          );
        }
      });
    }
    this.logger.log(`Event ${job.eventId}: ${job.recipients.length} recipients`);
  }
}
