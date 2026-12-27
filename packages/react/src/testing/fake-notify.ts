import type { NotificationItem } from '../types.js';

// notify's /v1/me in memory, behind a fetch, with a stream the test can push
// events into.
export class FakeNotify {
  items: NotificationItem[] = [];
  streams: ReadableStreamDefaultController<Uint8Array>[] = [];
  requests: { method: string; path: string; headers: Record<string, string>; body?: unknown }[] = [];
  streamStatus = 200;
  private readonly encoder = new TextEncoder();
  private seq = 0;

  add(title: string): NotificationItem {
    const item: NotificationItem = {
      id: `n${++this.seq}`,
      type: 't',
      title,
      body: null,
      href: '/',
      read: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.items.unshift(item);
    return item;
  }

  push(text: string): void {
    for (const stream of this.streams) stream.enqueue(this.encoder.encode(text));
  }

  dropStreams(): void {
    for (const stream of this.streams.splice(0)) stream.close();
  }

  fetch: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input.toString(), 'http://app.test');
    const method = init?.method ?? 'GET';
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    this.requests.push({ method, path: url.pathname + url.search, headers, body });
    const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200 });
    switch (url.pathname) {
      case '/api/notify/v1/me/stream':
        if (this.streamStatus !== 200) return new Response('', { status: this.streamStatus });
        return new Response(
          new ReadableStream<Uint8Array>({
            start: (controller) => {
              this.streams.push(controller);
            },
          }),
          { status: 200, headers: { 'content-type': 'text/event-stream' } },
        );
      case '/api/notify/v1/me/count':
        return json({ unread: this.items.filter((item) => !item.read).length });
      case '/api/notify/v1/me/notifications': {
        const limit = Number(url.searchParams.get('limit'));
        const cursor = url.searchParams.get('cursor');
        const start = cursor ? this.items.findIndex((item) => item.id === cursor) + 1 : 0;
        const page = this.items.slice(start, start + limit);
        return json({ items: page, nextCursor: start + limit < this.items.length ? page.at(-1)!.id : null });
      }
      case '/api/notify/v1/me/notifications/read': {
        const ids = (body as { ids?: string[] }).ids;
        for (const item of this.items) if (!ids || ids.includes(item.id)) item.read = true;
        return json({ unread: this.items.filter((item) => !item.read).length });
      }
      default:
        return new Response('', { status: 404 });
    }
  };
}
