import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { AccountsService, noSuchAccount } from '../accounts/accounts.service.js';
import type { TestAsked, TestView } from '../admin/admin.contract.js';
import { AdminLog, type By } from '../admin-log/admin-log.service.js';
import type { Admin } from '../auth/access.js';
import type { CustomerId } from '../auth/scope.js';
import { failureMeaning } from '../common/failures.js';
import { NotifyError } from '../common/notify-error.js';
import { CustomersService } from '../customers/customers.service.js';
import { DATABASE } from '../db/db.module.js';
import type { Database } from '../db/database.js';
import { BOSS, type Boss, CHANNEL_TEST } from '../jobs/jobs.module.js';

const MAX_TESTS = 5;
const PER_MINUTES = 10;

// Only whose test it is: the admin's address stays in the history. The
// customer is the one that was checked when the test was asked for.
export interface TestJob {
  logId: string;
  customerId: CustomerId;
  accountId: string;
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
    @Inject(BOSS) private readonly boss: Boss,
    private readonly log: AdminLog,
    private readonly accounts: AccountsService,
    private readonly customers: CustomersService,
  ) {}

  async ask({ admin, requestId }: By, customerId: CustomerId, accountId: string): Promise<TestAsked> {
    return this.database.transaction(async ({ db, sql: executor }) => {
      await this.customers.requireUnremoved(customerId, db);
      const account = await this.accounts.find(customerId, accountId, db);
      if (!account) throw noSuchAccount();
      if (account.state === 'unreadable') {
        const reader = admin.isOwner ? 'team' : 'manager';
        throw new NotifyError('invalid', 'unreadable', failureMeaning('unreadable', reader));
      }
      if (account.channel === 'email' && !admin.email) {
        throw new NotifyError('invalid', 'no-confirmed-address', 'Your login has no confirmed email address');
      }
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
        customerId,
        subject: account.name,
        action: 'tested',
        object: 'account',
      });
      const job: TestJob = { logId: id, customerId, accountId };
      await this.boss.send(CHANNEL_TEST, job, { id, db: executor, group: { id: customerId } });
      return { id };
    });
  }

  // Of the admin's own test of this customer, as long as its job is kept.
  async result(admin: Admin, customerId: CustomerId, id: string): Promise<TestView> {
    const [job] = (await this.log.isBy(id, admin.id)) ? await this.boss.findJobs(CHANNEL_TEST, { id }) : [];
    if (!job || (job.data as TestJob).customerId !== customerId) {
      throw new NotifyError('not-found', 'not-found', 'There is no such test');
    }
    if (job.state === 'completed') return { state: 'done', code: (job.output as TestResult).code };
    if (job.state === 'failed') return { state: 'done', code: 'test-failed' };
    return { state: 'waiting' };
  }
}
