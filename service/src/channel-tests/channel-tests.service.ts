import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { PgBoss } from 'pg-boss';
import type { PostTest, TestAsked, TestView } from '../admin/admin.contract.js';
import { AdminLog, type By } from '../admin-log/admin-log.service.js';
import type { Admin } from '../auth/access.js';
import { ChannelStatus } from '../channel-status/channel-status.service.js';
import { failureMeaning } from '../common/failures.js';
import { NotifyError } from '../common/notify-error.js';
import { DATABASE } from '../db/db.module.js';
import type { Database } from '../db/database.js';
import { BOSS, CHANNEL_TEST } from '../jobs/jobs.module.js';

const MAX_TESTS = 5;
const PER_MINUTES = 10;

// Only whose test it is: the admin's address stays in the history.
export interface TestJob {
  logId: string;
  channel: PostTest['channel'];
}

// What the job leaves behind. Null: it worked.
export interface TestResult {
  code: string | null;
}

// The tests an admin asks for on the page. The worker runs them, since it is
// what really sends.
@Injectable()
export class ChannelTests {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(BOSS) private readonly boss: PgBoss,
    private readonly log: AdminLog,
    private readonly status: ChannelStatus,
  ) {}

  async ask({ admin, requestId }: By, channel: PostTest['channel']): Promise<TestAsked> {
    // As the worker reported it: only the worker has the variables.
    const { channels } = await this.status.view();
    const state = channels.find((one) => one.channel === channel)?.state;
    if (state === 'unreadable') throw new NotifyError('invalid', 'unreadable', failureMeaning('unreadable'));
    if (state === 'off') {
      throw new NotifyError('invalid', 'channel-off', `Set up ${channel} first`);
    }
    if (channel === 'email' && !admin.email) {
      throw new NotifyError('invalid', 'no-confirmed-address', 'Your login has no confirmed email address');
    }
    return this.database.transaction(async ({ db, sql: executor }) => {
      // One at a time for each admin, so that nobody gets past the limit by
      // asking for several at once.
      await db.execute(sql`select pg_advisory_xact_lock(hashtextextended(${admin.id}, 0))`);
      if ((await this.log.testsSince(db, admin.id, PER_MINUTES)) >= MAX_TESTS) {
        throw new NotifyError(
          'invalid',
          'too-many-tests',
          `Only ${MAX_TESTS} tests in ${PER_MINUTES} minutes. Try again later`,
        );
      }
      const { id } = await this.log.add(db, {
        admin,
        requestId,
        customerId: null,
        subject: null,
        action: 'tested',
        object: channel,
      });
      const job: TestJob = { logId: id, channel };
      await this.boss.send(CHANNEL_TEST, job, { id, db: executor });
      return { id };
    });
  }

  // Of the admin's own test, as long as its job is kept.
  async result(admin: Admin, id: string): Promise<TestView> {
    const [job] = (await this.log.isBy(id, admin.id)) ? await this.boss.findJobs(CHANNEL_TEST, { id }) : [];
    if (!job) throw new NotifyError('not-found', 'not-found', 'There is no such test');
    if (job.state === 'completed') return { state: 'done', code: (job.output as TestResult).code };
    if (job.state === 'failed') return { state: 'done', code: 'test-failed' };
    return { state: 'waiting' };
  }
}
