import { Global, Inject, Module, type DynamicModule, type OnApplicationShutdown } from '@nestjs/common';
import { and, type SQL, sql } from 'drizzle-orm';
import { PgDialect, QueryBuilder } from 'drizzle-orm/pg-core';
import { type JobInsert, PgBoss, type ScheduleOptions, type SendOptions } from 'pg-boss';
import { isAfterPlace, placeOf } from '../common/place.js';
import { type Config, works } from '../config.js';
import { connectionOptions, type SqlExecutor } from '../db/database.js';
import type { FanOutJob } from '../events/fan-out.js';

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

// How long an event that failed for good can be sent again.
const DEAD_EVENT_SECONDS = 7 * 86_400;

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
  // Now, and not only when its schedule says so.
  send(queue: typeof COUNT_DAYS, job: null): Promise<string | null>;
  // Many at once.
  insert(
    queue: typeof FAN_OUT,
    jobs: (JobInsert & { group: { id: string } })[],
    options: { db: SqlExecutor },
  ): Promise<unknown>;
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
// moment. `dueSince`: when the one that is due first was or will be tried next.
// Like deleteJobsOf: pg-boss can't count by customer, app or type.
export async function waitingEvents(
  sql: SqlExecutor,
  customerIds: readonly string[],
  { app, type }: { app?: string; type?: string },
): Promise<{ number: number; oldestSince: Date | null; dueSince: Date | null }> {
  const { rows } = await sql.executeSql(
    `select count(*)::int as number, min(created_on) as "oldestSince", min(start_after) as "dueSince"
     from pgboss.job
     where name = $1 and state in ('created', 'retry', 'active')
       and group_id = any($2)
       and ($3::text is null or data->>'app' = $3)
       and ($4::text is null or data->>'type' = $4)`,
    [FAN_OUT, customerIds, app ?? null, type ?? null],
  );
  return rows[0] as { number: number; oldestSince: Date | null; dueSince: Date | null };
}

// A subquery: when each push or daily email is tried next, or since when its
// try is due. Also those that were given up while nobody has written that down
// yet. One without a job is missing.
export function nextTries(channel: 'push' | 'email') {
  const [queues, ids] =
    channel === 'push'
      ? [[PUSH, PUSH_DEAD], sql`jsonb_array_elements_text(data->'deliveryIds')`]
      : [[DIGEST, DIGEST_DEAD], sql`data->>'digestId'`];
  return new QueryBuilder()
    .select({ id: sql<string>`(${ids})::uuid`.as('job_for'), at: sql<Date>`start_after`.as('next_try') })
    .from(sql`pgboss.job`)
    .where(sql`name = any(${sql.param(queues)}) and state in ('created', 'retry', 'active')`);
}

// ---- Events that failed for good ----
//
// They stay in pg-boss's dead-letter queue, which nobody works. pg-boss can't
// look for jobs by customer, app or type, or a page at a time, so these read
// its table.

export interface DeadFilter {
  customerIds: readonly string[];
  app?: string;
  type?: string;
}

const DEAD = `name = '${FAN_OUT_DEAD}' and state = 'created'`;
const deadOf = ({ customerIds, app, type }: DeadFilter): SQL =>
  sql`${sql.raw(DEAD)} and group_id = any(${sql.param(customerIds)})
    and (${app ?? null}::text is null or data->>'app' = ${app ?? null})
    and (${type ?? null}::text is null or data->>'type' = ${type ?? null})`;

// Runs a query of Drizzle's on the executor.
async function rowsOf<T>(executor: SqlExecutor, query: SQL): Promise<T[]> {
  const { sql: text, params } = new PgDialect().sqlToQuery(query);
  return (await executor.executeSql(text, params)).rows as T[];
}

export interface DeadEvent extends Pick<FanOutJob, 'eventId' | 'app' | 'type' | 'channels'> {
  id: string;
  customerId: string;
  people: number;
  failedAt: Date;
  // Its place in the list. The time is not exact enough for that in JavaScript.
  place: string;
}

