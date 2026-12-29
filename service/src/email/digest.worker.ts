import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { errorText } from '../common/error-text.js';
import { and, desc, eq, gt, isNull, lte, sql } from 'drizzle-orm';
import type { Job, PgBoss } from 'pg-boss';
import { AppsService } from '../apps/apps.service.js';
import { pickLocale, render } from '../apps/templates.js';
import { ChannelStatus } from '../channel-status/channel-status.service.js';
import type { Config } from '../config.js';
import { CONFIG, DATABASE } from '../db/db.module.js';
import type { Database } from '../db/database.js';
import { digests, emailAddresses, notifications } from '../db/schema.js';
import { BOSS, DIGEST, DIGEST_DEAD, DIGEST_SWEEP, DONE_JOB_SECONDS, ONE_BY_ONE } from '../jobs/jobs.module.js';
import { notTurnedOff } from '../preferences/turned-off.js';
import { SettingsService } from '../settings/settings.service.js';
import { type DigestLine, digestTexts, writeDigest } from './digest.js';
import { Smtp, SmtpError } from './smtp.js';
import { unsubscribeToken } from './unsubscribe-token.js';

// Tuned with real use (design, Decided 4).
const WAIT_HOURS = 4;
const EVERY_HOURS = 24;
// Older than this is no longer news, for example after emails were off.
const STALE_DAYS = 7;
const MAX_LINES = 20;
const BATCH = 500;

interface DigestJob {
  digestId: string;
}

// Once a day at most, emails a person what they have not read (ROLE worker
// or all). The mail account can change at any time, so each job asks for it.
@Injectable()
export class DigestWorker implements OnApplicationBootstrap {
  private readonly logger = new Logger('Digest');

