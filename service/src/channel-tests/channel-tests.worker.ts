import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { Job, PgBoss } from 'pg-boss';
import { AdminLog } from '../admin/admin-log.service.js';
import { ChannelStatus } from '../channel-status/channel-status.service.js';
import { ExpoError, ExpoPush } from '../channels/expo.js';
import { errorText } from '../common/error-text.js';
import type { Config } from '../config.js';
import { CONFIG } from '../db/db.module.js';
import { Smtp, SmtpError } from '../email/smtp.js';
import { BOSS, CHANNEL_TEST, ONE_BY_ONE } from '../jobs/jobs.module.js';
import { SettingsService } from '../settings/settings.service.js';
import type { TestJob, TestResult } from './channel-tests.service.js';

// The admin is waiting, so less than a digest gets.
const MAIL_ANSWER_MS = 20_000;

// One test with what the channel sends with now, and since when that is so.
interface Test {
  settingsAt: Date;
  run: () => Promise<void>;
}

// Runs the tests that admins ask for (ROLE worker or all).
@Injectable()
export class ChannelTestWorker implements OnApplicationBootstrap {
  private readonly logger = new Logger('ChannelTest');

  constructor(
    @Inject(CONFIG) private readonly config: Config,
    @Inject(BOSS) private readonly boss: PgBoss,
    private readonly log: AdminLog,
    private readonly settings: SettingsService,
    private readonly status: ChannelStatus,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    // One job at a time: what is returned becomes that job's result.
    await this.boss.work<TestJob>(CHANNEL_TEST, ONE_BY_ONE, async ([job]: Job<TestJob>[]): Promise<TestResult> => {
      const { logId, channel } = job!.data;
      try {
        return { code: await this.test(job!.data) };
      } catch (error) {
        // The page only learns that it failed.
        this.logger.error(`Test ${logId} of ${channel} could not be run: ${errorText(error)}`);
        throw error;
      }
    });
  }

  // Null when it worked, or the code of why not. A test counts for the
  // channel like anything else it sends.
  private async test({ logId, channel }: TestJob): Promise<string | null> {
    const test = await (channel === 'email' ? this.mail(logId) : this.push());
    if (!test) return 'channel-off';
    try {
      await test.run();
    } catch (error) {
      if (!(error instanceof SmtpError || error instanceof ExpoError)) throw error;
      this.logger.warn(`Test ${logId} of ${channel} failed: ${errorText(error)}`);
      if (error.channelDown) await this.status.failed(channel, test.settingsAt, error.code);
      return error.code;
    }
    await this.status.worked(channel, test.settingsAt);
    return null;
  }

  private async mail(logId: string): Promise<Test | null> {
    const mail = await this.settings.mail();
    const links = this.config.mailLinks;
    if (mail.state !== 'on' || !links) return null;
    const to = await this.log.adminEmail(logId);
    if (!to) throw new Error('its history entry has no address');
    const smtp = new Smtp(mail.value, links.publicUrl, MAIL_ANSWER_MS);
    return {
      settingsAt: mail.settingsAt,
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

  private async push(): Promise<Test | null> {
    const push = await this.settings.push();
    if (push.state !== 'on') return null;
    return { settingsAt: push.settingsAt, run: () => new ExpoPush(push.value).check() };
  }
}