// The newest first. `before`: the place of the last one seen, which may be gone.
export async function deadEvents(
  executor: SqlExecutor,
  filter: DeadFilter,
  { before, limit }: { before: string | null; limit: number },
): Promise<DeadEvent[]> {
  const [at, id] = [sql.raw('created_on'), sql.raw('id')];
  return rowsOf(
    executor,
    sql`select id, group_id as "customerId", created_on as "failedAt", data->>'eventId' as "eventId",
          data->>'app' as app, data->>'type' as type, data->'channels' as channels,
          jsonb_array_length(data->'recipients') as people, ${placeOf(at, id)} as place
        from pgboss.job where ${and(deadOf(filter), isAfterPlace(at, id, before))}
        order by created_on desc, id desc limit ${limit}`,
  );
}

// How many each customer has, and since when.
export async function countDeadEvents(
  executor: SqlExecutor,
  filter: DeadFilter,
): Promise<{ customerId: string; number: number; since: Date }[]> {
  return rowsOf(
    executor,
    sql`select group_id as "customerId", count(*)::int as number, min(created_on) as since
        from pgboss.job where ${deadOf(filter)} group by group_id order by since, group_id`,
  );
}

// Since when each of these apps has one. An app without any is missing.
export async function oldestDeadEvents(sql: SqlExecutor, apps: string[]): Promise<Map<string, Date>> {
  const { rows } = await sql.executeSql(
    `select data->>'app' as app, min(created_on) as since
     from pgboss.job where ${DEAD} and data->>'app' = any($1) group by 1`,
    [apps],
  );
  return new Map((rows as { app: string; since: Date }[]).map(({ app, since }) => [app, since]));
}

export interface HeldEvent extends Pick<FanOutJob, 'eventId' | 'app' | 'channels'> {
  id: string;
  // How long its job is as text.
  size: number;
}

// Those of this customer that are still there, held until the transaction
// ends. `skip locked`: who comes second at the same moment finds nothing.
// Without the recipients, which can be thousands for each.
export async function holdDeadEvents(sql: SqlExecutor, customerId: string, ids: string[]): Promise<HeldEvent[]> {
  const { rows } = await sql.executeSql(
    `select id, data->>'eventId' as "eventId", data->>'app' as app, data->'channels' as channels,
       length(data::text) as size
     from pgboss.job where ${DEAD} and group_id = $1 and id = any($2::uuid[])
     order by created_on, id for update skip locked`,
    [customerId, ids],
  );
  return rows as HeldEvent[];
}

// About how much text of jobs is read at once. One event for 10,000 people is
// 0.2 to 2 MB, and the page's container has 256 MB for everything.
const READ_AT_ONCE = 4_000_000;

// The whole jobs of events that this transaction holds, a few at a time: who
// asks for the next ones must be done with those before.
export async function* readHeldEvents(
  sql: SqlExecutor,
  held: HeldEvent[],
): AsyncGenerator<{ id: string; data: FanOutJob }[]> {
  let ids: string[] = [];
  let size = 0;
  for (const [index, event] of held.entries()) {
    ids.push(event.id);
    size += event.size;
    const next = held[index + 1];
    if (next && size + next.size <= READ_AT_ONCE) continue;
    const { rows } = await sql.executeSql(`select id, data from pgboss.job where name = $1 and id = any($2::uuid[])`, [
      FAN_OUT_DEAD,
      ids,
    ]);
    yield rows as { id: string; data: FanOutJob }[];
    ids = [];
    size = 0;
  }
}

// ---- What must not reach people any more ----

// Who the event of this job is still for. Nobody once it was withdrawn, or
// when the worker was silent for too long and the job was taken from it. Holds
// the job until the transaction ends, so that whoever takes someone out of it
// waits for what this transaction writes, and then deletes that too.
export async function recipientsOf(sql: SqlExecutor, jobId: string): Promise<string[]> {
  const { rows } = await sql.executeSql(
    `select data->'recipients' as recipients from pgboss.job where name = $1 and id = $2 and state = 'active' for share`,
    [FAN_OUT, jobId],
  );
  return (rows as { recipients: string[] }[])[0]?.recipients ?? [];
}

