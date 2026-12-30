import type { Logger } from '@nestjs/common';
import { type SQL, sql } from 'drizzle-orm';
import { errorText } from '../common/error-text.js';
import type { accountStatus, bellStatus } from '../db/schema.js';

type Results = typeof accountStatus | typeof bellStatus;

// How a result is written into a row that is there already. `isNewer`: it is
// of newer settings, so what the row says about the older ones goes.

// Changes the row once a minute at most, unless it was failing. The other
// times it only locks it for a moment.
export function onSuccess(row: Results, isNewer: SQL = sql`false`) {
  return {
    set: {
      lastSuccessAt: sql`excluded.last_success_at`,
      lastFailureAt: unless(isNewer, row.lastFailureAt),
      failureCode: unless(isNewer, row.failureCode),
      failingSince: null,
    },
    setWhere: sql`(${isNewer}
      or ${row.failingSince} is not null
      or ${row.lastSuccessAt} is null
      or ${row.lastSuccessAt} <= now() - interval '1 minute')`,
  };
}

export function onFailure(row: Results, isNewer: SQL = sql`false`) {
  return {
    lastSuccessAt: unless(isNewer, row.lastSuccessAt),
    lastFailureAt: sql`excluded.last_failure_at`,
    failureCode: sql`excluded.failure_code`,
    failingSince: sql`coalesce(${unless(isNewer, row.failingSince)}, excluded.failing_since)`,
  };
}

const unless = (isNewer: SQL, column: Results[(keyof Results & `${string}At`) | 'failureCode' | 'failingSince']): SQL =>
  sql`case when ${isNewer} then null else ${column} end`;

// Knowing how something does is never worth failing what it sends.
export async function orLog(logger: Logger, what: string, write: () => PromiseLike<unknown>): Promise<void> {
  try {
    await write();
  } catch (error) {
    logger.error(`${what} could not be saved: ${errorText(error)}`);
  }
}
