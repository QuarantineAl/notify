import { Logger } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { PgBoss } from 'pg-boss';
import type { Browser, Locator, Request, Route } from 'playwright';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MemberRole } from '../../src/admin/admin.contract.js';
import { WorkerStatus } from '../../src/channel-status/worker-status.service.js';
import type { Database } from '../../src/db/database.js';
import { DATABASE } from '../../src/db/db.module.js';
import {
  accounts,
  adminLog,
  appAccounts,
  apps,
  bellStatus,
  customers,
  dailyCounts,
  deliveries,
  devices,
  digests,
  emailAddresses,
  eventTypes,
  idempotencyKeys,
  members,
  notifications,
  preferences,
} from '../../src/db/schema.js';
import { BOSS, FAN_OUT, FAN_OUT_DEAD } from '../../src/jobs/jobs.module.js';
import {
  button,
  clock,
  DESKTOP,
  fetchAs,
  gate,
  hasFocus,
  heading,
  link,
  main,
  openBrowser,
  OWNER,
  PHONE,
  section,
  startAdmin,
  type Visit,
  visit,
} from '../support/browser.js';
import { seedCustomer } from '../support/customers.js';
import { eventsLeft, seedFailed } from '../support/failed-events.js';
import type { Harness } from '../support/harness.js';
import { countedAt, seedTypes } from '../support/numbers.js';
import { seedPerson } from '../support/person.js';

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);

let browser: Browser;
let admin: Harness;
let database: Database;
let owner: string;
let open: Visit[] = [];

beforeAll(async () => {
  [browser, admin] = await Promise.all([openBrowser(), startAdmin()]);
  database = admin.app.get<Database>(DATABASE);
  owner = await admin.zitadel.loginToken('owner', OWNER);
});

afterAll(async () => {
  await browser?.close();
  await admin?.close();
});

beforeEach(async () => {
  for (const table of [
    deliveries,
    notifications,
    digests,
    devices,
    emailAddresses,
    preferences,
    idempotencyKeys,
    dailyCounts,
    eventTypes,
    adminLog,
    appAccounts,
    accounts,
    bellStatus,
    members,
    apps,
    customers,
  ]) {
    await database.db.delete(table);
  }
  for (const queue of [FAN_OUT, FAN_OUT_DEAD]) await admin.app.get<PgBoss>(BOSS).deleteAllJobs(queue);
  await admin.app.get(WorkerStatus).beat();
  await countedAt(database, minutesAgo(10));
});

afterEach(async () => {
  vi.restoreAllMocks();
  const visits = open;
  open = [];
  for (const one of visits) await one.close();
});

interface Start {
  token?: string;
  size?: typeof PHONE;
  hasTouch?: boolean;
}
const prepare = async ({ token = owner, size = DESKTOP, hasTouch = false }: Start = {}): Promise<Visit> => {
  const visited = await visit(browser, admin, token, { size, hasTouch });
  open.push(visited);
  return visited;
};
const start = async (path = '/activity', options: Start = {}): Promise<Visit> => {
  const visited = await prepare(options);
  await visited.page.goto(path);
  return visited;
};

const addressOf = ({ page }: Visit) => page.url().replace(admin.url, '');
const failedEvents = (visited: Visit) => section(visited, 'Failed events');
// The rows of the list, not what is said between them.
const rows = (visited: Visit) => failedEvents(visited).locator('li.event');
const rowOf = (visited: Visit, type: string) =>
  rows(visited).filter({ has: visited.page.getByText(type, { exact: true }) });
const inRow = (row: Locator, action: 'Retry' | 'Discard') =>
  row.getByRole('button', { name: new RegExp(`^${action}`) });
const types = (visited: Visit) => rows(visited).locator('h3').allInnerTexts();
// What is read out after an action, and seen beside the rows.
const outcome = (visited: Visit) => failedEvents(visited).getByRole('status');
const saysAfterwards = async (visited: Visit, text: string | RegExp) => {
  await outcome(visited).getByText(text).waitFor();
  const words = await outcome(visited).textContent();
  expect(await failedEvents(visited).locator('.notice').innerText()).toBe(words);
};
const dialog = ({ page }: Visit) => page.getByRole('dialog');
const inDialog = (visited: Visit, name: string | RegExp) => dialog(visited).getByRole('button', { name });
const filter = ({ page }: Visit, name: string) => page.locator('.filters').getByRole('combobox', { name, exact: true });

const DRITA = '301';
const loginOf = (id: string) =>
  admin.zitadel.loginToken(id, { roles: ['notify:member'], email: 'drita@bistro.example' });
const putOnList = (customerId: string, userId: string, role: MemberRole) =>
  database.db.insert(members).values({ customerId, userId, role });

const seedBistro = async () => {
  const customer = await seedCustomer(database, {
    name: 'Bistro Group',
    apps: [
      { app: 'menuqr', publisherId: '1001' },
      { app: 'bookings', publisherId: '1002' },
    ],
  });
  await seedTypes(database, 'menuqr', ['order.new', 'order.ready']);
  return customer;
};
const seedSalon = () => seedCustomer(database, { name: 'Salon Arta', apps: [{ app: 'termini', publisherId: '2001' }] });