// Each is written as a whole, and one statement may take 10 seconds.
const CHANGED_AT_ONCE = 50;

// Takes someone out of every event of the app that waits, runs or failed for
// good. One that was for nobody else goes away.
export async function forgetRecipient(boss: Boss, sql: SqlExecutor, app: string, recipient: string): Promise<void> {
  await changeEvents(sql, app, `data->'recipients' ? $3`, [recipient], async (jobs) => {
    for (let start = 0; start < jobs.length; start += CHANGED_AT_ONCE) {
      const { rows } = await sql.executeSql(
        `update pgboss.job set data = jsonb_set(data, '{recipients}', (data->'recipients') - $3::text)
         where name = any($1) and id = any($2::uuid[])
         returning name, id, jsonb_array_length(data->'recipients') as people`,
        [EVENT_QUEUES, jobs.slice(start, start + CHANGED_AT_ONCE).map(({ id }) => id), recipient],
      );
      const empty = (rows as (FoundJob & { people: number })[]).filter(({ people }) => people === 0);
      await deleteJobs(boss, sql, empty);
    }
  });
}

// Which events are withdrawn, by the same rule as the lines in the bell
// (InboxService.deleteMatching).
export interface EventMatch {
  hrefPrefix?: string;
  collapseKey?: string;
  params?: Record<string, unknown>;
}

// Withdraws every such event of the app that waits, runs or failed for good.
export async function forgetEvents(
  boss: Boss,
  sql: SqlExecutor,
  app: string,
  { hrefPrefix, collapseKey, params }: EventMatch,
): Promise<void> {
  await changeEvents(
    sql,
    app,
    `($3::text is null or starts_with(data->>'href', $3))
     and ($4::text is null or data->>'collapseKey' = $4)
     and ($5::jsonb is null or data->'params' @> $5)`,
    [hrefPrefix ?? null, collapseKey ?? null, params ? JSON.stringify(params) : null],
    (jobs) => deleteJobs(boss, sql, jobs),
  );
}

const EVENT_QUEUES = [FAN_OUT, FAN_OUT_DEAD];

// Calls `change` with the events of the app that fit, held in one order so that
// two at once can't deadlock. After it they must no longer fit.
//
// pg-boss moves a job by deleting it and adding it again: when it fails, and
// when it is sent again. Whoever waits for the old row then finds nothing. So
// this looks again until none is left. Two at once can still deadlock when one
// of them is in such a second round, since it holds jobs from the first. One of
// them then fails with nothing changed, and the app can safely ask again.
async function changeEvents(
  sql: SqlExecutor,
  app: string,
  fits: string,
  values: unknown[],
  change: (jobs: FoundJob[]) => Promise<void>,
): Promise<void> {
  for (;;) {
    const found = await sql.executeSql(
      `select id from pgboss.job
       where name = any($1) and data->>'app' = $2 and state in ('created', 'retry', 'active') and ${fits}`,
      [EVENT_QUEUES, app, ...values],
    );
    if (!found.rows.length) return;
    const held = await sql.executeSql(
      `select name, id from pgboss.job where name = any($1) and id = any($2::uuid[]) order by id for update`,
      [EVENT_QUEUES, (found.rows as FoundJob[]).map(({ id }) => id)],
    );
    const jobs = held.rows as FoundJob[];
    if (jobs.length) await change(jobs);
  }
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
            await boss.createQueue(FAN_OUT_DEAD, { retentionSeconds: DEAD_EVENT_SECONDS });
            // The queue of before 0.8.0 kept them 14 days.
            const dead = await boss.getQueue(FAN_OUT_DEAD);
            if (dead?.retentionSeconds !== DEAD_EVENT_SECONDS) {
              await boss.updateQueue(FAN_OUT_DEAD, { retentionSeconds: DEAD_EVENT_SECONDS });
            }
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
