import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
    const replayed = again.events.filter((event) => event.event === 'notification');
    expect(replayed).toHaveLength(2);
    expect(Number(replayed[0]!.id)).toBeGreaterThan(Number(seen.id));
  });
});
