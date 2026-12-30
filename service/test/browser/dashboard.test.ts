import { Logger } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { PgBoss } from 'pg-boss';
import type { Browser, Route } from 'playwright';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MemberRole } from '../../src/admin/admin.contract.js';
import { WorkerStatus } from '../../src/channel-status/worker-status.service.js';
import { failureMeaning } from '../../src/common/failures.js';
import type { Database } from '../../src/db/database.js';
import { DATABASE } from '../../src/db/db.module.js';
import {
  accounts,
  accountStatus,
  adminLog,
  appAccounts,
  apps,
  bellStatus,
  customers,
  dailyCounts,
  deliveries,
  eventTypes,
  members,
  workerStatus,
} from '../../src/db/schema.js';
import { BOSS, FAN_OUT_DEAD } from '../../src/jobs/jobs.module.js';
import {
  button,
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
import { breakBellOf, seedCustomer } from '../support/customers.js';
import { call, type Harness, MAIL_LOGIN } from '../support/harness.js';
import { countedAt, dayBefore, seedDays, seedTypes } from '../support/numbers.js';

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);
// As the page writes a day in UTC.
const dayName = (daysAgo: number) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
    new Date(`${dayBefore(daysAgo)}T00:00:00Z`),
  );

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
  await admin.app.get<PgBoss>(BOSS).deleteAllJobs(FAN_OUT_DEAD);
  await admin.app.get(WorkerStatus).beat();
  await countedAt(database, minutesAgo(10));
});

afterEach(async () => {
  vi.restoreAllMocks();
  const visits = open;
  open = [];
  for (const one of visits) await one.close();
});

const prepare = async (token: string | null = owner, size = DESKTOP, hasTouch = false): Promise<Visit> => {
  const visited = await visit(browser, admin, token, { size, hasTouch });
  open.push(visited);
  return visited;
};
const start = async (path: string, token: string | null = owner, size = DESKTOP): Promise<Visit> => {
  const visited = await prepare(token, size);
  await visited.page.goto(path);
  return visited;
};
const choice = ({ page }: Visit, name: string) => page.getByRole('combobox', { name, exact: true });
const row = ({ page }: Visit, name: string) =>
  page.getByRole('row').filter({ has: page.getByText(name, { exact: true }) });
// One of the four numbers, with what is said below it.
const tile = ({ page }: Visit, name: string) =>
  page.locator('.tile').filter({ has: page.getByText(name, { exact: true }) });
const search = ({ page }: Visit) => new URL(page.url()).search;
// One of several, which share one panel. One alone is a section.
const problem = (visited: Visit, title: string) =>
  main(visited)
    .getByRole('listitem')
    .filter({ has: visited.page.getByRole('heading', { name: title, exact: true }) });
// Everything among the problems that can be pressed.
const buttons = async (visited: Visit) =>
  (
    await visited.page
      .locator('.problems')
      .locator('a, button, [role=button], [role=link], [onclick]')
      .allTextContents()
  ).map((text) => text.trim());
const status = ({ page }: Visit) => page.getByRole('main').getByRole('status').first();
const rangeOf = (from: number, to: number) => {
  const [first, last] = [dayName(from), dayName(to)];
  return `${first.split(' ')[1] === last.split(' ')[1] ? first.split(' ')[0] : first} to ${last}`;
};
// The numbers are there, and of these filters.
const settled = async (visited: Visit) => {
  await visited.page.locator('.figures[aria-busy=false]').waitFor();
};

const DRITA = '301';
const loginOf = (id: string) =>
  admin.zitadel.loginToken(id, { roles: ['notify:member'], email: 'drita@bistro.example' });
const putOnList = (customerId: string, userId: string, role: MemberRole) =>
  database.db.insert(members).values({ customerId, userId, role });

// What the page itself would send.
const send = async (method: string, path: string, body: unknown) => {
  const answer = await call(admin.url, method, `/admin/api/customers/${path}`, {
    bearer: owner,
    origin: admin.url,
    body,
  });
  expect(answer.status).toBeLessThan(300);
  return answer.body as { id: string };
};
const MAIL = { host: 'smtp.bistro.example', port: 587, from: 'hello@bistro.example', ...MAIL_LOGIN };
const EXPO = { accessToken: 'made-up-token' };

// An account that failed, as the worker would have written it.
const breakAccount = async (
  customerId: string,
  app: string,
  channel: 'email' | 'push' = 'email',
  failureCode = 'mail-login-refused',
) => {
  const isMail = channel === 'email';
  const { id: accountId } = await send(
    'POST',
    `${customerId}/accounts`,
    isMail ? { provider: 'smtp', name: 'Mail server', ...MAIL } : { provider: 'expo', name: 'Expo', ...EXPO },
  );
  await send('PATCH', `${customerId}/apps/${app}`, { accounts: { [channel]: accountId } });
  const [account] = await database.db.select().from(accounts).where(eq(accounts.id, accountId));
  await database.db.insert(accountStatus).values({
    accountId,
    settingsAt: account!.changedAt,
    failureCode,
    failingSince: minutesAgo(130),
    lastFailureAt: new Date(),
  });
  return accountId;
};

const seedBistro = async () => {
  const customer = await seedCustomer(database, {
    name: 'Bistro Group',
    apps: [
      { app: 'menuqr', publisherId: '1001' },
      { app: 'bookings', publisherId: '1002' },
    ],
  });
  await seedTypes(database, 'menuqr', ['order.ready', 'order.new']);
  await seedDays(database, 'menuqr', [
    {
      days: 2,
      type: 'order.ready',
      push: { delivered: 1000, failed: 20 },
      email: { sent: 300 },
      bell: { lines: 200, read: 100 },
    },
    { days: 1, type: 'order.new', push: { delivered: 200, sent: 7, skipped: 3 }, email: { failed: 80 } },
    { days: 40, type: 'order.ready', push: { delivered: 1000 }, bell: { lines: 100, read: 40 } },
    { days: 58, type: 'order.ready', push: { delivered: 0 } },
  ]);
  await seedDays(database, 'bookings', [{ days: 3, email: { sent: 150 } }]);
  return customer;
};
const seedSalon = async () => {
  const customer = await seedCustomer(database, {
    name: 'Salon Arta',
    apps: [{ app: 'termini', publisherId: '2001' }],
  });
  await seedDays(database, 'termini', [{ days: 2, push: { delivered: 40 }, bell: { lines: 10, read: 9 } }]);
  return customer;
};

