import { Inject, Injectable, Logger } from '@nestjs/common';
import { brokenSince } from '../accounts/account-view.js';
import { AccountsService } from '../accounts/accounts.service.js';
import type { Channel } from '../admin/admin.contract.js';
import { Scope } from '../auth/scope.js';
import { WorkerStatus } from '../channel-status/worker-status.service.js';
import { errorText } from '../common/error-text.js';
import { isGone } from '../common/worker-gone.js';
import { CustomersService } from '../customers/customers.service.js';
import { DATABASE } from '../db/db.module.js';
import { NoAnswer, type PostgresDatabase, type Tx } from '../db/database.js';
import { countDeadEvents, waitingEvents } from '../jobs/jobs.module.js';
import { givenUpSince, overdueSince } from '../statistics/waiting.js';

const MINUTE_MS = 60_000;
const EVENT_LATE_MS = 10 * MINUTE_MS;
const SENDING_LATE_MS = 30 * MINUTE_MS;
// While something is due, an account is asked at least every 16 minutes, also
// one that hangs or refuses: it rests for 15 at most (rest.ts), and a try takes
// up to one. After twice that without a word from it, nobody asks it any more,
// and then the queue is what stands still.
const ACCOUNT_SILENT_MS = 30 * MINUTE_MS;
const GIVEN_UP_MS = 60 * MINUTE_MS;
// It is done every hour.
const COUNT_LATE_MS = 180 * MINUTE_MS;
const DATABASE_MS = 5_000;
const KEPT_MS = 10_000;

const DATABASE_DOWN = 'The database does not answer';
const CHECK_FAILED = 'The check could not be made';

// `since`: null when it isn't there, and for a worker that never was.
type Finding = { what: string; isThere: boolean; since: Date | null };

// Whether notify itself does its work, for Uptime Kuma. What is only a
// customer's own trouble, like a wrong password, doesn't count: it would hide
// the next real fault. The dashboard shows it.
@Injectable()
export class ChannelsHealth {
  private readonly logger = new Logger('ChannelsHealth');
  private readonly problems = new Set<string>();
  private kept: { isFine: Promise<boolean>; until: number } | null = null;

  constructor(
    @Inject(DATABASE) private readonly database: PostgresDatabase,
    private readonly worker: WorkerStatus,
    private readonly customers: CustomersService,
    private readonly accounts: AccountsService,
  ) {}

  // Anyone who reaches the page's container can ask, so many at once and soon
  // after each other get the same answer.
  isFine(): Promise<boolean> {
    if (!this.kept || Date.now() >= this.kept.until) {
      const kept = { isFine: this.check(), until: Infinity };
      void kept.isFine.then(() => (kept.until = Date.now() + KEPT_MS));
      this.kept = kept;
    }
    return this.kept.isFine;
  }

  // Never fails.
  private async check(): Promise<boolean> {
    const now = new Date();
    try {
      const findings = await this.database.look(DATABASE_MS, (tx) => this.findings(tx, now));
      for (const what of [DATABASE_DOWN, CHECK_FAILED]) this.note({ what, isThere: false, since: null });
      findings.forEach((finding) => this.note(finding));
      return findings.every(({ isThere }) => !isThere);
    } catch (error) {
      // Nobody knows about the others now, so they stay as they were.
      const what = error instanceof NoAnswer ? DATABASE_DOWN : CHECK_FAILED;
      this.note({ what, isThere: true, since: now }, errorText(error));
      return false;
    }
  }

  private async findings({ db, sql }: Tx, now: Date): Promise<Finding[]> {
    const before = (ms: number) => new Date(now.getTime() - ms);
    const seenAt = await this.worker.seenAt(db);
    const isWorkerGone = isGone(seenAt, now);
    const countedAt = await this.worker.countedAt(db);
    // Without the customers that are being removed.
    const { customers, apps } = await this.customers.withApps(Scope.everything, {}, db);
    const customerIds = customers.map(({ id }) => id);
    const { dueSince } = await waitingEvents(sql, customerIds, {});
    const [failed] = await countDeadEvents(sql, { customerIds });

    // Nothing is sent for a paused customer, but its events go in the bell.
    const paused = new Set(customers.filter(({ pausedAt }) => pausedAt).map(({ id }) => id));
    const sending = apps.filter(({ customerId }) => !paused.has(customerId));
    const names = sending.map(({ app }) => app);
    // A queue takes one job of a customer at a time, for all its apps. As long
    // as its accounts are heard of, it moves: a server hangs, or there is much
    // to send.
    const heard = await this.accounts.heardSince(before(ACCOUNT_SILENT_MS), db);
    const lateIn = (channel: Channel) => {
      const moving = new Set(heard.filter((one) => one.channel === channel).map(({ customerId }) => customerId));
      const still = sending.filter(({ customerId }) => !moving.has(customerId)).map(({ app }) => app);
      return overdueSince(db, channel, still, before(SENDING_LATE_MS));
    };
    const unreadable = (await this.accounts.list(Scope.everything, db))
      .filter(({ state, usedBy }) => state === 'unreadable' && usedBy.some((app) => names.includes(app)))
      .map((account) => brokenSince(account))
      .sort();
    const isCountLate = !isWorkerGone && countedAt !== null && countedAt < before(COUNT_LATE_MS);
    const found = (what: string, since: Date | null): Finding => ({ what, isThere: since !== null, since });
    return [
      { what: 'No worker is there', isThere: isWorkerGone, since: seenAt },
      found('Events are not put in the bell', dueSince && dueSince < before(EVENT_LATE_MS) ? dueSince : null),
      found('Events failed for good', failed?.since ?? null),
      found('Pushes are not sent', await lateIn('push')),
      found('Daily emails are not sent', await lateIn('email')),
      found('Pushes were given up', await givenUpSince(db, 'push', names, before(GIVEN_UP_MS))),
      found('Daily emails were given up', await givenUpSince(db, 'email', names, before(GIVEN_UP_MS))),
      found('The secret of an account can not be opened', unreadable[0] ? new Date(unreadable[0]) : null),
      found('The numbers of the dashboard are not counted', isCountLate ? countedAt : null),
    ];
  }

  // Says it once when it starts and once when it ends.
  private note({ what, isThere, since }: Finding, detail?: string): void {
    if (isThere === this.problems.has(what)) return;
    if (isThere) {
      this.problems.add(what);
      const text = `${what}${since ? `, since ${since.toISOString()}` : ', and none ever was'}`;
      this.logger.error(detail ? `${text}: ${detail}` : text);
    } else {
      this.problems.delete(what);
      this.logger.log(`Over: ${what}`);
    }
  }
}
