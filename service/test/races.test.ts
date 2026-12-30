import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { FanOutWorker } from '../src/events/fan-out.worker.js';
import type { FanOutJob } from '../src/events/fan-out.js';
import { AppKey, call, eventually, type Harness, startService, WISHORA_TYPES } from './support/harness.js';

const BELL = { inApp: true, push: false, digest: false };

// What happens when the same thing arrives twice at the same moment: two
// relays sending one event, a job worked twice, two events on one key.
describe('races', () => {
  let service: Harness;
  let key: AppKey;
  let database: pg.Pool;

  const rows = async (sql: string, values: unknown[]) => (await database.query(sql, values)).rows;
  const publish = (body: Record<string, unknown>) =>
    call(service.url, 'POST', '/v1/events', {
      bearer: service.publisher('wishora'),
      body: { app: 'wishora', type: 'group.chat', href: '/g', params: { actor: 'Ana', group: 'G' }, ...body },
    });

  beforeAll(async () => {
    service = await startService();
    key = await AppKey.create();
    database = new pg.Pool({ ...service.database.config });
    await call(service.url, 'PUT', '/v1/types', { bearer: service.publisher('wishora'), body: WISHORA_TYPES });
    await call(service.url, 'PUT', '/v1/keys', {
      bearer: service.publisher('wishora'),
      body: { keys: [key.publicJwk] },
    });
  });

  afterAll(async () => {
    await database?.end();
    await service?.close();
  });

  it('lands the same event sent ten times at once exactly once', async () => {
    const body = { recipients: [{ sub: 'race-1' }], idempotencyKey: 'race:same' };
    const answers = await Promise.all(Array.from({ length: 10 }, () => publish(body)));
    expect(answers.every((answer) => answer.status === 202)).toBe(true);
    expect(answers.filter((answer) => !answer.body.duplicate)).toHaveLength(1);
    await eventually(async () => (await rows('select 1 from notifications where recipient = $1', ['race-1'])).length);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(await rows('select 1 from notifications where recipient = $1', ['race-1'])).toHaveLength(1);
    expect(
      await rows(`select 1 from pgboss.job where name = 'fan-out' and data->>'recipients' like $1`, ['%race-1%']),
    ).toHaveLength(1);
  });

  it('keeps a finished job, which holds names, for an hour only', async () => {
    await publish({ recipients: [{ sub: 'race-kept' }], idempotencyKey: 'race:kept' });
    const kept = await rows(`select deletion_seconds from pgboss.job where data->>'recipients' like $1`, [
      '%race-kept%',
    ]);
    expect(kept).toEqual([{ deletion_seconds: 3600 }]);
  });

  it('adds nothing when one fan-out job runs twice at once', async () => {
    const worker = service.app.get(FanOutWorker);
    const job: FanOutJob = {
      eventId: crypto.randomUUID(),
      eventSeq: 1,
      app: 'wishora',
      tenant: '',
      type: 'group.chat',
      recipients: Array.from({ length: 50 }, (_, i) => `twice-${i}`),
      href: '/g',
      params: { actor: 'Ana', group: 'G' },
      collapseKey: null,
      once: false,
      channels: BELL,
    };
    await Promise.all([worker.fanOut(job), worker.fanOut(job), worker.fanOut(job)]);
    expect(await rows('select 1 from notifications where event_id = $1', [job.eventId])).toHaveLength(50);
  });

  it('leaves one line per recipient when events on one collapse key arrive together', async () => {
    const answers = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        publish({ recipients: [{ sub: 'race-c' }], idempotencyKey: `race:c:${i}`, collapseKey: 'chat:g' }),
      ),
    );
    expect(answers.every((answer) => answer.status === 202)).toBe(true);
    await eventually(async () => {
      const jobs = await rows(
        `select 1 from pgboss.job where name = 'fan-out' and state <> 'completed' and data->>'collapseKey' = 'chat:g'`,
        [],
      );
      return jobs.length === 0;
    });
    expect(await rows('select 1 from notifications where recipient = $1', ['race-c'])).toHaveLength(1);
  });

  const collapseJob = (eventSeq: number, recipients: string[], href: string): FanOutJob => ({
    eventId: crypto.randomUUID(),
    eventSeq,
    app: 'wishora',
    tenant: '',
    type: 'group.chat',
    recipients,
    href,
    params: { actor: 'Ana', group: 'G' },
    collapseKey: `order:${recipients[0]}`,
    once: false,
    channels: BELL,
  });

  it('never lets an older event overwrite a newer line, whatever order jobs run in', async () => {
    const worker = service.app.get(FanOutWorker);
    const older = collapseJob(1_000_001, ['order-1'], '/older');
    const newer = collapseJob(1_000_002, ['order-1'], '/newer');
    await worker.fanOut(newer);
    await worker.fanOut(older);
    // A retry of the newer one changes nothing either.
    const [before] = await rows('select seq from notifications where recipient = $1', ['order-1']);
    await worker.fanOut(newer);
    const after = await rows('select href, seq from notifications where recipient = $1', ['order-1']);
    expect(after).toEqual([{ href: '/newer', seq: before.seq }]);
  });

  it('does not deadlock when events on one key list recipients in opposite orders', async () => {
    const worker = service.app.get(FanOutWorker);
    const people = Array.from({ length: 200 }, (_, i) => `dl-${String(i).padStart(3, '0')}`);
    for (let round = 0; round < 5; round++) {
      const a = { ...collapseJob(2_000_000 + round * 2, people, '/a'), collapseKey: 'dl' };
      const b = { ...collapseJob(2_000_001 + round * 2, [...people].reverse(), '/b'), collapseKey: 'dl' };
      await Promise.all([worker.fanOut(a), worker.fanOut(b)]);
    }
    expect(await rows(`select 1 from notifications where collapse_key = 'dl' and href = '/b'`, [])).toHaveLength(200);
  });
});
