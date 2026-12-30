import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { JobWithMetadata } from 'pg-boss';
import { BellStatus } from '../channel-status/bell-status.service.js';
import { PushQueue } from '../channels/push-queue.js';
import { errorText } from '../common/error-text.js';
import { signal } from '../common/signals.js';
import { DATABASE } from '../db/db.module.js';
import type { Database, Db } from '../db/database.js';
import { notifications } from '../db/schema.js';
import { BOSS, type Boss, FAN_OUT, ONE_PER_CUSTOMER, recipientsOf } from '../jobs/jobs.module.js';
import { BATCH, type FanOutJob } from './fan-out.js';

// Works fan-out jobs (ROLE worker or all).
@Injectable()
export class FanOutWorker implements OnApplicationBootstrap {
  private readonly logger = new Logger('FanOut');

  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(BOSS) private readonly boss: Boss,
    private readonly pushes: PushQueue,
    private readonly bell: BellStatus,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const options = { ...ONE_PER_CUSTOMER, includeMetadata: true } as const;
    await this.boss.work(FAN_OUT, options, async (jobs: JobWithMetadata<FanOutJob>[]) => {
      for (const job of jobs) await this.work(job);
    });
  }

  private async work({ id, data, retryCount, retryLimit }: JobWithMetadata<FanOutJob>): Promise<void> {
    try {
      await this.fanOut(data, id);
    } catch (error) {
      // Before the last try, the next one may still work.
      if (retryCount >= retryLimit) {
        this.logger.error(`Event ${data.eventId} failed for good: ${errorText(error)}`);
        await this.bell.failed(data.app, 'event-failed');
      }
      throw error;
    }
    await this.bell.worked(data.app);
  }

  // Each batch writes its rows, their signal and their pushes in one
  // transaction, so nobody hears of rows that aren't there. Safe to run
  // again: a retried batch adds nothing (IDEM-05).
  //
  // `jobId`: its job in the queue. Someone can delete their account, or the app
  // withdraw the event, while this runs. That changes the job, so each batch
  // asks it who is left. Without a job, nobody can have left.
  async fanOut(job: FanOutJob, jobId?: string): Promise<void> {
    // Every transaction takes recipients' rows in the same order, so two
    // events on one collapse key can't deadlock.
    const recipients = [...job.recipients].sort();
    const { inApp, push } = job.channels;
    for (let start = 0; start < recipients.length; start += BATCH) {
      const planned = recipients.slice(start, start + BATCH);
      await this.database.transaction(async (tx) => {
        const left = jobId === undefined ? null : new Set(await recipientsOf(tx.sql, jobId));
        const batch = left ? planned.filter((recipient) => left.has(recipient)) : planned;
        if (!batch.length) return;
        // A push goes only to people whose line changed, so a retry or an
        // older event pushes nothing.
        const changed = inApp ? await this.fillBell(tx.db, job, batch) : batch;
        if (inApp && changed.length) await signal(tx.db, job.app, job.tenant, changed);
        if (push) await this.pushes.add(tx, job, changed);
      });
    }
    this.logger.log(`Event ${job.eventId}: ${job.recipients.length} recipients`);
  }

  // Adds or updates each person's line; returns the people it changed.
  private async fillBell(db: Db, job: FanOutJob, batch: string[]): Promise<string[]> {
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
      digest: job.channels.digest,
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
                digest: sql`excluded.digest`,
                readAt: null,
                unreadSince: sql`case when ${notifications.readAt} is null then ${notifications.unreadSince} else now() end`,
                seq: sql`nextval('notification_seq')`,
                updatedAt: sql`now()`,
              },
              setWhere: sql`${notifications.eventSeq} < excluded.event_seq`,
            })
            .returning({ recipient: notifications.recipient });
    return changed.map((row) => row.recipient);
  }
}
