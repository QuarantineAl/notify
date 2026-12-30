import pg from 'pg';
import type { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from '../src/db/database.js';
import { DATABASE } from '../src/db/db.module.js';
import { BOSS, COUNT_DAYS } from '../src/jobs/jobs.module.js';
import { countDays } from '../src/statistics/count.js';
import { eventually, type Harness, startService } from './support/harness.js';

describe('the hourly count', () => {
  let worker: Harness;
  let database: pg.Pool;

  beforeAll(async () => {
    worker = await startService('worker');
    database = new pg.Pool(worker.database.config);
    await database.query(
      `insert into idempotency_keys (app, key, type, recipients) values ('wishora', 'counted', 'group.chat', 3)`,
    );
  });

  afterAll(async () => {
    await database?.end();
    await worker?.close();
  });

  beforeEach(async () => {
    await database.query('delete from daily_counts');
  });

  it('is scheduled by the worker, every hour', async () => {
    const { rows } = await database.query(`select cron, timezone from pgboss.schedule where name = 'count-days'`);
    expect(rows).toEqual([{ cron: '7 * * * *', timezone: 'UTC' }]);
  });

  it('writes the counts when it runs', async () => {
    const boss = worker.app.get<PgBoss>(BOSS);
    const id = await boss.send(COUNT_DAYS);

    await eventually(async () => {
      const { rows } = await database.query('select state from pgboss.job where id = $1', [id]);
      return rows[0]?.state === 'completed';
    });
    const { rows } = await database.query(
      'select app, type, channel, outcome, number from daily_counts order by outcome',
    );
    expect(rows).toEqual([
      { app: 'wishora', type: 'group.chat', channel: 'event', outcome: 'events', number: 1 },
      { app: 'wishora', type: 'group.chat', channel: 'event', outcome: 'people', number: 3 },
    ]);
  });

  it('counts one after the other when several start at once', async () => {
    const { db } = worker.app.get<Database>(DATABASE);
    const today = new Date();
    await Promise.all(Array.from({ length: 5 }, () => countDays(db, today, 'wishora')));
    const { rows } = await database.query('select number from daily_counts order by outcome');
    expect(rows).toEqual([{ number: 1 }, { number: 3 }]);
  });
});
