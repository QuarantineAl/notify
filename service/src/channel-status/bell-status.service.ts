import { Inject, Injectable, Logger } from '@nestjs/common';
import { inArray, sql } from 'drizzle-orm';
import type { AppView } from '../admin/admin.contract.js';
import { DATABASE } from '../db/db.module.js';
import type { Database } from '../db/database.js';
import { bellStatus } from '../db/schema.js';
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
  async failuresOf(apps: string[]): Promise<Map<string, NonNullable<AppView['bell']['failure']>>> {
    const rows = await this.database.db.select().from(bellStatus).where(inArray(bellStatus.app, apps));
    return new Map(
      rows.flatMap(({ app, failureCode: code, failingSince }) =>
        code && failingSince ? [[app, { code, since: failingSince.toISOString() }]] : [],
      ),
    );
  }
}
