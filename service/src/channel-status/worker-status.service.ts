import { Inject, Injectable, Logger } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DATABASE } from '../db/db.module.js';
import type { Database, Db } from '../db/database.js';
import { workerStatus } from '../db/schema.js';
import { orLog } from './results.js';

const GONE_MS = 5 * 60_000;

// Whether no worker runs any more. It says every minute that it is there.
export const isGone = (seenAt: Date | null, now: Date): boolean =>
  !seenAt || now.getTime() - seenAt.getTime() > GONE_MS;

// Whether a worker runs: without one nothing is sent.
@Injectable()
export class WorkerStatus {
  private readonly logger = new Logger('WorkerStatus');

  constructor(@Inject(DATABASE) private readonly database: Database) {}

  async beat(): Promise<void> {
    await orLog(this.logger, 'That the worker runs', () =>
      this.database.db
        .insert(workerStatus)
        .values({ seenAt: sql`now()` })
        .onConflictDoUpdate({ target: workerStatus.id, set: { seenAt: sql`excluded.seen_at` } }),
    );
  }

  // Every app was counted (statistics/).
  async counted(): Promise<void> {
    await orLog(this.logger, 'That the days are counted', () =>
      this.database.db
        .insert(workerStatus)
        .values({ seenAt: sql`now()`, countedAt: sql`now()` })
        .onConflictDoUpdate({ target: workerStatus.id, set: { countedAt: sql`excluded.counted_at` } }),
    );
  }

  // Null when no worker ever ran. `db`: inside a transaction, that
  // transaction's.
  async seenAt(db: Db = this.database.db): Promise<Date | null> {
    const [row] = await db.select().from(workerStatus);
    return row?.seenAt ?? null;
  }

  // Null before the first count.
  async countedAt(db: Db = this.database.db): Promise<Date | null> {
    const [row] = await db.select().from(workerStatus);
    return row?.countedAt ?? null;
  }
}
