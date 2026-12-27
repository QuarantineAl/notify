import { sql } from 'drizzle-orm';
import type { Db } from '../db/database.js';

// The channel between the worker and every api copy: "these people's
// notifications changed". Signals carry ids only, never text; a stream that
// hears one fetches what changed (design, SSE).
export const SIGNAL_CHANNEL = 'notify';

export interface Signal {
  // app, tenant ('' for none), recipients
  a: string;
  t: string;
  r: string[];
}

// Postgres refuses a NOTIFY payload of 8000 bytes or more.
const MAX_PAYLOAD = 7_000;

export function signalPayloads(app: string, tenant: string, recipients: readonly string[]): string[] {
  const payloads: string[] = [];
  let batch: string[] = [];
  const encode = (r: string[]) => JSON.stringify({ a: app, t: tenant, r } satisfies Signal);
  for (const recipient of recipients) {
    if (batch.length && Buffer.byteLength(encode([...batch, recipient])) > MAX_PAYLOAD) {
      payloads.push(encode(batch));
      batch = [];
    }
    batch.push(recipient);
  }
  if (batch.length) payloads.push(encode(batch));
  return payloads;
}

// Inside the transaction that changed the rows: Postgres delivers the
// signal only on commit, so a stream never hears of rows it can't read yet.
export async function signal(db: Db, app: string, tenant: string, recipients: readonly string[]): Promise<void> {
  for (const payload of signalPayloads(app, tenant, recipients)) {
    await db.execute(sql`select pg_notify(${SIGNAL_CHANNEL}, ${payload})`);
  }
}
