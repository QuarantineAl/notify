import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { AccountsService } from '../accounts/accounts.service.js';
import type { Tx } from '../db/database.js';
import { BOSS, type Boss, DONE_JOB_SECONDS, PUSH } from '../jobs/jobs.module.js';
import { notTurnedOff } from '../preferences/turned-off.js';
import { MAX_MESSAGES } from './expo.js';

// One request to Expo: what to say, and the deliveries (phones) to say it to.
export interface PushJob {
  app: string;
  type: string;
  href: string;
  params: Record<string, unknown>;
  deliveryIds: string[];
}

export type PushedEvent = Omit<PushJob, 'deliveryIds'> & { eventId: string; tenant: string };

@Injectable()
export class PushQueue {
  constructor(
    @Inject(BOSS) private readonly boss: Boss,
    private readonly accounts: AccountsService,
  ) {}

  // Records a delivery for every phone of these people and queues the
  // sending, in the caller's transaction: a push is never without its
  // notification, and an event reaches a phone once. Nothing while the
  // app's pushes are off.
  async add({ db, sql: executor }: Tx, event: PushedEvent, recipients: readonly string[]): Promise<void> {
    if (!recipients.length) return;
    // On this transaction's connection: waiting for a second one while
    // holding the first could use up the pool.
    const push = await this.accounts.pushFor(event.app, db);
    if (push.state !== 'on') return;
    const group = { id: push.sender.customerId };
    const { eventId, app, tenant, type, href, params } = event;
    const people = sql.join(
      recipients.map((recipient) => sql`${recipient}`),
      sql`, `,
    );
    const { rows } = (await db.execute(sql`
      insert into deliveries (event_id, notification_id, app, tenant, recipient, channel, token)
      select ${eventId}::uuid, n.id, d.app, ${tenant}, d.recipient, 'push', d.token
      from devices d
      left join notifications n on n.event_id = ${eventId}::uuid and n.recipient = d.recipient
      where d.app = ${app} and d.recipient in (${people})
        and ${notTurnedOff('push', { app: sql`d.app`, tenant: sql`${tenant}`, recipient: sql`d.recipient`, type: sql`${type}` })}
      on conflict do nothing
      returning id`)) as unknown as { rows: { id: string }[] };
    for (let start = 0; start < rows.length; start += MAX_MESSAGES) {
      const job: PushJob = {
        app,
        type,
        href,
        params,
        deliveryIds: rows.slice(start, start + MAX_MESSAGES).map((row) => row.id),
      };
      await this.boss.send(PUSH, job, { db: executor, group, deleteAfterSeconds: DONE_JOB_SECONDS });
    }
  }
}