describe('the numbers', () => {
  it('of all customers: tiles, a chart per channel and a table that says who is behind them', async () => {
    const bistro = await seedBistro();
    await seedSalon();
    await breakAccount(bistro, 'menuqr');
    const visited = await start('/');
    const { page } = visited;
    await heading(visited, 'Dashboard').waitFor();
    await settled(visited);
    expect(await page.title()).toBe('Dashboard - notify');
    expect(await page.getByRole('navigation').getByRole('link').allInnerTexts()).toEqual([
      'Dashboard',
      'Activity',
      'Customers',
      'History',
    ]);
    expect(await link(visited, 'Dashboard').getAttribute('aria-current')).toBe('page');

    // 1,240 pushes and 450 emails. Before: 1,000 pushes.
    expect(await tile(visited, 'Sent').innerText()).toBe('Sent\n1,690\n69% more than before');
    expect(await tile(visited, 'Failed').innerText()).toBe('Failed\n100\n5.6% of all');
    // 109 of 210, and 40 of 100 before.
    expect(await tile(visited, 'Read in the bell').innerText()).toBe(
      'Read in the bell\n52%\n12 points more than before',
    );
    expect(await tile(visited, 'Waiting now').innerText()).toBe('Waiting now\n0\nNothing is waiting');
    const text = await main(visited).innerText();
    expect(text).toContain(`${rangeOf(29, 1)} compared with ${rangeOf(58, 30)}`);
    expect(text).toMatch(/Counted every hour, last .*at \d\d:\d\d/);
    expect(text).toContain("7 more pushes wait for Expo's answer");
    expect(text).toContain('3 pushes were held back');
    expect(text).not.toMatch(/NaN|undefined|unanswered|skipped|outcome/);

    expect(await section(visited, 'Push').locator('.legend').innerText()).toMatch(/1,240\s+accepted\s+20\s+failed/);
    expect(await section(visited, 'Email').locator('.legend').innerText()).toMatch(/450\s+sent\s+80\s+failed/);
    const table = section(visited, 'By customer').getByRole('table');
    expect(await table.getByRole('row').allInnerTexts()).toEqual([
      expect.stringMatching(/^Customer\s+Push\s+Email\s+Failed\s+State$/),
      expect.stringMatching(/^Bistro Group\s+1,200\s+450\s+5\.7%\s+Email failing$/),
      expect.stringMatching(/^Salon Arta\s+40\s+0\s+0%\s+No account failing$/),
    ]);
    // What is broken comes first.
    const { y } = (await section(visited, 'Email is failing for Bistro Group').boundingBox())!;
    expect(y).toBeLessThan((await tile(visited, 'Sent').boundingBox())!.y);
    await visited.looksRight();
  });

  it('a click on a row goes from customers to apps to types, and back leads back', async () => {
    const bistro = await seedBistro();
    await seedSalon();
    const visited = await start('/');
    const { page } = visited;
    // Beside the name, too.
    await row(visited, 'Bistro Group').getByText('1,200').click();
    await section(visited, 'By app').waitFor();
    await settled(visited);
    expect(search(visited)).toBe(`?customer=${bistro}`);
    await expect.poll(() => hasFocus(page.getByRole('heading', { name: 'By app' }))).toBe(true);
    expect(await choice(visited, 'Customer').inputValue()).toBe(bistro);
    expect(await main(visited).innerText()).not.toContain('termini');
    await visited.looksRight();

    await link(visited, 'menuqr').click();
    await section(visited, 'By type').waitFor();
    await settled(visited);
    expect(await main(visited).innerText()).toContain('Without emails: one can hold several types');
    await visited.looksRight();

    await link(visited, 'order.ready').click();
    await main(visited).getByText("Emails can't be counted for one type").waitFor();
    await settled(visited);
    expect(search(visited)).toBe(`?customer=${bistro}&app=menuqr&type=order.ready`);
    expect(await tile(visited, 'Sent').innerText()).toMatch(/^Sent\n1,000\n/);
    // A note, not an empty card, and push gets the room.
    expect(await section(visited, 'Email').count()).toBe(0);
    expect((await section(visited, 'Push').boundingBox())!.width).toBeGreaterThan(1000);
    // There is nothing further down.
    expect(await section(visited, 'By type').getByRole('link').count()).toBe(0);
    await visited.looksRight();

    await page.goBack();
    await link(visited, 'order.new').waitFor();
    expect(search(visited)).toBe(`?customer=${bistro}&app=menuqr`);
    await page.goBack();
    await section(visited, 'By app').waitFor();
    await page.goBack();
    await section(visited, 'By customer').waitFor();
    expect(search(visited)).toBe('');
    await page.goForward();
    await section(visited, 'By app').waitFor();
    expect(await choice(visited, 'Customer').inputValue()).toBe(bistro);
  });

  it('a click on the link of a row counts once for back', async () => {
    await seedBistro();
    const visited = await start('/');
    const entries = () => visited.page.evaluate('history.length') as Promise<number>;
    await link(visited, 'menuqr').waitFor();
    const before = await entries();
    await link(visited, 'menuqr').click();
    await section(visited, 'By type').waitFor();
    expect(await entries()).toBe(before + 1);
  });

  it('daily emails of one app can not be split by type, and the page says so', async () => {
    await seedBistro();
    const visited = await start('/?app=menuqr&channel=email');
    await section(visited, 'By type').getByText("Emails can't be split by type").waitFor();
    expect(await tile(visited, 'Sent').innerText()).toMatch(/^Sent\n300\n/);
    expect(await section(visited, 'Push').count()).toBe(0);
    await visited.looksRight();
  });

  it('are there for each day, by keyboard, with the mouse, and as a table', async () => {
    await seedBistro();
    const visited = await start('/?days=7');
    const push = section(visited, 'Push');
    const slider = push.getByRole('slider', { name: 'Push, day by day' });
    const legend = push.locator('.legend');
    const shown = push.locator('.days');
    await visited.tabTo(slider);
    expect(await slider.getAttribute('aria-valuetext')).toBe(`${dayName(0)}: 0 accepted, 0 failed`);
    await visited.page.keyboard.press('ArrowLeft');
    await visited.page.keyboard.press('ArrowLeft');
    expect(await slider.getAttribute('aria-valuetext')).toBe(`${dayName(2)}: 1,000 accepted, 20 failed`);
    expect(await shown.innerText()).toBe(dayName(2));
    expect(await legend.innerText()).toMatch(/1,000\s+accepted\s+20\s+failed/);
    await visited.looksRight();
    await visited.page.keyboard.press('Tab');
    await expect.poll(() => legend.innerText()).toMatch(/1,200\s+accepted/);

    // The middle of the sixth of seven days.
    await slider.scrollIntoViewIfNeeded();
    const { x, y, width, height } = (await slider.boundingBox())!;
    await visited.page.mouse.move(x + (width * 5.5) / 7, y + height / 2);
    expect(await shown.innerText()).toBe(dayName(1));
    expect(await legend.innerText()).toMatch(/200\s+accepted\s+0\s+failed/);
    await heading(visited, 'Dashboard').hover();
    await expect.poll(() => shown.innerText()).toContain(' to ');

    const table = push.getByRole('table', { name: 'Push per day' });
    expect(await table.getByRole('row').count()).toBe(8);
    expect(await table.getByRole('row').nth(5).textContent()).toBe(`${dayName(2)}1,00020`);
  });

  // As many pushes as days ago, and one more: each day has its own number.
  const seedStairs = () =>
    seedDays(
      database,
      'menuqr',
      [0, 1, 2, 3, 4, 5, 6].map((days) => ({ days, push: { delivered: days + 1 } })),
    );
  const openChart = async (address: string, size: typeof PHONE, hasTouch: boolean) => {
    const visited = await prepare(owner, size, hasTouch);
    await visited.page.goto(address);
    const push = section(visited, 'Push');
    const slider = push.getByRole('slider');
    await slider.scrollIntoViewIfNeeded();
    const box = (await slider.boundingBox())!;
    // A share of the width of the bars, in their middle.
    const at = (part: number) => [box.x + box.width * part, box.y + box.height / 2] as const;
    const said = async () => {
      // All that a press sets off has happened when the next picture is there.
      await visited.page.screenshot();
      return `${await push.locator('.days').innerText()}: ${/[\d,]+/.exec(await push.locator('.legend').innerText())![0]}`;
    };
    return { visited, slider, at, said };
  };

  it('a tapped day says its numbers until it, another or something else is tapped', async () => {
    await seedCustomer(database, { name: 'Bistro Group', apps: [{ app: 'menuqr', publisherId: '1' }] });
    await seedStairs();
    const { visited, slider, at, said } = await openChart('/?days=7', PHONE, true);
    const { touchscreen } = visited.page;
    const all = `${rangeOf(6, 0)}: 28`;
    expect(await said()).toBe(all);
    for (const [column, daysAgo] of [
      [0, 6],
      [3, 3],
      [6, 0],
    ] as const) {
      await touchscreen.tap(...at((column + 0.5) / 7));
      expect(await said()).toBe(`${dayName(daysAgo)}: ${daysAgo + 1}`);
      expect(await slider.inputValue()).toBe(String(column));
    }
    await visited.looksRight();
    expect(await said()).toBe(`${dayName(0)}: 1`);
    await touchscreen.tap(...at(6.5 / 7));
    expect(await said()).toBe(all);

    // The edges of a column are still that column.
    await touchscreen.tap(...at(0.13));
    expect(await said()).toBe(`${dayName(6)}: 7`);
    await touchscreen.tap(...at(0.16));
    expect(await said()).toBe(`${dayName(5)}: 6`);
    await main(visited).getByText('Failed', { exact: true }).first().tap();
    expect(await said()).toBe(all);
  });

  it('a click shows the day under the pointer, and the arrow keys go on from there', async () => {
    await seedCustomer(database, { name: 'Bistro Group', apps: [{ app: 'menuqr', publisherId: '1' }] });
    await seedStairs();
    const { visited, slider, at, said } = await openChart('/?days=7', DESKTOP, false);
    await visited.page.mouse.click(...at(0.1));
    expect(await said()).toBe(`${dayName(6)}: 7`);
    await visited.page.mouse.click(...at(0.27));
    expect(await said()).toBe(`${dayName(5)}: 6`);
    expect(await slider.inputValue()).toBe('1');
    await visited.page.mouse.move(0, 0);
    await slider.focus();
    await visited.page.keyboard.press('ArrowRight');
    expect(await said()).toBe(`${dayName(4)}: 5`);
  });

  // The boxes of a chart's bars as they are drawn, from left to right.
  interface Bar {
    sent: { top: number; bottom: number; height: number; left: number; right: number } | null;
    failed: Bar['sent'];
    fills: string[];
  }
  const barsOf = (visited: Visit, name: string): Promise<Bar[]> =>
    section(visited, name)
      .locator('.plot svg')
      .evaluate((svg: any) => {
        const boxOf = (path: any) => {
          if (!path?.getAttribute('d')) return null;
          const { top, bottom, height, left, right } = path.getBoundingClientRect();
          return { top, bottom, height, left, right };
        };
        return [...svg.querySelectorAll('.bar')].map((bar: any) => {
          const [sent, failed] = [bar.querySelector('.sent'), bar.querySelector('.striped')];
          const fillOf = (path: any) => path.computedStyleMap().get('fill').toString();
          return { sent: boxOf(sent), failed: boxOf(failed), fills: [sent, failed].map(fillOf) };
        });
      });

  it('are as high as they are many, with the failed ones striped on top', async () => {
    await seedCustomer(database, { name: 'Bistro Group', apps: [{ app: 'menuqr', publisherId: '1' }] });
    await seedDays(database, 'menuqr', [
      { days: 2, push: { delivered: 600, failed: 200 } },
      { days: 1, push: { delivered: 400 } },
      { days: 0, push: { failed: 80 } },
    ]);
    const visited = await start('/?days=7');
    await section(visited, 'Push').locator('.plot svg').waitFor();
    const bars = await barsOf(visited, 'Push');
    expect(bars.length).toBe(7);
    const [both, sentOnly, failedOnly] = bars.slice(4);
    expect(bars.slice(0, 4).every(({ sent, failed }) => !sent && !failed)).toBe(true);
    // The axis ends at 800, 140 px up. Two of them are the gap.
    const { sent, failed } = both!;
    expect(failed!.top).toBeCloseTo(sent!.bottom - 140, 0);
    expect(failed!.height).toBeCloseTo(35, 0);
    expect(sent!.height).toBeCloseTo(103, 0);
    expect(failed!.bottom).toBeLessThan(sent!.top);
    expect(sentOnly!.sent!.height).toBeCloseTo(70, 0);
    expect(sentOnly!.failed).toBeNull();
    expect(failedOnly!.failed!.height).toBeCloseTo(14, 0);
    expect(failedOnly!.sent).toBeNull();
    expect(failedOnly!.failed!.bottom).toBeCloseTo(sent!.bottom, 0);
    // One color, and a pattern of two.
    expect(both!.fills).toEqual([expect.stringMatching(/^rgb/), expect.stringMatching(/^url\(/)]);
    const pattern = section(visited, 'Push').locator('.plot pattern rect');
    expect(await pattern.count()).toBe(2);
  });

  it('90 days are weeks on a phone, inside the chart and beside each other', async () => {
    await seedCustomer(database, { name: 'Bistro Group', apps: [{ app: 'menuqr', publisherId: '1' }] });
    await seedDays(
      database,
      'menuqr',
      Array.from({ length: 90 }, (_, days) => ({ days, push: { delivered: 10, failed: 2 } })),
    );
    const visited = await start('/?days=90', owner, PHONE);
    const push = section(visited, 'Push');
    await push.getByText(`${rangeOf(89, 0)}, by week`).waitFor();
    const bars = await barsOf(visited, 'Push');
    // The first one has only six days.
    expect(bars.length).toBe(13);
    const frame = (await push.locator('.plot').boundingBox())!;
    bars.forEach(({ sent }, index) => {
      expect(sent!.right - sent!.left).toBeGreaterThanOrEqual(4);
      expect(sent!.left).toBeGreaterThanOrEqual(index ? bars[index - 1]!.sent!.right + 1 : frame.x);
      expect(sent!.right).toBeLessThanOrEqual(frame.x + frame.width);
    });
    const slider = push.getByRole('slider', { name: 'Push, week by week' });
    expect(await slider.getAttribute('aria-valuetext')).toBe(`${rangeOf(6, 0)}: 70 accepted, 14 failed`);
    await slider.focus();
    await visited.page.keyboard.press('Home');
    expect(await push.locator('.days').innerText()).toBe(rangeOf(89, 84));
    expect(await push.locator('.legend').innerText()).toMatch(/60\s+accepted\s+12\s+failed/);
    // A reader that can't see the bars still gets every day.
    expect(await push.getByRole('table', { name: 'Push per day' }).getByRole('row').count()).toBe(91);
    await visited.looksRight();
  });

  it('90 days stay days where there is room', async () => {
    await seedBistro();
    const visited = await start('/?days=90&channel=push');
    await section(visited, 'Push').locator('.plot svg').waitFor();
    expect((await barsOf(visited, 'Push')).length).toBe(90);
    expect(await section(visited, 'Push').locator('.days').innerText()).toBe(rangeOf(89, 0));
  });

  it('say of pushes that only wait for an answer neither that they were sent nor that they were not', async () => {
    await seedCustomer(database, { name: 'Bistro Group', apps: [{ app: 'menuqr', publisherId: '1' }] });
    await seedDays(database, 'menuqr', [{ days: 1, push: { sent: 7 } }]);
    const visited = await start('/');
    await section(visited, 'Push').getByText("7 pushes wait for Expo's answer").waitFor();
    expect(await main(visited).innerText()).not.toMatch(/No push was sent|Nothing was sent/);
    expect(await tile(visited, 'Sent').innerText()).toBe("Sent\n0\n7 pushes wait for Expo's answer");
    expect(await row(visited, 'menuqr').innerText()).toMatch(/No account failing$/);
    await visited.looksRight();
  });

  it('the state of an app is only what is known of it', async () => {
    await seedCustomer(database, {
      name: 'Bistro Group',
      apps: [
        { app: 'bell-only', publisherId: '1' },
        { app: 'no-account', publisherId: '2' },
      ],
    });
    await seedDays(database, 'bell-only', [{ days: 1, bell: { lines: 50, read: 20 } }]);
    // It has no account any more, so nobody can say that it works.
    await seedDays(database, 'no-account', [{ days: 1, push: { delivered: 5 } }]);
    const visited = await start('/');
    await settled(visited);
    expect(await row(visited, 'bell-only').innerText()).toMatch(/^bell-only\s+0\s+0\s+None\s+Nothing sent$/);
    expect(await row(visited, 'no-account').innerText()).toMatch(/^no-account\s+5\s+0\s+0%\s+No account failing$/);
    expect(await main(visited).innerText()).not.toMatch(/Not used|Working/);
  });

  it('the table is cards on a phone, and its columns stay where they are on the way down', async () => {
    const bistro = await seedBistro();
    await seedSalon();
    const visited = await start('/');
    const place = async (name: string, column: string) =>
      (await row(visited, name).locator(`td[data-label="${column}"]`).boundingBox())!;
    const headEnds = async () => {
      const ends: Record<string, number> = {};
      for (const head of ['Push', 'Failed']) {
        const box = (await visited.page.getByRole('columnheader', { name: head, exact: true }).last().boundingBox())!;
        ends[head] = Math.round(box.x + box.width);
      }
      return ends;
    };
    await settled(visited);
    expect((await place('Bistro Group', 'Push')).y).toBe((await place('Bistro Group', 'Customer')).y);
    const ends = await headEnds();
    await visited.page.setViewportSize(PHONE);
    const [name, push, email, state] = [
      await place('Bistro Group', 'Customer'),
      await place('Bistro Group', 'Push'),
      await place('Bistro Group', 'Email'),
      await place('Bistro Group', 'State'),
    ];
    expect(push.y).toBeGreaterThanOrEqual(name.y + name.height);
    expect(email.y).toBe(push.y);
    expect(email.x).toBeGreaterThanOrEqual(push.x + push.width);
    expect(state.y).toBeGreaterThanOrEqual(push.y + push.height);
    const label = `getComputedStyle(document.querySelector('.numbers tbody td[data-label="Push"]'), '::before').content`;
    expect(await visited.page.evaluate(label)).toMatch(/Push/);

    await visited.page.setViewportSize(DESKTOP);
    for (const address of [`/?customer=${bistro}`, '/?app=menuqr', '/?app=menuqr&type=order.new']) {
      await visited.page.goto(address);
      await settled(visited);
      expect(await headEnds(), address).toEqual(ends);
    }
  });

  it('small print is one line, and explains itself when asked', async () => {
    await seedBistro();
    const visited = await start('/', owner, PHONE);
    await settled(visited);
    const lines = `[...document.querySelectorAll('.figures p.small')]
      .filter((note) => note.checkVisibility() && note.getBoundingClientRect().height > 1.7 * parseFloat(getComputedStyle(note).lineHeight))
      .map((note) => note.textContent)`;
    expect(await visited.page.evaluate(lines)).toEqual([]);
    const meaning = main(visited).getByText('Google or Apple took the push');
    expect(await meaning.isVisible()).toBe(false);
    const question = main(visited).getByText('What do these mean?');
    await question.click();
    await meaning.waitFor();
    await main(visited).getByText('Days are days in UTC').waitFor();
    await visited.looksRight();
  });

  it('say that something is not sent apart from not counted, and never show a share of nothing', async () => {
    await seedCustomer(database, { name: 'Salon Arta', apps: [{ app: 'termini', publisherId: '1' }] });
    const visited = await start('/');
    await section(visited, 'Push').getByText('No push was sent in these 30 days.').waitFor();
    await section(visited, 'Email').getByText('No email was sent in these 30 days.').waitFor();
    expect(await tile(visited, 'Sent').innerText()).toBe('Sent\n0\nNothing was sent');
    expect(await tile(visited, 'Failed').innerText()).toBe('Failed\n0\nNothing was sent');
    expect(await tile(visited, 'Read in the bell').innerText()).toBe(
      'Read in the bell\nNone\nNothing was put in the bell',
    );
    expect(await row(visited, 'termini').innerText()).toMatch(/^termini\s+0\s+0\s+None\s+Nothing sent$/);
    expect(await main(visited).innerText()).not.toMatch(/NaN|%/);
    await visited.looksRight();

    await countedAt(database, null);
    await visited.page.reload();
    await main(visited).getByText('Nothing was counted yet.', { exact: true }).waitFor();
    // Seen once and read out the same.
    expect((await visited.page.locator('.figures').innerText()).match(/counted yet/g)).toEqual(['counted yet']);
    expect(await visited.page.locator('.tile').count()).toBe(0);
    expect(await status(visited).textContent()).toContain('Nothing was counted yet');
    expect(await status(visited).textContent()).not.toMatch(/\d+ (messages|failed)/);
    await visited.looksRight();
  });

  it('there is nothing to compare with in the first days', async () => {
    await seedSalon();
    const visited = await start('/');
    await settled(visited);
    expect(await tile(visited, 'Sent').innerText()).toBe('Sent\n40\nNothing to compare with yet');
    expect(await main(visited).innerText()).not.toContain('compared with');
  });

  it('without an app there is only what comes first', async () => {
    const visited = await start('/');
    await main(visited).getByText('No apps yet.').waitFor();
    expect(await status(visited).textContent()).toBe('No apps yet');
    await visited.looksRight();
    await link(visited, 'Go to Customers').click();
    await heading(visited, 'Customers').waitFor();

    const empty = await seedCustomer(database, { name: 'Salon Arta', apps: [] });
    await seedBistro();
    await visited.page.goto(`/?customer=${empty}`);
    await main(visited).getByText('Salon Arta has no apps yet.').waitFor();
    await visited.looksRight();
    await link(visited, 'Open Salon Arta').click();
    await heading(visited, 'Salon Arta').waitFor();
  });

  it('points out that they are old', async () => {
    await seedBistro();
    await countedAt(database, minutesAgo(5 * 60 + 10));
    const visited = await start('/');
    await main(visited).getByText('Last counted 5 h ago, normally every hour').waitFor();
    await visited.looksRight();
  });

  it('says how long something waits', async () => {
    await seedBistro();
    await database.db.insert(deliveries).values({
      eventId: '8a0f4c1e-0000-4000-8000-000000000001',
      app: 'menuqr',
      recipient: 'somebody',
      channel: 'push',
      token: 'made up',
      createdAt: minutesAgo(40.5),
    });
    const visited = await start('/');
    await settled(visited);
    expect(await tile(visited, 'Waiting now').innerText()).toBe('Waiting now\n1\nThe oldest for 40 min');
  });

  it('the longest names stay inside the page and cover nothing', async () => {
    const [app, second] = [`b${'a'.repeat(62)}`, `c${'a'.repeat(62)}`];
    const customer = await seedCustomer(database, {
      name: `C${'n'.repeat(79)}`,
      apps: [
        { app, publisherId: '1' },
        { app: second, publisherId: '2' },
      ],
    });
    await seedSalon();
    const type = 't'.repeat(100);
    await seedDays(database, app, [
      {
        days: 1,
        type,
        push: { delivered: 1_234_567, failed: 1 },
        email: { sent: 7_654_321 },
        bell: { lines: 3, read: 1 },
      },
    ]);
    for (const channel of ['push', 'email'] as const) {
      await breakAccount(customer, app, channel, channel === 'push' ? 'UNAUTHORIZED' : 'mail-address-private');
    }
    await breakBellOf(admin, app, minutesAgo(130));
    const visited = await start('/');
    await settled(visited);
    expect(await row(visited, `C${'n'.repeat(79)}`).innerText()).toContain('Push, email and bell failing');
    expect(await main(visited).innerText()).toContain('under 0.1%');
    expect(await status(visited).textContent()).toMatch(/30 days: 8,888,928 messages sent, 1 failed$/);
    await visited.looksRight();
    await visited.page.goto(`/?customer=${customer}&app=${app}&channel=push&type=${type}`);
    await settled(visited);
    await visited.looksRight();
  });
});

describe('the filters', () => {
  it.each([
    ['a phone', PHONE],
    ['a wide screen', DESKTOP],
  ])('work by keyboard, and are in the address (%s)', async (_what, size) => {
    const bistro = await seedBistro();
    const salon = await seedSalon();
    const visited = await start('/', owner, size);
    const { page, tabTo } = visited;
    await settled(visited);
    await tabTo(page.getByRole('radio', { name: '30 days' }));
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => search(visited)).toBe('?days=7');
    expect(await hasFocus(page.getByRole('radio', { name: '7 days' }))).toBe(true);

    if (size === PHONE) {
      expect(await choice(visited, 'Customer').isVisible()).toBe(false);
      await tabTo(button(visited, 'Filters'));
      await page.keyboard.press('Enter');
      expect(await button(visited, 'Filters').getAttribute('aria-expanded')).toBe('true');
      await visited.looksRight();
    }
    expect(await page.getByRole('combobox').count()).toBe(3);
    await tabTo(choice(visited, 'Customer'));
    await choice(visited, 'Customer').selectOption({ label: 'Bistro Group' });
    await tabTo(choice(visited, 'App'));
    expect(await choice(visited, 'App').getByRole('option').allTextContents()).toEqual([
      'All apps',
      'bookings',
      'menuqr',
    ]);
    await choice(visited, 'App').selectOption('menuqr');
    // The types come with the answer for the app.
    await choice(visited, 'Type').waitFor();
    await tabTo(choice(visited, 'Type'));
    await choice(visited, 'Type').selectOption('order.new');
    await settled(visited);
    expect(search(visited)).toBe(`?days=7&customer=${bistro}&app=menuqr&type=order.new`);
    expect(await tile(visited, 'Sent').innerText()).toMatch(/^Sent\n200\n/);
    if (size === PHONE) await button(visited, 'Filters, 3 set').waitFor();
    await visited.looksRight();

    // A type has no emails, and an app belongs to one customer.
    await choice(visited, 'Channel').selectOption('email');
    expect(search(visited)).toBe(`?days=7&customer=${bistro}&app=menuqr&channel=email`);
    await choice(visited, 'Customer').selectOption(salon);
    expect(search(visited)).toBe(`?days=7&customer=${salon}&channel=email`);
    await settled(visited);

    if (size === PHONE) {
      await button(visited, 'Filters, 2 set').click();
      await main(visited).getByText('Only Salon Arta, Email').waitFor();
      await visited.looksRight();
      await button(visited, 'Filters, 2 set').click();
    }
    await tabTo(button(visited, 'Clear filters'));
    await page.keyboard.press('Enter');
    await expect.poll(() => search(visited)).toBe('?days=7');
    expect(await button(visited, 'Clear filters').count()).toBe(0);
    expect(await hasFocus(heading(visited, 'Dashboard'))).toBe(true);
  });

  it('a bookmarked view opens as it was', async () => {
    const bistro = await seedBistro();
    await seedSalon();
    const visited = await start(`/?days=90&customer=${bistro}&app=menuqr&channel=push`);
    await settled(visited);
    expect(await visited.page.getByRole('radio', { name: '90 days' }).isChecked()).toBe(true);
    expect(await choice(visited, 'App').inputValue()).toBe('menuqr');
    expect(await choice(visited, 'Channel').inputValue()).toBe('push');
    expect(await tile(visited, 'Sent').innerText()).toMatch(/^Sent\n2,200\n/);
    expect(search(visited)).toBe(`?days=90&customer=${bistro}&app=menuqr&channel=push`);
    await visited.looksRight();
  });

  it('nonsense in the address is left out, and the address is put right', async () => {
    await seedBistro();
    const visited = await start('/?days=1000&customer=%3Cb%3E&app=menuqr&channel=fax&type=..%2F&x=1');
    await section(visited, 'By type').waitFor();
    expect(search(visited)).toBe('?app=menuqr');
    expect(await visited.page.getByRole('radio', { name: '30 days' }).isChecked()).toBe(true);
    // It was put right in place, so back doesn't lead to it.
    expect(await visited.page.evaluate('history.length')).toBeLessThanOrEqual(2);
  });

  it.each([
    [
      'customer',
      '?customer=8a0f4c1e-0000-4000-8000-000000000009&channel=push',
      'There is no such customer',
      '?channel=email',
    ],
    ['app', '?days=7&app=gone', 'There is no such app', '?days=7&channel=email'],
    ['type', '?app=menuqr&type=gone', 'There is no such type', '?app=menuqr&channel=email'],
  ])('that name a %s that is gone say so, without zeros, and can be changed', async (_what, address, title, next) => {
    await seedBistro();
    await seedSalon();
    const visited = await prepare();
    visited.expected.add('404');
    await visited.page.goto(`/${address}`);
    await visited.page.getByRole('heading', { name: title }).waitFor();
    expect(await status(visited).textContent()).toBe(title);
    expect(await visited.page.locator('.tile').count()).toBe(0);
    expect(await visited.page.getByRole('table').count()).toBe(0);
    expect(await choice(visited, 'Customer').getByRole('option').count()).toBe(3);
    await visited.looksRight();
    await choice(visited, 'Channel').selectOption('email');
    await tile(visited, 'Sent').waitFor();
    expect(search(visited)).toBe(next);

    await visited.page.goBack();
    await button(visited, 'Show everything').click();
    await section(visited, 'By customer').waitFor();
    expect(await hasFocus(heading(visited, 'Dashboard'))).toBe(true);
  });

  it('are not offered where there is nothing to choose, and what a row chose can be undone', async () => {
    await seedSalon();
    const visited = await start('/');
    await settled(visited);
    expect(await choice(visited, 'Customer').count()).toBe(0);
    expect(await choice(visited, 'App').count()).toBe(0);
    await link(visited, 'termini').click();
    await section(visited, 'By type').waitFor();
    await button(visited, 'Clear filters').click();
    await section(visited, 'By app').waitFor();
  });

  it('the app stays among them as long as it is chosen, also of a customer with only one', async () => {
    const salon = await seedSalon();
    await seedBistro();
    const visited = await start(`/?customer=${salon}`);
    await settled(visited);
    expect(await choice(visited, 'App').count()).toBe(0);
    await visited.page.goto(`/?customer=${salon}&app=termini`);
    await settled(visited);
    expect(await choice(visited, 'App').inputValue()).toBe('termini');
    await choice(visited, 'App').selectOption('');
    await section(visited, 'By app').waitFor();
  });

  it('a channel has no bell, so what was read there is left out', async () => {
    await seedBistro();
    const visited = await start('/?channel=push');
    await settled(visited);
    expect(await visited.page.locator('.tile dt').allInnerTexts()).toEqual(['Sent', 'Failed', 'Waiting now']);
    await visited.looksRight();
  });

  it('are lists of the browser with an arrow of our own', async () => {
    await seedBistro();
    const visited = await start('/');
    await settled(visited);
    const select = choice(visited, 'Channel');
    expect(
      await select.evaluate((element: any) => element.ownerDocument.defaultView.getComputedStyle(element).appearance),
    ).toBe('none');
    const [box, arrow] = [
      (await select.boundingBox())!,
      (await select.locator('xpath=..').locator('svg').boundingBox())!,
    ];
    expect(box.x + box.width - (arrow.x + arrow.width)).toBeCloseTo(12, 0);
  });

  it('come back after a new login', async () => {
    await seedBistro();
    const visited = await start('/?days=7&app=menuqr');
    await settled(visited);
    visited.login.token = await admin.zitadel.loginToken('owner', { ...OWNER, expiresIn: -60 });
    visited.expected.add('401');
    await visited.page.getByRole('radio', { name: '90 days' }).check();
    const again = visited.page.getByRole('dialog').getByRole('link', { name: 'Sign in again' });
    expect(await again.getAttribute('href')).toBe('/oauth2/start?rd=/%3Fdays%3D90%26app%3Dmenuqr');
  });
});

