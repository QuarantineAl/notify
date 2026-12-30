import { Inject, Injectable } from '@nestjs/common';
import { and, between, count, eq, inArray, lte, min, ne, sum } from 'drizzle-orm';
import { AccountsService } from '../accounts/accounts.service.js';
import type { AccountView, Channel, Counts, DashboardQuery, DashboardView, Problem } from '../admin/admin.contract.js';
import { AppsService } from '../apps/apps.service.js';
import type { Scope } from '../auth/scope.js';
import { BellStatus } from '../channel-status/bell-status.service.js';
import { WorkerStatus } from '../channel-status/worker-status.service.js';
import { knownCode } from '../common/failures.js';
import { NotifyError } from '../common/notify-error.js';
import { CustomersService } from '../customers/customers.service.js';
import { DATABASE } from '../db/db.module.js';
import type { Database } from '../db/database.js';
import { dailyCounts, deliveries, digests, idempotencyKeys } from '../db/schema.js';
import { FailedEvents } from '../events/failed-events.service.js';
import { waitingEvents } from '../jobs/jobs.module.js';
import { period } from './period.js';

const CHANNELS: Channel[] = ['push', 'email'];
// The worker says every minute that it is there.
const WORKER_GONE_MS = 5 * 60_000;

// What the outcomes in daily_counts mean on the page. A push is sent once
// Google or Apple took it (`delivered`). One that only Expo took (`sent`) is
// unanswered, for good if no receipt ever comes. An email is sent once the
// mail server took it.
const MEANING: Record<Channel, Record<string, keyof Counts>> = {
  push: { delivered: 'sent', failed: 'failed', skipped: 'skipped', sent: 'unanswered' },
  email: { sent: 'sent', failed: 'failed', skipped: 'skipped' },
};

// Of one day. `name`: the app, or with an app chosen the type.
interface Count {
  day: string;
  name: string;
  channel: string;
  outcome: string;
  number: number;
}

type BrokenAccount = AccountView & { customerId: string };

// What a row of the table is made of: the names its counts have, and its apps.
interface Group {
  key: string;
  name: string;
  names: string[];
  apps: string[];
}

