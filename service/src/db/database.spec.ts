import { once } from 'node:events';
import { type AddressInfo, createServer, type Server, type Socket } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PostgresDatabase } from './database.js';

// A server that takes the connection and never says a word.
describe('looking at a database that hangs', () => {
  let server: Server;
  let database: PostgresDatabase;
  const sockets: Socket[] = [];

  beforeEach(async () => {
    server = createServer((socket) => void sockets.push(socket.on('error', () => {}).resume()));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    database = new PostgresDatabase({
      host: '127.0.0.1',
      port,
      database: 'd',
      user: 'u',
      password: 'fake',
      poolMax: 1,
    });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });

  afterEach(async () => {
    vi.useRealTimers();
    await database.close();
    await new Promise((resolve) => server.close(resolve));
  });

  it('ends exactly when the time is over, and closes the connection', async () => {
    const work = vi.fn(async () => {});
    const connected = once(server, 'connection');
    let failure: unknown;
    const look = database.look(3_000, work).catch((error: unknown) => (failure = error));
    // Not vi.waitFor, which would move the clock.
    await connected;
    const closed = new Promise((resolve) => sockets[0]!.once('close', resolve));

    await vi.advanceTimersByTimeAsync(2_999);
    expect(failure).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    await look;
    expect(failure).toEqual(new Error('No answer within 3000 ms'));
    await closed;
    expect(work).not.toHaveBeenCalled();
  });
});
