import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { PgBoss } from 'pg-boss';
import { DATABASE } from '../db/db.module.js';
import type { Database } from '../db/database.js';
import { BOSS, COUNT_DAYS } from '../jobs/jobs.module.js';
import { orWarn } from '../jobs/or-warn.js';
import { countDays } from './count.js';

// The hourly count for the statistics (ROLE worker or all). Pushes and
// emails are deleted after 30 days, and can't be counted later.
@Injectable()
export class CountWorker implements OnApplicationBootstrap {
  private readonly logger = new Logger('Statistics');

  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(BOSS) private readonly boss: PgBoss,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.boss.schedule(COUNT_DAYS, '7 * * * *', null, { tz: 'UTC' });
    await this.boss.work(COUNT_DAYS, () => orWarn(this.logger, 'Counting the days', () => this.count()));
  }

  private async count(): Promise<void> {
    const started = performance.now();
    await countDays(this.database.db, new Date());
    this.logger.log(`Counted the last days in ${Math.round(performance.now() - started)} ms`);
  }
}
