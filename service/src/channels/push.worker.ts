import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { AccountsService, type SenderState } from '../accounts/accounts.service.js';
import { AccountStatus } from '../channel-status/account-status.service.js';
import { AccountResting } from '../channel-status/rest.js';
import { failureOf, GAVE_UP } from '../common/failures.js';
import { and, eq, gt, inArray, isNotNull, isNull, lt, or, type SQL, sql } from 'drizzle-orm';
import type { Job } from 'pg-boss';
import { AppsService } from '../apps/apps.service.js';
import { pickLocale, render, type TemplatesByLocale } from '../apps/templates.js';
import type { Config, PushConfig } from '../config.js';
import { CONFIG, DATABASE } from '../db/db.module.js';
import type { Database } from '../db/database.js';
import { deliveries, devices, notifications } from '../db/schema.js';
import { BOSS, type Boss, ONE_PER_CUSTOMER, PUSH, PUSH_DEAD, PUSH_RECEIPTS } from '../jobs/jobs.module.js';
import { forEach } from '../jobs/for-each.js';
import { orWarn } from '../jobs/or-warn.js';
import { lostOnes } from '../statistics/waiting.js';
import {
  ExpoError,
  ExpoPush,
  MAX_RECEIPTS,
  NOT_REGISTERED,
  type PushMessage,
  type Receipt,
  type Ticket,
} from './expo.js';
import { Pace } from './pace.js';
import type { PushJob } from './push-queue.js';

// The account a job sends with, and since when it is as it is.
interface Sender {
  expo: ExpoPush;
  accountId: string;
  settingsAt: Date;
}

const RECEIPT_DUE = and(
  eq(deliveries.status, 'sent'),
  lt(deliveries.updatedAt, sql`now() - interval '15 minutes'`),
  gt(deliveries.updatedAt, sql`now() - interval '24 hours'`),
);

type Outgoing = PushMessage & { deliveryId: string };

interface Outcome {
  id: string;
  status: 'sent' | 'delivered' | 'failed';
  error?: string;
  ticket?: string;
}

// Sends pushes and later asks Expo what became of them (ROLE worker or all).
// An app's account can change at any time, so each job asks for it.
@Injectable()
export class PushWorker implements OnApplicationBootstrap {
  private readonly logger = new Logger('Push');
  // One for all jobs: Expo's limit is for them together.
  private readonly pace: Pace;

  constructor(
    @Inject(CONFIG) config: Config,
    @Inject(DATABASE) private readonly database: Database,
    @Inject(BOSS) private readonly boss: Boss,
    private readonly apps: AppsService,
    private readonly accounts: AccountsService,
    private readonly status: AccountStatus,
  ) {
    this.pace = new Pace(config.expo.perSecond);
  }

  async onApplicationBootstrap(): Promise<void> {
    // Until it is empty, and not one job at each look.
    await this.boss.work<PushJob>(PUSH_DEAD, { burstWhenBatchFull: true }, async (jobs: Job<PushJob>[]) => {
      for (const job of jobs) await this.giveUp(job.data);
    });
    await this.boss.work<PushJob>(PUSH, ONE_PER_CUSTOMER, async (jobs: Job<PushJob>[]) => {
      for (const job of jobs) await orWarn(this.logger, `Push job ${job.id}`, () => this.send(job.data));
    });
    await this.boss.schedule(PUSH_RECEIPTS, '*/5 * * * *', null, { tz: 'UTC' });
    await this.boss.work(PUSH_RECEIPTS, () => orWarn(this.logger, 'Reading receipts', () => this.checkReceipts()));
  }

  // What Expo said of each message (null: accepted) says how the account
  // does. One dead phone alone says nothing about it.
  private async report({ accountId, settingsAt }: Sender, errors: (string | null)[]): Promise<void> {
    const down = errors.find((code) => code !== null && failureOf(code).channelDown);
    if (down) await this.status.failed(accountId, settingsAt, down);
    else if (errors.includes(null)) await this.status.worked(accountId, settingsAt);
  }

  // The retries ran out. The code of a failed try stays: it says why.
  private async giveUp({ app, type, deliveryIds }: PushJob): Promise<void> {
    const given = await this.endAsFailed(deliveryIds);
    if (given) this.logger.error(`Gave up on ${given} push(es) of ${type} for ${app}`);
  }

  // Those that have no job any more. For the nightly clean-up.
  async giveUpLost(): Promise<void> {
    for (;;) {
      const ids = await lostOnes(this.database.db, 'push');
      if (!ids.length) return;
      await this.endAsFailed(ids);
      this.logger.error(`Gave up on ${ids.length} push(es) without a job`);
    }
  }

  private async endAsFailed(ids: string[]): Promise<number> {
    const ended = await this.database.db
      .update(deliveries)
      .set({ status: 'failed', error: sql`coalesce(${deliveries.error}, ${GAVE_UP})`, updatedAt: sql`now()` })
      .where(and(inArray(deliveries.id, ids), eq(deliveries.status, 'pending')))
      .returning({ id: deliveries.id });
    return ended.length;
  }