  constructor(
    @Inject(CONFIG) private readonly config: Config,
    @Inject(DATABASE) private readonly database: Database,
    @Inject(BOSS) private readonly boss: PgBoss,
    private readonly apps: AppsService,
    private readonly settings: SettingsService,
    private readonly status: ChannelStatus,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.boss.work<DigestJob>(DIGEST_DEAD, async (jobs: Job<DigestJob>[]) => {
      for (const { data } of jobs) await this.giveUp(data.digestId);
    });
    await this.boss.work<DigestJob>(DIGEST, ONE_BY_ONE, async (jobs: Job<DigestJob>[]) => {
      for (const { data } of jobs) await this.orWarn(`Digest ${data.digestId}`, () => this.send(data.digestId));
    });
    await this.boss.schedule(DIGEST_SWEEP, '*/15 * * * *', null, { tz: 'UTC' });
    await this.boss.work(DIGEST_SWEEP, () => this.orWarn('Looking for digests to send', () => this.sweep()));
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

  // What to send with now, or null while emails are off. A saved account that
  // can't be read counts as off.
  private async sender(): Promise<{
    smtp: Smtp;
    links: NonNullable<Config['mailLinks']>;
    settingsAt: Date;
  } | null> {
    const mail = await this.settings.mail();
    const links = this.config.mailLinks;
    if (mail.state !== 'on' || !links) return null;
    return { smtp: new Smtp(mail.value, links.publicUrl), links, settingsAt: mail.settingsAt };
  }

  // Finds everyone with something unread long enough, and queues one email
  // each. Marking the person and queueing are one transaction, and the mark
  // is checked again under the row's lock: two sweeps make one digest. While
  // emails are off nobody is marked, so nothing is missed.
  async sweep(): Promise<void> {
    if (!(await this.sender())) return;
    for (;;) {
      const made = await this.database.transaction(async ({ db, sql: executor }) => {
        const { rows } = (await db.execute(sql`
          with due as (
            select a.app, a.tenant, a.recipient, a.digest_seq as after_seq, max(n.seq) as upto_seq
            from email_addresses a
            join apps on apps.app = a.app and apps.email is not null
            join notifications n on n.app = a.app and n.tenant = a.tenant and n.recipient = a.recipient
            where n.digest and n.read_at is null and n.seq > a.digest_seq
              and n.unread_since < now() - make_interval(hours => ${WAIT_HOURS})
              and n.updated_at > now() - make_interval(days => ${STALE_DAYS})
              and (a.digest_at is null or a.digest_at < now() - make_interval(hours => ${EVERY_HOURS}))
              and ${notTurnedOff('email', { app: sql`a.app`, tenant: sql`a.tenant`, recipient: sql`a.recipient`, type: sql`n.type` })}
            group by a.app, a.tenant, a.recipient
            order by a.app, a.tenant, a.recipient
            limit ${BATCH}
          ), marked as (
            update email_addresses a
            set digest_at = now(), digest_seq = due.upto_seq
            from due
            where a.app = due.app and a.tenant = due.tenant and a.recipient = due.recipient
              and a.digest_seq = due.after_seq
            returning a.app, a.tenant, a.recipient, due.after_seq, due.upto_seq
          )
          insert into digests (app, tenant, recipient, after_seq, upto_seq)
          select app, tenant, recipient, after_seq, upto_seq from marked
          returning id`)) as unknown as { rows: { id: string }[] };
        for (const { id } of rows) {
          const job: DigestJob = { digestId: id };
          await this.boss.send(DIGEST, job, { db: executor, deleteAfterSeconds: DONE_JOB_SECONDS });
        }
        return rows.length;
      });
      if (made) this.logger.log(`${made} digests to send`);
      if (made < BATCH) return;
    }
  }

  // Everything is asked now, not when it was queued: since then the person
  // may have read it, turned emails off or left. Safe to run again: only one
  // that still waits is sent (IDEM-05).
  async send(digestId: string): Promise<void> {
    const { db } = this.database;
    const [digest] = await db
      .select()
      .from(digests)
      .where(and(eq(digests.id, digestId), eq(digests.status, 'pending')));
    if (!digest) return;
    const sender = await this.sender();
    // Switched off since the sweep.
    if (!sender) return this.endUnsaid(digestId, 'skipped');
    const { app, tenant, recipient } = digest;
    const [address] = await db
      .select({ email: emailAddresses.email, locale: emailAddresses.locale })
      .from(emailAddresses)
      .where(
        and(eq(emailAddresses.app, app), eq(emailAddresses.tenant, tenant), eq(emailAddresses.recipient, recipient)),
      );
    const email = await this.apps.email(app);
    const lines = address && email ? await this.lines(digest, address.locale) : [];
    if (!address || !email || !lines.length) return this.save(digestId, 'skipped');

    const { defaultLocale } = await this.apps.textsFor(app, []);
    const token = unsubscribeToken({ app, tenant, sub: recipient }, sender.links.unsubscribeSecret);
    const unsubscribeUrl = `${sender.links.publicUrl}/v1/unsubscribe?t=${token}`;
    try {
      await sender.smtp.send({
        id: digestId,
        fromName: email.name,
        to: address.email,
        ...writeDigest(email, digestTexts(email, address.locale ?? undefined, defaultLocale), lines, unsubscribeUrl),
        unsubscribeUrl,
      });
    } catch (error) {
      if (!(error instanceof SmtpError)) throw error;
      if (error.code !== 'no-such-address') {
        // It is tried again. Until then, and if it never works, the first
        // reason is why.
        await db
          .update(digests)
          .set({ error: sql`coalesce(${digests.error}, ${error.code})`, updatedAt: sql`now()` })
          .where(and(eq(digests.id, digestId), eq(digests.status, 'pending')));
        await this.status.failed('email', sender.settingsAt, error.code);
        throw error;
      }
      // Writing to it every day would make us look like spam. It is learned
      // again at the person's next visit.
      await db
        .delete(emailAddresses)
        .where(
          and(
            eq(emailAddresses.app, app),
            eq(emailAddresses.tenant, tenant),
            eq(emailAddresses.recipient, recipient),
            eq(emailAddresses.email, address.email),
          ),
        );
      this.logger.warn(`Digest ${digestId}: no such address`);
      return this.save(digestId, 'failed', error.code);
    }
    await this.save(digestId, 'sent');
    await this.status.worked('email', sender.settingsAt);
  }

  // The newest unread ones of this digest, as the bell shows them.
  private async lines(digest: typeof digests.$inferSelect, locale: string | null): Promise<DigestLine[]> {
    const rows = await this.database.db
      .select({ type: notifications.type, href: notifications.href, params: notifications.params })
      .from(notifications)
      .where(
        and(
          eq(notifications.app, digest.app),
          eq(notifications.tenant, digest.tenant),
          eq(notifications.recipient, digest.recipient),
          eq(notifications.digest, true),
          isNull(notifications.readAt),
          gt(notifications.seq, digest.afterSeq),
          lte(notifications.seq, digest.uptoSeq),
          sql`${notifications.updatedAt} > now() - make_interval(days => ${STALE_DAYS})`,
          notTurnedOff('email', {
            app: sql`${notifications.app}`,
            tenant: sql`${notifications.tenant}`,
            recipient: sql`${notifications.recipient}`,
            type: sql`${notifications.type}`,
          }),
        ),
      )
      .orderBy(desc(notifications.seq))
      .limit(MAX_LINES);
    const { defaultLocale, types } = await this.apps.textsFor(
      digest.app,
      rows.map((row) => row.type),
    );
    return rows.flatMap(({ type, href, params }) => {
      const templates = types.get(type)?.templates;
      const texts = templates?.[pickLocale(Object.keys(templates), locale ?? undefined, defaultLocale)]?.inApp;
      return texts ? [{ title: render(texts.title, params), href }] : [];
    });
  }

  private async save(id: string, status: 'sent' | 'failed' | 'skipped', error: string | null = null): Promise<void> {
    await this.database.db
      .update(digests)
      .set({ status, error, updatedAt: sql`now()` })
      .where(and(eq(digests.id, id), eq(digests.status, 'pending')));
  }

  // The retries ran out: the mail server was down for hours.
  async giveUp(digestId: string): Promise<void> {
    await this.endUnsaid(digestId, 'failed');
    this.logger.error(`Gave up on digest ${digestId}`);
  }

  // Ends a digest that was never sent, and gives the person's mark back, so
  // that a later one says it: tomorrow's after a failure, which keeps its
  // code. When emails were off (skipped), the 24 hours are given back too.
  // If the mail server took the mail but its answer was lost, the news can be
  // sent twice; losing it would be worse.
  private async endUnsaid(digestId: string, status: 'failed' | 'skipped'): Promise<void> {
    await this.database.transaction(async ({ db }) => {
      const [digest] = await db
        .update(digests)
        .set({
          status,
          error: status === 'failed' ? sql`coalesce(${digests.error}, 'gave-up')` : null,
          updatedAt: sql`now()`,
        })
        .where(and(eq(digests.id, digestId), eq(digests.status, 'pending')))
        .returning();
      if (!digest) return;
      await db
        .update(emailAddresses)
        .set({ digestSeq: digest.afterSeq, ...(status === 'skipped' && { digestAt: null }) })
        .where(
          and(
            eq(emailAddresses.app, digest.app),
            eq(emailAddresses.tenant, digest.tenant),
            eq(emailAddresses.recipient, digest.recipient),
            eq(emailAddresses.digestSeq, digest.uptoSeq),
          ),
        );
    });
  }
}