describe('failed events', () => {
  it('of all customers: what, for whom, when and why, the newest first', async () => {
    await seedBistro();
    await seedSalon();
    await seedFailed(admin, 'menuqr', [
      { type: 'order.ready', people: 1, sent: 25, failed: 5 },
      { type: 'order.new', people: 1240, sent: 200, failed: 170 },
    ]);
    await seedFailed(admin, 'termini', [{ type: 'visit.moved', people: 3, sent: null, failed: 60 }]);
    const visited = await start();
    const { page } = visited;
    await heading(visited, 'Activity').waitFor();
    await rowOf(visited, 'order.ready').waitFor();
    expect(await page.title()).toBe('Activity - notify');
    expect(await page.getByRole('navigation').getByRole('link').allInnerTexts()).toEqual([
      'Dashboard',
      'Activity',
      'Customers',
      'History',
    ]);
    expect(await link(visited, 'Activity').getAttribute('aria-current')).toBe('page');

    expect(await types(visited)).toEqual(['order.ready', 'visit.moved', 'order.new']);
    const first = await rowOf(visited, 'order.ready').innerText();
    expect(first).toContain('menuqr, Bistro Group');
    expect(first).toContain('For 1 person');
    expect(first).toContain(`Sent ${dayAndTime(minutesAgo(25))}, failed ${dayAndTime(minutesAgo(5))}`);
    // Said once above all of them.
    expect(first).not.toContain('could not be put in the bell');
    expect(await rowOf(visited, 'order.new').innerText()).toContain('For 1,240 people');
    // When it was sent is no longer known, so the page doesn't say it.
    const old = await rowOf(visited, 'visit.moved').innerText();
    expect(old).toContain(`Failed ${dayAndTime(minutesAgo(60))}`);
    expect(old).not.toContain('Sent');

    const text = await failedEvents(visited).innerText();
    expect(text).toContain('3 events could not be put in the bell, so people are missing news.');
    expect(text).toContain('Each is kept for 7 days.');
    expect(text).toMatch(/Each is kept for 7 days\. The worker's log says why\./);
    expect(await main(visited).innerText()).not.toMatch(/SECRET|person-|NaN|undefined|event-failed/);
    await visited.looksRight();
  });

  const dayAndTime = (at: Date) => {
    const day = (one: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Pacific/Auckland' }).format(one);
    return `${day(at) === day(new Date()) ? 'today' : 'yesterday'} at ${clock(at)}`;
  };

  it('that there are none is good news', async () => {
    const bistro = await seedBistro();
    const visited = await start();
    await failedEvents(visited).getByText('Nothing failed').waitFor();
    expect(await button(visited, 'Find a person').count()).toBe(0);
    await visited.looksRight();
    await visited.page.goto(`/activity?customer=${bistro}&app=menuqr`);
    await failedEvents(visited).getByText('Nothing failed for Bistro Group, menuqr').waitFor();
  });

  it('without an app there is only what comes first', async () => {
    await seedCustomer(database, { name: 'Salon Arta', apps: [] });
    const visited = await start();
    await main(visited).getByText('No apps yet.').waitFor();
    expect(await visited.page.getByRole('region').count()).toBe(0);
    await visited.looksRight();
  });

  it('come 50 at a time, and the focus goes on with the first of the older ones', async () => {
    await seedBistro();
    await seedFailed(
      admin,
      'menuqr',
      Array.from({ length: 60 }, (_, index) => ({ type: `type-${index}`, failed: index })),
    );
    const visited = await start();
    await rows(visited).first().waitFor();
    expect(await rows(visited).count()).toBe(50);
    expect(await failedEvents(visited).innerText()).toContain('60 events could not be put in the bell');
    await button(visited, 'Show older').click();
    await rowOf(visited, 'type-59').waitFor();
    expect(await types(visited)).toEqual(Array.from({ length: 60 }, (_, index) => `type-${index}`));
    await expect.poll(() => hasFocus(rowOf(visited, 'type-50'))).toBe(true);
    expect(await button(visited, 'Show older').count()).toBe(0);

    // They are still there after an action far down.
    await inRow(rowOf(visited, 'type-55'), 'Retry').click();
    await expect.poll(() => hasFocus(rowOf(visited, 'type-56'))).toBe(true);
    expect(await rows(visited).count()).toBe(59);
  });
});

describe('retry', () => {
  it('says before the click that phones stay quiet, sends the event again, and goes on with the next', async () => {
    await seedBistro();
    await seedFailed(admin, 'menuqr', [
      { type: 'order.new', sent: 20, failed: 5 },
      { type: 'order.ready', sent: 100, failed: 70 },
      { type: 'order.late', sent: 110, failed: 80 },
    ]);
    const visited = await start();
    await rowOf(visited, 'order.ready').waitFor();
    expect(await rowOf(visited, 'order.new').innerText()).not.toContain('hones');
    expect(await rowOf(visited, 'order.ready').innerText()).toContain('Phones stay quiet');

    // By keyboard, as on every page.
    await visited.tabTo(inRow(rowOf(visited, 'order.ready'), 'Retry'));
    await visited.page.keyboard.press('Enter');
    await saysAfterwards(visited, 'The event is on its way again. If it fails again, it comes back here.');
    expect(await types(visited)).toEqual(['order.new', 'order.late']);
    await expect.poll(() => hasFocus(rowOf(visited, 'order.late'))).toBe(true);
    // Where the event was, so that it is seen.
    const { y } = (await failedEvents(visited).locator('.notice').boundingBox())!;
    expect(y).toBeGreaterThan((await rowOf(visited, 'order.new').boundingBox())!.y);
    expect(y).toBeLessThan((await rowOf(visited, 'order.late').boundingBox())!.y);
    const { failed, again } = await eventsLeft(admin);
    expect(failed).toHaveLength(2);
    expect(again).toMatchObject([{ type: 'order.ready', channels: { inApp: true, push: false } }]);
    await visited.looksRight();

    // After the last one the focus goes back up, and to the title when none is left.
    await inRow(rowOf(visited, 'order.late'), 'Retry').click();
    await expect.poll(() => hasFocus(rowOf(visited, 'order.new'))).toBe(true);
    await inRow(rowOf(visited, 'order.new'), 'Retry').click();
    await failedEvents(visited).getByText('Nothing failed').waitFor();
    await expect.poll(() => hasFocus(visited.page.getByRole('heading', { name: 'Failed events' }))).toBe(true);
    await saysAfterwards(visited, /on its way again/);
    await visited.looksRight();
  });

  it('shows that it works, and nothing else can be pressed meanwhile', async () => {
    await seedBistro();
    await seedFailed(admin, 'menuqr', [{ type: 'order.new' }, { type: 'order.ready', failed: 6 }]);
    const visited = await start();
    const answer = gate();
    await visited.page.route('**/customers/*/failed-events', async (route: Route) => {
      await answer.opened;
      await route.fallback();
    });
    const retry = inRow(rowOf(visited, 'order.new'), 'Retry');
    await retry.click();
    await rowOf(visited, 'order.new').getByRole('button', { name: 'Sending again…' }).waitFor();
    expect(await inRow(rowOf(visited, 'order.ready'), 'Discard').isDisabled()).toBe(true);
    expect(await button(visited, 'Retry all 2').isDisabled()).toBe(true);
    answer.release();
    await saysAfterwards(visited, /on its way again/);
    expect((await eventsLeft(admin)).again).toHaveLength(1);
  });

  it('is not offered for a push that came too late, and says so when it is too late by now', async () => {
    await seedBistro();
    await seedFailed(admin, 'menuqr', [
      { type: 'order.old', sent: 100, failed: 70, channels: { inApp: false } },
      { type: 'order.new', sent: 50, failed: 5, channels: { inApp: false } },
    ]);
    const visited = await start();
    await rowOf(visited, 'order.old')
      .getByText(/can only be discarded/)
      .waitFor();
    expect(await inRow(rowOf(visited, 'order.old'), 'Retry').count()).toBe(0);
    expect(await inRow(rowOf(visited, 'order.old'), 'Discard').count()).toBe(1);
    await visited.looksRight();

    // The hour passes while the page is open.
    await database.db.update(idempotencyKeys).set({ createdAt: minutesAgo(90) });
    await inRow(rowOf(visited, 'order.new'), 'Retry').click();
    await saysAfterwards(visited, /only meant for phones, and it is too old for that by now/);
    expect(await rows(visited).count()).toBe(2);
    await expect.poll(() => inRow(rowOf(visited, 'order.new'), 'Retry').count()).toBe(0);
    await expect.poll(() => hasFocus(rowOf(visited, 'order.new'))).toBe(true);
  });

  it('says so when somebody else was faster', async () => {
    await seedBistro();
    const [first] = await seedFailed(admin, 'menuqr', [{ type: 'order.new' }, { type: 'order.ready', failed: 6 }]);
    const visited = await start();
    await rowOf(visited, 'order.new').waitFor();
    await admin.app.get<PgBoss>(BOSS).deleteJob(FAN_OUT_DEAD, first!);
    await inRow(rowOf(visited, 'order.new'), 'Retry').click();
    await saysAfterwards(visited, /^The event was already gone/);
    expect(await types(visited)).toEqual(['order.ready']);
    await expect.poll(() => hasFocus(rowOf(visited, 'order.ready'))).toBe(true);
    expect((await eventsLeft(admin)).again).toEqual([]);
    // It is no error.
    expect(await failedEvents(visited).locator('.notice.bad').count()).toBe(0);
  });

  it('says so when something else works on the event at that moment', async () => {
    await seedBistro();
    const [first] = await seedFailed(admin, 'menuqr', [{ type: 'order.new' }]);
    const visited = await start();
    await rowOf(visited, 'order.new').waitFor();
    await database.transaction(async ({ db }) => {
      await db.execute(sql`select from pgboss.job where id = ${first} for update`);
      await inRow(rowOf(visited, 'order.new'), 'Retry').click();
      await saysAfterwards(visited, /^Something else is working on this event right now/);
    });
    expect(await rows(visited).count()).toBe(1);
    await inRow(rowOf(visited, 'order.new'), 'Retry').click();
    await saysAfterwards(visited, /on its way again/);
  });

  it('that gets no answer does not claim to know what happened', async () => {
    await seedBistro();
    await seedFailed(admin, 'menuqr', [{ type: 'order.new' }]);
    const visited = await start();
    visited.expected.add('net::ERR_FAILED');
    // It arrives, but its answer is lost.
    await visited.page.route('**/customers/*/failed-events', async (route: Route) => {
      await fetchAs(visited, route);
      await route.abort();
    });
    await inRow(rowOf(visited, 'order.new'), 'Retry').click();
    await saysAfterwards(visited, /can't be reached.*Whether it worked is not known: the list shows what is left\./);
    await failedEvents(visited).getByText('Nothing failed').waitFor();
    await visited.looksRight();
  });
});

describe('the hour in which phones still get a push', () => {
  it('passes while the page is open: the row says so by itself', async () => {
    await seedBistro();
    await seedFailed(admin, 'menuqr', [
      { type: 'order.new', sent: 57 },
      { type: 'order.late', sent: 57, failed: 6, channels: { inApp: false } },
      { type: 'order.quiet', sent: 57, failed: 7, channels: { push: false } },
    ]);
    const visited = await prepare();
    await visited.page.clock.install();
    await visited.page.goto('/activity');
    await rowOf(visited, 'order.new').waitFor();
    expect(await failedEvents(visited).innerText()).not.toMatch(/hones/);
    await inRow(rowOf(visited, 'order.late'), 'Retry').focus();
    await visited.page.clock.runFor(4 * 60_000);
    await rowOf(visited, 'order.new').getByText('Phones stay quiet').waitFor();
    expect(await rowOf(visited, 'order.late').innerText()).toMatch(/can only be discarded/);
    expect(await inRow(rowOf(visited, 'order.late'), 'Retry').count()).toBe(0);
    await expect.poll(() => hasFocus(rowOf(visited, 'order.late'))).toBe(true);
    // It never was for phones.
    expect(await rowOf(visited, 'order.quiet').innerText()).not.toMatch(/hones/);
  });

  it('passes while the question for all is open: its numbers follow', async () => {
    await seedBistro();
    await seedFailed(admin, 'menuqr', [
      { type: 'order.new', sent: 57 },
      { type: 'order.late', sent: 57, channels: { inApp: false } },
      { type: 'order.ready', sent: 10 },
    ]);
    const visited = await prepare();
    await visited.page.clock.install();
    await visited.page.goto('/activity');
    await button(visited, 'Retry all 3').click();
    await inDialog(visited, 'Retry 3 events').waitFor();
    expect(await dialog(visited).innerText()).not.toMatch(/hones/);
    await visited.page.clock.runFor(4 * 60_000);
    await inDialog(visited, 'Retry 2 events').waitFor();
    const text = await dialog(visited).innerText();
    expect(text).toContain('1 is more than an hour old: phones stay quiet');
    expect(text).toContain('1 can only be discarded');
  });

  it('passed for the service, but not yet for the page: that is said afterwards', async () => {
    await seedBistro();
    await seedFailed(admin, 'menuqr', [{ type: 'order.new' }, { type: 'order.ready' }, { type: 'order.late' }]);
    const visited = await start();
    await rowOf(visited, 'order.new').waitFor();
    await database.db.update(idempotencyKeys).set({ createdAt: minutesAgo(90) });
    await inRow(rowOf(visited, 'order.new'), 'Retry').click();
    await saysAfterwards(
      visited,
      /^The event is on its way again, but phones stay quiet: it is more than an hour old by now\./,
    );
    // The page knows by now, says it before, and so not again afterwards.
    await inRow(rowOf(visited, 'order.ready'), 'Retry').click();
    await saysAfterwards(visited, /^The event is on its way again\. If/);
  });
});

// More than one step of the service.
const seedMany = () =>
  seedFailed(
    admin,
    'menuqr',
    Array.from({ length: 510 }, () => ({})),
  );
// Holds the answer to the first step.
const holdStep = async (visited: Visit) => {
  const [arrived, answer] = [gate(), gate()];
  const steps: number[] = [];
  await visited.page.route('**/customers/*/failed-events', async (route: Route) => {
    steps.push((route.request().postDataJSON() as { ids: string[] }).ids.length);
    const response = await fetchAs(visited, route);
    arrived.release();
    await answer.opened;
    await route.fulfill({ response });
  });
  return { arrived, answer, steps };
};
// What is said on every page, after the list was left.
const kept = ({ page }: Visit) => page.locator('.kept');

describe('leaving while it works', () => {
  it('by the back button: no other step starts, and the next page says what was done', async () => {
    await seedBistro();
    await seedMany();
    const visited = await start('/history');
    await link(visited, 'Activity').click();
    await button(visited, 'Discard all 510').click();
    const { arrived, answer, steps } = await holdStep(visited);
    await inDialog(visited, 'Discard 510 events').click();
    await arrived.opened;
    await visited.page.goBack();
    await heading(visited, 'History').waitFor();
    answer.release();
    await kept(visited)
      .getByText(
        'Discard, 510 events of menuqr: 500 events were discarded. 10 were not touched, because you left the list.',
      )
      .waitFor();
    expect(steps).toEqual([500]);
    expect((await eventsLeft(admin)).failed).toHaveLength(10);
    await visited.looksRight();

    // Until it is closed, on every page.
    await link(visited, 'Dashboard').click();
    await heading(visited, 'Dashboard').waitFor();
    await kept(visited).getByRole('button', { name: 'Close' }).click();
    await expect.poll(() => kept(visited).innerText()).toBe('');
    expect(await hasFocus(heading(visited, 'Dashboard'))).toBe(true);
  });

  it('by going back to other filters', async () => {
    await seedBistro();
    await seedSalon();
    await seedMany();
    const visited = await start();
    await filter(visited, 'App').selectOption('menuqr');
    await button(visited, 'Clear filters').waitFor();
    await failedEvents(visited).locator('..').and(visited.page.locator('[aria-busy=false]')).waitFor();
    const { arrived, answer, steps } = await holdStep(visited);
    await button(visited, 'Discard all 510').click();
    await inDialog(visited, 'Discard 510 events').click();
    await arrived.opened;
    await visited.page.goBack();
    await dialog(visited).waitFor({ state: 'detached' });
    await expect.poll(() => hasFocus(heading(visited, 'Activity'))).toBe(true);
    answer.release();
    await kept(visited)
      .getByText(/500 events were discarded\. 10 were not touched/)
      .waitFor();
    expect(steps).toEqual([500]);
    await visited.looksRight();

    // The next action takes its place.
    await visited.page.reload();
    await button(visited, 'Discard all 10').waitFor();
    expect(await kept(visited).innerText()).toBe('');
  });

  it('during a single Retry', async () => {
    await seedBistro();
    await seedFailed(admin, 'menuqr', [{ type: 'order.new' }, { type: 'order.ready', failed: 6 }]);
    const visited = await start();
    const { arrived, answer } = await holdStep(visited);
    await inRow(rowOf(visited, 'order.new'), 'Retry').click();
    await arrived.opened;
    await link(visited, 'Dashboard').click();
    await heading(visited, 'Dashboard').waitFor();
    answer.release();
    await kept(visited)
      .getByText(
        'Retry, order.new of menuqr: The event is on its way again. If it fails again, it comes back in Activity.',
      )
      .waitFor();
    await link(visited, 'Activity').click();
    await visited.page.unroute('**/customers/*/failed-events');
    await inRow(rowOf(visited, 'order.ready'), 'Retry').click();
    await saysAfterwards(visited, /on its way again/);
    expect(await kept(visited).innerText()).toBe('');
  });

  it('by closing the tab: the browser asks, as long as it works', async () => {
    await seedBistro();
    await seedFailed(admin, 'menuqr', [{ type: 'order.new' }]);
    const visited = await start();
    const { page } = visited;
    const asked: string[] = [];
    page.on('dialog', (question) => {
      asked.push(question.type());
      void question.dismiss();
    });
    const { arrived, answer } = await holdStep(visited);
    await inRow(rowOf(visited, 'order.new'), 'Retry').click();
    await arrived.opened;
    await page.close({ runBeforeUnload: true });
    await expect.poll(() => asked).toEqual(['beforeunload']);
    answer.release();
    await saysAfterwards(visited, /on its way again/);
    const closed = page.waitForEvent('close');
    await page.close({ runBeforeUnload: true });
    await closed;
    expect(asked).toHaveLength(1);
  });

  it('losing the right half way: what was done is still said, but not to the next person', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const bistro = await seedBistro();
    await putOnList(bistro, DRITA, 'manager');
    await seedMany();
    const drita = await loginOf(DRITA);
    const visited = await start('/activity', { token: drita });
    visited.expected.add('403');
    const { arrived, answer, steps } = await holdStep(visited);
    await button(visited, 'Discard all 510').click();
    await inDialog(visited, 'Discard 510 events').click();
    await arrived.opened;
    await database.db.update(members).set({ role: 'viewer' });
    answer.release();
    await failedEvents(visited).getByText('Someone who can change settings').waitFor();
    await kept(visited)
      .getByText(/500 events were discarded\. 10 were not touched\./)
      .waitFor();
    expect(steps).toEqual([500, 10]);
    await visited.looksRight();

    // Someone else signs in, in another tab.
    visited.login.token = owner;
    await link(visited, 'History').click();
    await link(visited, 'Customers').waitFor();
    expect(await kept(visited).innerText()).toBe('');
    visited.login.token = drita;
    await link(visited, 'Dashboard').click();
    await link(visited, 'Settings').waitFor();
    expect(await kept(visited).innerText()).toBe('');
  });
});

describe('the reader may do less from now on, and the list stays open', () => {
  // The page asks who is signed in, as it does on every other page.
  const askAgain = ({ page }: Visit) => page.evaluate(`dispatchEvent(new PopStateEvent('popstate'))`);
  const loseRight = async (visited: Visit) => {
    await database.db.update(members).set({ role: 'viewer' });
    await askAgain(visited);
    await failedEvents(visited).getByText('Someone who can change settings').waitFor();
  };
  const startAsManager = async () => {
    await putOnList(await seedBistro(), DRITA, 'manager');
    const visited = await prepare({ token: await loginOf(DRITA) });
    await visited.page.clock.install();
    return visited;
  };

  it('no other step starts, and nobody is told that they left', async () => {
    const visited = await startAsManager();
    await seedMany();
    await visited.page.goto('/activity');
    const { arrived, answer, steps } = await holdStep(visited);
    await button(visited, 'Discard all 510').click();
    await inDialog(visited, 'Discard 510 events').click();
    await arrived.opened;
    await loseRight(visited);
    answer.release();
    await kept(visited)
      .getByText(/500 events were discarded\. 10 were not touched\./)
      .waitFor();
    expect(steps).toEqual([500]);
  });

  it.each([
    ['what was only just said is said once more', 0, /^Discard, order\.new of menuqr: The event was discarded\./],
    ['what was read already does not come back', 15_000, /^$/],
  ])('%s', async (_what, readMs, said) => {
    const visited = await startAsManager();
    await seedFailed(admin, 'menuqr', [{ type: 'order.new' }, { type: 'order.ready' }]);
    await visited.page.goto('/activity');
    await inRow(rowOf(visited, 'order.new'), 'Discard').click();
    await inDialog(visited, 'Discard').click();
    await saysAfterwards(visited, 'The event was discarded.');
    if (readMs) await visited.page.clock.runFor(readMs);
    await loseRight(visited);
    expect(await kept(visited).innerText()).toMatch(said);
  });
});

describe('discard', () => {
  it('asks first and says what it means, and can be left', async () => {
    await seedBistro();
    await seedFailed(admin, 'menuqr', [
      { type: 'order.new', people: 12 },
      { type: 'order.ready', failed: 6 },
    ]);
    const visited = await start();
    const discard = inRow(rowOf(visited, 'order.new'), 'Discard');
    await discard.click();
    await dialog(visited).getByRole('heading', { name: 'Discard this event?' }).waitFor();
    const text = await dialog(visited).innerText();
    expect(text).toContain('order.new of menuqr, for 12 people');
    expect(text).toContain("People who don't have it yet will never get it. That can't be undone.");
    await visited.looksRight();
    // The key that opened it, held a moment too long, must not answer it.
    await visited.page.keyboard.press('Enter');
    expect(await dialog(visited).isVisible()).toBe(true);

    await visited.page.keyboard.press('Escape');
    await dialog(visited).waitFor({ state: 'detached' });
    expect(await hasFocus(discard)).toBe(true);
    await discard.click();
    await inDialog(visited, 'Cancel').click();
    await dialog(visited).waitFor({ state: 'detached' });
    expect((await eventsLeft(admin)).failed).toHaveLength(2);

    await discard.click();
    await inDialog(visited, 'Discard').click();
    await saysAfterwards(visited, 'The event was discarded.');
    await dialog(visited).waitFor({ state: 'detached' });
    expect(await types(visited)).toEqual(['order.ready']);
    await expect.poll(() => hasFocus(rowOf(visited, 'order.ready'))).toBe(true);
    expect(await eventsLeft(admin)).toMatchObject({ failed: [expect.any(String)], again: [] });

    // The same words again are read out only when they were taken away before.
    await inRow(rowOf(visited, 'order.ready'), 'Discard').click();
    await dialog(visited).waitFor();
    expect(await visited.page.locator('section [role=status]').first().textContent()).toBe('');
    await inDialog(visited, 'Discard').click();
    await saysAfterwards(visited, 'The event was discarded.');
  });

  it('works by touch on a phone, where the buttons are below the text', async () => {
    await seedBistro();
    await seedFailed(admin, 'menuqr', [{ type: 'order.new' }]);
    const visited = await start('/activity', { size: PHONE, hasTouch: true });
    const row = rowOf(visited, 'order.new');
    await row.waitFor();
    const [why, retry] = [
      (await row.getByText('For 1 person').boundingBox())!,
      (await inRow(row, 'Retry').boundingBox())!,
    ];
    expect(retry.y).toBeGreaterThanOrEqual(why.y + why.height);
    await inRow(row, 'Discard').tap();
    await inDialog(visited, 'Discard').tap();
    await saysAfterwards(visited, 'The event was discarded.');
  });
});

describe('all at once', () => {
  it('sends again what the filters show, on all pages and of all customers, and nothing newer', async () => {
    await seedBistro();
    await seedSalon();
    const many = (number: number, sent: number) => Array.from({ length: number }, () => ({ sent, failed: 10 }));
    await seedFailed(admin, 'menuqr', [...many(70, 20), ...many(40, 100)]);
    await seedFailed(admin, 'termini', [
      { type: 'visit.moved', failed: 10 },
      { type: 'visit.old', sent: 100, failed: 30, channels: { inApp: false } },
    ]);
    const visited = await start();
    await button(visited, 'Retry all 112').waitFor();
    // Failed after the list was read.
    const [newer] = await seedFailed(admin, 'bookings', [{ type: 'table.free', failed: 0 }]);
    await button(visited, 'Retry all 112').click();
    await inDialog(visited, 'Retry 111 events').waitFor();
    const text = await dialog(visited).innerText();
    expect(text).toContain('111 events of menuqr and termini');
    expect(text).toContain('40 are more than an hour old: phones stay quiet for them');
    expect(text).toContain('1 can only be discarded');
    await visited.looksRight();
    await inDialog(visited, 'Retry 111 events').click();
    await saysAfterwards(visited, /^111 events are on their way again\./);
    await expect.poll(() => types(visited)).toEqual(['table.free', 'visit.old']);
    await expect.poll(() => hasFocus(visited.page.getByRole('heading', { name: 'Failed events' }))).toBe(true);
    const { failed, again } = await eventsLeft(admin);
    expect(failed).toContain(newer);
    expect(again).toHaveLength(111);
    expect(again.filter(({ channels }) => !channels.push)).toHaveLength(40);
  });

  it('follows the filters', async () => {
    const bistro = await seedBistro();
    await seedSalon();
    await seedFailed(admin, 'menuqr', [{}, { type: 'order.new' }, { type: 'order.new' }]);
    await seedFailed(admin, 'bookings', [{ type: 'table.free' }]);
    const [other] = await seedFailed(admin, 'termini', [{ type: 'visit.moved' }]);
    const visited = await start();
    await button(visited, 'Discard all 5').waitFor();
    await filter(visited, 'Customer').selectOption('Bistro Group');
    await button(visited, 'Discard all 4').waitFor();
    await filter(visited, 'App').selectOption('menuqr');
    await button(visited, 'Discard all 3').waitFor();
    await filter(visited, 'Type').selectOption('order.new');
    await button(visited, 'Discard all 2').click();
    expect(addressOf(visited)).toBe(`/activity?customer=${bistro}&app=menuqr&type=order.new`);
    await dialog(visited).getByText('2 events of menuqr').waitFor();
    expect(await dialog(visited).innerText()).toContain(
      "People who don't have this news yet will never get it. That can't be undone.",
    );
    await visited.looksRight();
    await inDialog(visited, 'Discard 2 events').click();
    await saysAfterwards(visited, '2 events were discarded.');
    await failedEvents(visited).getByText('Nothing failed for').waitFor();
    // One alone needs no button for all.
    await filter(visited, 'Customer').selectOption('Salon Arta');
    await rowOf(visited, 'visit.moved').waitFor();
    expect(await failedEvents(visited).getByRole('button', { name: /all/ }).count()).toBe(0);
    expect((await eventsLeft(admin)).failed).toContain(other);
  });

  it('goes on step by step, says how far it is, and what is left when a step fails', async () => {
    await seedBistro();
    await seedSalon();
    await seedFailed(
      admin,
      'menuqr',
      Array.from({ length: 510 }, () => ({})),
    );
    await seedFailed(admin, 'termini', [{ type: 'visit.moved', failed: 60 }]);
    const visited = await start();
    visited.expected.add('500');
    const second = gate();
    const asked: number[] = [];
    await visited.page.route('**/customers/*/failed-events', async (route: Route) => {
      asked.push((route.request().postDataJSON() as { ids: string[] }).ids.length);
      if (asked.length < 2) return route.fallback();
      await second.opened;
      return route.fulfill({ status: 500, json: { code: 'internal-error', message: 'Something went wrong' } });
    });
    await button(visited, 'Discard all 511').click();
    await inDialog(visited, 'Discard 511 events').click();
    await dialog(visited).getByRole('status').getByText('500 of 511 done').waitFor();
    // What is on its way can't be left.
    await visited.page.keyboard.press('Escape');
    expect(await inDialog(visited, 'Cancel').isDisabled()).toBe(true);
    await visited.looksRight();
    second.release();
    await saysAfterwards(
      visited,
      /500 events were discarded\. Whether another 10 were, is not known: the list shows what is left\. 1 was not touched\.$/,
    );
    expect(asked).toEqual([500, 10]);
    await button(visited, 'Discard all 11').waitFor();
    await visited.looksRight();
  });

  it('that can not read the whole list touches nothing, and can be tried again', async () => {
    await seedBistro();
    await seedFailed(
      admin,
      'menuqr',
      Array.from({ length: 60 }, () => ({})),
    );
    const visited = await start();
    visited.expected.add('500');
    await visited.page.route(
      '**/admin/api/failed-events?before=*',
      (route) => route.fulfill({ status: 500, json: {} }),
      {
        times: 1,
      },
    );
    await button(visited, 'Retry all 60').click();
    await dialog(visited).getByText('notify could not answer').waitFor();
    await visited.looksRight();
    await inDialog(visited, 'Try again').click();
    await inDialog(visited, 'Retry 60 events').waitFor();
    expect((await eventsLeft(admin)).again).toEqual([]);
  });
});

describe('the filters', () => {
  it('days and channel are not there, and not lost for the dashboard', async () => {
    await seedBistro();
    await seedSalon();
    const visited = await start('/?days=7&channel=push&app=menuqr');
    const { page } = visited;
    await page.locator('.figures[aria-busy=false]').waitFor();
    await link(visited, 'Activity').click();
    await failedEvents(visited).getByText('Nothing failed for menuqr').waitFor();
    expect(addressOf(visited)).toBe('/activity?days=7&app=menuqr&channel=push');
    expect(await page.getByRole('radio').count()).toBe(0);
    expect(await filter(visited, 'Channel').count()).toBe(0);
    await visited.looksRight();

    await button(visited, 'Clear filters').click();
    await failedEvents(visited).getByText('Nothing failed').waitFor();
    expect(addressOf(visited)).toBe('/activity?days=7&channel=push');
    // Not named as a filter, since it does nothing here.
    expect(await button(visited, 'Clear filters').count()).toBe(0);
    await link(visited, 'Dashboard').click();
    await heading(visited, 'Dashboard').waitFor();
    expect(addressOf(visited)).toBe('/?days=7&channel=push');
    expect(await page.getByRole('radio', { name: '7 days' }).isChecked()).toBe(true);

    await page.goBack();
    await heading(visited, 'Activity').waitFor();
    expect(addressOf(visited)).toBe('/activity?days=7&channel=push');
  });

  it('fold on a phone', async () => {
    await seedBistro();
    await seedSalon();
    const visited = await start('/activity?app=menuqr&channel=push', { size: PHONE });
    await button(visited, 'Filters, 1 set').click();
    await filter(visited, 'Type').selectOption('order.new');
    await button(visited, 'Filters, 2 set').waitFor();
    await failedEvents(visited).getByText('Nothing failed for menuqr, order.new').waitFor();
    await visited.looksRight();
  });

  it('that name something that is gone say so', async () => {
    await seedBistro();
    const visited = await prepare();
    visited.expected.add('404');
    await visited.page.goto('/activity?app=gone&channel=push');
    await visited.page.getByRole('heading', { name: 'There is no such app' }).waitFor();
    expect(await failedEvents(visited).count()).toBe(0);
    await visited.looksRight();
    await button(visited, 'Show everything').click();
    await failedEvents(visited).waitFor();
    expect(addressOf(visited)).toBe('/activity?channel=push');
  });

  it("the dashboard's problem leads to the failed events of that customer", async () => {
    const bistro = await seedBistro();
    await seedSalon();
    await seedFailed(admin, 'menuqr', [{ type: 'order.new' }]);
    await seedFailed(admin, 'termini', [{ type: 'visit.moved' }]);
    const visited = await start('/?days=7');
    const problem = main(visited).getByRole('listitem').filter({ hasText: '1 event failed for Bistro Group' });
    expect(await problem.innerText()).toMatch(/It is kept for 7 days\./);
    expect(await problem.innerText()).not.toContain('log');
    await problem.getByRole('link', { name: 'See failed events of Bistro Group' }).click();
    await rowOf(visited, 'order.new').waitFor();
    expect(addressOf(visited)).toBe(`/activity?days=7&customer=${bistro}`);
    expect(await rows(visited).count()).toBe(1);
    expect(await hasFocus(heading(visited, 'Activity'))).toBe(true);
  });

  it('the first answer can fail, and be asked for again', async () => {
    await seedBistro();
    const visited = await prepare();
    visited.expected.add('500');
    await visited.page.route('**/admin/api/failed-events', (route) => route.fulfill({ status: 500, json: {} }), {
      times: 1,
    });
    await visited.page.goto('/activity');
    await button(visited, 'Try again').waitFor();
    // Not known is not none.
    expect(await main(visited).innerText()).not.toContain('Nothing failed');
    await button(visited, 'Try again').click();
    await failedEvents(visited).getByText('Nothing failed').waitFor();
  });
});

const ANA = 'f7a1c2d4-ana';
const ANAS_ADDRESS = 'ana.krasniqi@mail.example';
const finder = (visited: Visit) => section(visited, 'Find a person');
const personField = (visited: Visit) => finder(visited).getByLabel('Email address or person id');
const appField = (visited: Visit) => finder(visited).getByLabel('App');
const history = (visited: Visit) => section(visited, 'Last 30 days');
// Not the lists inside the lines.
const linesOf = (visited: Visit) => history(visited).locator('.list > li');
const now = (visited: Visit) => section(visited, 'This person now');
const find = async (visited: Visit, person: string) => {
  await personField(visited).fill(person);
  await finder(visited).getByRole('button', { name: 'Find', exact: true }).click();
};
const lookedUp = async () =>
  (await database.db.select().from(adminLog)).filter(({ action }) => action === 'looked-up').length;

describe('finding a person', () => {
  const seedAna = () =>
    seedPerson(database, 'menuqr', ANA, {
      addresses: [{ email: ANAS_ADDRESS }],
      phones: [{ platform: 'android', seenAt: minutesAgo(30) }],
      off: [{ channel: 'email' }, { channel: 'push', type: 'order.new', tenant: 'old-town' }],
      news: [
        {
          at: minutesAgo(10),
          type: 'order.ready',
          tenant: 'old-town',
          bell: 'read',
          pushes: [{ status: 'delivered' }, { status: 'failed', error: 'DeviceNotRegistered' }],
        },
        { at: minutesAgo(20), type: 'order.new', bell: 'unread' },
        { at: minutesAgo(2 * 1440), type: 'order.late', bell: null, tenant: null, pushes: [{ status: 'sent' }] },
      ],
      emails: [{ at: minutesAgo(40), status: 'failed', error: 'mail-login-refused' }],
    });

  it('says what they were sent and what became of it, and what is true for them now', async () => {
    await seedBistro();
    await seedSalon();
    await seedAna();
    const visited = await start();
    await finder(visited).getByText('The history keeps that you looked someone up, not whom.').waitFor();
    expect(await lookedUp()).toBe(0);
    await visited.looksRight();
    await appField(visited).selectOption('menuqr');
    await find(visited, ` ${ANAS_ADDRESS.toUpperCase()} `);
    await history(visited).waitFor();
    await expect.poll(() => hasFocus(visited.page.getByRole('heading', { name: 'Last 30 days' }))).toBe(true);
    expect(await lookedUp()).toBe(1);

    const lines = linesOf(visited);
    expect(await lines.count()).toBe(4);
    const first = await lines.nth(0).innerText();
    expect(first).toContain('order.ready');
    expect(first).toContain('in old-town');
    expect(first).toContain(clock(minutesAgo(10)));
    expect(first).toContain('In the bell, read');
    expect(first).toContain('Push accepted on 1 phone: Google or Apple took it');
    expect(first).toContain('Push failed on 1 phone: the app was removed from the phone');
    expect(await lines.nth(1).innerText()).toMatch(/order\.new[^]*In the bell, not read yet[^]*No push/);
    expect(await lines.nth(2).innerText()).toMatch(
      /Daily email[^]*Email failed: the mail server refused the user or the password/,
    );
    // From before 0.8.0: where it belongs is not known, so nothing is said.
    const last = await lines.nth(3).innerText();
    expect(last).toMatch(/order\.late[^]*Not in the bell[^]*Push without an answer/);
    expect(last).not.toMatch(/\bin \w+-\w+|tenant/i);

    const today = await now(visited).innerText();
    expect(today).toContain(ANA);
    expect(today).toMatch(/App\s+menuqr/);
    expect(today).toMatch(/Android, last seen (today|yesterday) at \d\d:\d\d/);
    expect(today).toContain('notify has an address');
    expect(today).toContain('All emails');
    expect(today).toContain('Pushes about order.new, in old-town');
    expect(await main(visited).innerText()).not.toMatch(/SECRET|DeviceNotRegistered|mail-login|undefined/);
    await history(visited).getByText('What do these mean?').click();
    expect(await history(visited).innerText()).toContain('sent again after more than an hour');
    await visited.looksRight();
  });

  it('keeps what was entered out of the address, the title, the history and every storage', async () => {
    await seedBistro();
    await seedAna();
    const visited = await start('/activity?app=menuqr');
    const { page } = visited;
    const urls: string[] = [];
    page.on('request', (request: Request) => urls.push(request.url()));
    // The app of the filter is chosen already.
    await expect.poll(() => appField(visited).inputValue()).toBe('menuqr');
    const entries = () => page.evaluate('history.length');
    const before = await entries();
    await personField(visited).fill(ANAS_ADDRESS);
    await personField(visited).press('Enter');
    await history(visited).waitFor();
    expect(addressOf(visited)).toBe('/activity?app=menuqr');
    expect(await page.title()).toBe('Activity - notify');
    expect(await entries()).toBe(before);
    const kept = (await page.evaluate(
      'JSON.stringify([history.state, { ...localStorage }, { ...sessionStorage }, document.cookie])',
    )) as string;
    for (const text of [kept, ...urls]) expect(decodeURIComponent(text)).not.toMatch(/krasniqi|f7a1c2d4/i);

    // Neither offered later, nor sent to a spelling service.
    for (const [name, value] of [
      ['autocomplete', 'off'],
      ['spellcheck', 'false'],
    ]) {
      expect(await personField(visited).getAttribute(name!)).toBe(value);
    }
    await page.reload();
    await personField(visited).waitFor();
    expect(await personField(visited).inputValue()).toBe('');
    await link(visited, 'History').click();
    await heading(visited, 'History').waitFor();
    await page.goBack();
    await personField(visited).waitFor();
    expect(await personField(visited).inputValue()).toBe('');
    expect(await history(visited).count()).toBe(0);
  });

  it('goes on with their id and the place as it came, and that is the same search', async () => {
    await seedBistro();
    await seedPerson(database, 'menuqr', ANA, {
      addresses: [{ email: ANAS_ADDRESS }],
      news: Array.from({ length: 60 }, (_, index) => ({ at: minutesAgo(index), type: `type-${index}` })),
    });
    const visited = await start('/activity?app=menuqr');
    const asked: { person: string; before?: string }[] = [];
    const answers: (string | null)[] = [];
    await visited.page.route('**/lookups', async (route: Route) => {
      asked.push(route.request().postDataJSON() as (typeof asked)[number]);
      const response = await fetchAs(visited, route);
      answers.push(((await response.json()) as { next: string | null }).next);
      await route.fulfill({ response });
    });
    await find(visited, ANAS_ADDRESS);
    const lines = linesOf(visited);
    await lines.first().waitFor();
    expect(await lines.count()).toBe(50);
    // Typed since, but not searched for.
    await personField(visited).fill('someone else');
    await button(visited, 'Show older').click();
    await expect.poll(() => lines.count()).toBe(60);
    expect(asked).toEqual([{ person: ANAS_ADDRESS }, { person: ANA, before: answers[0] }]);
    await expect.poll(() => hasFocus(lines.nth(50))).toBe(true);
    expect(await button(visited, 'Show older').count()).toBe(0);
    expect(await lookedUp()).toBe(1);
  });

  it('several people with one address can be told apart, and one is chosen', async () => {
    await seedBistro();
    const email = 'family@mail.example';
    await seedPerson(database, 'menuqr', 'ben-1', {
      addresses: [
        { email, tenant: 'old-town', seenAt: minutesAgo(1440) },
        { email, tenant: 'harbour', seenAt: minutesAgo(3 * 1440) },
      ],
      news: [{ at: minutesAgo(5), type: 'order.ready' }],
    });
    await seedPerson(database, 'menuqr', 'cleo-2', { addresses: [{ email, seenAt: minutesAgo(2 * 1440) }] });
    const visited = await start('/activity?app=menuqr');
    await find(visited, email);
    const people = section(visited, '2 people have this address in menuqr').getByRole('listitem');
    await people.first().waitFor();
    expect(await people.count()).toBe(2);
    expect(await people.nth(0).innerText()).toMatch(/^ben-1[^]*Last seen .+, in old-town and harbour/);
    expect(await people.nth(1).innerText()).toMatch(/^cleo-2[^]*Last seen/);
    expect(await people.nth(1).innerText()).not.toMatch(/ in /);
    await visited.looksRight();
    await button(visited, 'Show ben-1').click();
    await history(visited).getByText('order.ready').waitFor();
    expect(await now(visited).innerText()).toContain('ben-1');
    await expect.poll(() => hasFocus(visited.page.getByRole('heading', { name: 'Last 30 days' }))).toBe(true);
    // Not in the field: they entered the address.
    expect(await personField(visited).inputValue()).toBe(email);
  });

  it('older lines that come too late are not put under the next search', async () => {
    await seedBistro();
    await seedPerson(database, 'menuqr', ANA, {
      news: Array.from({ length: 60 }, (_, index) => ({ at: minutesAgo(index), type: `type-${index}` })),
    });
    await seedPerson(database, 'menuqr', 'ben-1', { news: [{ at: minutesAgo(5), type: 'order.ready' }] });
    const visited = await start('/activity?app=menuqr');
    const [asked, late, arrived] = [gate(), gate(), gate()];
    await visited.page.route('**/lookups', async (route: Route) => {
      if (!(route.request().postDataJSON() as { before?: string }).before) return route.fallback();
      const response = await fetchAs(visited, route);
      asked.release();
      await late.opened;
      // The page has stopped waiting for it.
      await route.fulfill({ response }).catch(() => {});
      return arrived.release();
    });
    await find(visited, ANA);
    await button(visited, 'Show older').click();
    await asked.opened;
    await find(visited, 'ben-1');
    await now(visited).getByText('ben-1').waitFor();
    late.release();
    await arrived.opened;
    // Asked after it, so the page has had both by then.
    await visited.page.evaluate("fetch('/admin/api/me').then((answer) => answer.text())");
    expect(await now(visited).innerText()).toContain('ben-1');
    expect(await linesOf(visited).count()).toBe(1);

    // Nor under a new search for the same person.
    await find(visited, ANA);
    await history(visited).getByText('type-0').waitFor();
    expect(await linesOf(visited).count()).toBe(50);
  });

  it('another app or customer: the person and what was entered go', async () => {
    await seedBistro();
    await seedSalon();
    await seedAna();
    const visited = await start();
    // What was entered before the first app was chosen stays.
    await personField(visited).fill(ANA);
    await appField(visited).selectOption('menuqr');
    expect(await personField(visited).inputValue()).toBe(ANA);
    await find(visited, ANA);
    await now(visited).waitFor();
    await appField(visited).selectOption('bookings');
    await now(visited).waitFor({ state: 'detached' });
    expect(await personField(visited).inputValue()).toBe('');

    await appField(visited).selectOption('menuqr');
    await find(visited, ANA);
    await now(visited).waitFor();
    await filter(visited, 'Customer').selectOption('Bistro Group');
    await now(visited).waitFor({ state: 'detached' });
    expect(await personField(visited).inputValue()).toBe('');
  });

  it('nobody: says what it can mean, and lets them try again', async () => {
    await seedBistro();
    const visited = await start('/activity?app=menuqr');
    await personField(visited).fill('nobody@mail.example');
    await personField(visited).press('Enter');
    const said = finder(visited).getByRole('status');
    await said.getByText('Nobody found in menuqr').waitFor();
    const text = await said.innerText();
    for (const reason of ['30 days', 'typing mistake', 'deleted']) expect(text).toContain(reason);
    expect(await hasFocus(personField(visited))).toBe(true);
    await visited.looksRight();
  });

  it('someone who was sent nothing lately is not nobody', async () => {
    await seedBistro();
    await seedPerson(database, 'menuqr', ANA, { addresses: [{ email: ANAS_ADDRESS }] });
    const visited = await start('/activity?app=menuqr');
    await find(visited, ANA);
    await history(visited).getByText('Nothing was sent to them in the last 30 days.').waitFor();
    const text = await now(visited).innerText();
    expect(text).toMatch(/Phones\s+None/);
    expect(text).toMatch(/Turned off\s+Nothing/);
    await visited.looksRight();
  });

  it('needs an app and something to look for, before anything is asked', async () => {
    await seedBistro();
    const visited = await start();
    await finder(visited).waitFor();
    let asked = 0;
    visited.page.on('request', (request: Request) => (asked += Number(request.url().endsWith('/lookups'))));
    await finder(visited).getByRole('button', { name: 'Find', exact: true }).click();
    await finder(visited).getByRole('paragraph').getByText('Choose an app').waitFor();
    await finder(visited).getByText('Enter an email address or an id').waitFor();
    expect(await hasFocus(appField(visited))).toBe(true);
    expect(await finder(visited).getByRole('status').textContent()).not.toContain('saved');
    await visited.looksRight();
    expect(asked).toBe(0);
  });

  it('a search that fails says so and keeps what was entered', async () => {
    await seedBistro();
    const visited = await start('/activity?app=menuqr');
    visited.expected.add('500');
    await visited.page.route('**/lookups', (route) => route.fulfill({ status: 500, json: {} }), { times: 1 });
    await find(visited, 'nobody@mail.example');
    await finder(visited).getByRole('status').getByText('notify could not answer').waitFor();
    expect(await personField(visited).inputValue()).toBe('nobody@mail.example');
    await finder(visited).getByRole('button', { name: 'Find', exact: true }).click();
    await finder(visited).getByText('Nobody found in menuqr').waitFor();
  });

  it('is one press away when many events failed', async () => {
    await seedBistro();
    await seedFailed(
      admin,
      'menuqr',
      Array.from({ length: 20 }, () => ({})),
    );
    const visited = await start('/activity', { size: PHONE });
    await button(visited, 'Find a person').click();
    const title = visited.page.getByRole('heading', { name: 'Find a person' });
    expect(await hasFocus(title)).toBe(true);
    // The end of the page can be reached before the title is at the top.
    const { y } = (await title.boundingBox())!;
    expect(y).toBeGreaterThanOrEqual(0);
    expect(y).toBeLessThan(PHONE.height / 2);
  });
});

describe("a customer's people", () => {
  it('who can only look see the failed events, without a button and without Find a person', async () => {
    const bistro = await seedBistro();
    await seedSalon();
    await putOnList(bistro, DRITA, 'viewer');
    await seedFailed(admin, 'menuqr', [
      { type: 'order.new', people: 4 },
      { type: 'order.ready', sent: 100, failed: 70 },
    ]);
    await seedFailed(admin, 'termini', [{ type: 'visit.moved' }]);
    const visited = await start('/activity?app=menuqr', { token: await loginOf(DRITA) });
    await rowOf(visited, 'order.new').getByText('For 4 people').waitFor();
    expect(await visited.page.getByRole('navigation').getByRole('link').allInnerTexts()).toEqual([
      'Dashboard',
      'Activity',
      'Settings',
      'History',
    ]);
    expect(await failedEvents(visited).getByRole('button').count()).toBe(0);
    expect(await finder(visited).count()).toBe(0);
    expect(await button(visited, 'Find a person').count()).toBe(0);
    const text = await main(visited).innerText();
    expect(text).toContain('Someone who can change settings can retry or discard them.');
    expect(text).not.toMatch(/termini|visit|worker|log|Retry puts/);
    await visited.looksRight();
  });

  it('a manager can do all of it for their own customer', async () => {
    const bistro = await seedBistro();
    await seedSalon();
    await putOnList(bistro, DRITA, 'manager');
    await seedFailed(admin, 'menuqr', [{ type: 'order.new' }, { type: 'order.ready', failed: 6 }]);
    const visited = await start('/activity', { token: await loginOf(DRITA) });
    await button(visited, 'Retry all 2').waitFor();
    const text = await failedEvents(visited).innerText();
    expect(text).toContain("notify's team can say why.");
    expect(text).not.toMatch(/Bistro|log/);
    expect(await appField(visited).getByRole('option').allTextContents()).toEqual([
      'Choose an app',
      'bookings',
      'menuqr',
    ]);
    await visited.looksRight();
  });

  it('with two customers they get buttons only where they may use them', async () => {
    const [bistro, salon] = [await seedBistro(), await seedSalon()];
    await putOnList(bistro, DRITA, 'viewer');
    await putOnList(salon, DRITA, 'manager');
    const theirs = await seedFailed(
      admin,
      'menuqr',
      Array.from({ length: 60 }, () => ({ failed: 1 })),
    );
    await seedFailed(admin, 'termini', [{ type: 'visit.moved' }, { type: 'visit.new' }, { type: 'visit.new' }]);
    const visited = await start('/activity', { token: await loginOf(DRITA) });
    // Those are on the second page.
    await button(visited, 'Discard all 3').waitFor();
    expect(await rows(visited).getByRole('button').count()).toBe(0);
    await button(visited, 'Show older').click();
    await expect.poll(() => rows(visited).count()).toBe(63);
    expect(
      await rows(visited)
        .getByRole('button', { name: /^Discard/ })
        .count(),
    ).toBe(3);
    expect(await inRow(rowOf(visited, 'visit.moved'), 'Retry').count()).toBe(1);
    // Of the one they manage only, and there is just one app.
    expect(await appField(visited).inputValue()).toBe('termini');
    expect(
      await appField(visited)
        .getByRole('option', { name: /menuqr/ })
        .count(),
    ).toBe(0);
    await visited.looksRight();

    await button(visited, 'Discard all 3').click();
    await dialog(visited).getByText('3 events of termini').waitFor();
    await inDialog(visited, 'Discard 3 events').click();
    await saysAfterwards(visited, '3 events were discarded.');
    expect((await eventsLeft(admin)).failed.toSorted()).toEqual(theirs.toSorted());

    await filter(visited, 'Customer').selectOption('Bistro Group');
    await failedEvents(visited).getByText('Someone who can change settings').waitFor();
    expect(
      await failedEvents(visited)
        .getByRole('button', { name: /Retry|Discard/ })
        .count(),
    ).toBe(0);
    expect(await finder(visited).count()).toBe(0);
  });

  it("another customer's address is like one that doesn't exist", async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const [bistro, salon] = [await seedBistro(), await seedSalon()];
    await putOnList(bistro, DRITA, 'manager');
    await seedFailed(admin, 'termini', [{ type: 'visit.moved' }]);
    const visited = await prepare({ token: await loginOf(DRITA) });
    visited.expected.add('404');
    await visited.page.goto(`/activity?customer=${salon}`);
    await visited.page.getByRole('heading', { name: 'There is no such customer' }).waitFor();
    expect(await main(visited).innerText()).not.toMatch(/Salon|termini|visit/);
  });
});

it('the longest names stay inside the page and cover nothing', async () => {
  const app = `b${'a'.repeat(62)}`;
  await seedCustomer(database, { name: `C${'n'.repeat(79)}`, apps: [{ app, publisherId: '1' }] });
  await seedSalon();
  const type = 't'.repeat(100);
  const email = 'long@mail.example';
  const long = { tenant: 'w'.repeat(200) };
  await seedFailed(admin, app, [{ type, people: 1_000, sent: 5_000, failed: 4_900 }, { type }]);
  await seedPerson(database, app, 'x'.repeat(200), {
    addresses: [{ email, ...long }],
    off: [{ channel: 'push', type, ...long }],
    news: [{ at: minutesAgo(5), type, ...long, pushes: [{ status: 'failed', error: 'mail-address-private' }] }],
  });
  await seedPerson(database, app, 'y'.repeat(200), { addresses: [{ email }] });
  const visited = await start(`/activity?app=${app}`);
  await inRow(rows(visited).first(), 'Discard').click();
  await inDialog(visited, 'Discard').waitFor();
  await visited.looksRight();
  await inDialog(visited, 'Cancel').click();
  await find(visited, email);
  await section(visited, `2 people have this address in ${app}`).waitFor();
  await visited.looksRight();
  await button(visited, `Show ${'x'.repeat(200)}`).click();
  await history(visited).waitFor();
  await visited.looksRight();
});
