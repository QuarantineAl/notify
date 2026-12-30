import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq, gt, inArray, isNotNull, type SQL, sql } from 'drizzle-orm';
import { AccountsService } from '../accounts/accounts.service.js';
import { errorText } from '../common/error-text.js';
import { DATABASE } from '../db/db.module.js';
import type { Database, Db } from '../db/database.js';
import { accountStatus } from '../db/schema.js';
import { onFailure, onSuccess, orLog } from './results.js';

// For a row without results: older than any account's settings.
const NEVER = new Date(0);

const REST_AT_LEAST_SECONDS = 30;

const IS_NEWER = sql`excluded.settings_at > ${accountStatus.settingsAt}`;
const NOT_OLDER = sql`excluded.settings_at >= ${accountStatus.settingsAt}`;

// How each account is doing, as the worker sees it. `settingsAt` says which
// settings a result is of: an old job must not speak for a changed account.
@Injectable()
export class AccountStatus {
  private readonly logger = new Logger('AccountStatus');

  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly accounts: AccountsService,
  ) {}

  async worked(accountId: string, settingsAt: Date): Promise<void> {
    const { set, setWhere } = onSuccess(accountStatus, IS_NEWER);
    await orLog(this.logger, `That account ${accountId} works`, () =>
      this.ifKept(accountId, (db) =>
        db
          .insert(accountStatus)
          .values({ accountId, settingsAt, lastSuccessAt: sql`now()` })
          .onConflictDoUpdate({
            target: accountStatus.accountId,
            set: { ...set, settingsAt: sql`excluded.settings_at`, restUntil: null },
            setWhere: and(NOT_OLDER, setWhere),
          }),
      ),
    );
  }

  // Only for what stops the whole account: the caller decides that. With
  // `restAtMostSeconds` it then rests for as long as it has been failing, but
  // not longer than that. Without, it answered, so a rest it had is over.
  async failed(
    accountId: string,
    settingsAt: Date,
    code: string,
    { restAtMostSeconds }: { restAtMostSeconds?: number } = {},
  ): Promise<void> {
    const restUntil = (failingSince: SQL) =>
      restAtMostSeconds === undefined
        ? null
        : sql`now() + least(make_interval(secs => ${restAtMostSeconds}),
            greatest(make_interval(secs => ${REST_AT_LEAST_SECONDS}), now() - ${failingSince}))`;
    const set = onFailure(accountStatus, IS_NEWER);
    await orLog(this.logger, `That account ${accountId} fails`, () =>
      this.ifKept(accountId, (db) =>
        db
          .insert(accountStatus)
          .values({
            accountId,
            settingsAt,
            lastFailureAt: sql`now()`,
            failureCode: code,
            failingSince: sql`now()`,
            restUntil: restUntil(sql`now()`),
          })
          .onConflictDoUpdate({
            target: accountStatus.accountId,
            set: { ...set, settingsAt: sql`excluded.settings_at`, restUntil: restUntil(set.failingSince) },
            setWhere: NOT_OLDER,
          }),
      ),
    );
  }

  // Why the account rests now, or null when it can be asked. A rest is only
  // for the settings that failed. Null also when that can't be read: it is
  // never worth failing what is sent.
  async restReason(accountId: string, settingsAt: Date): Promise<string | null> {
    try {
      const [resting] = await this.database.db
        .select({ code: accountStatus.failureCode })
        .from(accountStatus)
        .where(
          and(
            eq(accountStatus.accountId, accountId),
            eq(accountStatus.settingsAt, settingsAt),
            gt(accountStatus.restUntil, sql`now()`),
          ),
        );
      return resting?.code ?? null;
    } catch (error) {
      this.logger.error(`Whether account ${accountId} rests could not be read: ${errorText(error)}`);
      return null;
    }
  }

  // Says which secrets the worker can't open, and takes it back once it can:
  // saving the same secret again changes nothing, so nothing else would.
  // Never touches the results.
  async checkSecrets(): Promise<void> {
    await orLog(this.logger, 'Which secrets can be opened', async () => {
      const checked = await this.accounts.checkSecrets();
      const { db } = this.database;
      const readable = checked.filter((account) => account.readable).map(({ accountId }) => accountId);
      await db
        .update(accountStatus)
        .set({ unreadableOf: null })
        .where(and(isNotNull(accountStatus.unreadableOf), inArray(accountStatus.accountId, readable)));
      for (const { accountId, settingsAt } of checked.filter((account) => !account.readable)) {
        await this.ifKept(accountId, (kept) =>
          kept
            .insert(accountStatus)
            .values({ accountId, settingsAt: NEVER, unreadableOf: settingsAt })
            .onConflictDoUpdate({
              target: accountStatus.accountId,
              set: { unreadableOf: sql`excluded.unreadable_of` },
              setWhere: sql`${accountStatus.unreadableOf} is distinct from excluded.unreadable_of`,
            }),
        );
      }
    });
  }

  // One that was removed since has no status, and that is no error.
  private async ifKept(accountId: string, write: (db: Db) => PromiseLike<unknown>): Promise<void> {
    await this.database.transaction(async ({ db }) => {
      if (await this.accounts.keep(db, accountId)) await write(db);
    });
  }
}
