import { Logger } from '@nestjs/common';
import pg from 'pg';
import type { PgBoss } from 'pg-boss';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { BOSS, COUNT_DAYS, RETENTION } from '../src/jobs/jobs.module.js';
import { eventually, type Harness, startService } from './support/harness.js';

// Nobody waits for these jobs, so only the log can say that they fail.
describe('a job on a schedule that fails', () => {
  let worker: Harness;
  let database: pg.Pool;

  beforeAll(async () => {
    worker = await startService('worker');
    database = new pg.Pool(worker.database.config);
  });

  afterAll(async () => {
    await database?.end();
    await worker?.close();
  });

  afterEach(() => vi.restoreAllMocks());

  // Runs the job until it has failed, and returns its warnings.
  async function warningsOf(queue: string): Promise<string[]> {
    const warned = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const id = await worker.app.get<PgBoss>(BOSS).send(queue, null, { retryLimit: 0 });
    await eventually(async () => {
      const { rows } = await database.query('select state from pgboss.job where id = $1', [id]);
      return rows[0]?.state === 'failed';
    });
    return warned.mock.calls.map((call) => call.join(' '));
  }

  it('the count says so and of which app, without app data', async () => {
    await database.query(
      `insert into idempotency_keys (app, key, type, recipients) values ('wishora', 'k', 'group.chat', 3)`,
    );
    // Postgres then adds the whole refused row to its error.
    await database.query('alter table daily_counts add constraint refused check (number < 0)');

    const warnings = await warningsOf(COUNT_DAYS);

    expect(warnings).toEqual([
      expect.stringMatching(/^Counting the days of wishora failed: .*constraint "refused"$/s),
      'Counting the days failed: 1 of 2 failed',
    ]);
    expect(warnings[0]).not.toMatch(/group\.chat/);
  });

  it('the clean-up says so, without app data', async () => {
    await database.query(
      `insert into idempotency_keys (app, key, type, recipients, created_at) values ('wishora', 'gift-1', 'gift.reserved', 1, now() - interval '40 days')`,
    );
    // Postgres then adds the event's app and key to its error.
    await database.query('create table still_used (app text, key text)');
    await database.query(`insert into still_used values ('wishora', 'gift-1')`);
    await database.query(
      `alter table still_used add constraint refused foreign key (app, key) references idempotency_keys (app, key)`,
    );

    const warnings = await warningsOf(RETENTION);

    expect(warnings).toEqual([expect.stringMatching(/^Cleaning up failed: .*constraint "refused"/s)]);
    expect(warnings[0]).not.toMatch(/wishora|gift-1/);
  });
});
