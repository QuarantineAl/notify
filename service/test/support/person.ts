import { randomUUID } from 'node:crypto';
import type { Database } from '../../src/db/database.js';
import {
  deliveries,
  devices,
  digests,
  emailAddresses,
  idempotencyKeys,
  notifications,
  preferences,
} from '../../src/db/schema.js';

type Status = 'pending' | 'sent' | 'delivered' | 'failed' | 'skipped';

// What notify holds about someone in an app, straight into the tables.
export interface Person {
  addresses?: { email: string; tenant?: string; seenAt?: Date }[];
  phones?: { platform: 'android' | 'ios'; seenAt: Date }[];
  off?: { channel: 'email' | 'push'; type?: string; tenant?: string }[];
  // `bell: null`: it never was there. `tenant: null`: a push of before 0.8.0.
  news?: {
    at: Date;
    type?: string;
    tenant?: string | null;
    bell?: 'read' | 'unread' | null;
    pushes?: { status: Status; error?: string }[];
  }[];
  emails?: { at: Date; status: Exclude<Status, 'delivered'>; error?: string; tenant?: string }[];
}

export async function seedPerson({ db }: Database, app: string, recipient: string, person: Person): Promise<void> {
  const { addresses = [], phones = [], off = [], news = [], emails = [] } = person;
  const of = { app, recipient };
  if (addresses.length) {
    await db
      .insert(emailAddresses)
      .values(
        addresses.map(({ email, tenant, seenAt }) => ({ ...of, email, tenant, lastSeenAt: seenAt, digestSeq: 0 })),
      );
  }
  if (phones.length) {
    await db.insert(devices).values(
      phones.map(({ platform, seenAt }) => ({
        ...of,
        id: randomUUID(),
        token: `SECRET-${randomUUID()}`,
        platform,
        lastSeenAt: seenAt,
      })),
    );
  }
  if (off.length) await db.insert(preferences).values(off.map((one) => ({ ...of, ...one, enabled: false })));
  const events = news.map((one) => ({ type: 'order.ready', bell: 'unread' as const, ...one, id: randomUUID() }));
  if (events.length) {
    await db
      .insert(idempotencyKeys)
      .values(events.map(({ id, type, at }) => ({ id, app, key: id, type, recipients: 1, createdAt: at })));
  }
  const lines = events.filter(({ bell }) => bell !== null);
  if (lines.length) {
    await db.insert(notifications).values(
      lines.map(({ id, type, tenant, bell, at }) => ({
        ...of,
        id,
        eventId: id,
        eventSeq: 1,
        type,
        tenant: tenant ?? '',
        href: '/SECRET-link',
        params: { who: 'SECRET-name' },
        readAt: bell === 'read' ? at : null,
        createdAt: at,
        updatedAt: at,
      })),
    );
  }
  const pushes = events.flatMap(({ id, tenant = '', bell, at, pushes: own = [] }) =>
    own.map(({ status, error }) => ({
      ...of,
      eventId: id,
      notificationId: bell === null ? null : id,
      tenant,
      channel: 'push' as const,
      token: `SECRET-${randomUUID()}`,
      status,
      error,
      createdAt: at,
    })),
  );
  if (pushes.length) await db.insert(deliveries).values(pushes);
  if (emails.length) {
    await db.insert(digests).values(
      emails.map(({ at, status, error, tenant }) => ({
        ...of,
        tenant,
        afterSeq: 0,
        uptoSeq: 1,
        status,
        error,
        createdAt: at,
      })),
    );
  }
}
