import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, inArray, isNotNull, sql } from 'drizzle-orm';
import type { AppView } from '../admin/admin.contract.js';
import { DATABASE } from '../db/db.module.js';
import type { Database } from '../db/database.js';
import { bellStatus } from '../db/schema.js';
import { oldestDeadEvents } from '../jobs/jobs.module.js';
import { onFailure, onSuccess, orLog } from './results.js';

// Whether each app's events reach the bell.
@Injectable()
export class BellStatus {
  private readonly logger = new Logger('BellStatus');

  constructor(@Inject(DATABASE) private readonly database: Database) {}

  async worked(app: string): Promise<void> {
    await orLog(this.logger, `That the bell of ${app} works`, () =>
      this.database.db
        .insert(bellStatus)
        .values({ app, lastSuccessAt: sql`now()` })
        .onConflictDoUpdate({ target: bellStatus.app, ...onSuccess(bellStatus) }),
    );
  }

  async failed(app: string, code: string): Promise<void> {
    await orLog(this.logger, `That the bell of ${app} fails`, () =>
      this.database.db
        .insert(bellStatus)
        .values({ app, lastFailureAt: sql`now()`, failureCode: code, failingSince: sql`now()` })
        .onConflictDoUpdate({ target: bellStatus.app, set: onFailure(bellStatus) }),
    );
  }

  // For the page: which of these apps have a bell that fails now. It doesn't
  // know whose they are, so the caller names only those in its scope.
  //
  // It fails only while a failed event is left. They go away in many ways: sent
  // again, discarded, withdrawn, too old. So this looks, and nobody has to say.
  // Since the later of the two times: `failing_since` can be of an event that
  // is gone, and the bell can have worked after the oldest one.
  async failuresOf(apps: string[]): Promise<Map<string, NonNullable<AppView['bell']['failure']>>> {
    return this.database.transaction(async ({ db, sql }) => {
      const rows = await db
        .select()
        .from(bellStatus)
        .where(and(inArray(bellStatus.app, apps), isNotNull(bellStatus.failingSince)));
      if (!rows.length) return new Map();
      const oldest = await oldestDeadEvents(
        sql,
        rows.map(({ app }) => app),
      );
      return new Map(
        rows.flatMap(({ app, failureCode: code, failingSince }) => {
          const left = oldest.get(app);
          if (!code || !failingSince || !left) return [];
          return [[app, { code, since: (left > failingSince ? left : failingSince).toISOString() }]];
        }),
      );
    });
  }
}