// Everything the dashboard shows, in one answer, so that its parts can't
// disagree. Not cached: few people look, and the counts are small.
@Injectable()
export class DashboardService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly customers: CustomersService,
    private readonly apps: AppsService,
    private readonly accounts: AccountsService,
    private readonly bell: BellStatus,
    private readonly worker: WorkerStatus,
    private readonly failedEvents: FailedEvents,
  ) {}

  async view(scope: Scope, query: DashboardQuery, now = new Date()): Promise<DashboardView> {
    const { customers, apps: allApps, chosen: apps } = await this.customers.withApps(scope, query);
    const names = new Map(customers.map(({ id, name }) => [id, name]));
    const appNames = apps.map(({ app }) => app);

    // Read before the counts, so that it never says newer than they are.
    const countedAt = await this.worker.countedAt();
    const { from, to, beforeFrom } = period(query.days, now);
    const counts = await this.counts(appNames, query.app !== undefined, beforeFrom, to);
    const types = query.app ? await this.typesOf(query.app, query.type, counts, from) : [];

    const emailCounted = !query.type;
    const channels = CHANNELS.filter(
      (channel) => (!query.channel || channel === query.channel) && (channel !== 'email' || emailCounted),
    );
    const chosen = query.type ? counts.filter(({ name }) => name === query.type) : counts;
    const inPeriod = chosen.filter(({ day }) => day >= from);
    const before = chosen.filter(({ day }) => day < from);
    const byDay = groupBy(inPeriod, 'day');
    const { compared, ...totals } = totalsOf(inPeriod, before, to, channels);

    const broken = await this.brokenAccounts(scope, query, new Set(names.keys()));
    const bellFailures = await this.bell.failuresOf(appNames);
    const failingOf = (group: Group): (Channel | 'bell')[] => [
      ...CHANNELS.filter((channel) =>
        broken.some((account) => account.channel === channel && account.usedBy.some((app) => group.apps.includes(app))),
      ),
      ...(group.apps.some((app) => bellFailures.has(app)) ? (['bell'] as const) : []),
    ];

    // It starts where there is something to compare.
    const by = query.app ? 'type' : query.customer || customers.length === 1 ? 'app' : 'customer';
    const groups = groupsOf(by, query.type ? [query.type] : types, apps, names);
    return {
      countedAt: countedAt?.toISOString() ?? null,
      choices: {
        customers: customers.map(({ id, name }) => ({ id, name })),
        apps: allApps.map(({ app, customerId }) => ({ app, customerId })),
        types,
      },
      problems: [
        ...(await this.workerProblem(now)),
        ...broken.map((account) => problemOf(account, names)).sort((a, b) => a.since.localeCompare(b.since)),
        ...(await this.eventProblems(scope, query, names)),
      ],
      totals: {
        ...totals,
        compared: (await this.isCountedSince(appNames, beforeFrom)) ? compared : null,
        waiting: await this.waiting(apps, query),
      },
      charts: channels.map((channel) => ({
        channel,
        days: daysFrom(from, query.days).map((day) => {
          const { sent, failed } = add(byDay.get(day) ?? [], channel);
          return { day, sent, failed };
        }),
      })),
      emailCounted,
      table: { by, rows: rowsOf(by, groups, inPeriod, channels, failingOf) },
    };
  }

  // Both periods, and all types of a chosen app, for the filter.
  private async counts(apps: string[], byType: boolean, from: string, to: string): Promise<Count[]> {
    const name = byType ? dailyCounts.type : dailyCounts.app;
    const { day, channel, outcome } = dailyCounts;
    return this.database.db
      .select({ day, name, channel, outcome, number: sum(dailyCounts.number).mapWith(Number) })
      .from(dailyCounts)
      .where(and(inArray(dailyCounts.app, apps), between(day, from, to), ne(channel, 'event')))
      .groupBy(day, name, channel, outcome);
  }

  // Those the app has now, and those it had that have counts in the period. By
  // name. A chosen one with only older counts too, so that an address with it
  // still works when the period changes.
  private async typesOf(app: string, chosen: string | undefined, counts: Count[], from: string): Promise<string[]> {
    const types = new Set((await this.apps.channels(app)).map(({ type }) => type));
    // An email has none.
    for (const { day, name } of counts) if (name && day >= from) types.add(name);
    if (chosen && !types.has(chosen)) {
      const { db } = this.database;
      const old = await db
        .select({ type: dailyCounts.type })
        .from(dailyCounts)
        .where(and(eq(dailyCounts.app, app), eq(dailyCounts.type, chosen)))
        .limit(1);
      if (!old.length) throw new NotifyError('not-found', 'not-found', 'There is no such type');
      types.add(chosen);
    }
    return [...types].sort();
  }

  // Whether these apps were counted that far back, whatever the type and
  // channel: a type that began later really had 0 before.
  private async isCountedSince(apps: string[], day: string): Promise<boolean> {
    const rows = await this.database.db
      .select({ day: dailyCounts.day })
      .from(dailyCounts)
      .where(and(inArray(dailyCounts.app, apps), lte(dailyCounts.day, day)))
      .limit(1);
    return rows.length > 0;
  }

  // What people don't have yet, now: events that are not in the bell yet,
  // pushes and daily emails. An event is of no channel, and an email of no type.
  private async waiting(
    apps: { app: string; customerId: string }[],
    { app, channel, type }: DashboardQuery,
  ): Promise<DashboardView['totals']['waiting']> {
    const names = apps.map((one) => one.app);
    const { db } = this.database;
    const parts: { number: number; oldestSince: Date | null }[] = [];
    if (!channel) {
      const customerIds = [...new Set(apps.map(({ customerId }) => customerId))];
      parts.push(await this.database.transaction(({ sql }) => waitingEvents(sql, customerIds, { app, type })));
    }
    if (channel !== 'email') {
      const pushes = db
        .select({ number: count(), oldestSince: min(deliveries.createdAt) })
        .from(deliveries)
        .where(and(inArray(deliveries.app, names), eq(deliveries.status, 'pending')))
        .$dynamic();
      // Only the event knows its type.
      const ofType = and(eq(idempotencyKeys.id, deliveries.eventId), eq(idempotencyKeys.type, type ?? ''));
      parts.push(...(await (type ? pushes.innerJoin(idempotencyKeys, ofType) : pushes)));
    }
    if (channel !== 'push' && !type) {
      parts.push(
        ...(await db
          .select({ number: count(), oldestSince: min(digests.createdAt) })
          .from(digests)
          .where(and(inArray(digests.app, names), eq(digests.status, 'pending')))),
      );
    }
    const since = parts.flatMap(({ oldestSince }) => oldestSince?.toISOString() ?? []).sort();
    return { number: parts.reduce((total, { number }) => total + number, 0), oldestSince: since[0] ?? null };
  }

  private async brokenAccounts(
    scope: Scope,
    { customer, app, channel }: DashboardQuery,
    customers: Set<string>,
  ): Promise<BrokenAccount[]> {
    return (await this.accounts.list(scope)).filter(
      (account) =>
        (account.state === 'failing' || account.state === 'unreadable') &&
        customers.has(account.customerId) &&
        (!customer || account.customerId === customer) &&
        (!app || account.usedBy.includes(app)) &&
        (!channel || account.channel === channel),
    );
  }

  // Events that failed for good. They are missing in the bell and on phones, so
  // whoever looks at email only doesn't see them.
  private async eventProblems(
    scope: Scope,
    { customer, app, channel, type }: DashboardQuery,
    names: Map<string, string>,
  ): Promise<Problem[]> {
    if (channel === 'email') return [];
    const failed = await this.failedEvents.summary(scope, { customer, app, type });
    return failed.flatMap(({ customerId, number, since }) => {
      const customerName = names.get(customerId);
      // One can have been added in between.
      if (customerName === undefined) return [];
      return [{ kind: 'events' as const, customerId, customerName, number, since: since.toISOString() }];
    });
  }

  private async workerProblem(now: Date): Promise<Problem[]> {
    const seenAt = await this.worker.seenAt();
    if (seenAt && now.getTime() - seenAt.getTime() <= WORKER_GONE_MS) return [];
    return [{ kind: 'worker', seenAt: seenAt?.toISOString() ?? null }];
  }
}

