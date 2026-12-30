import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppsService } from '../apps/apps.service.js';
import type { Person } from '../auth/access.js';
import type { Database } from '../db/database.js';
import { notifications } from '../db/schema.js';
import type { Boss } from '../jobs/jobs.module.js';
import { seedCustomer } from '../../test/support/customers.js';
import { pgliteDatabase } from '../testing/pglite.js';
import { InboxService } from './inbox.service.js';

const ana: Person = { app: 'wishora', tenant: '', sub: 'ana', email: null };
const ben: Person = { app: 'wishora', tenant: '', sub: 'ben', email: null };

describe('InboxService', () => {
  let database: Database & { close(): Promise<void> };
  let inbox: InboxService;

  beforeAll(async () => {
    database = await pgliteDatabase();
    await seedCustomer(database, {
      name: 'Test',
      apps: [
        { app: 'wishora', publisherId: '1' },
        { app: 'termini', publisherId: '2' },
      ],
    });
    const apps = new AppsService(database);
    // The queue is empty here, so nothing is asked of pg-boss.
    inbox = new InboxService(database, {} as Boss, apps);
    await apps.putTypes('wishora', {
      defaultLocale: 'en',
      types: [
        {
          type: 'group.chat',
          params: { type: 'object', properties: { actor: { type: 'string', maxLength: 50 } }, required: ['actor'] },
          pushParams: [],
          once: false,
          channels: { inApp: true, email: false, push: false },
          templates: {
            en: { inApp: { title: '{{actor}} wrote', body: 'Open the chat' } },
            sq: { inApp: { title: '{{actor}} shkroi' } },
          },
        },
      ],
    });
  });

  afterAll(async () => {
    await database.close();
  });

  beforeEach(async () => {
    await database.db.delete(notifications);
  });

  async function add(person: Person, count: number, type = 'group.chat'): Promise<void> {
    await database.db.insert(notifications).values(
      Array.from({ length: count }, (_, i) => ({
        eventId: crypto.randomUUID(),
        eventSeq: 1,
        app: person.app,
        tenant: person.tenant,
        recipient: person.sub,
        type,
        href: `/chat/${i}`,
        params: { actor: `Actor ${i}` },
      })),
    );
  }

  it('lists newest first, page by page, only the person’s own', async () => {
    await add(ana, 5);
    await add(ben, 2);
    const first = await inbox.list(ana, { limit: 3 });
    expect(first.items.map((item) => item.title)).toEqual(['Actor 4 wrote', 'Actor 3 wrote', 'Actor 2 wrote']);
    expect(first.nextCursor).not.toBeNull();
    const second = await inbox.list(ana, { limit: 3, cursor: Number(first.nextCursor) });
    expect(second.items.map((item) => item.href)).toEqual(['/chat/1', '/chat/0']);
    expect(second.nextCursor).toBeNull();
  });

  it('renders in the language asked for, and falls back', async () => {
    await add(ana, 1);
    const [sq] = (await inbox.list(ana, { limit: 1, locale: 'sq-AL' })).items;
    expect(sq).toMatchObject({ title: 'Actor 0 shkroi', body: null });
    const [de] = (await inbox.list(ana, { limit: 1, locale: 'de' })).items;
    expect(de).toMatchObject({ title: 'Actor 0 wrote', body: 'Open the chat' });
  });

  it('shows the type name for a type that is gone', async () => {
    await add(ana, 1, 'old.type');
    const [item] = (await inbox.list(ana, { limit: 1 })).items;
    expect(item).toMatchObject({ title: 'old.type', body: null });
  });

  it('keeps tenants apart', async () => {
    await add({ ...ana, tenant: 'salon-1' }, 2);
    expect(await inbox.unread(ana)).toBe(0);
    expect(await inbox.unread({ ...ana, tenant: 'salon-1' })).toBe(2);
  });

  it('marks some or all read, never someone else’s', async () => {
    await add(ana, 3);
    await add(ben, 1);
    const [benItem] = (await inbox.list(ben, { limit: 1 })).items;
    const [first] = (await inbox.list(ana, { limit: 1 })).items;
    expect(await inbox.markRead(ana, { ids: [first!.id, benItem!.id] })).toEqual({ unread: 2 });
    expect(await inbox.unread(ben)).toBe(1);
    expect(await inbox.markRead(ana, { all: true })).toEqual({ unread: 0 });
  });

  it('gives the stream what came after an id', async () => {
    await add(ana, 3);
    const last = await inbox.lastSeq(ana);
    await add(ana, 2);
    const after = await inbox.after(ana, last, 100);
    expect(after).toHaveLength(2);
    expect(after[0]!.seq).toBeGreaterThan(last);
  });

  it('forgets a person in every tenant of one app only', async () => {
    await add(ana, 1);
    await add({ ...ana, tenant: 't' }, 1);
    await add({ ...ana, app: 'termini' }, 1);
    await inbox.forget('wishora', 'ana');
    expect(await inbox.unread(ana)).toBe(0);
    expect(await inbox.unread({ ...ana, tenant: 't' })).toBe(0);
    expect(await inbox.unread({ ...ana, app: 'termini' })).toBe(1);
  });
});
