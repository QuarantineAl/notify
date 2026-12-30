import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { AppsService } from '../apps/apps.service.js';
import { Scope } from '../auth/scope.js';
import { WorkerStatus } from '../channel-status/worker-status.service.js';
import { DATABASE } from '../db/db.module.js';
import type { Database } from '../db/database.js';
import { BOSS, type Boss, COUNT_DAYS } from '../jobs/jobs.module.js';
import { forEach } from '../jobs/for-each.js';
import { orWarn } from '../jobs/or-warn.js';
import { countDays } from './count.js';

const HOUR_MS = 3_600_000;

// The hourly count for the statistics (ROLE worker or all). Pushes and
// emails are deleted after 30 days, and can't be counted later.
@Injectable()
export class CountWorker implements OnApplicationBootstrap {
  private readonly logger = new Logger('Statistics');

  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(BOSS) private readonly boss: Boss,
    private readonly apps: AppsService,
    private readonly status: WorkerStatus,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.boss.schedule(COUNT_DAYS, '7 * * * *', null, { tz: 'UTC' });
    await this.boss.work(COUNT_DAYS, () => orWarn(this.logger, 'Counting the days', () => this.count()));
    // No worker was there for a while: the numbers are old, and the health
    // check would say so until the next full hour.
    const countedAt = await this.status.countedAt();
    if (countedAt && Date.now() - countedAt.getTime() > HOUR_MS) await this.boss.send(COUNT_DAYS, null);
  }

  async count(today = new Date()): Promise<void> {
    const started = performance.now();
    await forEach(
      this.logger,
      await this.apps.list(Scope.everything),
      ({ app }) => `Counting the days of ${app}`,
      ({ app }) => countDays(this.database.db, today, app),
    );
    // Not when one app failed: the page then says how old the numbers are.
    await this.status.counted();
    this.logger.log(`Counted the last days in ${Math.round(performance.now() - started)} ms`);
  }
}
