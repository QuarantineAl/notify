import { Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import type { Response } from 'express';
import type { Person } from '../auth/access.js';
import { InboxService } from '../inbox/inbox.service.js';
import { SignalHub } from './signal-hub.js';

const HEARTBEAT_MS = 25_000;
const PAGE = 100;

// Server-sent events for one person. The stream says only what changed:
//   event: notification, id: <cursor>, data: {"id": "<notification id>"}
//   event: count, data: {"unread": <n>}
// and the client fetches the rest. A client that reconnects with
// Last-Event-ID gets every notification it missed (design, SSE).
@Injectable()
export class StreamService implements OnApplicationShutdown {
  private readonly logger = new Logger('Stream');
  private readonly open = new Set<Response>();

  constructor(
    private readonly hub: SignalHub,
    private readonly inbox: InboxService,
  ) {}

  async start(person: Person, lastEventId: number | null, response: Response): Promise<void> {
    response.status(200).set({
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      // Proxies must pass each event on at once.
      'x-accel-buffering': 'no',
    });
    response.flushHeaders();
    response.write('retry: 5000\n\n');
    this.open.add(response);

    let lastSeq = lastEventId ?? (await this.inbox.lastSeq(person));
    let busy = false;
    let again = false;
    let closed = false;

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
              response.write(`id: ${row.seq}\nevent: notification\ndata: ${JSON.stringify({ id: row.id })}\n\n`);
              lastSeq = row.seq;
            }
          } while (rows.length === PAGE);
          if (closed) return;
          response.write(`event: count\ndata: ${JSON.stringify({ unread: await this.inbox.unread(person) })}\n\n`);
        } while (again && !closed);
      } catch (error) {
        this.logger.error(`Stream update failed: ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        busy = false;
      }
    };

    const unsubscribe = this.hub.subscribe(person, () => void send());
    const heartbeat = setInterval(() => response.write(': ping\n\n'), HEARTBEAT_MS);
    response.on('close', () => {
      closed = true;
      clearInterval(heartbeat);
      unsubscribe();
      this.open.delete(response);
    });
    await send();
  }

  // Ends every stream, so clients reconnect to another copy at once.
  onApplicationShutdown(): void {
    for (const response of this.open) response.end();
  }
}
