import { Inject, Injectable, Logger } from '@nestjs/common';
import { AccountsService } from '../accounts/accounts.service.js';
import type { Channel } from '../admin/admin.contract.js';
import { Scope } from '../auth/scope.js';
import { isGone, WorkerStatus } from '../channel-status/worker-status.service.js';
import { errorText } from '../common/error-text.js';
import { CustomersService } from '../customers/customers.service.js';
import { DATABASE } from '../db/db.module.js';
import type { PostgresDatabase, Tx } from '../db/database.js';
import { countDeadEvents, waitingEvents } from '../jobs/jobs.module.js';
import { overdueSince } from '../statistics/waiting.js';

const MINUTE_MS = 60_000;
const EVENT_LATE_MS = 10 * MINUTE_MS;
const SENDING_LATE_MS = 30 * MINUTE_MS;
// An account that hangs or refuses is asked again at least every 16 minutes
// while something is due: it rests for 15 at most (rest.ts), and a try takes
// up to one. After twice that without a word from it, nobody asks it any more,
// and then the queue is what stands still.
const ACCOUNT_SILENT_MS = 30 * MINUTE_MS;
const DATABASE_MS = 5_000;
const KEPT_MS = 10_000;

const DATABASE_DOWN = 'The database does not answer';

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
      this.note({ what: DATABASE_DOWN, isThere: false, since: null });
      findings.forEach((finding) => this.note(finding));
      return findings.every(({ isThere }) => !isThere);
    } catch (error) {
      // Nobody knows about the others now, so they stay as they were.
      this.note({ what: DATABASE_DOWN, isThere: true, since: now }, errorText(error));
      return false;
    }
  }

  private async findings({ db, sql }: Tx, now: Date): Promise<Finding[]> {
    const before = (ms: number) => new Date(now.getTime() - ms);
    const seenAt = await this.worker.seenAt(db);
    // Without the customers that are being removed.
    const { customers, apps } = await this.customers.withApps(Scope.everything, {}, db);
    const customerIds = customers.map(({ id }) => id);
    const { dueSince } = await waitingEvents(sql, customerIds, {});
    const [failed] = await countDeadEvents(sql, { customerIds });

    // Nothing is sent for a paused customer, but its events go in the bell.
    const paused = new Set(customers.filter(({ pausedAt }) => pausedAt).map(({ id }) => id));
    const troubled = await this.accounts.failedSince(before(ACCOUNT_SILENT_MS), db);
    // A queue takes one job of a customer at a time, so an account that hangs
    // holds up all its apps.
    const lateIn = (channel: Channel) => {
      const own = new Set(troubled.filter((one) => one.channel === channel).map(({ customerId }) => customerId));
      const counted = apps.filter(({ customerId }) => !paused.has(customerId) && !own.has(customerId));
      const names = counted.map(({ app }) => app);
      return overdueSince(db, channel, names, before(SENDING_LATE_MS));
    };
    const found = (what: string, since: Date | null): Finding => ({ what, isThere: since !== null, since });
    return [
      { what: 'No worker is there', isThere: isGone(seenAt, now), since: seenAt },
      found('Events are not put in the bell', dueSince && dueSince < before(EVENT_LATE_MS) ? dueSince : null),
      found('Events failed for good', failed?.since ?? null),
      found('Pushes are not sent', await lateIn('push')),
      found('Daily emails are not sent', await lateIn('email')),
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
