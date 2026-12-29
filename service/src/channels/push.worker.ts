import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { ChannelStatus } from '../channel-status/channel-status.service.js';
import { errorText } from '../common/error-text.js';
import { failureOf } from '../common/failures.js';
import { and, eq, gt, inArray, isNotNull, isNull, lt, or, type SQL, sql } from 'drizzle-orm';
import type { Job, PgBoss } from 'pg-boss';
import { AppsService } from '../apps/apps.service.js';
import { pickLocale, render, type TemplatesByLocale } from '../apps/templates.js';
import type { Config } from '../config.js';
import { CONFIG, DATABASE } from '../db/db.module.js';
import type { Database } from '../db/database.js';
import { deliveries, devices, notifications } from '../db/schema.js';
import { BOSS, ONE_BY_ONE, PUSH, PUSH_DEAD, PUSH_RECEIPTS } from '../jobs/jobs.module.js';
import { SettingsService } from '../settings/settings.service.js';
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

// What a job sends with, and since when that is so.
interface Sender {
  expo: ExpoPush;
  settingsAt: Date;
}

type Outgoing = PushMessage & { deliveryId: string };

interface Outcome {
  id: string;
  status: 'sent' | 'delivered' | 'failed';
  error?: string;
  ticket?: string;
}

// Sends pushes and later asks Expo what became of them (ROLE worker or all).
// The access token can change at any time, so each job asks for it.
@Injectable()
export class PushWorker implements OnApplicationBootstrap {
  private readonly logger = new Logger('Push');
  // One for all jobs: Expo's limit is for them together.
  private readonly pace: Pace;

  constructor(
    @Inject(CONFIG) config: Config,
    @Inject(DATABASE) private readonly database: Database,
    @Inject(BOSS) private readonly boss: PgBoss,
    private readonly apps: AppsService,
    private readonly settings: SettingsService,
    private readonly status: ChannelStatus,
  ) {
    this.pace = new Pace(config.expo.perSecond);
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.boss.work<PushJob>(PUSH_DEAD, async (jobs: Job<PushJob>[]) => {
      for (const job of jobs) await this.giveUp(job.data);
    });
    await this.boss.work<PushJob>(PUSH, ONE_BY_ONE, async (jobs: Job<PushJob>[]) => {
      for (const job of jobs) await this.orWarn(`Push job ${job.id}`, () => this.send(job.data));
    });
    await this.boss.schedule(PUSH_RECEIPTS, '*/5 * * * *', null, { tz: 'UTC' });
    await this.boss.work(PUSH_RECEIPTS, () => this.orWarn('Reading receipts', () => this.checkReceipts()));
  }

