import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import pg from 'pg';
import type { Person } from '../auth/access.js';
import type { Config } from '../config.js';
import { SIGNAL_CHANNEL, type Signal } from '../common/signals.js';
import { CONFIG } from '../db/db.module.js';
import { connectionOptions } from '../db/database.js';

type Listener = () => void;
const PING_MS = 30_000;
const PING_TIMEOUT_MS = 5_000;
const RETRY_MAX_MS = 30_000;

const keyOf = (app: string, tenant: string, sub: string) => `${app}\u0000${tenant}\u0000${sub}`;

// One LISTEN connection per api copy, on a direct connection (never through
// a pooler), passing signals to the streams this copy holds. After the
// connection comes back, every stream checks again, since signals sent
// meanwhile are lost.
@Injectable()
export class SignalHub implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('Signals');
  private readonly listeners = new Map<string, Set<Listener>>();
  private client: pg.Client | null = null;
  private ping: NodeJS.Timeout | null = null;
  private stopped = false;
  private retryMs = 1_000;

  constructor(@Inject(CONFIG) private readonly config: Config) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.connect(false);
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopped = true;
    if (this.ping) clearInterval(this.ping);
    await this.client?.end().catch(() => undefined);
  }

  subscribe(person: Person, listener: Listener): () => void {
    const key = keyOf(person.app, person.tenant, person.sub);
    let set = this.listeners.get(key);
    if (!set) this.listeners.set(key, (set = new Set()));
    set.add(listener);
    return () => {
      set.delete(listener);
      if (!set.size) this.listeners.delete(key);
    };
  }

  get streams(): number {
    let total = 0;
    for (const set of this.listeners.values()) total += set.size;
    return total;
  }

  private async connect(resync: boolean): Promise<void> {
    const client = new pg.Client({
      ...connectionOptions(this.config.database),
      keepAlive: true,
      keepAliveInitialDelayMillis: 10_000,
    });
    client.on('notification', (message) => this.dispatch(message.payload));
    client.on('error', (error) => this.lost(client, error));
    client.on('end', () => this.lost(client, new Error('connection ended')));
    try {
      await client.connect();
      await client.query(`listen "${SIGNAL_CHANNEL}"`);
    } catch (error) {
      await client.end().catch(() => undefined);
      throw error;
    }
    this.client = client;
    this.retryMs = 1_000;
    // A connection can die without an error; a small query that doesn't
    // answer in time finds out.
    this.ping = setInterval(() => {
      const timeout = new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error('ping timed out')), PING_TIMEOUT_MS).unref();
      });
      Promise.race([client.query('select 1'), timeout]).catch((error: unknown) => this.lost(client, error));
    }, PING_MS);
    this.ping.unref();
    if (resync) for (const set of this.listeners.values()) for (const listener of set) listener();
  }

  private lost(client: pg.Client, error: unknown): void {
    if (this.stopped || this.client !== client) return;
    this.client = null;
    if (this.ping) clearInterval(this.ping);
    client.end().catch(() => undefined);
    this.logger.error(`LISTEN connection lost: ${error instanceof Error ? error.message : String(error)}`);
    const reconnect = (): void => {
      if (this.stopped) return;
      this.connect(true).catch((retryError: unknown) => {
        this.logger.error(
          `LISTEN reconnect failed: ${retryError instanceof Error ? retryError.message : String(retryError)}`,
        );
        this.retryMs = Math.min(this.retryMs * 2, RETRY_MAX_MS);
        setTimeout(reconnect, this.retryMs * (0.5 + Math.random() / 2)).unref();
      });
    };
    setTimeout(reconnect, this.retryMs).unref();
  }

  private dispatch(payload: string | undefined): void {
    if (!payload) return;
    let signal: Signal;
    try {
      signal = JSON.parse(payload) as Signal;
    } catch {
      return;
    }
    for (const sub of signal.r) {
      const set = this.listeners.get(keyOf(signal.a, signal.t, sub));
      if (set) for (const listener of set) listener();
    }
  }
}
