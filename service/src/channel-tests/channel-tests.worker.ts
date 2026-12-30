import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { Job } from 'pg-boss';
import { AccountsService } from '../accounts/accounts.service.js';
import { AdminLog } from '../admin-log/admin-log.service.js';
import { AccountStatus } from '../channel-status/account-status.service.js';
import { ExpoError, ExpoPush } from '../channels/expo.js';
import { errorText } from '../common/error-text.js';
import type { Config } from '../config.js';
import { CONFIG } from '../db/db.module.js';
import { type MailTimes, Smtp, SmtpError } from '../email/smtp.js';
import { BOSS, type Boss, CHANNEL_TEST, ONE_PER_CUSTOMER } from '../jobs/jobs.module.js';
import type { TestJob, TestResult } from './channel-tests.service.js';

// Less than a digest gets: the admin's page waits 60 seconds, and another
// test of the same customer may have to end first.
const MAIL_TIMES: MailTimes = { answerMs: 20_000, totalMs: 25_000 };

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
    @Inject(BOSS) private readonly boss: Boss,
    private readonly log: AdminLog,
    private readonly accounts: AccountsService,
    private readonly status: AccountStatus,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    // One job at a time: what is returned becomes that job's result.
    await this.boss.work<TestJob>(
      CHANNEL_TEST,
      ONE_PER_CUSTOMER,
      async ([job]: Job<TestJob>[]): Promise<TestResult> => {
        const { logId, accountId } = job!.data;
        try {
          return { code: await this.test(job!.data) };
        } catch (error) {
          this.logger.error(`Test ${logId} of account ${accountId} could not be run: ${errorText(error)}`);
          // pg-boss keeps what is thrown, and an error can hold any value.
          throw new Error('test-failed');
        }
      },
    );
  }

  // Null when it worked, or the code of why not. A test counts for the
  // account like anything else sent with it, but also asks one that rests.
  async test({ logId, customerId, accountId }: TestJob, mailTimes = MAIL_TIMES): Promise<string | null> {
    const account = await this.accounts.find(customerId, accountId);
    // Removed since it was asked for.
    if (!account) return 'channel-off';
    const test = await (account.channel === 'email' ? this.mail(accountId, logId, mailTimes) : this.push(accountId));
    if (typeof test === 'string') return test;
    try {
      await test.run();
    } catch (error) {
      if (!(error instanceof SmtpError || error instanceof ExpoError)) throw error;
      this.logger.warn(`Test ${logId} of account ${accountId} failed: ${errorText(error)}`);
      if (error.channelDown) await this.status.failed(accountId, test.settingsAt, error.code, error);
      return error.code;
    }
    await this.status.worked(accountId, test.settingsAt);
    return null;
  }

  private async mail(accountId: string, logId: string, times: MailTimes): Promise<Test | NoTest> {
    const mail = await this.accounts.mailOf(accountId);
    if (mail.state !== 'on') return mail.state === 'unreadable' ? 'unreadable' : 'channel-off';
    const to = await this.log.adminEmail(logId);
    if (!to) throw new Error('its history entry has no address');
    const smtp = new Smtp(mail.sender.value, this.config.publicUrl!, times);
    return {
      settingsAt: mail.sender.settingsAt,
      run: () =>
        smtp.send({
          id: logId,
          fromName: 'notify',
          to,
          subject: 'Test from notify',
          text: 'This is a test from notify.\n\nIf you can read it, the mail account works.',
        }),
    };
  }

  private async push(accountId: string): Promise<Test | NoTest> {
    const push = await this.accounts.pushOf(accountId);
    if (push.state !== 'on') return push.state === 'unreadable' ? 'unreadable' : 'channel-off';
    return { settingsAt: push.sender.settingsAt, run: () => new ExpoPush(push.sender.value).check() };
  }
}
