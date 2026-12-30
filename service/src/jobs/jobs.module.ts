import { Global, Inject, Module, type DynamicModule, type OnApplicationShutdown } from '@nestjs/common';
import { PgBoss, type ScheduleOptions, type SendOptions } from 'pg-boss';
import { type Config, works } from '../config.js';
import { connectionOptions } from '../db/database.js';

export const BOSS = Symbol('PgBoss');

// Queues, created at start (createQueue does nothing for one that exists).
export const FAN_OUT = 'fan-out';
export const FAN_OUT_DEAD = 'fan-out-dead';
export const PUSH = 'push';
export const PUSH_DEAD = 'push-dead';
export const PUSH_RECEIPTS = 'push-receipts';
export const DIGEST = 'digest';
export const DIGEST_DEAD = 'digest-dead';
export const DIGEST_SWEEP = 'digest-sweep';
export const CHANNEL_TEST = 'channel-test';
export const RETENTION = 'retention';
export const COUNT_DAYS = 'count-days';

// A job holds names and texts, so once done it goes after an hour (pg-boss
// would keep it for a week).
export const DONE_JOB_SECONDS = 3_600;

// pg-boss for everybody else. A job that is sent names its customer, because
// ONE_PER_CUSTOMER doesn't limit one without a group. Only the queues that
// work for everybody run on a schedule.
export type Boss = Pick<PgBoss, 'work' | 'findJobs'> & {
  send(
    queue: typeof FAN_OUT | typeof PUSH | typeof DIGEST | typeof CHANNEL_TEST,
    job: object,
    options: SendOptions & { group: { id: string } },
  ): Promise<string | null>;
  schedule(
    queue: typeof PUSH_RECEIPTS | typeof DIGEST_SWEEP | typeof RETENTION | typeof COUNT_DAYS,
    cron: string,
    data: null,
    options: ScheduleOptions,
  ): Promise<void>;
};

// How the worker takes jobs that people wait for.
export const ONE_PER_CUSTOMER = {
  // One job at a time, so a failing one retries alone.
  batchSize: 1,
  // Four customers at once, but only one job of each, counted over all
  // workers: whoever has trouble holds up only themselves.
  localConcurrency: 4,
  groupConcurrency: 1,
  // Sending a job wakes the worker (useListenNotify); after a job it
  // fetches again at once until the queue is empty, instead of waiting
  // for the next poll. The polls only back that up.
  burstWhenBatchFull: true,
  pollingIntervalSeconds: 1,
  notifyPollingIntervalSeconds: 10,
  // How often a running job says that its worker is alive.
  heartbeatRefreshSeconds: 5,
};

// A killed worker says nothing more, and its job would hold up the customer
// until it expires, after 15 minutes. After this long without a word it is
// tried again; pg-boss looks once a minute. Much longer than one refresh: a
// job that still runs would go to a second worker, and its push out twice.
const DEAD_AFTER = { heartbeatSeconds: 30 };

class BossStopper implements OnApplicationShutdown {
  constructor(@Inject(BOSS) private readonly boss: PgBoss) {}

  async onApplicationShutdown(): Promise<void> {
    // Lets running jobs finish, within the platform's 30-second grace.
    await this.boss.stop({ graceful: true, timeout: 20_000 });
  }
}

// pg-boss in notify's own database (schema `pgboss`). The api and admin only
// send jobs; the worker also works them and runs pg-boss's maintenance.
@Global()
@Module({})
export class JobsModule {
  static forRoot(config: Config): DynamicModule {
    const worker = works(config.role);
    return {
      module: JobsModule,
      providers: [
        {
          provide: BOSS,
          useFactory: async () => {
            const options = connectionOptions(config.database);
            const boss = new PgBoss({
              host: options.host,
              port: options.port,
              database: options.database,
              user: options.user,
              password: config.database.password,
              application_name: 'notify-jobs',
              max: worker ? 5 : 3,
              supervise: worker,
              schedule: worker,
              // Wakes the worker the moment a job is sent, instead of at its
              // next poll. Holds one direct connection: when a pooler comes
              // (design, S1), pg-boss keeps a direct one, like the streams.
              useListenNotify: worker,
            });
            boss.on('error', (error) => console.error('pg-boss', error));
            await boss.start();
            await boss.createQueue(FAN_OUT_DEAD);
            await boss.createQueue(FAN_OUT, {
              retryLimit: 8,
              retryDelay: 5,
              retryBackoff: true,
              retryDelayMax: 600,
              ...DEAD_AFTER,
              deadLetter: FAN_OUT_DEAD,
              notify: true,
            });
            await boss.createQueue(PUSH_DEAD, { deleteAfterSeconds: DONE_JOB_SECONDS });
            // Three to five minutes of retries: a push that comes much later
            // is only noise.
            await boss.createQueue(PUSH, {
              retryLimit: 5,
              retryDelay: 5,
              retryBackoff: true,
              ...DEAD_AFTER,
              deadLetter: PUSH_DEAD,
              notify: true,
            });
            // Runs every five minutes anyway.
            await boss.createQueue(PUSH_RECEIPTS, { retryLimit: 0 });
            // About five hours of retries: a digest isn't urgent, and a
            // mail account may be over its limit for a while.
            await boss.createQueue(DIGEST_DEAD, { deleteAfterSeconds: DONE_JOB_SECONDS });
            await boss.createQueue(DIGEST, {
              retryLimit: 9,
              retryDelay: 60,
              retryBackoff: true,
              retryDelayMax: 3_600,
              ...DEAD_AFTER,
              deadLetter: DIGEST_DEAD,
              notify: true,
            });
            await boss.createQueue(DIGEST_SWEEP, { retryLimit: 0 });
            // An admin waits for it and can ask again. Its job holds the
            // answer; it goes after an hour, also when no worker took it. It
            // expires so soon that it needs no DEAD_AFTER.
            await boss.createQueue(CHANNEL_TEST, {
              retryLimit: 0,
              expireInSeconds: 60,
              retentionSeconds: DONE_JOB_SECONDS,
              deleteAfterSeconds: DONE_JOB_SECONDS,
              notify: true,
            });
            await boss.createQueue(RETENTION, { retryLimit: 3, retryDelay: 600 });
            // Runs every hour anyway, and counts the same days again.
            await boss.createQueue(COUNT_DAYS, { retryLimit: 0 });
            return boss;
          },
        },
        BossStopper,
      ],
      exports: [BOSS],
    };
  }
}
