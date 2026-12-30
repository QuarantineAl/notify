import { setTimeout as sleep } from 'node:timers/promises';
import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import type { Job } from 'pg-boss';
import { CustomersService, type RemovalJob } from '../customers/customers.service.js';
import { BOSS, type Boss, ONE_PER_CUSTOMER, REMOVAL_SWEEP, REMOVE_CUSTOMER } from '../jobs/jobs.module.js';
import { forEach } from '../jobs/for-each.js';
import { orWarn } from '../jobs/or-warn.js';
import { Removal } from './removal.service.js';

// How long a removal waits for jobs of its customer that run. Most end within
// seconds. For the others the job is tried again later, so that it doesn't
// hold up the removal of someone else.
const WAIT = { times: 20, everyMs: 1_000 };

// Even with all its tries a removal is done long before. After this long
// someone has to look: the owner was told that everything goes.
const LATE_MS = 3 * 3_600_000;

// Removes the customers that the owner asked to remove (ROLE worker or all).
@Injectable()
export class RemovalWorker implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger('Removal');
  private stopping = false;

  constructor(
    private readonly removal: Removal,
    private readonly customers: CustomersService,
    @Inject(BOSS) private readonly boss: Boss,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    // One at a time: nobody waits for it, and what people wait for goes first.
    const options = { ...ONE_PER_CUSTOMER, localConcurrency: 1 };
    await this.boss.work<RemovalJob>(REMOVE_CUSTOMER, options, async (jobs: Job<RemovalJob>[]) => {
      for (const { data } of jobs) {
        await orWarn(this.logger, `Removing customer ${data.customerId}`, () => this.remove(data.customerId));
      }
    });
    await this.boss.schedule(REMOVAL_SWEEP, '37 * * * *', null, { tz: 'UTC' });
    await this.boss.work(REMOVAL_SWEEP, () =>
      orWarn(this.logger, 'Looking for removals that are not done', () => this.lookForUnfinished()),
    );
  }

  // Safe to run again, wherever it stopped (IDEM-05): each step looks at what
  // is there.
  async remove(customerId: string, wait = WAIT): Promise<void> {
    let waited = 0;
    while (await this.removal.step(customerId)) {
      if (this.stopping) throw new Error('the worker stops; it goes on later');
      if (!(await this.removal.waitsForAJob(customerId))) continue;
      if (++waited > wait.times) throw new Error('a job of this customer still runs; it goes on later');
      await sleep(wait.everyMs);
    }
  }

  // Sends the job again for each removal that isn't done, in case its tries ran
  // out, and says which take too long.
  async lookForUnfinished(): Promise<void> {
    const unfinished = await this.customers.unfinishedRemovals();
    for (const { id, since } of unfinished) {
      if (since.getTime() > Date.now() - LATE_MS) continue;
      this.logger.error(`Removing customer ${id} is not done since ${since.toISOString()}`);
    }
    await forEach(
      this.logger,
      unfinished,
      ({ id }) => `Removing customer ${id} again`,
      ({ id }) => this.customers.sendRemoval(id),
    );
  }

  // The step at hand is finished, and the job goes back to its queue.
  beforeApplicationShutdown(): void {
    this.stopping = true;
  }
}