  // pg-boss tries a failed job again without a word, so it is said here.
  private async orWarn(what: string, work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      this.logger.warn(`${what} failed: ${errorText(error)}`);
      throw error;
    }
  }

  // What to send with now, or null while pushes are off. A saved token that
  // can't be read counts as off.
  private async sender(): Promise<Sender | null> {
    const push = await this.settings.push();
    return push.state === 'on' ? { expo: new ExpoPush(push.value), settingsAt: push.settingsAt } : null;
  }

  // What Expo said of each message (null: accepted) says how the channel
  // does. One dead phone alone says nothing about it.
  private async report(settingsAt: Date, errors: (string | null)[]): Promise<void> {
    const down = errors.find((code) => code !== null && failureOf(code).channelDown);
    if (down) await this.status.failed('push', settingsAt, down);
    else if (errors.includes(null)) await this.status.worked('push', settingsAt);
  }

  // The retries ran out. The code of a failed try stays: it says why.
  private async giveUp({ app, type, deliveryIds }: PushJob): Promise<void> {
    const given = await this.database.db
      .update(deliveries)
      .set({ status: 'failed', error: sql`coalesce(${deliveries.error}, 'gave-up')`, updatedAt: sql`now()` })
      .where(and(inArray(deliveries.id, deliveryIds), eq(deliveries.status, 'pending')))
      .returning({ id: deliveries.id });
    if (given.length) this.logger.error(`Gave up on ${given.length} push(es) of ${type} for ${app}`);
  }

  // Safe to run again: only deliveries that still wait are sent (IDEM-05).
  async send(job: PushJob): Promise<void> {
    const waiting = and(inArray(deliveries.id, job.deliveryIds), eq(deliveries.status, 'pending'));
    const sender = await this.sender();
    if (sender) await this.sendWaiting(sender, job, waiting);
    // Whatever still waits is not to be sent: all of it when pushes were
    // switched off since.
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
      // What still waits is tried again. Until then, and if it never works,
      // the first reason is why.
      if (error instanceof ExpoError) {
        await this.database.db
          .update(deliveries)
          .set({ error: sql`coalesce(${deliveries.error}, ${error.code})`, updatedAt: sql`now()` })
          .where(waiting);
      }
      throw error;
    }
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
      // A 400 is about what is in the request, any other about the channel.
      if (error.status !== 400) await this.status.failed('push', sender.settingsAt, error.code);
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
      messages.map(({ deliveryId: id }, i) => {
        const ticket = tickets[i] as Ticket;
        return 'id' in ticket
          ? { id, status: 'sent', ticket: ticket.id }
          : { id, status: 'failed', error: ticket.error };
      }),
    );
    await this.report(
      sender.settingsAt,
      tickets.map((ticket) => ('id' in ticket ? null : ticket.error)),
    );
  }

  // Expo knows after about 15 minutes what Google and Apple said, and forgets
  // it after a day. One without a receipt is asked about again next time.
  async checkReceipts(): Promise<void> {
    const sender = await this.sender();
    if (!sender) return;
    let last: string | undefined;
    for (;;) {
      const sent = await this.database.db
        .select({ id: deliveries.id, ticket: deliveries.providerId, sentAt: deliveries.updatedAt })
        .from(deliveries)
        .where(
          and(
            eq(deliveries.status, 'sent'),
            lt(deliveries.updatedAt, sql`now() - interval '15 minutes'`),
            gt(deliveries.updatedAt, sql`now() - interval '24 hours'`),
            last ? gt(deliveries.id, last) : undefined,
          ),
        )
        .orderBy(deliveries.id)
        .limit(MAX_RECEIPTS);
      if (!sent.length) return;
      const receipts = await this.receipts(
        sender,
        sent.map((row) => row.ticket as string),
      );
      await this.save(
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
        sender.settingsAt,
        ofThisToken.flatMap(({ ticket }) => {
          const receipt = receipts.get(ticket as string);
          return receipt ? [receipt.error] : [];
        }),
      );
      if (sent.length < MAX_RECEIPTS) return;
      last = sent.at(-1)?.id;
    }
  }

  private async receipts({ expo, settingsAt }: Sender, tickets: string[]): Promise<Map<string, Receipt>> {
    try {
      return await expo.receipts(tickets);
    } catch (error) {
      if (error instanceof ExpoError) await this.status.failed('push', settingsAt, error.code);
      throw error;
    }
  }

  private async save(outcomes: Outcome[]): Promise<void> {
    if (!outcomes.length) return;
    const column = (pick: (outcome: Outcome) => string | null) => sql.param(outcomes.map(pick));
    const { db } = this.database;
    await db.execute(sql`
      update deliveries d
      set status = o.status, error = o.error, provider_id = coalesce(o.ticket, d.provider_id), updated_at = now()
      from unnest(
        ${column((o) => o.id)}::uuid[], ${column((o) => o.status)}::text[],
        ${column((o) => o.error ?? null)}::text[], ${column((o) => o.ticket ?? null)}::text[]
      ) as o (id, status, error, ticket)
      where d.id = o.id`);
    // On its own: if it fails, what was sent stays saved and isn't sent
    // again, and Expo reports the same phones the next time.
    const gone = outcomes.filter((outcome) => outcome.error === NOT_REGISTERED).map((outcome) => outcome.id);
    if (gone.length) {
      // Not a phone that has a new token, or came back, since the push.
      await db.execute(sql`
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
