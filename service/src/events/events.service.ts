import { Inject, Injectable } from '@nestjs/common';
import { AppsService } from '../apps/apps.service.js';
import { paramsValidator } from '../apps/params-schema.js';
import { NotifyError } from '../common/notify-error.js';
import { DATABASE } from '../db/db.module.js';
import type { Database } from '../db/database.js';
import { idempotencyKeys } from '../db/schema.js';
import { BOSS, type Boss, DONE_JOB_SECONDS, FAN_OUT } from '../jobs/jobs.module.js';
import type { PostEvent } from './events.contract.js';
import type { FanOutJob } from './fan-out.js';

export interface Accepted {
  eventId: string | null;
  duplicate: boolean;
}

@Injectable()
export class EventsService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(BOSS) private readonly boss: Boss,
    private readonly apps: AppsService,
  ) {}

  // Checks the event, then records its key and its fan-out job in one
  // transaction: an event lands once, and never without its job (IDEM-01,
  // TXN-01). The same key again is answered as a duplicate, not an error, so
  // a relay that retries after a lost answer just moves on.
  async publish(callerApp: string, event: PostEvent): Promise<Accepted> {
    if (event.app !== callerApp) {
      throw new NotifyError('forbidden', 'app-mismatch', `This machine user publishes as ${callerApp}`);
    }
    const type = await this.apps.eventType(event.app, event.type);
    if (!type) throw await this.withoutType(event);

    const params = paramsValidator(type.paramsSchema).safeParse(event.params);
    if (!params.success) {
      throw new NotifyError(
        'invalid',
        'invalid-params',
        'The params do not match the type',
        params.error.issues.map((issue) => ({ path: ['params', ...issue.path].join('.'), message: issue.message })),
      );
    }
    if (type.once && !event.collapseKey) {
      throw new NotifyError('invalid', 'collapse-key-needed', `${event.type} is sent once per collapse key`);
    }
    if (event.recipients.some((recipient) => 'contact' in recipient)) {
      // Contacts get single emails or SMS only. Refused rather than dropped,
      // so no mail is silently lost.
      throw new NotifyError('invalid', 'contacts-not-supported', 'Recipients without an account are not supported yet');
    }

    const inApp = event.channels?.inApp ?? type.channels.inApp;
    const push = event.channels?.push ?? type.channels.push;
    const email = event.channels?.email ?? type.channels.email;
    if (email === 'immediate') {
      throw new NotifyError('invalid', 'immediate-not-supported', 'Emails go in a digest only (not yet at once)');
    }
    // Asked for by the event itself. A type's own digest is just left out.
    if (event.channels?.email && !inApp) {
      throw new NotifyError('invalid', 'digest-needs-in-app', 'A digest says what is unread in the bell');
    }
    if (type.once && push && !inApp) {
      // "Once" is remembered by the line in the bell.
      throw new NotifyError('invalid', 'once-needs-in-app', `${event.type} is sent once, which needs the bell`);
    }
    const recipients = [...new Set(event.recipients.map((recipient) => ('sub' in recipient ? recipient.sub : '')))];

    return this.database.transaction(async ({ db, sql: executor }) => {
      const [row] = await db
        .insert(idempotencyKeys)
        .values({ app: event.app, key: event.idempotencyKey, type: event.type, recipients: recipients.length })
        .onConflictDoNothing()
        .returning({ id: idempotencyKeys.id, seq: idempotencyKeys.seq });
      if (!row) return { eventId: null, duplicate: true };
      // Nothing to show or send: the key is kept, so a retry is still a
      // duplicate, but no job is made.
      if (!inApp && !push) return { eventId: row.id, duplicate: false };
      const job: FanOutJob = {
        eventId: row.id,
        eventSeq: row.seq,
        app: event.app,
        tenant: event.tenant ?? '',
        type: event.type,
        recipients,
        href: event.href,
        params: params.data,
        collapseKey: event.collapseKey ?? null,
        once: type.once,
        channels: { inApp, push, digest: inApp && email === 'digest' },
      };
      const group = { id: await this.apps.customerIdOf(event.app, db) };
      await this.boss.send(FAN_OUT, job, { db: executor, group, deleteAfterSeconds: DONE_JOB_SECONDS });
      return { eventId: row.id, duplicate: false };
    });
  }

  // A new app's events can come before its types do. They must wait for them:
  // a relay never sends again what was refused for good. The same when the
  // types arrived just after they were looked for.
  private async withoutType({ app, type }: PostEvent): Promise<NotifyError> {
    const known = await this.apps.channels(app);
    return !known.length || known.some((one) => one.type === type)
      ? new NotifyError('not-yet', 'no-types-yet', 'This app has no types yet; send them with PUT /v1/types first')
      : new NotifyError('invalid', 'unknown-type', `No type ${type}; register it with PUT /v1/types`);
  }
}
