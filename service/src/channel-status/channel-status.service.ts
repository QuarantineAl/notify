import { Inject, Injectable, Logger } from '@nestjs/common';
import { type SQL, sql } from 'drizzle-orm';
import type { Channel, ChannelsView, ChannelView } from '../admin/admin.contract.js';
import { errorText } from '../common/error-text.js';
import type { Config } from '../config.js';
import { CONFIG, DATABASE } from '../db/db.module.js';
import type { Database } from '../db/database.js';
import { channelStatus } from '../db/schema.js';
import { NEVER, type Saved, SettingsService } from '../settings/settings.service.js';
import { channelState, resultsCount, type StatusRow } from './channel-state.js';

const ORDER: readonly Channel[] = ['bell', 'push', 'email'];

// Whether each channel works, as the worker last saw it. `settingsAt` says
// which settings a result is of: an old job must not speak for a new account.
@Injectable()
export class ChannelStatus {
  private readonly logger = new Logger('ChannelStatus');

  constructor(
    @Inject(CONFIG) private readonly config: Config,
    @Inject(DATABASE) private readonly database: Database,
    private readonly settings: SettingsService,
  ) {}

  // Changes the row once a minute at most, unless the channel was failing or
  // its settings are newer. The other times it only locks it for a moment.
  async worked(channel: Channel, settingsAt: Date): Promise<void> {
    await this.orLog(`That ${channel} works`, () =>
      this.database.db
        .insert(channelStatus)
        .values({ channel, settingsAt, lastSuccessAt: sql`now()` })
        .onConflictDoUpdate({
          target: channelStatus.channel,
          set: {
            settingsAt: sql`excluded.settings_at`,
            lastSuccessAt: sql`excluded.last_success_at`,
            lastFailureAt: unlessNewer(channelStatus.lastFailureAt),
            failureCode: unlessNewer(channelStatus.failureCode),
            failingSince: null,
          },
          setWhere: sql`${NEWER} or (${NOT_OLDER} and (
            ${channelStatus.failingSince} is not null
            or ${channelStatus.lastSuccessAt} is null
            or ${channelStatus.lastSuccessAt} <= now() - interval '1 minute'))`,
        }),
    );
  }

  // Only for what stops the whole channel: the caller decides that.
  async failed(channel: Channel, settingsAt: Date, code: string): Promise<void> {
    await this.orLog(`That ${channel} fails`, () =>
      this.database.db
        .insert(channelStatus)
        .values({ channel, settingsAt, lastFailureAt: sql`now()`, failureCode: code, failingSince: sql`now()` })
        .onConflictDoUpdate({
          target: channelStatus.channel,
          set: {
            settingsAt: sql`excluded.settings_at`,
            lastSuccessAt: unlessNewer(channelStatus.lastSuccessAt),
            lastFailureAt: sql`excluded.last_failure_at`,
            failureCode: sql`excluded.failure_code`,
            failingSince: sql`coalesce(${unlessNewer(channelStatus.failingSince)}, excluded.failing_since)`,
          },
          setWhere: NOT_OLDER,
        }),
    );
  }

  // The worker is there, and this is what it could send with. Never touches
  // the results.
  async beat(): Promise<void> {
    await this.orLog('That the worker runs', () =>
      // A transaction's now() is its start, so what is saved from then on is
      // newer than seen_at. A save that began just before and isn't committed
      // yet is missed: the channel can show unreadable until the next beat.
      this.database.transaction(async ({ db }) => {
        const mail = await this.settings.mail(db);
        const push = await this.settings.push(db);
        const seen = { settingsAt: NEVER, seenAt: sql`now()` };
        await db
          .insert(channelStatus)
          .values([
            { ...seen, channel: 'bell' },
            { ...seen, channel: 'push', variables: this.config.push !== null, ...problems(push) },
            { ...seen, channel: 'email', variables: this.config.email !== null, ...problems(mail) },
          ])
          .onConflictDoUpdate({
            target: channelStatus.channel,
            set: {
              seenAt: sql`excluded.seen_at`,
              variables: sql`excluded.variables`,
              missing: sql`excluded.missing`,
              unreadable: sql`excluded.unreadable`,
            },
          });
      }),
    );
  }

  // For the admin page.
  async view(): Promise<ChannelsView> {
    const rows = await this.database.db.select().from(channelStatus);
    const saved = { bell: null, ...(await this.settings.saved()) };
    const seen = rows.flatMap((row) => row.seenAt?.getTime() ?? []);
    return {
      workerSeenAt: seen.length ? new Date(Math.max(...seen)).toISOString() : null,
      channels: ORDER.map((channel) =>
        toView(channel, rows.find((row) => row.channel === channel) ?? null, saved[channel]),
      ),
    };
  }

  // Knowing how a channel does is never worth failing what it sends.
  private async orLog(what: string, write: () => PromiseLike<unknown>): Promise<void> {
    try {
      await write();
    } catch (error) {
      this.logger.error(`${what} could not be saved: ${errorText(error)}`);
    }
  }
}

const NEWER = sql`excluded.settings_at > ${channelStatus.settingsAt}`;
const NOT_OLDER = sql`excluded.settings_at >= ${channelStatus.settingsAt}`;

// What the row says is about its own settings: with newer ones it is empty.
function unlessNewer(column: (typeof channelStatus)[keyof StatusRow]): SQL {
  return sql`case when ${NEWER} then null else ${column} end`;
}

function problems(channel: Awaited<ReturnType<SettingsService['mail' | 'push']>>) {
  return {
    missing: channel.state === 'off' ? channel.missing : null,
    unreadable: channel.state === 'unreadable',
  };
}

function toView(channel: Channel, row: StatusRow | null, saved: Saved | null): ChannelView {
  // Without a row nothing says that this is the bell.
  const state = channel === 'bell' && !row ? 'working' : channelState(row, saved);
  const hasVariables = row?.variables === true;
  return {
    channel,
    state,
    source: saved?.present ? 'page' : hasVariables ? 'variables' : null,
    hasVariables,
    missing: row?.missing ?? null,
    failure:
      state === 'failing' && row?.failureCode && row.failingSince
        ? { code: row.failureCode, since: row.failingSince.toISOString() }
        : null,
    lastSuccessAt: (row && resultsCount(row, saved) && row.lastSuccessAt?.toISOString()) || null,
  };
}
