import { type BeforeApplicationShutdown, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { errorText } from '../common/error-text.js';
import type { Response } from 'express';
import type { Person } from '../auth/access.js';
import { CustomersService } from '../customers/customers.service.js';
import { InboxService } from '../inbox/inbox.service.js';
import { SignalHub } from './signal-hub.js';

const HEARTBEAT_MS = 25_000;
const PAGE = 100;
const CHECK_MS = 10_000;
// Longer than any fan-out transaction can take to commit (statements stop
// after 10 seconds), so a row that shows late is still found.
const LATE_SECONDS = 60;

// Server-sent events for one person. The stream says only what changed:
//   event: notification, id: <cursor>, data: {"id": "<notification id>"}
//   event: count, data: {"unread": <n>}
// and the client fetches the rest. A client that reconnects with
// Last-Event-ID gets every notification it missed (design, SSE). Sending
// one twice is harmless: the client fetches again; missing one is not.
@Injectable()
export class StreamService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger('Stream');
  // With the app each is of.
  private readonly open = new Map<Response, string>();
  private check: NodeJS.Timeout | undefined;

  constructor(
    private readonly hub: SignalHub,
    private readonly inbox: InboxService,
    private readonly customers: CustomersService,
  ) {}

  onApplicationBootstrap(): void {
    this.check = setInterval(() => void this.endRemoved(), CHECK_MS).unref();
  }

  // The token is checked only when a stream opens. So those of an app whose
  // customer is being removed are ended here. The client asks again, and is
  // refused.
  private async endRemoved(): Promise<void> {
    for (const app of new Set(this.open.values())) {
      try {
        if (await this.customers.isOpen(app)) continue;
      } catch (error) {
        this.logger.error(`Whether ${app} is being removed could not be read: ${errorText(error)}`);
        continue;
      }
      for (const [response, of] of this.open) if (of === app) response.end();
    }
  }

  async start(person: Person, lastEventId: number | null, response: Response): Promise<void> {
    // Clean-up is in place before anything waits, so a client that leaves
    // at once leaves nothing behind.
    let closed = false;
    let unsubscribe: (() => void) | null = null;
    let heartbeat: NodeJS.Timeout | null = null;
    const cleanUp = (): void => {
      closed = true;
      if (heartbeat) clearInterval(heartbeat);
      unsubscribe?.();
      this.open.delete(response);
    };
    response.on('close', cleanUp);
    this.open.set(response, person.app);

    response.status(200).set({
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      // Proxies must pass each event on at once.
      'x-accel-buffering': 'no',
    });
    response.flushHeaders();
    response.write('retry: 5000\n\n');

    // Cursors sent lately, so a late row is sent once, not on every signal.
    const sent = new Map<number, number>();
    let lastSeq: number;
    try {
      if (lastEventId !== null) {
        lastSeq = lastEventId;
      } else {
        // A new stream starts from now: what is already there counts as seen.
        lastSeq = await this.inbox.lastSeq(person);
        for (const row of await this.inbox.recent(person, lastSeq, LATE_SECONDS)) sent.set(row.seq, Date.now());
      }
    } catch (error) {
      this.logger.error(`Stream start failed: ${errorText(error)}`);
      response.end();
      cleanUp();
      return;
    }
    if (closed) return;

    let busy = false;
    let again = false;

    const write = (row: { id: string; seq: number }): void => {
      response.write(`id: ${row.seq}\nevent: notification\ndata: ${JSON.stringify({ id: row.id })}\n\n`);
      sent.set(row.seq, Date.now());
    };

    const send = async (): Promise<void> => {
      if (busy) {
        again = true;
        return;
      }
      busy = true;
      try {
        do {
          again = false;
          let rows;
          do {
            rows = await this.inbox.after(person, lastSeq, PAGE);
            for (const row of rows) {
              if (closed) return;
              write(row);
              lastSeq = row.seq;
            }
          } while (rows.length === PAGE);
          for (const row of await this.inbox.recent(person, lastSeq, LATE_SECONDS)) {
            if (closed) return;
            if (!sent.has(row.seq)) write(row);
          }
          const forgetBefore = Date.now() - 2 * LATE_SECONDS * 1000;
          for (const [seq, at] of sent) if (at < forgetBefore) sent.delete(seq);
          if (closed) return;
          response.write(`event: count\ndata: ${JSON.stringify({ unread: await this.inbox.unread(person) })}\n\n`);
        } while (again && !closed);
      } catch (error) {
        this.logger.error(`Stream update failed: ${errorText(error)}`);
      } finally {
        busy = false;
      }
    };

    unsubscribe = this.hub.subscribe(person, () => void send());
    heartbeat = setInterval(() => response.write(': ping\n\n'), HEARTBEAT_MS);
    await send();
  }

  // Ends every stream before the server stops taking connections: Nest
  // closes the server first, and it would wait for open streams forever.
  // Clients reconnect to another copy at once.
  beforeApplicationShutdown(): void {
    clearInterval(this.check);
    for (const response of this.open.keys()) response.end();
  }
}
