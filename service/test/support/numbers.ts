import type { Database } from '../../src/db/database.js';
import { dailyCounts, eventTypes, workerStatus } from '../../src/db/schema.js';

// Numbers as the hourly count leaves them, straight into the tables.

const DAY_MS = 86_400_000;
export const dayBefore = (days: number, now = new Date()): string =>
  new Date(now.getTime() - days * DAY_MS).toISOString().slice(0, 10);

// Of one app on one day. Emails have no type.
export interface DayOf {
  days: number;
  type?: string;
  push?: { delivered?: number; failed?: number; skipped?: number; sent?: number };
  email?: { sent?: number; failed?: number; skipped?: number };
  bell?: { lines: number; read: number };
}

export async function seedDays({ db }: Database, app: string, days: DayOf[]): Promise<void> {
  const rows = days.flatMap(({ days: before, type = 'news', push = {}, email = {}, bell = {} }) =>
    Object.entries({ push, email, bell }).flatMap(([channel, outcomes]) =>
      Object.entries(outcomes as Record<string, number>).map(([outcome, number]) => ({
        day: dayBefore(before),
        app,
        type: channel === 'email' ? '' : type,
        channel: channel as 'push' | 'email' | 'bell',
        outcome,
        number,
      })),
    ),
  );
  if (rows.length) await db.insert(dailyCounts).values(rows);
}

// What the app sent with PUT /v1/types.
export async function seedTypes({ db }: Database, app: string, types: string[]): Promise<void> {
  await db.insert(eventTypes).values(
    types.map((type) => ({
      app,
      type,
      paramsSchema: { type: 'object' as const, properties: {} },
      templates: {},
      channels: { inApp: true, email: 'digest' as const, push: true },
    })),
  );
}

export async function countedAt({ db }: Database, at: Date | null): Promise<void> {
  await db.update(workerStatus).set({ countedAt: at });
}