// The rows of the table, by name.
function groupsOf(
  by: DashboardView['table']['by'],
  types: string[],
  apps: { app: string; customerId: string }[],
  customers: Map<string, string>,
): Group[] {
  switch (by) {
    case 'type':
      // A type has no account, so nothing of it can fail.
      return types.map((type) => ({ key: type, name: type, names: [type], apps: [] }));
    case 'app':
      return apps.map(({ app }) => ({ key: app, name: app, names: [app], apps: [app] }));
    case 'customer':
      return [...customers].flatMap(([id, name]) => {
        const own = apps.filter(({ customerId }) => customerId === id).map(({ app }) => app);
        return own.length ? [{ key: id, name, names: own, apps: own }] : [];
      });
  }
}

// `before`: of as many days before the period. `today` is not over, so it is
// left out of the comparison. `channels`: those that the filters leave in.
function totalsOf(inPeriod: Count[], before: Count[], today: string, channels: Channel[]) {
  const all = channels.map((channel) => add(inPeriod, channel));
  const total = (what: keyof Counts) => all.reduce((sum, counts) => sum + counts[what], 0);
  const full = inPeriod.filter(({ day }) => day < today);
  const compare = (number: (list: Count[]) => number): [number, number] => [number(full), number(before)];
  return {
    sent: total('sent'),
    failed: total('failed'),
    unanswered: total('unanswered'),
    lines: bellSum(inPeriod, 'lines'),
    read: bellSum(inPeriod, 'read'),
    compared: {
      sent: compare((list) => channels.reduce((sum, channel) => sum + add(list, channel).sent, 0)),
      lines: compare((list) => bellSum(list, 'lines')),
      read: compare((list) => bellSum(list, 'read')),
    },
  };
}

// Most sent first. The groups are in order by name, and sorting keeps that.
function rowsOf(
  by: DashboardView['table']['by'],
  groups: Group[],
  inPeriod: Count[],
  channels: Channel[],
  failingOf: (group: Group) => (Channel | 'bell')[],
): DashboardView['table']['rows'] {
  const byName = groupBy(inPeriod, 'name');
  const countsOf = (list: Count[], channel: Channel) => add(channels.includes(channel) ? list : [], channel);
  const sentOf = (row: DashboardView['table']['rows'][number]) => row.push.sent + (row.email?.sent ?? 0);
  return groups
    .map((group) => {
      const own = group.names.flatMap((name) => byName.get(name) ?? []);
      return {
        key: group.key,
        name: group.name,
        push: countsOf(own, 'push'),
        email: by === 'type' ? null : countsOf(own, 'email'),
        failing: failingOf(group),
      };
    })
    .sort((a, b) => sentOf(b) - sentOf(a));
}

function add(list: Count[], channel: Channel): Counts {
  const counts: Counts = { sent: 0, failed: 0, skipped: 0, unanswered: 0 };
  for (const one of list) {
    const meaning = one.channel === channel && MEANING[channel][one.outcome];
    if (meaning) counts[meaning] += one.number;
  }
  return counts;
}

function bellSum(list: Count[], outcome: 'lines' | 'read'): number {
  return list.reduce((total, one) => total + (one.channel === 'bell' && one.outcome === outcome ? one.number : 0), 0);
}

function groupBy(list: Count[], field: 'day' | 'name'): Map<string, Count[]> {
  const groups = new Map<string, Count[]>();
  for (const one of list) {
    const group = groups.get(one[field]);
    if (group) group.push(one);
    else groups.set(one[field], [one]);
  }
  return groups;
}

function daysFrom(from: string, days: number): string[] {
  const start = new Date(`${from}T00:00:00Z`);
  return Array.from({ length: days }, (_, i) =>
    new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() + i)).toISOString().slice(0, 10),
  );
}

function problemOf(account: BrokenAccount, names: Map<string, string>): Problem & { kind: 'account' } {
  const { id, name, customerId, channel, state, failure, lastSuccessAt, changedAt, usedBy } = account;
  return {
    kind: 'account',
    customerId,
    customerName: names.get(customerId)!,
    accountId: id,
    accountName: name,
    channel,
    code: state === 'unreadable' ? 'unreadable' : knownCode(failure?.code ?? ''),
    // Nobody keeps since when a secret can't be opened. It could when the
    // account last worked, or else when it was saved.
    since: failure?.since ?? lastSuccessAt ?? changedAt,
    apps: usedBy,
  };
}
