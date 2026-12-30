import { Global, Inject, Module, type DynamicModule, type OnApplicationShutdown } from '@nestjs/common';
import { PgBoss, type ScheduleOptions, type SendOptions } from 'pg-boss';
import { type Config, works } from '../config.js';
import { connectionOptions, type SqlExecutor } from '../db/database.js';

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
export const REMOVE_CUSTOMER = 'remove-customer';
export const REMOVAL_SWEEP = 'removal-sweep';

// The queues whose jobs are a customer's. Removing one looks in these, so a
// new one belongs here too.
const OF_A_CUSTOMER = [FAN_OUT, FAN_OUT_DEAD, PUSH, PUSH_DEAD, DIGEST, DIGEST_DEAD, CHANNEL_TEST];

// A job holds names and texts, so once done it goes after an hour (pg-boss
// would keep it for a week).
export const DONE_JOB_SECONDS = 3_600;

// pg-boss for everybody else. A job that is sent names its customer, because
// ONE_PER_CUSTOMER doesn't limit one without a group, and removing a customer
// finds its jobs by it. Only the queues that work for everybody run on a
// schedule.
export type Boss = Pick<PgBoss, 'work' | 'findJobs' | 'deleteJob'> & {
  send(
    queue: typeof FAN_OUT | typeof PUSH | typeof DIGEST | typeof CHANNEL_TEST | typeof REMOVE_CUSTOMER,
    job: object,
    options: SendOptions & { group: { id: string } },
  ): Promise<string | null>;
  schedule(
    queue: typeof PUSH_RECEIPTS | typeof DIGEST_SWEEP | typeof RETENTION | typeof COUNT_DAYS | typeof REMOVAL_SWEEP,
    cron: string,
    data: null,
    options: ScheduleOptions,
  ): Promise<void>;
};

// Deletes up to `limit` jobs of a customer: those that wait, and those kept
// after they were done or given up. True when none of its jobs is left, also
// none that runs. The job that removes the customer doesn't count.
//
// pg-boss can't look for a group's jobs, so this reads its table. It keeps
// the group when it moves a job to a dead-letter queue. `skip locked`: a job
// that a worker takes at this moment runs, and is not deleted under it. The
// queues are named so that pg-boss's indexes can help. For done jobs none
// does: with 300,000 jobs it read them all, in under 50 ms.
export async function deleteJobsOf(
  boss: Boss,
  sql: SqlExecutor,
  customerId: string,
  limit: number,
): Promise<{ deleted: number; none: boolean }> {
  const { rows } = await sql.executeSql(
    `select name, id from pgboss.job
     where name = any($2) and group_id = $1 and state <> 'active' limit $3 for update skip locked`,
    [customerId, OF_A_CUSTOMER, limit],
  );
  await deleteJobs(boss, sql, rows as FoundJob[]);
  const left = await sql.executeSql('select from pgboss.job where name = any($2) and group_id = $1 limit 1', [
    customerId,
    OF_A_CUSTOMER,
  ]);
  return { deleted: rows.length, none: left.rows.length === 0 };
}

// Whether a job of the customer runs, other than the one that removes it.
export async function jobRunsFor(sql: SqlExecutor, customerId: string): Promise<boolean> {
  const { rows } = await sql.executeSql(
    `select from pgboss.job where name = any($2) and group_id = $1 and state = 'active' limit 1`,
    [customerId, OF_A_CUSTOMER],
  );
  return rows.length > 0;
}

// The events that are not in the bell yet, also those that failed once and are
// tried again. Not those that failed for good. A big one that runs has written
// some of its pushes already, so whoever adds those counts it twice for a
// moment. `customerIds`: null for all. Like deleteJobsOf: pg-boss can't count by customer, app or type.
export async function waitingEvents(
  sql: SqlExecutor,
  customerIds: readonly string[] | null,
  { app, type }: { app?: string; type?: string },
): Promise<{ number: number; oldestSince: Date | null }> {
  const { rows } = await sql.executeSql(
    `select count(*)::int as number, min(created_on) as "oldestSince" from pgboss.job
     where name = $1 and state in ('created', 'retry', 'active')
       and ($2::text[] is null or group_id = any($2))
       and ($3::text is null or data->>'app' = $3)
       and ($4::text is null or data->>'type' = $4)`,
    [FAN_OUT, customerIds, app ?? null, type ?? null],
  );
  return rows[0] as { number: number; oldestSince: Date | null };
}

// The jobs that remove the customer, also the one that runs: pg-boss doesn't
// mind when a job is gone once it is done.
export async function deleteRemovalJobsOf(boss: Boss, sql: SqlExecutor, customerId: string): Promise<void> {
  const { rows } = await sql.executeSql('select name, id from pgboss.job where group_id = $1 and name = $2', [
    customerId,
    REMOVE_CUSTOMER,
  ]);
  await deleteJobs(boss, sql, rows as FoundJob[]);
}

interface FoundJob {
  name: string;
  id: string;
}

async function deleteJobs(boss: Boss, sql: SqlExecutor, jobs: FoundJob[]): Promise<void> {
  for (const queue of new Set(jobs.map(({ name }) => name))) {
    const ids = jobs.filter(({ name }) => name === queue).map(({ id }) => id);
    await boss.deleteJob(queue, ids, { db: sql });
  }
}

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
            // Only one for a customer (its singletonKey) waits or runs. The
            // hourly look sends another when the tries ran out.
            await boss.createQueue(REMOVE_CUSTOMER, {
              policy: 'exclusive',
              retryLimit: 10,
              retryDelay: 30,
              retryBackoff: true,
              retryDelayMax: 600,
              // Only its waiting for other jobs has an end, not its deleting.
              // If that takes longer, a second try runs beside the first. That
              // does no harm: each step holds the customer's row.
              expireInSeconds: 3_600,
              deleteAfterSeconds: DONE_JOB_SECONDS,
              ...DEAD_AFTER,
              notify: true,
            });
            await boss.createQueue(REMOVAL_SWEEP, { retryLimit: 0 });
            return boss;
          },
        },
        BossStopper,
      ],
      exports: [BOSS],
    };
  }
}