describe('while numbers load', () => {
  it('says so at first, and has an error with a way to try again', async () => {
    await seedBistro();
    const visited = await prepare();
    const answer = gate();
    await visited.page.route(
      '**/admin/api/dashboard*',
      async (route: Route) => {
        await answer.opened;
        return route.fulfill({ status: 500, json: { code: 'internal-error', message: 'Something went wrong' } });
      },
      { times: 1 },
    );
    visited.expected.add('500');
    await visited.page.goto('/');
    await main(visited).getByText('Loading…').waitFor();
    await visited.looksRight();
    answer.release();
    await button(visited, 'Try again').waitFor();
    expect(await visited.page.locator('.tile').count()).toBe(0);
    await visited.looksRight();
    await button(visited, 'Try again').click();
    await settled(visited);
    await expect.poll(() => hasFocus(heading(visited, 'Dashboard'))).toBe(true);
  });

  it('the old ones stay, dimmed, and a late answer does not replace a newer one', async () => {
    await seedBistro();
    const visited = await start('/');
    const { page } = visited;
    await settled(visited);
    const [asked, late, arrived] = [gate(), gate(), gate()];
    await page.route('**/admin/api/dashboard?days=7', async (route: Route) => {
      const response = await fetchAs(visited, route);
      asked.release();
      await late.opened;
      // The page has stopped waiting for it.
      await route.fulfill({ response }).catch(() => {});
      arrived.release();
    });
    await page.getByRole('radio', { name: '7 days' }).check();
    await asked.opened;
    const numbers = page.locator('.figures');
    expect(await numbers.getAttribute('aria-busy')).toBe('true');
    expect(await tile(visited, 'Sent').innerText()).toContain('1,650');
    await expect
      .poll(() => numbers.evaluate((element: any) => element.computedStyleMap().get('opacity').value))
      .toBeLessThan(0.6);

    await page.getByRole('radio', { name: '90 days' }).check();
    await tile(visited, 'Sent').getByText('2,650').waitFor();
    late.release();
    await arrived.opened;
    // Asked after it, so the page has had both by then.
    await page.evaluate("fetch('/admin/api/me').then((answer) => answer.text())");
    expect(await tile(visited, 'Sent').innerText()).toContain('2,650');
    await settled(visited);
  });

  it('the types of the app before are not offered, and a row leads where its link says', async () => {
    await seedBistro();
    await seedSalon();
    const visited = await start('/?app=menuqr');
    const { page } = visited;
    await settled(visited);
    const [types, days] = [gate(), gate()];
    await page.route('**/admin/api/dashboard?app=bookings', async (route: Route) => {
      await types.opened;
      await route.fallback().catch(() => {});
    });
    await choice(visited, 'App').selectOption('bookings');
    await page.locator('.figures[aria-busy=true]').waitFor();
    expect(await choice(visited, 'Type').count()).toBe(0);
    types.release();
    await settled(visited);

    await page.goto('/');
    await settled(visited);
    await page.route('**/admin/api/dashboard?days=7', async (route: Route) => {
      await days.opened;
      await route.fallback().catch(() => {});
    });
    await page.getByRole('radio', { name: '7 days' }).check();
    await page.locator('.figures[aria-busy=true]').waitFor();
    const href = await link(visited, 'Salon Arta').getAttribute('href');
    // The days that were just chosen count too.
    expect(href).toContain('days=7');
    await row(visited, 'Salon Arta').locator('td').nth(1).click();
    expect(`/${search(visited)}`).toBe(href);
    days.release();
    await section(visited, 'By app').waitFor();
  });

  it('numbers of other filters are not shown as those that could not be loaded', async () => {
    await seedBistro();
    const visited = await start('/');
    await settled(visited);
    visited.expected.add('500');
    await visited.page.route('**/admin/api/dashboard?app=menuqr', (route) => route.fulfill({ status: 500, json: {} }));
    await choice(visited, 'App').selectOption('menuqr');
    await button(visited, 'Try again').waitFor();
    expect(await visited.page.locator('.tile').count()).toBe(0);
    expect(await main(visited).innerText()).not.toContain('out of date');
    // The way back is still there.
    await choice(visited, 'App').selectOption('');
    await tile(visited, 'Sent').getByText('1,650').waitFor();
  });

  it('asks again when the reader comes back after more than 5 minutes', async () => {
    await seedBistro();
    const visited = await prepare();
    const { page } = visited;
    await page.clock.install();
    await page.goto('/');
    await settled(visited);
    let asked = 0;
    page.on('request', (request) => (asked += Number(request.url().includes('/dashboard'))));
    const comeBack = () => page.evaluate("document.dispatchEvent(new Event('visibilitychange'))");
    await page.clock.runFor(4 * 60_000);
    await comeBack();
    await page.evaluate("fetch('/admin/api/me').then((answer) => answer.text())");
    expect(asked).toBe(0);

    await seedDays(database, 'bookings', [{ days: 0, push: { delivered: 5 } }]);
    await page.clock.runFor(2 * 60_000);
    await comeBack();
    await tile(visited, 'Sent').getByText('1,655').waitFor();
    expect(asked).toBe(1);
  });
});

