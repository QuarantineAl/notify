import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SignalHub } from '../src/stream/signal-hub.js';
import { AppKey, call, type Harness, startService, WISHORA_TYPES } from './support/harness.js';
import { SseClient } from './support/sse.js';

describe('GET /v1/me/stream', () => {
  let service: Harness;
  let key: AppKey;
  let n = 0;
  const clients: SseClient[] = [];

  const open = async (sub: string, lastEventId?: string) => {
    const headers: Record<string, string> = { 'x-notify-token': await key.sign({ sub, app: 'wishora' }) };
    if (lastEventId) headers['last-event-id'] = lastEventId;
    const client = await SseClient.open(`${service.url}/v1/me/stream`, headers);
    clients.push(client);
    return client;
  };
  const publish = (sub: string, group = 'G') =>
    call(service.url, 'POST', '/v1/events', {
      bearer: service.publisher('wishora'),
      body: {
        app: 'wishora',
        type: 'group.chat',
        recipients: [{ sub }],
        idempotencyKey: `stream-${++n}`,
        href: '/g',
        params: { actor: 'Ana', group },
      },
    });
  const counts = (client: SseClient) =>
    client.events.filter((event) => event.event === 'count').map((event) => JSON.parse(event.data).unread);

  beforeAll(async () => {
    service = await startService();
    key = await AppKey.create();
    await call(service.url, 'PUT', '/v1/types', { bearer: service.publisher('wishora'), body: WISHORA_TYPES });
    await call(service.url, 'PUT', '/v1/keys', {
      bearer: service.publisher('wishora'),
      body: { keys: [key.publicJwk] },
    });
  });

  afterAll(async () => {
    for (const client of clients) client.close();
    await service?.close();
  });

  it('refuses a stream without a token', async () => {
    const client = await SseClient.open(`${service.url}/v1/me/stream`, {});
    expect(client.status).toBe(401);
  });

  it('sends the count when it opens, then each new notification and the new count', async () => {
    const client = await open('live');
    await client.waitFor((event) => event.event === 'count');
    expect(counts(client)).toEqual([0]);

    const started = Date.now();
    await publish('live');
    const notification = await client.waitFor((event) => event.event === 'notification');
    // The design's target (N-3): a signal in under a second.
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(notification.id).toMatch(/^[0-9]+$/);
    expect(JSON.parse(notification.data)).toEqual({ id: expect.any(String) });
    await client.waitFor((event) => event.event === 'count' && JSON.parse(event.data).unread === 1);
  });

  it('tells every open stream of the person, and nobody else', async () => {
    const phone = await open('both');
    const web = await open('both');
    const other = await open('someone-else');
    await Promise.all([phone, web, other].map((client) => client.waitFor((event) => event.event === 'count')));
    await publish('both');
    await phone.waitFor((event) => event.event === 'notification');
    await web.waitFor((event) => event.event === 'notification');
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(other.events.filter((event) => event.event === 'notification')).toEqual([]);
  });

  it('updates the count on other devices when one marks read', async () => {
    const watcher = await open('reader');
    await publish('reader');
    await watcher.waitFor((event) => event.event === 'count' && JSON.parse(event.data).unread === 1);
    await call(service.url, 'POST', '/v1/me/notifications/read', {
      notifyToken: await key.sign({ sub: 'reader', app: 'wishora' }),
      body: { all: true },
    });
    await watcher.waitFor((event) => event.event === 'count' && JSON.parse(event.data).unread === 0);
  });

  it('replays what was missed after Last-Event-ID', async () => {
    const first = await open('replay');
    await publish('replay', 'one');
    const seen = await first.waitFor((event) => event.event === 'notification');
    first.close();

    await publish('replay', 'two');
    await publish('replay', 'three');
    await new Promise((resolve) => setTimeout(resolve, 500));

    const again = await open('replay', seen.id);
    await again.waitFor((event) => event.event === 'count');
    // Both missed ones come; the one already seen may come again (from the
    // last minute's window), which only makes the client fetch once more.
    const replayed = again.events.filter((event) => event.event === 'notification');
    expect(replayed.filter((event) => Number(event.id) > Number(seen.id))).toHaveLength(2);
  });

  it('sends a row whose transaction commits after a later one', async () => {
    const client = await open('late');
    await client.waitFor((event) => event.event === 'count');
    const insert = (db: pg.Client) =>
      db.query<{ id: string }>(
        `insert into notifications (event_id, event_seq, app, recipient, type, href, params)
         values (gen_random_uuid(), 1, 'wishora', 'late', 'group.chat', '/g', '{"actor":"A","group":"G"}') returning id`,
      );
    const signal = (db: pg.Client) => db.query(`select pg_notify('notify', '{"a":"wishora","t":"","r":["late"]}')`);
    const slow = new pg.Client({ ...service.database.config });
    const fast = new pg.Client({ ...service.database.config });
    await Promise.all([slow.connect(), fast.connect()]);
    try {
      await slow.query('begin');
      const first = (await insert(slow)).rows[0]!.id; // takes the lower id, commits last
      await fast.query('begin');
      const second = (await insert(fast)).rows[0]!.id;
      await signal(fast);
      await fast.query('commit');
      await client.waitFor((event) => event.event === 'notification' && JSON.parse(event.data).id === second);
      await signal(slow);
      await slow.query('commit');
      await client.waitFor((event) => event.event === 'notification' && JSON.parse(event.data).id === first);
    } finally {
      await Promise.all([slow.end(), fast.end()]);
    }
  });

  it('leaves nothing behind when clients go, even at once', async () => {
    const hub = service.app.get(SignalHub);
    const before = hub.streams;
    const quick = await Promise.all(Array.from({ length: 5 }, () => open('quick')));
    for (const client of quick) client.close();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(hub.streams).toBe(before);
  });
});

describe('stopping with streams open', () => {
  it('ends the streams and stops at once', async () => {
    const service = await startService();
    const key = await AppKey.create();
    await call(service.url, 'PUT', '/v1/keys', {
      bearer: service.publisher('wishora'),
      body: { keys: [key.publicJwk] },
    });
    const client = await SseClient.open(`${service.url}/v1/me/stream`, {
      'x-notify-token': await key.sign({ sub: 'stays', app: 'wishora' }),
    });
    await client.waitFor((event) => event.event === 'count');
    const started = Date.now();
    await service.close();
    expect(Date.now() - started).toBeLessThan(10_000);
    client.close();
  });
});
