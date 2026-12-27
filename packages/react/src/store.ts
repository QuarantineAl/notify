import { openStream } from './sse.js';
import type { NotificationItem, NotificationPage } from './types.js';

export interface NotifyOptions {
  // Where notify is reached, on the app's own domain. Default /api/notify.
  baseUrl?: string;
  // Makes the requests. On the web the default sends the session cookie;
  // a phone app passes one that adds its bearer token.
  fetch?: typeof fetch;
  // Opens the stream. Expo apps pass `fetch` from 'expo/fetch' (with the
  // token), which streams; without streaming the bell refetches on focus.
  streamFetch?: typeof fetch | null;
  locale?: string;
  pageSize?: number;
  // Calls back when the app comes to the front. The web default listens for
  // visibilitychange; an Expo app passes one built on AppState.
  subscribeFocus?: (onFocus: () => void) => () => void;
  // Checks again this often even with no signal, to cover anything missed.
  pollMs?: number;
}

export interface NotifyState {
  items: NotificationItem[];
  hasMore: boolean;
  unread: number;
  loading: boolean;
  error: Error | null;
  live: boolean;
}

const EMPTY: NotifyState = { items: [], hasMore: false, unread: 0, loading: false, error: null, live: false };

// The bell's state for one person, kept outside React so every hook that
// reads it shares one list, one count and one stream.
export class NotifyStore {
  private state: NotifyState = EMPTY;
  private readonly listeners = new Set<() => void>();
  private readonly baseUrl: string;
  private readonly fetch: typeof fetch;
  private nextCursor: string | null = null;
  private stops: (() => void)[] = [];
  private refreshing: Promise<void> | null = null;
  private refreshAgain = false;

  constructor(private readonly options: NotifyOptions = {}) {
    this.baseUrl = (options.baseUrl ?? '/api/notify').replace(/\/+$/, '');
    this.fetch = options.fetch ?? ((input, init) => globalThis.fetch(input, { credentials: 'same-origin', ...init }));
  }

  getState = (): NotifyState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  // Loads the first page and the count, then keeps them fresh: the stream
  // when it can, a poll and a refetch on focus always.
  start(): void {
    if (this.stops.length) return;
    void this.refresh();
    const streamFetch = this.options.streamFetch === undefined ? this.fetch : this.options.streamFetch;
    if (streamFetch) {
      this.stops.push(
        openStream({
          url: `${this.baseUrl}/v1/me/stream`,
          fetch: streamFetch,
          onNotification: () => void this.refresh(),
          onCount: (unread) => this.set({ unread }),
          onState: (live) => {
            this.set({ live });
            // Back after a gap: anything read meanwhile on another device.
            if (live) void this.refresh();
          },
        }),
      );
    }
    const poll = setInterval(() => void this.refresh(), this.options.pollMs ?? 60_000);
    this.stops.push(() => clearInterval(poll));
    const subscribeFocus = this.options.subscribeFocus ?? webFocus;
    this.stops.push(subscribeFocus(() => void this.refresh()));
  }

  stop(): void {
    for (const stop of this.stops.splice(0)) stop();
    this.set({ live: false });
  }

  // The first page again, keeping older pages already loaded. Calls that
  // come while one runs make one more run, not one each.
  refresh(): Promise<void> {
    if (this.refreshing) {
      this.refreshAgain = true;
      return this.refreshing;
    }
    this.refreshing = (async () => {
      do {
        this.refreshAgain = false;
        await this.load(async () => {
          const [page, count] = await Promise.all([this.page(null), this.get<{ unread: number }>('/v1/me/count')]);
          const fresh = new Set(page.items.map((item) => item.id));
          const older = this.state.items.filter((item) => !fresh.has(item.id));
          if (!this.state.items.length || older.length === 0) this.nextCursor = page.nextCursor;
          this.set({
            items: [...page.items, ...older],
            hasMore: this.nextCursor !== null,
            unread: count.unread,
          });
        });
      } while (this.refreshAgain);
    })().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  async loadMore(): Promise<void> {
    if (!this.nextCursor || this.state.loading) return;
    await this.load(async () => {
      const page = await this.page(this.nextCursor);
      const known = new Set(this.state.items.map((item) => item.id));
      this.nextCursor = page.nextCursor;
      this.set({
        items: [...this.state.items, ...page.items.filter((item) => !known.has(item.id))],
        hasMore: page.nextCursor !== null,
      });
    });
  }

  // Shown as read at once; the answer brings the true count.
  async markRead(ids: string[] | 'all'): Promise<void> {
    const marking = ids === 'all' ? null : new Set(ids);
    this.set({
      items: this.state.items.map((item) => (!marking || marking.has(item.id) ? { ...item, read: true } : item)),
    });
    try {
      const body = ids === 'all' ? { all: true } : { ids };
      const answer = await this.send<{ unread: number }>('POST', '/v1/me/notifications/read', body);
      this.set({ unread: answer.unread, error: null });
    } catch (error) {
      this.set({ error: asError(error) });
      await this.refresh();
    }
  }

  private async load(work: () => Promise<void>): Promise<void> {
    this.set({ loading: true });
    try {
      await work();
      this.set({ loading: false, error: null });
    } catch (error) {
      this.set({ loading: false, error: asError(error) });
    }
  }

  private page(cursor: string | null): Promise<NotificationPage> {
    const query = new URLSearchParams({ limit: String(this.options.pageSize ?? 20) });
    if (cursor) query.set('cursor', cursor);
    if (this.options.locale) query.set('locale', this.options.locale);
    return this.get(`/v1/me/notifications?${query.toString()}`);
  }

  private get<T>(path: string): Promise<T> {
    return this.send('GET', path);
  }

  private async send<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await this.fetch(`${this.baseUrl}${path}`, {
      method,
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`notify answered ${response.status}`);
    return (await response.json()) as T;
  }

  private set(change: Partial<NotifyState>): void {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }
}

function webFocus(onFocus: () => void): () => void {
  if (typeof document === 'undefined') return () => undefined;
  const listener = () => {
    if (document.visibilityState === 'visible') onFocus();
  };
  document.addEventListener('visibilitychange', listener);
  return () => document.removeEventListener('visibilitychange', listener);
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}