  // Safe to run again: only deliveries that still wait are sent (IDEM-05).
  async send(job: PushJob): Promise<void> {
    const waiting = and(inArray(deliveries.id, job.deliveryIds), eq(deliveries.status, 'pending'));
    const sender = senderOf(await this.accounts.pushFor(job.app));
    if (sender) {
      const restReason = await this.status.restReason(sender.accountId, sender.settingsAt);
      if (restReason) {
        await this.saveReason(waiting, restReason);
        throw new AccountResting(sender.accountId, restReason);
      }
      await this.sendWaiting(sender, job, waiting);
    }
    // Whatever still waits is not to be sent: all of it when the app's
    // pushes were switched off since.
    await this.database.db
      .update(deliveries)
      .set({ status: 'skipped', error: null, updatedAt: sql`now()` })
      .where(waiting);
  }

  private async sendWaiting(sender: Sender, job: PushJob, waiting: SQL | undefined): Promise<void> {
    const { defaultLocale, types } = await this.apps.textsFor(job.app, [job.type]);
    const templates = types.get(job.type)?.templates ?? {};
    if (!Object.values(templates).some((texts) => texts.push)) {
      this.logger.warn(`${job.type} of ${job.app} allows push but has no push text: nothing is sent`);
    }
    // Asked now, not when it was queued: since then the phone may have a new
    // owner, the notification may be gone or show a newer event (which has
    // its own push), or this one waited so long that it is old.
    const phones = await this.database.db
      .select({
        deliveryId: deliveries.id,
        token: deliveries.token,
        notificationId: deliveries.notificationId,
        eventId: deliveries.eventId,
        locale: devices.locale,
      })
      .from(deliveries)
      .innerJoin(
        devices,
        and(
          eq(devices.app, deliveries.app),
          eq(devices.token, deliveries.token),
          eq(devices.recipient, deliveries.recipient),
        ),
      )
      .leftJoin(
        notifications,
        and(eq(notifications.id, deliveries.notificationId), eq(notifications.eventId, deliveries.eventId)),
      )
      .where(
        and(
          waiting,
          gt(deliveries.createdAt, sql`now() - interval '1 hour'`),
          or(isNull(deliveries.notificationId), isNotNull(notifications.id)),
        ),
      );

    const messages = phones.flatMap(({ locale, eventId, ...phone }): Outgoing[] => {
      const text = pushText(templates, job.params, locale ?? undefined, defaultLocale);
      return text ? [{ ...phone, ...text, href: job.href, replaces: phone.notificationId ?? eventId }] : [];
    });
    if (!messages.length) return;
    try {
      await this.deliver(sender, job.app, messages);
    } catch (error) {
      if (error instanceof ExpoError) await this.saveReason(waiting, error.code);
      throw error;
    }
  }

  // Why they did not go out. What still waits is tried again. Until then, and
  // if it never works, the first reason is why.
  private async saveReason(waiting: SQL | undefined, code: string): Promise<void> {
    await this.database.db
      .update(deliveries)
      .set({ error: code, updatedAt: sql`now()` })
      .where(and(waiting, isNull(deliveries.error)));
  }

  // Each answer is saved before the next request, so a retry sends only what
  // is left.
  private async deliver(sender: Sender, app: string, messages: Outgoing[]): Promise<void> {
    let tickets: Ticket[];
    await this.pace.take(app, messages.length);
    try {
      tickets = await sender.expo.send(messages);
    } catch (error) {
      if (!(error instanceof ExpoError)) throw error;
      if (error.channelDown) await this.status.failed(sender.accountId, sender.settingsAt, error.code, error);
      if (error.retry) throw error;
      // One bad token (of another Expo project, say) makes Expo refuse
      // everybody's message. Halving finds it, and the others go out.
      if (error.status === 400 && messages.length > 1) {
        const half = Math.ceil(messages.length / 2);
        await this.deliver(sender, app, messages.slice(0, half));
        await this.deliver(sender, app, messages.slice(half));
        return;
      }
      tickets = messages.map(() => ({ error: error.code }));
    }
    await this.save(
      sender,
      messages.map(({ deliveryId: id }, i) => {
        const ticket = tickets[i] as Ticket;
        return 'id' in ticket
          ? { id, status: 'sent', ticket: ticket.id }
          : { id, status: 'failed', error: ticket.error };
      }),
    );
    await this.report(
      sender,
      tickets.map((ticket) => ('id' in ticket ? null : ticket.error)),
    );
  }