describe('what is broken', () => {
  it('comes with one button each, which leads to where it is repaired', async () => {
    const bistro = await seedBistro();
    const mail = await breakAccount(bistro, 'menuqr');
    await breakAccount(bistro, 'bookings', 'push', 'UNAUTHORIZED');
    await breakBellOf(admin, 'bookings', minutesAgo(130));
    const visited = await start('/');
    // Several share one panel, so that the numbers stay on the first screen.
    const email = problem(visited, 'Email is failing for Bistro Group');
    await email.getByText(/^Since .+, for menuqr\.$/).waitFor();
    await problem(visited, 'Push is failing for Bistro Group')
      .getByText(/^Since .+, for bookings\.$/)
      .waitFor();
    const events = problem(visited, '1 event failed for Bistro Group');
    expect(await events.innerText()).toContain('It is kept for 7 days.');
    expect(await visited.page.locator('.alert').count()).toBe(0);
    expect((await tile(visited, 'Sent').boundingBox())!.y).toBeLessThan(560);
    expect(await buttons(visited)).toEqual([
      'Enter the password again for Mail server of Bistro Group',
      'Enter a new token for Expo of Bistro Group',
      'See failed events of Bistro Group',
    ]);
    expect(await status(visited).textContent()).toContain('Email is failing for Bistro Group');
    await visited.looksRight();

    // It follows the filters.
    await choice(visited, 'Channel').selectOption('push');
    await email.waitFor({ state: 'detached' });
    await choice(visited, 'Channel').selectOption('');
    await email.waitFor();
    await choice(visited, 'App').selectOption('menuqr');
    // One alone says everything.
    const alone = section(visited, 'Email is failing for Bistro Group');
    await alone.getByText(failureMeaning('mail-login-refused', 'team')).waitFor();
    expect(await alone.innerText()).toContain('The account Mail server sends the emails of menuqr.');
    await alone.getByRole('link').click();
    await heading(visited, 'Mail server').waitFor();
    const { pathname, hash } = new URL(visited.page.url());
    expect(pathname + hash).toBe(`/customers/${bistro}#account/${mail}`);
  });

  it('is the worker: the states in the table are only what was last known', async () => {
    await breakAccount(await seedBistro(), 'menuqr');
    await database.db.update(workerStatus).set({ seenAt: minutesAgo(12.5) });
    const visited = await start('/');
    await problem(visited, 'The worker does not answer').getByText('It was last seen 12 min ago.').waitFor();
    await row(visited, 'menuqr').getByText('Last known: email failing').waitFor();
    await visited.looksRight();
  });

  it('is nothing before the first worker ran', async () => {
    await seedCustomer(database, { name: 'Salon Arta', apps: [{ app: 'termini', publisherId: '1' }] });
    await database.db.delete(workerStatus);
    const visited = await start('/');
    await main(visited).getByText('notify-worker has not reported yet').waitFor();
    expect(await visited.page.locator('.alert').count()).toBe(0);
    await visited.looksRight();
  });
});

