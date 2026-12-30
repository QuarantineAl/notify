import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { PushWorker } from '../channels/push.worker.js';
import { DATABASE } from '../db/db.module.js';
import type { Database } from '../db/database.js';
import { DigestWorker } from '../email/digest.worker.js';
import { BOSS, type Boss, RETENTION } from '../jobs/jobs.module.js';
import { orWarn } from '../jobs/or-warn.js';
import { prune } from './retention.js';

// Nightly pruning, and an end for what lost its job (ROLE worker or all).
// pg-boss runs a schedule once across all copies.
@Injectable()
export class RetentionWorker implements OnApplicationBootstrap {
  private readonly logger = new Logger('Retention');

  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(BOSS) private readonly boss: Boss,
    private readonly pushes: PushWorker,
    private readonly digests: DigestWorker,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.boss.schedule(RETENTION, '17 3 * * *', null, { tz: 'UTC' });
    await this.boss.work(RETENTION, () => orWarn(this.logger, 'Cleaning up', () => this.cleanUp()));
  }

  async cleanUp(): Promise<void> {
    const pruned = await prune(this.database.db);
    this.logger.log(
      `Pruned ${pruned.notifications} notifications, ${pruned.idempotencyKeys} idempotency keys, ${pruned.deliveries} deliveries, ${pruned.digests} digests, ${pruned.emailAddresses} addresses, ${pruned.adminLog} history rows, ${pruned.dailyCounts} daily counts`,
    );
    await this.pushes.giveUpLost();
    await this.digests.giveUpLost();
  }
}