  // Expo knows after about 15 minutes what Google and Apple said, and forgets
  // it after a day. Each account is asked for what was sent with it, whatever
  // its apps send with now. One without a receipt is asked about again next
  // time, and so are all of an account that rests or whose secret can't be
  // opened.
  async checkReceipts(): Promise<void> {
    const due = await this.database.db.selectDistinct({ id: deliveries.accountId }).from(deliveries).where(RECEIPT_DUE);
    await forEach(
      this.logger,
      due.flatMap(({ id }) => id ?? []),
      (id) => `Reading the receipts of account ${id}`,
      async (id) => {
        const sender = senderOf(await this.accounts.pushOf(id));
        if (!sender || (await this.status.restReason(id, sender.settingsAt))) return;
        await this.checkReceiptsOf(sender);
      },
    );
  }

  private async checkReceiptsOf(sender: Sender): Promise<void> {
    let last: string | undefined;
    for (;;) {
      const sent = await this.database.db
        .select({ id: deliveries.id, ticket: deliveries.providerId, sentAt: deliveries.updatedAt })
        .from(deliveries)
        .where(and(RECEIPT_DUE, eq(deliveries.accountId, sender.accountId), last ? gt(deliveries.id, last) : undefined))
        .orderBy(deliveries.id)
        .limit(MAX_RECEIPTS);
      if (!sent.length) return;
      const receipts = await this.receipts(
        sender,
        sent.map((row) => row.ticket as string),
      );
      await this.save(
        sender,
        sent.flatMap(({ id, ticket }): Outcome[] => {
          const receipt = receipts.get(ticket as string);
          if (!receipt) return [];
          return [receipt.error ? { id, status: 'failed', error: receipt.error } : { id, status: 'delivered' }];
        }),
      );
      // A push from before the last change went out with another token. One
      // whose job started before the change and ended after it still counts.
      const ofThisToken = sent.filter(({ sentAt }) => sentAt >= sender.settingsAt);
      await this.report(
        sender,
        ofThisToken.flatMap(({ ticket }) => {
          const receipt = receipts.get(ticket as string);
          return receipt ? [receipt.error] : [];
        }),
      );
      if (sent.length < MAX_RECEIPTS) return;
      last = sent.at(-1)?.id;
    }
  }

  private async receipts({ expo, accountId, settingsAt }: Sender, tickets: string[]): Promise<Map<string, Receipt>> {
    try {
      return await expo.receipts(tickets);
    } catch (error) {
      if (error instanceof ExpoError && error.channelDown) {
        await this.status.failed(accountId, settingsAt, error.code, error);
      }
      throw error;
    }
  }

  // `sender`: what was sent or asked with. Its account may be gone by now, or
  // just being removed. A push that went out must never look unsent for that:
  // it would be sent again.
  private async save({ accountId }: Sender, outcomes: Outcome[]): Promise<void> {
    if (!outcomes.length) return;
    const column = (pick: (outcome: Outcome) => string | null) => sql.param(outcomes.map(pick));
    await this.database.transaction(async ({ db }) => {
      const account = (await this.accounts.keep(db, accountId)) ? accountId : null;
      await db.execute(sql`
        update deliveries d
        set status = o.status, error = o.error, provider_id = coalesce(o.ticket, d.provider_id),
          account_id = ${account}::uuid, updated_at = now()
        from unnest(
          ${column((o) => o.id)}::uuid[], ${column((o) => o.status)}::text[],
          ${column((o) => o.error ?? null)}::text[], ${column((o) => o.ticket ?? null)}::text[]
        ) as o (id, status, error, ticket)
        where d.id = o.id`);
    });
    // On its own: if it fails, what was sent stays saved and isn't sent
    // again, and Expo reports the same phones the next time.
    const gone = outcomes.filter((outcome) => outcome.error === NOT_REGISTERED).map((outcome) => outcome.id);
    if (gone.length) {
      // Not a phone that has a new token, or came back, since the push.
      await this.database.db.execute(sql`
        delete from devices using deliveries d
        where d.id = any(${sql.param(gone)}::uuid[])
          and devices.app = d.app and devices.token = d.token and devices.last_seen_at <= d.created_at`);
    }
    const failed = outcomes.filter((outcome) => outcome.status === 'failed');
    if (failed.length) {
      const codes = [...new Set(failed.map((outcome) => outcome.error))].join(', ');
      this.logger.warn(`${failed.length} of ${outcomes.length} pushes failed: ${codes}`);
    }
  }
}

// Null when there is nothing to send with, whatever the reason.
function senderOf(push: SenderState<PushConfig>): Sender | null {
  if (push.state !== 'on') return null;
  const { accountId, settingsAt, value } = push.sender;
  return { expo: new ExpoPush(value), accountId, settingsAt };
}

// In the phone's language, among those the type has a push text for.
function pushText(
  templates: TemplatesByLocale,
  params: Record<string, unknown>,
  asked: string | undefined,
  fallback: string,
): { title: string; body?: string } | null {
  const locales = Object.keys(templates).filter((locale) => templates[locale]?.push);
  const text = templates[pickLocale(locales, asked, fallback)]?.push;
  return text ? { title: render(text.title, params), body: text.body && render(text.body, params) } : null;
}