describe("a customer's people", () => {
  it('a manager sees their own apps, can repair, and has Settings beside the dashboard', async () => {
    const bistro = await seedBistro();
    await seedSalon();
    await putOnList(bistro, DRITA, 'manager');
    await breakAccount(bistro, 'menuqr');
    await breakBellOf(admin, 'menuqr', minutesAgo(130));
    const visited = await start('/', await loginOf(DRITA));
    const { page } = visited;
    // Whose it is needs no saying.
    await problem(visited, 'Email is failing')
      .getByText(/^Since .+, for menuqr\.$/)
      .waitFor();
    await problem(visited, '1 event failed').getByRole('link', { name: 'See failed events of Bistro Group' }).waitFor();
    expect(await page.getByRole('navigation').getByRole('link').allInnerTexts()).toEqual([
      'Dashboard',
      'Activity',
      'Settings',
      'History',
    ]);
    await section(visited, 'By app').waitFor();
    expect(await choice(visited, 'Customer').count()).toBe(0);
    expect(await choice(visited, 'App').count()).toBe(1);
    expect(await main(visited).innerText()).not.toMatch(/Salon|termini|worker/);
    await visited.looksRight();
    await link(visited, 'Enter the password again for Mail server of Bistro Group').click();
    await heading(visited, 'Mail server').waitFor();
    await link(visited, 'Settings').click();
    await heading(visited, 'Bistro Group').waitFor();
    expect(new URL(page.url()).pathname).toBe('/settings');
    await link(visited, 'Dashboard').click();
    await section(visited, 'By app').waitFor();
  });

  it('someone who can only look has no button, and reads who can repair it', async () => {
    const bistro = await seedBistro();
    await putOnList(bistro, DRITA, 'viewer');
    await breakAccount(bistro, 'menuqr');
    const visited = await start('/', await loginOf(DRITA));
    await section(visited, 'Email is failing')
      .getByText('Someone who can change settings has to enter them again.')
      .waitFor();
    expect(await buttons(visited)).toEqual([]);
    expect(await main(visited).innerText()).not.toContain('smtp.');
    await visited.looksRight();

    // Nor in the panel of several.
    await breakAccount(bistro, 'bookings', 'push', 'UNAUTHORIZED');
    await visited.page.reload();
    await problem(visited, 'Email is failing')
      .getByText('Someone who can change settings has to enter them again.')
      .waitFor();
    await problem(visited, 'Push is failing').waitFor();
    expect(await buttons(visited)).toEqual([]);
    await visited.looksRight();
  });

  it('someone with two customers can choose one, and repairs only where they may', async () => {
    const [bistro, salon] = [await seedBistro(), await seedSalon()];
    await seedCustomer(database, { name: 'Not Theirs', apps: [{ app: 'other', publisherId: '9' }] });
    await putOnList(bistro, DRITA, 'viewer');
    await putOnList(salon, DRITA, 'manager');
    await breakAccount(bistro, 'menuqr');
    await breakAccount(salon, 'termini', 'push', 'UNAUTHORIZED');
    const visited = await start('/', await loginOf(DRITA));
    await section(visited, 'By customer').waitFor();
    expect(await buttons(visited)).toEqual(['Enter a new token for Expo of Salon Arta']);
    expect(await choice(visited, 'Customer').getByRole('option').allTextContents()).toEqual([
      'All customers',
      'Bistro Group',
      'Salon Arta',
    ]);
    await visited.looksRight();
    await choice(visited, 'Customer').selectOption('Salon Arta');
    await section(visited, 'By app').waitFor();
    await link(visited, 'termini').waitFor();
  });

  it("another customer's address is like one that doesn't exist", async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const [bistro, salon] = [await seedBistro(), await seedSalon()];
    await putOnList(bistro, DRITA, 'viewer');
    const visited = await prepare(await loginOf(DRITA));
    visited.expected.add('404');
    for (const [address, title] of [
      [`?customer=${salon}`, 'There is no such customer'],
      ['?app=termini', 'There is no such app'],
    ]) {
      await visited.page.goto(`/${address}`);
      await visited.page.getByRole('heading', { name: title }).waitFor();
      expect(await main(visited).innerText()).not.toMatch(/Salon/);
    }
    await visited.looksRight();
  });

  it('without an app they read who adds one', async () => {
    await putOnList(await seedCustomer(database, { name: 'Salon Arta', apps: [] }), DRITA, 'manager');
    const visited = await start('/', await loginOf(DRITA));
    await main(visited).getByText("notify's team adds them.").waitFor();
    await visited.looksRight();
  });
});

describe('addresses from before', () => {
  it.each([
    ['the owner', '/settings', '/customers', 'Customers'],
    ['a manager', '/customers', '/settings', 'Bistro Group'],
  ])('%s at %s gets to %s', async (who, address, path, title) => {
    const bistro = await seedBistro();
    await putOnList(bistro, DRITA, 'manager');
    const visited = await start(address, who === 'the owner' ? owner : await loginOf(DRITA));
    await heading(visited, title).waitFor();
    await expect.poll(() => new URL(visited.page.url()).pathname).toBe(path);
  });
});
