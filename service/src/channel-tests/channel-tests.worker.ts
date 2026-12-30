import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { Job, PgBoss } from 'pg-boss';
import { AccountsService } from '../accounts/accounts.service.js';
import { AdminLog } from '../admin-log/admin-log.service.js';
import { AccountStatus } from '../channel-status/account-status.service.js';
import { ExpoError, ExpoPush } from '../channels/expo.js';
import { errorText } from '../common/error-text.js';
import type { Config } from '../config.js';
import { CONFIG } from '../db/db.module.js';
import { Smtp, SmtpError } from '../email/smtp.js';
import { BOSS, CHANNEL_TEST, ONE_BY_ONE } from '../jobs/jobs.module.js';
import type { TestJob, TestResult } from './channel-tests.service.js';

// The admin is waiting, so less than a digest gets: for each answer of the
// mail server, and for all of them. The job itself may take 60 seconds.
const MAIL_ANSWER_MS = 20_000;
const MAIL_MS = 50_000;

// One test with the account as it is now, and since when that is so.
interface Test {
  settingsAt: Date;
  run: () => Promise<void>;
}
// The codes for an account that nothing can be sent with.
type NoTest = 'channel-off' | 'unreadable';

// Runs the tests that admins ask for (ROLE worker or all).
@Injectable()
export class ChannelTestWorker implements OnApplicationBootstrap {
  private readonly logger = new Logger('ChannelTest');

  constructor(
    @Inject(CONFIG) private readonly config: Config,
    @Inject(BOSS) private readonly boss: PgBoss,
    private readonly log: AdminLog,
    private readonly accounts: AccountsService,
    private readonly status: AccountStatus,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    // One job at a time: what is returned becomes that job's result.
    await this.boss.work<TestJob>(CHANNEL_TEST, ONE_BY_ONE, async ([job]: Job<TestJob>[]): Promise<TestResult> => {
      const { logId, accountId } = job!.data;
      try {
        return { code: await this.test(job!.data) };
      } catch (error) {
        this.logger.error(`Test ${logId} of account ${accountId} could not be run: ${errorText(error)}`);
        // pg-boss keeps what is thrown, and an error can hold any value.
        throw new Error('test-failed');
      }
    });
  }

  // Null when it worked, or the code of why not. A test counts for the
  // account like anything else sent with it.
  async test({ logId, customerId, accountId }: TestJob, mailMs = MAIL_MS): Promise<string | null> {
    const account = await this.accounts.find(customerId, accountId);
    // Removed since it was asked for.
    if (!account) return 'channel-off';
    const test = await (account.channel === 'email' ? this.mail(accountId, logId, mailMs) : this.push(accountId));
    if (typeof test === 'string') return test;
    try {
      await test.run();
    } catch (error) {
      if (!(error instanceof SmtpError || error instanceof ExpoError)) throw error;
      this.logger.warn(`Test ${logId} of account ${accountId} failed: ${errorText(error)}`);
      if (error.channelDown) await this.status.failed(accountId, test.settingsAt, error.code);
      return error.code;
    }
    await this.status.worked(accountId, test.settingsAt);
    return null;
  }

  private async mail(accountId: string, logId: string, ms: number): Promise<Test | NoTest> {
    const mail = await this.accounts.mailOf(accountId);
    if (mail.state !== 'on') return mail.state === 'unreadable' ? 'unreadable' : 'channel-off';
    const to = await this.log.adminEmail(logId);
    if (!to) throw new Error('its history entry has no address');
    const smtp = new Smtp(mail.sender.value, this.config.publicUrl!, MAIL_ANSWER_MS);
    return {
      settingsAt: mail.sender.settingsAt,
      run: () =>
        within(
          ms,
          smtp.send({
            id: logId,
            fromName: 'notify',
            to,
            subject: 'Test from notify',
            text: 'This is a test from notify.\n\nIf you can read it, the mail account works.',
          }),
        ),
    };
  }

  private async push(accountId: string): Promise<Test | NoTest> {
    const push = await this.accounts.pushOf(accountId);
    if (push.state !== 'on') return push.state === 'unreadable' ? 'unreadable' : 'channel-off';
    return { settingsAt: push.sender.settingsAt, run: () => new ExpoPush(push.sender.value).check() };
  }
}

// Fails when the mail server needs longer than this in all. What becomes of
// the mail after that is not looked at.
async function within(ms: number, sending: Promise<void>): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const tooLate = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new SmtpError('mail-unreachable', `not done after ${ms} ms`)), ms);
  });
  try {
    await Promise.race([sending, tooLate]);
  } finally {
    clearTimeout(timer);
  }
}
