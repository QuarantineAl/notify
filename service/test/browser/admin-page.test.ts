import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import type { PgBoss } from 'pg-boss';
import type { Browser, Route } from 'playwright';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MemberRole } from '../../src/admin/admin.contract.js';
import { BUILT_PAGE } from '../../src/admin/page.js';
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
  members,
  retiredApps,
  workerStatus,
} from '../../src/db/schema.js';
import { BOSS, FAN_OUT_DEAD } from '../../src/jobs/jobs.module.js';
import { DESKTOP, hasFocus, openBrowser, PHONE, startAdmin, TIME_ZONE, type Visit, visit } from '../support/browser.js';
import { breakBellOf, seedCustomer } from '../support/customers.js';
import { call, FakeExpo, FakeSmtp, type Harness, MAIL_LOGIN, startService } from '../support/harness.js';

const OWNER = { roles: ['notify:admin'], email: 'owner@example.test' };
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);
// As a clock where the reader is shows it.
const clock = (at: Date) =>
  new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TIME_ZONE }).format(at);

// Holds an answer back until the test has seen what is shown meanwhile.
const gate = () => {
  let open = () => {};
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { opened, release: () => open() };
};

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
  for (const table of [adminLog, appAccounts, accounts, bellStatus, members, apps, retiredApps, customers]) {
    await database.db.delete(table);
  }
  await admin.app.get<PgBoss>(BOSS).deleteAllJobs(FAN_OUT_DEAD);
  await admin.app.get(WorkerStatus).beat();
});

afterEach(async () => {
  vi.restoreAllMocks();
  const visits = open;
  open = [];
  for (const one of visits) await one.close();
});

const prepare = async (token: string | null = owner, size = PHONE): Promise<Visit> => {
  const visited = await visit(browser, admin, token, { size });
  open.push(visited);
  return visited;
};
const start = async (path: string, token: string | null = owner, size = PHONE): Promise<Visit> => {
  const visited = await prepare(token, size);
  await visited.page.goto(path);
  return visited;
};
const heading = ({ page }: Visit, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const button = ({ page }: Visit, name: string) => page.getByRole('button', { name, exact: true });
const link = ({ page }: Visit, name: string) => page.getByRole('link', { name, exact: true });
const section = ({ page }: Visit, name: string) => page.getByRole('region', { name, exact: true });
const field = ({ page }: Visit, name: string) => page.getByLabel(name, { exact: true });
const said = ({ page }: Visit, text: string | RegExp) => page.getByRole('status').getByText(text);
const main = ({ page }: Visit) => page.getByRole('main');

// What the page itself would send.
const send = async (method: string, path: string, body: unknown = {}) => {
  const answer = await call(admin.url, method, `/admin/api/customers/${path}`, {
    bearer: owner,
    origin: admin.url,
    body,
  });
  expect(answer.status).toBeLessThan(300);
  return answer.body as { id: string };
};
const MAIL = { name: 'Mail server', host: 'smtp.bistro.example', port: 587, from: 'hello@bistro.example' };
const addMail = async (customer: string, changes: Partial<typeof MAIL> = {}) =>
  (await send('POST', `${customer}/accounts`, { provider: 'smtp', ...MAIL, ...MAIL_LOGIN, ...changes })).id;
const addExpo = async (customer: string, accessToken = 'made-up-token', name = 'Expo') =>
  (await send('POST', `${customer}/accounts`, { provider: 'expo', name, accessToken })).id;
const use = (customer: string, app: string, chosen: { email?: string | null; push?: string | null }) =>
  send('PATCH', `${customer}/apps/${app}`, { accounts: chosen });

// Two apps, and nothing to send with.
const seedBistro = () =>
  seedCustomer(database, {
    name: 'Bistro Group',
    apps: [
      { app: 'menuqr', publisherId: '1001' },
      { app: 'bookings', publisherId: '1002' },
    ],
  });
// What the worker would have written. None runs beside most of these tests.
const report = async (accountId: string, status: Partial<typeof accountStatus.$inferInsert>) => {
  const [account] = await database.db.select().from(accounts).where(eq(accounts.id, accountId));
  await database.db.insert(accountStatus).values({ accountId, settingsAt: account!.changedAt, ...status });
};
const failing = (failureCode: string, failingSince = minutesAgo(130)) => ({
  failureCode,
  failingSince,
  lastFailureAt: new Date(),
});

// Zitadel ids of a customer's people.
const DRITA = '301';
const BESNIK = '302';
const ADDRESSES: Record<string, string> = { [DRITA]: 'drita@bistro.example', [BESNIK]: 'besnik@bistro.example' };
const loginOf = (id: string) => admin.zitadel.loginToken(id, { roles: ['notify:member'], email: ADDRESSES[id] });
// On the customer's list, and here before.
const putOnList = (customerId: string, userId: string, role: MemberRole) =>
  database.db
    .insert(members)
    .values({ customerId, userId, role, email: ADDRESSES[userId], seenAt: new Date() })
    .onConflictDoUpdate({ target: [members.customerId, members.userId], set: { role } });
const LAST_ONE =
  'You are the only one who can change settings. Let someone else do it too before you leave or only look.';
const leave = (userId: string) => database.db.delete(members).where(eq(members.userId, userId));
const person = (visited: Visit, name: string) =>
  section(visited, 'People').getByRole('listitem').filter({ hasText: name });
// Everything on the page that leads to a change.
const controls = (visited: Visit) => main(visited).locator('button, a.button, input, select').allInnerTexts();

// The longest that the contract allows, without a place to break.
const LONGEST = { name: 'n'.repeat(79), app: 'a'.repeat(62) };
const seedLongest = async () => {
  const customer = await seedCustomer(database, {
    name: `C${LONGEST.name}`,
    apps: [
      { app: `b${LONGEST.app}`, publisherId: '1001' },
      { app: `c${LONGEST.app}`, publisherId: '1002' },
    ],
  });
  const mail = await addMail(customer, { name: `M${LONGEST.name}` });
  const expo = await addExpo(customer, undefined, `E${LONGEST.name}`);
  for (const app of ['b', 'c']) await use(customer, `${app}${LONGEST.app}`, { email: mail, push: expo });
  await report(mail, failing('mail-login-refused'));
  await breakBellOf(admin, `b${LONGEST.app}`, minutesAgo(130));
  return { customer, mail };
};

it('carries the licenses of what is built into it', async () => {
  const [packages, icons] = await Promise.all(
    ['license.md', 'tabler-license.txt'].map((name) => readFile(join(BUILT_PAGE, name), 'utf8')),
  );
  expect(
    [...packages!.matchAll(/^## (\S+) - /gm)].map(([, name]) => name).toSorted((a, b) => a!.localeCompare(b!)),
  ).toEqual(['react', 'react-dom', 'scheduler']);
  expect(packages!.match(/Permission is hereby granted/g)).toHaveLength(3);
  expect(icons).toMatch(/Paweł Kuna[^]*Permission is hereby granted/);
});

describe('with a worker', () => {
  let worker: Harness;
  let smtp: FakeSmtp;
  let expo: FakeExpo;

  beforeAll(async () => {
    [smtp, expo] = await Promise.all([new FakeSmtp().start(), new FakeExpo().start()]);
    smtp.login = MAIL_LOGIN;
    worker = await startService('worker', admin.database, undefined, undefined, {
      expo: { url: expo.url, perSecond: 600 },
    });
  });

  afterAll(async () => {
    await worker?.close();
    await smtp?.stop();
    await expo?.stop();
  });

  // The page allows only real mail ports; the fake server has any.
  const useFakePort = () =>
    database.db
      .update(accounts)
      .set({ settings: sql`jsonb_set(${accounts.settings}, '{port}', ${String(smtp.port)}::jsonb)` });

  it.each([
    ['a phone', PHONE],
    ['a wide screen', DESKTOP],
  ])(
    'add a customer, an app and a mail account, send a test, and choose the account for the app (keyboard only, %s)',
    async (_what, size) => {
      const visited = await start('/', owner, size);
      const { page, tabTo } = visited;
      const press = async (control: ReturnType<typeof button>) => {
        await tabTo(control);
        await page.keyboard.press('Enter');
      };
      const type = async (label: string, value: string) => {
        await tabTo(field(visited, label));
        await page.keyboard.press('ControlOrMeta+A');
        await page.keyboard.type(value);
      };

      await press(button(visited, 'Add a customer'));
      await visited.looksRight();
      await type('Name', 'Bistro Group');
      await page.keyboard.press('Enter');
      await heading(visited, 'Bistro Group').waitFor();
      await expect.poll(() => hasFocus(heading(visited, 'Bistro Group'))).toBe(true);
      expect(await page.title()).toBe('Bistro Group - notify');
      await visited.looksRight();

      await press(link(visited, 'Add an app'));
      await heading(visited, 'Add an app').waitFor();
      expect(await main(visited).innerText()).toContain("can't be renamed or removed later");
      expect(await main(visited).innerText()).toContain('quarantine machine list --json');
      await visited.looksRight();
      await type('App', 'menuqr');
      await type('Machine user', '1001');
      await press(button(visited, 'Add'));
      await said(visited, 'The app menuqr was added.').waitFor();
      const row = section(visited, 'Apps').getByRole('row', { name: /menuqr/ });
      expect(await row.getByText('Off', { exact: true }).count()).toBe(2);
      await visited.looksRight();

      await press(link(visited, 'Add an account'));
      await heading(visited, 'Add an account').waitFor();
      expect(await page.getByRole('radio', { name: /Mail server/ }).isChecked()).toBe(true);
      await visited.looksRight();
      await type('Server', '127.0.0.1');
      await type('User', MAIL_LOGIN.user);
      await type('Password', MAIL_LOGIN.password);
      await type('Emails come from', 'hello@bistro.example');
      await press(button(visited, 'Save'));
      await said(visited, /^Saved\./).waitFor();
      await heading(visited, 'Mail server').waitFor();
      // The next step is beside it, so the focus stays where it was.
      expect(await hasFocus(button(visited, 'Save'))).toBe(true);
      expect(await field(visited, 'Password').inputValue()).toBe('');
      expect(page.url()).not.toContain(MAIL_LOGIN.password);
      expect(await page.content()).not.toContain(MAIL_LOGIN.password);
      await visited.looksRight();

      await useFakePort();
      await press(button(visited, 'Send me a test'));
      await said(visited, /^The test email was sent to owner@example\.test at \d\d:\d\d\.$/).waitFor();
      await page.getByText('Working', { exact: true }).waitFor();
      await visited.looksRight();

      await press(link(visited, 'Bistro Group'));
      await press(row.getByRole('link', { name: 'Edit menuqr' }));
      await heading(visited, 'menuqr').waitFor();
      await tabTo(field(visited, 'Email'));
      await field(visited, 'Email').selectOption({ label: 'Mail server' });
      await visited.looksRight();
      await press(button(visited, 'Save'));
      await said(visited, 'The app menuqr was saved.').waitFor();
      expect(await row.getByRole('cell', { name: 'Mail server' }).count()).toBe(1);
      expect(await section(visited, 'Accounts that send').innerText()).toContain('used by menuqr');
      expect(await section(visited, 'History').getByRole('listitem').allInnerTexts()).toEqual([
        expect.stringContaining('Changed which account menuqr sends emails with'),
        expect.stringContaining('Tested the account Mail server'),
        expect.stringContaining('Added the account Mail server'),
        expect.stringContaining('Added the app menuqr'),
        expect.stringContaining('Added the customer Bistro Group'),
      ]);
      await visited.looksRight();
    },
  );

  it('says why a test failed, and takes a new token', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const customer = await seedBistro();
    const account = await addExpo(customer);
    const visited = await start(`/customers/${customer}#account/${account}`);
    await button(visited, 'Check it').click();
    await said(visited, failureMeaning('AUTHENTICATION_ERROR', 'team')).waitFor();
    await visited.page.getByText('Failing', { exact: true }).waitFor();
    await visited.looksRight();

    await field(visited, 'Expo access token').fill(expo.accessToken);
    expect(await button(visited, 'Check it').isDisabled()).toBe(true);
    await button(visited, 'Save').click();
    await said(visited, /^Saved\./).waitFor();
    expect(await field(visited, 'Expo access token').inputValue()).toBe('');
    await button(visited, 'Check it').click();
    await said(visited, 'Expo accepts the token.').waitFor();
  });
});

describe('Customers', () => {
  it('no customers yet: says what to do first', async () => {
    const visited = await start('/');
    await main(visited).getByText('No customers yet.').waitFor();
    expect(await main(visited).innerText()).toContain('Add the first one');
    expect(await visited.page.title()).toBe('Customers - notify');
    expect(await visited.page.getByRole('navigation').getByRole('link').allInnerTexts()).toEqual([
      'Customers',
      'History',
    ]);
    expect(await link(visited, 'Customers').getAttribute('aria-current')).toBe('page');
    await visited.looksRight();
  });

  it('a failing account is on top of the list, with its customer and what to do', async () => {
    await seedCustomer(database, { name: 'Another One', apps: [{ app: 'another', publisherId: '7' }] });
    const customer = await seedBistro();
    const account = await addMail(customer);
    await use(customer, 'menuqr', { email: account });
    const since = minutesAgo(130);
    await report(account, failing('mail-login-refused', since));
    const visited = await start('/');
    const title = 'Mail server is failing for Bistro Group';
    const alert = section(visited, title);
    await alert.waitFor();
    const text = await alert.innerText();
    expect(text).toContain(failureMeaning('mail-login-refused', 'team'));
    expect(text).toContain(clock(since));
    expect(text).toContain('Used by menuqr');
    expect(await visited.page.getByRole('status').allTextContents()).toEqual([title]);
    // Above everything that is fine.
    const { y } = (await alert.boundingBox())!;
    expect(y).toBeLessThan((await visited.page.getByRole('table').boundingBox())!.y);
    const row = visited.page.getByRole('row', { name: /Bistro Group/ });
    expect(await row.getByText('Failing', { exact: true }).count()).toBe(1);
    expect(await row.getByText('Not set up').count()).toBe(1);
    await visited.looksRight();

    await alert.getByRole('link', { name: 'Enter the password again' }).click();
    await heading(visited, 'Mail server').waitFor();
    await expect.poll(() => hasFocus(heading(visited, 'Mail server'))).toBe(true);
    await visited.page.getByText(failureMeaning('mail-login-refused', 'team')).waitFor();
    await visited.looksRight();
  });

  it('shows every other trouble too, and a pause', async () => {
    const customer = await seedBistro();
    const [mail, unconfirmed, expo] = [
      await addMail(customer),
      await addMail(customer, { name: 'Second mail server' }),
      await addExpo(customer),
    ];
    await use(customer, 'menuqr', { email: mail, push: expo });
    // Its settings can't be read, so there is nothing to fill the form with.
    await database.db.update(accounts).set({ settings: {} }).where(eq(accounts.id, mail));
    await report(unconfirmed, failing('mail-unconfirmed'));
    await breakBellOf(admin, 'bookings', minutesAgo(130));
    await send('PATCH', customer, { paused: true });
    const visited = await start('/');
    await section(visited, "Mail server can't send for Bistro Group").waitFor();
    await section(visited, 'Second mail server is failing for Bistro Group')
      .getByText(failureMeaning('mail-unconfirmed', 'team'))
      .waitFor();
    await section(visited, 'The bell of bookings is failing for Bistro Group')
      .getByText(failureMeaning('event-failed', 'team'))
      .waitFor();
    const row = visited.page.getByRole('row', { name: /Bistro Group/ });
    await row.getByText(/^Paused since/).waitFor();
    await row.getByText('Untested', { exact: true }).waitFor();
    await visited.looksRight();

    await link(visited, 'Bistro Group').click();
    await main(visited)
      .getByText(/^Paused since/)
      .waitFor();
    await section(visited, 'Apps').getByText('The bell is failing').waitFor();
    await visited.looksRight();
    await section(visited, 'Accounts that send').getByRole('link', { name: 'Edit Mail server', exact: true }).click();
    await visited.page.getByText('Enter everything again').waitFor();
    expect(await field(visited, 'Server').inputValue()).toBe('');
    // Nothing in it works, so nothing can be tested.
    expect(await button(visited, 'Send me a test').isDisabled()).toBe(true);
    await visited.looksRight();
    await field(visited, 'Server').fill(MAIL.host);
    await field(visited, 'User').fill(MAIL_LOGIN.user);
    await field(visited, 'Password').fill(MAIL_LOGIN.password);
    await field(visited, 'Emails come from').fill(MAIL.from);
    await button(visited, 'Save').click();
    await said(visited, /^Saved\./).waitFor();
    await visited.page.getByText('Untested', { exact: true }).waitFor();
  });

  it('says when the worker was not seen for five minutes', async () => {
    const customer = await seedBistro();
    await report(await addMail(customer), { lastSuccessAt: minutesAgo(20) });
    await database.db.update(workerStatus).set({ seenAt: minutesAgo(12.5) });
    const visited = await start('/');
    await section(visited, 'The worker does not answer').getByText('12 min ago').waitFor();
    // What the rows say is as old as that.
    await visited.page.getByText('Last known: working').waitFor();
    await visited.looksRight();
    await link(visited, 'Bistro Group').click();
    await section(visited, 'The worker does not answer').waitFor();
    await visited.looksRight();
  });

  it('waits for the first worker, without calling anything broken', async () => {
    await database.db.delete(workerStatus);
    await addMail(await seedBistro());
    const visited = await start('/');
    await main(visited).getByText('notify-worker has not reported yet').waitFor();
    await visited.page.getByText('Not known yet', { exact: true }).waitFor();
    expect(await main(visited).innerText()).not.toMatch(/Failing|does not answer/);
    await visited.looksRight();
  });

  it('is loading, then has an error, then tries again', async () => {
    await seedBistro();
    const visited = await prepare();
    const answer = gate();
    let broken = true;
    await visited.page.route('**/admin/api/customers', async (route: Route) => {
      if (!broken) return route.fallback();
      await answer.opened;
      return route.fulfill({ status: 500, json: { code: 'internal-error', message: 'Something went wrong' } });
    });
    visited.expected.add('500');
    await visited.page.goto('/');
    await heading(visited, 'Customers').waitFor();
    await visited.page.getByText('Loading…').waitFor();
    await visited.looksRight();
    answer.release();
    await button(visited, 'Try again').waitFor();
    expect(await main(visited).innerText()).toContain("look in notify-admin's log");
    await visited.looksRight();
    broken = false;
    await button(visited, 'Try again').click();
    await link(visited, 'Bistro Group').waitFor();
    await expect.poll(() => hasFocus(heading(visited, 'Customers'))).toBe(true);
  });

  it('asks again every 30 seconds, and keeps the old answer when that fails', async () => {
    const account = await addMail(await seedBistro());
    const visited = await prepare();
    await visited.page.clock.install();
    await visited.page.goto('/');
    await visited.page.getByText('Untested', { exact: true }).waitFor();

    await report(account, failing('mail-unreachable'));
    await visited.page.clock.fastForward(30_000);
    await section(visited, 'Mail server is failing for Bistro Group').waitFor();

    visited.expected.add('500');
    await visited.page.route('**/admin/api/customers', (route) => route.fulfill({ status: 500, json: {} }));
    await visited.page.clock.fastForward(30_000);
    await visited.page.getByText('This may be out of date.').waitFor();
    expect(await link(visited, 'Bistro Group').isVisible()).toBe(true);
    await visited.looksRight();
  });

  it('names the customer and the account in the link that repairs it', async () => {
    const [bistro, salon] = [await seedBistro(), await seedCustomer(database, { name: 'Salon Arta', apps: [] })];
    for (const customer of [bistro, salon]) await report(await addMail(customer), failing('mail-login-refused'));
    const visited = await start('/');
    await link(visited, 'Enter the password again for Mail server of Bistro Group').waitFor();
    await link(visited, 'Enter the password again for Mail server of Salon Arta').waitFor();
  });

  it('the longest names stay inside the page and cover nothing', async () => {
    const { customer, mail } = await seedLongest();
    const visited = await start('/');
    for (const [form, title] of [
      ['', `C${LONGEST.name}`],
      [`#account/${mail}`, `M${LONGEST.name}`],
      [`#app/b${LONGEST.app}`, `b${LONGEST.app}`],
    ] as const) {
      await visited.page.goto(`/customers/${customer}${form}`);
      await heading(visited, title).waitFor();
      await visited.looksRight();
    }
    await visited.page.goto(`/customers/${customer}`);
    await button(visited, 'Pause sending').click();
    await visited.looksRight();
    await visited.page.goto(`/customers/${customer}#account/${mail}`);
    await button(visited, 'Remove').click();
    await visited.looksRight();
    await visited.page.goto('/history');
    await visited.page.getByRole('listitem').first().waitFor();
    await visited.looksRight();
    await visited.page.goto('/');
    await visited.page.getByRole('table').waitFor();
    await visited.looksRight();
    // The other columns keep their room, so no short word is cut in two.
    await visited.page.setViewportSize(DESKTOP);
    const email = visited.page.getByRole('columnheader', { name: 'Email' });
    expect((await email.boundingBox())!.width).toBeGreaterThan(200);
  });

  it('a long address as the name of an account does not run under a button', async () => {
    const customer = await seedBistro();
    const account = await addMail(customer, { name: 'notifications@bistrogroup-prishtina.example' });
    await use(customer, 'menuqr', { email: account });
    const visited = await start(`/customers/${customer}`);
    await section(visited, 'Apps').getByRole('table').waitFor();
    await visited.looksRight();
  });

  it('a double click adds one customer, and nothing cancels while it is saved', async () => {
    const visited = await start('/');
    const { page } = visited;
    const answer = gate();
    let asked = 0;
    await page.route('**/admin/api/customers', async (route: Route) => {
      if (route.request().method() === 'POST') {
        asked++;
        await answer.opened;
      }
      return route.fallback();
    });
    await button(visited, 'Add a customer').click();
    const dialog = page.getByRole('dialog', { name: 'Add a customer' });
    await dialog.getByLabel('Name').fill('Salon Arta');
    await dialog.getByRole('button', { name: 'Add' }).dblclick();
    await dialog.getByLabel('Name').press('Enter');
    await dialog.getByRole('button', { name: 'Saving…' }).waitFor();
    expect(await dialog.getByRole('button', { name: 'Cancel' }).isDisabled()).toBe(true);
    // Twice: a browser lets a page refuse only the first.
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    expect(await dialog.isVisible()).toBe(true);
    answer.release();
    await heading(visited, 'Salon Arta').waitFor();
    expect(asked).toBe(1);
    expect(await database.db.select().from(customers)).toHaveLength(1);
  });

  it('a name that is taken is said at its field', async () => {
    await seedBistro();
    const visited = await start('/');
    visited.expected.add('422');
    await button(visited, 'Add a customer').click();
    const dialog = visited.page.getByRole('dialog', { name: 'Add a customer' });
    await dialog.getByRole('button', { name: 'Add' }).click();
    await dialog.getByText('Enter a name.').waitFor();
    await dialog.getByLabel('Name').fill('bistro group');
    await dialog.getByRole('button', { name: 'Add' }).click();
    await dialog.getByText('There is a customer with this name').waitFor();
    expect(await hasFocus(dialog.getByLabel('Name'))).toBe(true);
    await visited.looksRight();
    await visited.page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    expect(await hasFocus(button(visited, 'Add a customer'))).toBe(true);
  });
});

describe('a customer', () => {
  it('the back button and a bookmarked customer work', async () => {
    const customer = await seedBistro();
    const visited = await start(`/customers/${customer}`);
    const { page } = visited;
    await heading(visited, 'Bistro Group').waitFor();
    await link(visited, 'All customers').click();
    await heading(visited, 'Customers').waitFor();
    await expect.poll(() => hasFocus(heading(visited, 'Customers'))).toBe(true);
    await link(visited, 'Bistro Group').click();
    await link(visited, 'Add an app').click();
    await heading(visited, 'Add an app').waitFor();
    await page.goBack();
    await heading(visited, 'Bistro Group').waitFor();
    await page.goBack();
    await heading(visited, 'Customers').waitFor();
    await page.goForward();
    await heading(visited, 'Bistro Group').waitFor();
    await page.reload();
    await heading(visited, 'Bistro Group').waitFor();
    expect(new URL(page.url()).pathname).toBe(`/customers/${customer}`);
  });

  it.each([
    ['customer', '/customers/8a0f4c1e-0000-4000-8000-000000000001', 'There is no such customer', 'All customers'],
    ['account', '#account/8a0f4c1e-0000-4000-8000-000000000001', 'There is no such account', 'Bistro Group'],
    ['app', '#app/gone', 'There is no such app', 'Bistro Group'],
  ])('an address that names no %s says so, and leads back', async (_what, address, title, back) => {
    const customer = await seedBistro();
    const visited = await start(address.startsWith('#') ? `/customers/${customer}${address}` : address);
    await heading(visited, title).waitFor();
    await visited.looksRight();
    await link(visited, back).click();
    await heading(visited, back === 'All customers' ? 'Customers' : back).waitFor();
  });

  it('pausing asks first and says what stops', async () => {
    const customer = await seedBistro();
    const visited = await start(`/customers/${customer}`);
    const dialog = visited.page.getByRole('dialog', { name: 'Pause sending for Bistro Group?' });
    await button(visited, 'Pause sending').click();
    await dialog.waitFor();
    const text = await dialog.innerText();
    expect(text).toContain('bookings and menuqr');
    expect(text).toContain('shown in the bell');
    expect(text).toContain('older than a week');
    await visited.looksRight();
    await visited.page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    expect(await hasFocus(button(visited, 'Pause sending'))).toBe(true);
    expect((await database.db.select().from(customers))[0]!.pausedAt).toBeNull();

    await button(visited, 'Pause sending').click();
    await dialog.getByRole('button', { name: 'Pause sending' }).click();
    await main(visited)
      .getByText(/^Paused since/)
      .waitFor();
    await section(visited, 'History').getByText('Paused sending').waitFor();
    await expect.poll(() => hasFocus(button(visited, 'Resume sending'))).toBe(true);
    await visited.looksRight();
    await button(visited, 'Resume sending').click();
    await button(visited, 'Pause sending').waitFor();
    await section(visited, 'History').getByText('Resumed sending').waitFor();
    expect(
      await main(visited)
        .getByText(/^Paused since/)
        .count(),
    ).toBe(0);
  });

  it('can be renamed', async () => {
    const customer = await seedBistro();
    const visited = await start(`/customers/${customer}`);
    await button(visited, 'Rename').click();
    const dialog = visited.page.getByRole('dialog', { name: 'Rename Bistro Group' });
    expect(await dialog.getByLabel('Name').inputValue()).toBe('Bistro Group');
    await dialog.getByLabel('Name').fill('Bistro Holding');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await heading(visited, 'Bistro Holding').waitFor();
    await dialog.waitFor({ state: 'detached' });
    await section(visited, 'History').getByText('Renamed the customer to Bistro Holding').waitFor();
  });

  it('an account in use can not be removed, and the page says which apps use it', async () => {
    const customer = await seedBistro();
    const account = await addMail(customer);
    await use(customer, 'menuqr', { email: account });
    await use(customer, 'bookings', { email: account });
    const visited = await start(`/customers/${customer}#account/${account}`);
    const remove = button(visited, 'Remove');
    await remove.click();
    const dialog = visited.page.getByRole('dialog', { name: "Mail server can't be removed yet" });
    await dialog.getByText('bookings and menuqr send with it').waitFor();
    expect(await dialog.getByRole('button').allInnerTexts()).toEqual(['Close']);
    await visited.looksRight();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await dialog.waitFor({ state: 'detached' });
    expect(await hasFocus(remove)).toBe(true);

    // Used by nobody any more, which the page hears of only by asking again.
    await use(customer, 'menuqr', { email: null });
    await use(customer, 'bookings', { email: null });
    await visited.page.reload();
    await remove.click();
    const asked = visited.page.getByRole('dialog', { name: 'Remove Mail server?' });
    await visited.looksRight();
    // Meanwhile somebody chose it again: the service refuses, and says why.
    await use(customer, 'menuqr', { email: account });
    visited.expected.add('422');
    await asked.getByRole('button', { name: 'Remove' }).click();
    await said(visited, 'An app still uses this account').waitFor();
    await visited.page.getByText('Used by menuqr.').waitFor();

    await use(customer, 'menuqr', { email: null });
    await visited.page.reload();
    await remove.click();
    await asked.getByRole('button', { name: 'Remove' }).click();
    await said(visited, 'The account Mail server was removed.').waitFor();
    await section(visited, 'Accounts that send').getByText('No accounts yet.').waitFor();
    await visited.looksRight();
  });

  it('what was typed for one app or account is not there for another', async () => {
    const customer = await seedBistro();
    const [first, second] = [await addMail(customer), await addMail(customer, { name: 'Second mail server' })];
    const visited = await start(`/customers/${customer}#app/menuqr`);
    const { page } = visited;
    // Only the address changes, as with the back button.
    const goTo = (form: string) => page.evaluate(`location.hash = ${JSON.stringify(form)}`);
    await field(visited, 'Machine user').fill('777');
    await goTo('app/bookings');
    await heading(visited, 'bookings').waitFor();
    expect(await field(visited, 'Machine user').inputValue()).toBe('1002');

    await goTo(`account/${first}`);
    await field(visited, 'Emails come from').fill('typed@bistro.example');
    await goTo(`account/${second}`);
    await heading(visited, 'Second mail server').waitFor();
    expect(await field(visited, 'Emails come from').inputValue()).toBe(MAIL.from);
  });

  it('a chosen account that is removed meanwhile is no longer chosen', async () => {
    const customer = await seedBistro();
    const [kept, removed] = [await addMail(customer), await addMail(customer, { name: 'Second mail server' })];
    await use(customer, 'menuqr', { email: kept });
    const visited = await prepare();
    await visited.page.clock.install();
    await visited.page.goto(`/customers/${customer}#app/menuqr`);
    const email = field(visited, 'Email');
    await email.selectOption({ label: 'Second mail server' });
    await send('DELETE', `${customer}/accounts/${removed}`);
    await visited.page.clock.fastForward(30_000);
    await email.getByText('Second mail server').waitFor({ state: 'detached' });
    expect(await email.inputValue()).toBe(kept);
    await button(visited, 'Save').click();
    await said(visited, 'The app menuqr was saved.').waitFor();
  });

  it('says what comes next after the first app, and does not cancel while it is saved', async () => {
    const visited = await start(`/customers/${await seedCustomer(database, { name: 'Salon Arta', apps: [] })}#new-app`);
    const answer = gate();
    await visited.page.route('**/apps', async (route: Route) => {
      await answer.opened;
      return route.fallback();
    });
    await field(visited, 'App').fill('salon');
    await field(visited, 'Machine user').fill('1001');
    await button(visited, 'Add').click();
    await button(visited, 'Saving…').waitFor();
    expect(await button(visited, 'Cancel').isDisabled()).toBe(true);
    expect(await link(visited, 'Cancel').count()).toBe(0);
    answer.release();
    await said(visited, 'The app salon was added. Next, add an account for it to send with.').waitFor();
  });

  it('an app changes its machine user and switches a channel off, and what was typed is not lost', async () => {
    const customer = await seedBistro();
    const account = await addExpo(customer);
    await use(customer, 'menuqr', { push: account });
    const visited = await start(`/customers/${customer}#app/menuqr`);
    visited.expected.add('422');
    expect(await field(visited, 'Push').inputValue()).toBe(account);
    await field(visited, 'Push').selectOption({ label: 'Off' });
    await field(visited, 'Machine user').fill('1002');
    await button(visited, 'Save').click();
    await visited.page.getByText('Another app has this machine user').waitFor();
    expect(await hasFocus(field(visited, 'Machine user'))).toBe(true);
    expect(await field(visited, 'Push').inputValue()).toBe('');
    await visited.looksRight();
    await field(visited, 'Machine user').fill('1003');
    await button(visited, 'Save').click();
    await said(visited, 'The app menuqr was saved.').waitFor();
    expect(await section(visited, 'Accounts that send').innerText()).toContain('No app uses it');
    await section(visited, 'History').getByText('Changed the machine user of menuqr').waitFor();
  });
});

describe('the form of an account', () => {
  it('a wrong field is marked and gets the focus, and what was typed stays', async () => {
    const customer = await seedBistro();
    const visited = await start(`/customers/${customer}#new-account`);
    visited.expected.add('400');
    await button(visited, 'Save').click();
    await visited.page.getByText('Enter the server.').waitFor();
    expect(await hasFocus(field(visited, 'Server'))).toBe(true);
    await visited.looksRight();

    await field(visited, 'Server').fill('not a server');
    await field(visited, 'User').fill('mailer');
    await field(visited, 'Password').fill('typed-password');
    await field(visited, 'Emails come from').fill('hello@bistro.example');
    await button(visited, 'Save').click();
    await visited.page.getByText('A host name or an IP address is needed').waitFor();
    const server = field(visited, 'Server');
    expect(await hasFocus(server)).toBe(true);
    expect(await server.getAttribute('aria-invalid')).toBe('true');
    expect(await server.inputValue()).toBe('not a server');
    expect(await field(visited, 'Password').inputValue()).toBe('typed-password');
    // Seen at the field; the status is only for who can't see that.
    expect(await visited.page.getByRole('status').allTextContents()).toEqual(['Not saved. See the marked field.']);
    expect(await main(visited).locator('.notice').count()).toBe(0);
    await visited.looksRight();
  });

  // The focus doesn't move then, so a screen reader has nothing to read out.
  it('says again that nothing was saved when Enter is pressed in the wrong field', async () => {
    const visited = await start(`/customers/${await seedBistro()}#new-account`);
    const status = main(visited).locator('form').getByRole('status', { includeHidden: true });
    const server = field(visited, 'Server');
    await server.focus();
    // Each time: the same words again are only read out when they are put in anew.
    for (let times = 1; times <= 2; times++) {
      await status.evaluate((element: any) => element.firstElementChild?.setAttribute('data-old', ''));
      await server.press('Enter');
      await status.locator('p:not([data-old])').waitFor({ state: 'attached' });
      expect(await status.textContent()).toBe('Not saved. See the marked field.');
      expect(await hasFocus(server)).toBe(true);
    }
    expect((await status.locator('p').boundingBox())?.width).toBeLessThanOrEqual(1);
  });

  it('the saved password must be entered again for another server, and the page says so', async () => {
    const customer = await seedBistro();
    const visited = await start(`/customers/${customer}#account/${await addMail(customer)}`);
    visited.expected.add('422');
    await visited.page.getByText('Enter it again when you change the server, port or user.').waitFor();
    await field(visited, 'Server').fill('smtp.other.example');
    await button(visited, 'Save').click();
    await visited.page.getByText('Needed again when the server, port or user changes').waitFor();
    const password = field(visited, 'Password');
    expect(await hasFocus(password)).toBe(true);
    // It would say that the password may stay empty.
    expect(await password.getAttribute('placeholder')).toBeNull();
    expect(await field(visited, 'Server').inputValue()).toBe('smtp.other.example');
    await visited.looksRight();
  });

  it('knows what is saved when it could not be read again', async () => {
    const customer = await seedBistro();
    const visited = await start(`/customers/${customer}#account/${await addMail(customer)}`);
    const from = field(visited, 'Emails come from');
    const test = button(visited, 'Send me a test');
    await from.fill('other@bistro.example');
    expect(await test.isDisabled()).toBe(true);
    // Back to what is saved: nothing to save first.
    await from.fill(MAIL.from);
    expect(await test.isDisabled()).toBe(false);

    await from.fill('other@bistro.example');
    visited.expected.add('500');
    await visited.page.route('**/admin/api/customers', (route) => route.fulfill({ status: 500, json: {} }));
    await button(visited, 'Save').click();
    await said(visited, /^Saved\./).waitFor();
    await visited.page.getByText('This may be out of date.').waitFor();
    expect(await from.inputValue()).toBe('other@bistro.example');
    expect(await test.isDisabled()).toBe(false);
  });

  it('the login ends while a form is open: it stays, and signing in is offered', async () => {
    const customer = await seedBistro();
    const visited = await start(`/customers/${customer}`);
    // Everything has arrived: a late answer would be refused too, and say it again.
    await section(visited, 'History').getByText('Nothing yet.').waitFor();
    await link(visited, 'Add an account').click();
    await field(visited, 'Server').fill('smtp.bistro.example');
    await field(visited, 'User').fill('mailer');
    await field(visited, 'Password').fill('typed-password');
    await field(visited, 'Emails come from').fill('hello@bistro.example');
    visited.login.token = await admin.zitadel.loginToken('owner', { ...OWNER, expiresIn: -60 });
    visited.expected.add('401');
    await button(visited, 'Save').click();
    const dialog = visited.page.getByRole('dialog', { name: 'Your login has ended' });
    await dialog.waitFor();
    expect(await dialog.getByRole('link', { name: 'Sign in again' }).getAttribute('href')).toBe(
      `/oauth2/start?rd=/customers/${customer}`,
    );
    await visited.looksRight();
    await dialog.getByRole('button', { name: 'Close' }).click();
    expect(await field(visited, 'Server').inputValue()).toBe('smtp.bistro.example');
    expect(await field(visited, 'Password').inputValue()).toBe('typed-password');

    visited.login.token = owner;
    await button(visited, 'Save').click();
    await said(visited, /^Saved\./).waitFor();
  });

  it('the worker does not answer a test: said after 60 seconds', async () => {
    const customer = await seedBistro();
    const account = await addMail(customer);
    const visited = await prepare();
    const { page } = visited;
    await page.clock.install();
    await page.goto(`/customers/${customer}#account/${account}`);
    const looked = page.waitForResponse(/\/admin\/api\/customers\/.+\/tests\/.+/);
    await button(visited, 'Send me a test').click();
    // It works on it: the button and a sentence say so, and nothing looks dead.
    const sending = button(visited, 'Sending…');
    await sending.waitFor();
    expect(await sending.isDisabled()).toBe(true);
    expect(await sending.evaluate((element: any) => element.computedStyleMap().get('opacity').value)).toBe(1);
    await said(visited, 'This can take up to a minute.').waitFor();
    await visited.looksRight();
    await page.clock.fastForward(1_000);
    await looked;
    await page.clock.fastForward(57_000);
    await said(visited, 'This can take up to a minute.').waitFor();
    expect(await main(visited).getByText('does not answer').count()).toBe(0);
    await page.clock.fastForward(3_000);
    await said(visited, 'The worker does not answer.').waitFor();
    await visited.looksRight();
  });

  it('a second click asks for no second test, and leaving stops asking for its answer', async () => {
    const customer = await seedBistro();
    const visited = await prepare();
    const { page } = visited;
    await page.clock.install();
    await page.goto(`/customers/${customer}#account/${await addMail(customer)}`);
    const asked: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/tests')) asked.push(request.method());
    });
    const looked = page.waitForResponse(/\/tests\/.+/);
    await button(visited, 'Send me a test').click();
    // It has moved down by a line; `force`, as it says that it can't be pressed.
    await button(visited, 'Sending…').click({ force: true });
    await page.clock.runFor(1_000);
    await looked;
    expect(asked).toEqual(['POST', 'GET']);
    await link(visited, 'Bistro Group').click();
    await heading(visited, 'Bistro Group').waitFor();
    await page.clock.runFor(5_000);
    // Long enough for a request that was on its way.
    await page.evaluate("fetch('/admin/api/me')");
    expect(asked).toEqual(['POST', 'GET']);
  });

  it('knows the account it just added, also when the list is asked for twice', async () => {
    const customer = await seedBistro();
    const visited = await start(`/customers/${customer}#new-account`);
    const { page } = visited;
    await page.getByRole('radio', { name: /Expo/ }).check();
    await field(visited, 'Expo access token').fill('made-up-token');
    const [first, second] = [gate(), gate()];
    const arrived = [gate(), gate()];
    let lists = 0;
    await page.route('**/admin/api/customers', async (route: Route) => {
      const mine = lists++;
      arrived[mine]?.release();
      await [first, second][mine]?.opened;
      // The overtaken one has nobody left to answer.
      return route.fallback().catch(() => {});
    });
    await button(visited, 'Save').click();
    await arrived[0]!.opened;
    // As when the reader comes back to this tab.
    await page.evaluate("document.dispatchEvent(new Event('visibilitychange'))");
    await arrived[1]!.opened;
    first.release();
    await page.evaluate("fetch('/admin/api/me')");
    expect(await heading(visited, 'There is no such account').count()).toBe(0);
    expect(await button(visited, 'Saving…').count()).toBe(1);
    expect(await button(visited, 'Cancel').isDisabled()).toBe(true);
    second.release();
    await heading(visited, 'Expo').waitFor();
    await said(visited, /^Saved\./).waitFor();
  });

  it('has no test email without a confirmed address, and says why', async () => {
    const customer = await seedBistro();
    const visited = await start(
      `/customers/${customer}#account/${await addMail(customer)}`,
      await admin.zitadel.loginToken('owner', { ...OWNER, emailVerified: false }),
    );
    await visited.page.getByText('your login has none').waitFor();
    expect(await button(visited, 'Send me a test').isDisabled()).toBe(true);
    await visited.looksRight();
  });

  it('takes an Expo token, and forgets it once it is saved', async () => {
    const customer = await seedBistro();
    const visited = await start(`/customers/${customer}#new-account`);
    await visited.page.getByRole('radio', { name: /Expo/ }).check();
    expect(await field(visited, 'Name').inputValue()).toBe('Expo');
    await visited.looksRight();
    await field(visited, 'Expo access token').fill('made-up-token');
    await button(visited, 'Save').click();
    await said(visited, /^Saved\./).waitFor();
    expect(await field(visited, 'Expo access token').inputValue()).toBe('');
    expect(await visited.page.content()).not.toContain('made-up-token');
    await visited.looksRight();
  });
});

describe('History', () => {
  it('says what was done to which customer, 20 at a time', async () => {
    const customer = await seedBistro();
    const other = await seedCustomer(database, { name: 'Salon Arta', apps: [] });
    await send('PATCH', other, { paused: true });
    const entry = {
      adminId: 'owner',
      byTeam: true,
      adminEmail: OWNER.email,
      result: 'ok' as const,
      requestId: 'r',
      customerId: customer,
      action: 'changed',
      object: 'account',
    } as const;
    await database.db
      .insert(adminLog)
      .values(
        Array.from({ length: 24 }, (_, n) => ({ ...entry, subject: `Mail server ${n}`, fields: ['host', 'password'] })),
      );
    const visited = await start('/history');
    await heading(visited, 'History').waitFor();
    expect(await link(visited, 'History').getAttribute('aria-current')).toBe('page');
    const entries = visited.page.getByRole('listitem');
    await entries.first().waitFor();
    expect(await entries.count()).toBe(20);
    expect(await entries.first().innerText()).toMatch(
      /^Changed the server and password of the account Mail server 23\nBistro Group, today at \d\d:\d\d, owner@example\.test$/,
    );
    await button(visited, 'Show older').click();
    await expect.poll(() => entries.count()).toBe(25);
    expect(await entries.last().innerText()).toMatch(/^Paused sending\nSalon Arta, /);
    expect(await button(visited, 'Show older').count()).toBe(0);
    expect(await hasFocus(entries.nth(20))).toBe(true);
    await visited.looksRight();

    // A customer's own page has only its own.
    await visited.page.goto(`/customers/${other}`);
    await section(visited, 'History').getByText('Paused sending').waitFor();
    expect(await section(visited, 'History').getByRole('listitem').count()).toBe(1);
  });

  it('says so when there is nothing yet', async () => {
    const visited = await start('/history');
    await main(visited).getByText('Nothing yet.').waitFor();
    await visited.looksRight();
  });
});

describe("a customer's people", () => {
  it.each([
    ['a phone', PHONE],
    ['a wide screen', DESKTOP],
  ])('a manager repairs, tests and chooses, and looks after the people (%s)', async (_what, size) => {
    const customer = await seedBistro();
    await seedCustomer(database, { name: 'Salon Arta', apps: [] });
    await putOnList(customer, DRITA, 'manager');
    await putOnList(customer, BESNIK, 'viewer');
    await send('PATCH', customer, { paused: true });
    const visited = await start('/', await loginOf(DRITA), size);
    const { page } = visited;
    // Their own page at once, without a list.
    await heading(visited, 'Bistro Group').waitFor();
    expect(await page.getByRole('navigation').getByRole('link').allInnerTexts()).toEqual(['Settings', 'History']);
    expect(await link(visited, 'All customers').count()).toBe(0);
    expect(await page.getByRole('banner').locator('.address').textContent()).toBe('Bistro Group, drita@bistro.example');
    await main(visited)
      .getByText(/^Paused since/)
      .waitFor();
    await section(visited, 'History').getByText("notify's team").waitFor();
    for (const name of ['Rename', 'Resume sending', 'Pause sending', 'Remove this customer']) {
      expect(await button(visited, name).count(), name).toBe(0);
    }
    expect(await link(visited, 'Add an app').count()).toBe(0);
    expect(await section(visited, 'People').getByRole('link', { name: 'Add' }).count()).toBe(0);
    await section(visited, 'People').getByText("To add someone, write to notify's team.").waitFor();
    await visited.looksRight();

    await link(visited, 'Add an account').click();
    await field(visited, 'Server').fill('10.0.0.5');
    await field(visited, 'User').fill(MAIL_LOGIN.user);
    await field(visited, 'Password').fill(MAIL_LOGIN.password);
    await field(visited, 'Emails come from').fill(MAIL.from);
    visited.expected.add('422');
    await button(visited, 'Save').click();
    await page.getByText('This server has a private address.').waitFor();
    expect(await hasFocus(field(visited, 'Server'))).toBe(true);
    await visited.looksRight();
    await field(visited, 'Server').fill('8.8.8.8');
    await button(visited, 'Save').click();
    await said(visited, /^Saved\./).waitFor();

    await link(visited, 'Bistro Group').click();
    await link(visited, 'Edit menuqr').click();
    await heading(visited, 'menuqr').waitFor();
    expect(await field(visited, 'Machine user').count()).toBe(0);
    await visited.looksRight();
    await field(visited, 'Email').selectOption({ label: 'Mail server' });
    await button(visited, 'Save').click();
    await said(visited, 'The app menuqr was saved.').waitFor();

    await person(visited, 'besnik@bistro.example').getByRole('link', { name: 'Edit' }).click();
    await heading(visited, 'besnik@bistro.example').waitFor();
    expect(await page.getByRole('radio', { name: /Can only look/ }).isChecked()).toBe(true);
    await visited.looksRight();
    await page.getByRole('radio', { name: /Can change settings/ }).check();
    await button(visited, 'Save').click();
    await said(visited, 'besnik@bistro.example was saved.').waitFor();
    expect(await person(visited, 'besnik@bistro.example').innerText()).toContain('Can change settings');
    await section(visited, 'History').getByText('Changed what besnik@bistro.example can do').waitFor();

    await person(visited, 'besnik@bistro.example').getByRole('link', { name: 'Edit' }).click();
    await button(visited, 'Remove').click();
    const dialog = page.getByRole('dialog', { name: 'Remove besnik@bistro.example?' });
    await dialog.waitFor();
    await visited.looksRight();
    await dialog.getByRole('button', { name: 'Remove' }).click();
    await said(visited, 'besnik@bistro.example was removed.').waitFor();
    await person(visited, 'besnik@bistro.example').waitFor({ state: 'detached' });

    await link(visited, 'History').click();
    await heading(visited, 'History').waitFor();
    const newest = page.getByRole('listitem').first();
    expect(await newest.innerText()).toMatch(
      /^Took access from besnik@bistro\.example\nToday at \d\d:\d\d, drita@bistro\.example$/,
    );
    await visited.looksRight();
    await link(visited, 'Settings').click();
    await heading(visited, 'Bistro Group').waitFor();
  });

  it('a viewer sees names and states, and nothing that changes something', async () => {
    const customer = await seedBistro();
    await putOnList(customer, DRITA, 'manager');
    await putOnList(customer, BESNIK, 'viewer');
    const account = await addMail(customer);
    await use(customer, 'menuqr', { email: account });
    await report(account, failing('mail-login-refused'));
    const visited = await start('/', await loginOf(BESNIK));
    await heading(visited, 'Bistro Group').waitFor();
    await section(visited, 'Accounts that send').getByText('Failing', { exact: true }).waitFor();
    await section(visited, 'History').getByRole('listitem').first().waitFor();
    expect(await main(visited).innerText()).not.toContain(MAIL.host);
    expect(await person(visited, 'besnik@bistro.example').innerText()).toMatch(/You[^]*Can only look/);
    expect(await controls(visited)).toEqual([]);
    await visited.looksRight();

    // An address that somebody else sent them.
    for (const form of [
      'new-account',
      `account/${account}`,
      'app/menuqr',
      'new-app',
      'new-person',
      `person/${DRITA}`,
    ]) {
      await visited.page.goto(`/customers/${customer}#${form}`);
      await visited.page.reload();
      await heading(visited, "You can't change this").waitFor();
      expect(await controls(visited), form).toEqual([]);
    }
    await visited.looksRight();
    await link(visited, 'Bistro Group').click();
    await heading(visited, 'Bistro Group').waitFor();
  });

  it('a person of two customers changes between them, with what they may do in each', async () => {
    const [bistro, salon] = [await seedBistro(), await seedCustomer(database, { name: 'Salon Arta', apps: [] })];
    await seedCustomer(database, { name: 'Not Theirs', apps: [] });
    await putOnList(bistro, DRITA, 'manager');
    await putOnList(salon, DRITA, 'viewer');
    for (const customer of [bistro, salon]) await report(await addMail(customer), failing('mail-login-refused'));
    const visited = await start('/', await loginOf(DRITA));
    const { page } = visited;
    const top = page.getByRole('banner').locator('.address');
    await heading(visited, 'Your customers').waitFor();
    await link(visited, 'Salon Arta').waitFor();
    expect(await page.getByRole('row').count()).toBe(3);
    expect(await button(visited, 'Add a customer').count()).toBe(0);
    expect(await top.textContent()).toBe('drita@bistro.example');
    // Repaired only where they may.
    await link(visited, 'Enter the password again for Mail server of Bistro Group').waitFor();
    expect(await link(visited, 'Enter the password again for Mail server of Salon Arta').count()).toBe(0);
    await visited.looksRight();

    await link(visited, 'Bistro Group').click();
    await link(visited, 'Add an account').waitFor();
    expect(await top.textContent()).toBe('Bistro Group, drita@bistro.example');
    await visited.looksRight();
    await link(visited, 'Your customers').click();
    await link(visited, 'Salon Arta').click();
    await heading(visited, 'Salon Arta').waitFor();
    expect(new URL(page.url()).pathname).toBe(`/customers/${salon}`);
    expect(await controls(visited)).toEqual([]);
  });

  it('a manager who leaves one of two customers reads that they were taken off its list', async () => {
    const [bistro, salon] = [await seedBistro(), await seedCustomer(database, { name: 'Salon Arta', apps: [] })];
    await putOnList(bistro, DRITA, 'manager');
    await putOnList(bistro, BESNIK, 'manager');
    await putOnList(salon, DRITA, 'viewer');
    const visited = await start(`/customers/${bistro}#person/${DRITA}`, await loginOf(DRITA));
    await button(visited, 'Remove').click();
    await visited.page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
    await heading(visited, 'You were taken off the list of Bistro Group').waitFor();
    await visited.looksRight();
    await link(visited, 'Salon Arta').click();
    await heading(visited, 'Salon Arta').waitFor();
  });

  it('a manager reads what they can do about a failure, and nothing about our logs and keys', async () => {
    const customer = await seedBistro();
    await putOnList(customer, DRITA, 'manager');
    const account = await addMail(customer);
    const [{ changedAt }] = (await database.db.select().from(accounts)) as [typeof accounts.$inferSelect];
    await report(account, { unreadableOf: changedAt });
    await breakBellOf(admin, 'menuqr', minutesAgo(130));
    const visited = await start('/', await loginOf(DRITA));
    await section(visited, 'Apps').getByText("An event could not be put in the bell. Tell notify's team.").waitFor();
    const unreadable = "The saved secret can't be opened. Enter it again. If that doesn't help, tell notify's team.";
    await section(visited, 'Accounts that send').getByText(unreadable).waitFor();
    await visited.looksRight();
    await link(visited, 'Edit Mail server').click();
    await main(visited).getByText(unreadable).waitFor();
    await visited.looksRight();
  });

  it('a customer they are not in can not be opened', async () => {
    const [bistro, other] = [await seedBistro(), await seedCustomer(database, { name: 'Not Theirs', apps: [] })];
    await putOnList(bistro, DRITA, 'viewer');
    const visited = await start(`/customers/${other}`, await loginOf(DRITA));
    await heading(visited, "You can't open this customer").waitFor();
    expect(await main(visited).innerText()).not.toContain('Not Theirs');
    await visited.looksRight();
    await link(visited, 'Bistro Group').click();
    await heading(visited, 'Bistro Group').waitFor();
    expect(new URL(visited.page.url()).pathname).toBe('/');
  });

  it('a manager who chooses to only look reads that it was saved', async () => {
    const customer = await seedBistro();
    await putOnList(customer, DRITA, 'manager');
    await putOnList(customer, BESNIK, 'manager');
    const visited = await start(`/customers/${customer}#person/${DRITA}`, await loginOf(DRITA));
    await visited.page.getByRole('radio', { name: /Can only look/ }).check();
    await button(visited, 'Save').click();
    await person(visited, 'drita@bistro.example').getByText('You. Can only look').waitFor();
    await expect.poll(() => controls(visited)).toEqual([]);
    await said(visited, 'drita@bistro.example was saved.').waitFor();
    await visited.looksRight();
  });

  it('taken off one of two lists while the history is open: its entries go with the next click', async () => {
    const [bistro, salon] = [await seedBistro(), await seedCustomer(database, { name: 'Salon Arta', apps: [] })];
    for (const customer of [bistro, salon]) await putOnList(customer, DRITA, 'viewer');
    await send('PATCH', salon, { paused: true });
    for (let times = 0; times < 11; times++) {
      for (const paused of [true, false]) await send('PATCH', bistro, { paused });
    }
    const visited = await start('/history', await loginOf(DRITA));
    await main(visited)
      .getByText(/^Bistro Group, /)
      .first()
      .waitFor();
    await database.db.delete(members).where(eq(members.customerId, bistro));
    await button(visited, 'Show older').click();
    await expect.poll(() => visited.page.getByRole('listitem').count()).toBe(1);
    expect(await main(visited).innerText()).not.toContain('Bistro Group');
  });

  it('someone on no list reads so, with their id to copy, and comes in once they are added', async () => {
    const customer = await seedBistro();
    const visited = await prepare(await loginOf(DRITA));
    const { page } = visited;
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.clock.install();
    await page.goto('/');
    await heading(visited, "You are not on any customer's list").waitFor();
    await main(visited).getByText(DRITA, { exact: true }).waitFor();
    expect(await page.getByRole('navigation').count()).toBe(0);
    await button(visited, 'Copy').click();
    await said(visited, 'Copied.').waitFor();
    expect(await page.evaluate('navigator.clipboard.readText()')).toBe(DRITA);
    // A screen reader hears it again only when it is new.
    await page.evaluate(`new MutationObserver((changes) => {
      for (const { addedNodes } of changes) window.saidAgain = (window.saidAgain ?? 0) + addedNodes.length;
    }).observe(document.querySelector('main [role=status]'), { childList: true })`);
    await button(visited, 'Copy').click();
    await expect.poll(() => page.evaluate('window.saidAgain')).toBe(1);
    await visited.looksRight();
    await putOnList(customer, DRITA, 'viewer');
    await page.clock.fastForward(30_000);
    await heading(visited, 'Bistro Group').waitFor();
  });

  it('copying that is refused says what to do instead', async () => {
    const visited = await prepare(await loginOf(DRITA));
    await visited.page.addInitScript(
      "Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('no')) } })",
    );
    await visited.page.goto('/');
    await button(visited, 'Copy').click();
    await said(visited, 'It could not be copied. Select the id and copy it yourself.').waitFor();
    await visited.looksRight();
  });

  it.each([
    ['a save', 404, (visited: Visit) => button(visited, 'Save').click()],
    ['the next page', null, (visited: Visit) => link(visited, 'History').click()],
    ['the regular look', null, ({ page }: Visit) => page.clock.fastForward(30_000)],
  ])('taken off the list while a form is open: %s shows it, and everything goes', async (_what, status, act) => {
    const customer = await seedBistro();
    await putOnList(customer, DRITA, 'manager');
    const account = await addMail(customer);
    const visited = await prepare(await loginOf(DRITA));
    const { page } = visited;
    await page.clock.install();
    await page.goto(`/customers/${customer}#account/${account}`);
    await field(visited, 'Emails come from').fill('typed@bistro.example');
    await leave(DRITA);
    if (status) visited.expected.add(String(status));
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    visited.expected.add('404');
    await act(visited);
    await heading(visited, "You are not on any customer's list").waitFor();
    expect(await page.content()).not.toMatch(/bistro\.example"|typed@|Bistro Group|menuqr/);
    await expect.poll(() => hasFocus(heading(visited, "You are not on any customer's list"))).toBe(true);
    await visited.looksRight();
  });

  it('an answer from before they were taken off the list does not bring anything back', async () => {
    const customer = await seedBistro();
    await putOnList(customer, DRITA, 'manager');
    const account = await addMail(customer);
    const visited = await prepare(await loginOf(DRITA));
    const { page } = visited;
    await page.goto(`/customers/${customer}#account/${account}`);
    await field(visited, 'Server').waitFor();
    // Both are answered while they are on the list, and arrive after it.
    const [late, held, arrived] = [gate(), [gate(), gate()], [gate(), gate()]];
    for (const [index, name] of ['customers', 'me'].entries()) {
      await page.route(
        `**/admin/api/${name}`,
        async (route: Route) => {
          const response = await route.fetch();
          held[index]!.release();
          await late.opened;
          // The page may have stopped waiting for it.
          await route.fulfill({ response }).catch(() => {});
          arrived[index]!.release();
        },
        { times: 1 },
      );
    }
    await page.evaluate("document.dispatchEvent(new Event('visibilitychange'))");
    await held[0]!.opened;
    await page.evaluate("history.pushState(null, '', '/history'); dispatchEvent(new PopStateEvent('popstate'))");
    await held[1]!.opened;
    await leave(DRITA);
    // The page may still ask for the customer before it knows.
    visited.expected.add('404');
    await page.goBack();
    await heading(visited, "You are not on any customer's list").waitFor();
    late.release();
    for (const { opened } of arrived) await opened;
    // Asked after them, so the page has had both by then.
    await page.evaluate("fetch('/admin/api/me').then((answer) => answer.text())");
    expect(await main(visited).innerText()).not.toContain('Bistro Group');
    expect(await heading(visited, "You are not on any customer's list").isVisible()).toBe(true);
  });

  it('a manager who may only look from now on sees that at the next click, and the form goes', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const customer = await seedBistro();
    await putOnList(customer, DRITA, 'manager');
    const account = await addMail(customer);
    const visited = await start(`/customers/${customer}#account/${account}`, await loginOf(DRITA));
    await field(visited, 'Emails come from').fill('typed@bistro.example');
    await putOnList(customer, DRITA, 'viewer');
    visited.expected.add('403');
    await button(visited, 'Save').click();
    await heading(visited, "You can't change this").waitFor();
    expect(await controls(visited)).toEqual([]);
    await link(visited, 'Bistro Group').click();
    await section(visited, 'Accounts that send').getByText('Mail server').waitFor();
    expect(await controls(visited)).toEqual([]);
    expect(await main(visited).innerText()).not.toContain(MAIL.host);
  });

  it('the only one who can change settings can not be changed or removed by themselves, and the page says why', async () => {
    const customer = await seedBistro();
    await putOnList(customer, DRITA, 'manager');
    await putOnList(customer, BESNIK, 'viewer');
    const visited = await start('/', await loginOf(DRITA));
    const mine = person(visited, 'drita@bistro.example');
    await mine.getByText(LAST_ONE).waitFor();
    expect(await mine.getByRole('link').count()).toBe(0);
    await visited.looksRight();
    await visited.page.goto(`/customers/${customer}#person/${DRITA}`);
    await visited.page.reload();
    await heading(visited, 'drita@bistro.example').waitFor();
    await main(visited).getByText(LAST_ONE).waitFor();
    expect(await controls(visited)).toEqual([]);

    // With a second one they can leave, and lose access at once.
    await putOnList(customer, BESNIK, 'manager');
    await visited.page.reload();
    await button(visited, 'Remove').click();
    const dialog = visited.page.getByRole('dialog', { name: 'Remove yourself?' });
    await dialog.getByText('You lose access to Bistro Group at once.').waitFor();
    await visited.looksRight();
    visited.expected.add('404');
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    await dialog.getByRole('button', { name: 'Remove' }).click();
    await heading(visited, "You are not on any customer's list").waitFor();
  });

  it('says it when someone became the last one meanwhile', async () => {
    const customer = await seedBistro();
    await putOnList(customer, DRITA, 'manager');
    await putOnList(customer, BESNIK, 'manager');
    const visited = await start(`/customers/${customer}#person/${DRITA}`, await loginOf(DRITA));
    await visited.page.getByRole('radio', { name: /Can only look/ }).check();
    await leave(BESNIK);
    visited.expected.add('422');
    await button(visited, 'Save').click();
    await main(visited).getByText(LAST_ONE).waitFor();
    expect(await person(visited, 'drita').count()).toBe(0);
  });

  it('the owner adds a person by their id, and sees who was here', async () => {
    const customer = await seedBistro();
    const visited = await start(`/customers/${customer}`, await admin.zitadel.loginToken('77', OWNER));
    const people = section(visited, 'People');
    await people.getByText('Nobody yet.').waitFor();
    await people.getByRole('link', { name: 'Add' }).click();
    await heading(visited, 'Add a person').waitFor();
    const id = field(visited, 'Their Zitadel user id');
    const text = await main(visited).innerText();
    expect(text).toContain(
      "Once their login has this role, they open notify's page: it shows their id, with a Copy button.",
    );
    expect(text).toContain('quarantine user show <email> --json');
    expect(await visited.page.getByRole('radio', { name: /Can only look/ }).isChecked()).toBe(true);
    await visited.looksRight();
    await button(visited, 'Add').click();
    await visited.page.getByText('Enter their id.').waitFor();
    expect(await hasFocus(id)).toBe(true);
    visited.expected.add('400').add('422');
    await id.fill('drita@bistro.example');
    await button(visited, 'Add').click();
    await visited.page.getByText('An id has only digits').waitFor();
    await id.fill('77');
    await button(visited, 'Add').click();
    await visited.page.getByText('This is your own id. You see every customer already').waitFor();
    await visited.looksRight();
    await id.fill(` ${DRITA} `);
    await visited.page.getByRole('radio', { name: /Can change settings/ }).check();
    await button(visited, 'Add').click();
    await said(visited, `The person ${DRITA} was added.`).waitFor();
    expect(await person(visited, 'Not signed in yet').innerText()).toMatch(
      /Not signed in yet\n301\nCan change settings/,
    );
    await section(visited, 'History').getByText(`Gave ${DRITA} access`).waitFor();
    await visited.looksRight();

    await people.getByRole('link', { name: 'Add' }).click();
    await id.fill(DRITA);
    await button(visited, 'Add').click();
    await visited.page.getByText('This person is on the list already').waitFor();
    await visited.looksRight();

    await call(admin.url, 'GET', '/admin/api/me', { bearer: await loginOf(DRITA) });
    await visited.page.goto(`/customers/${customer}`);
    await visited.page.reload();
    await person(visited, 'drita@bistro.example').waitFor();
    // The owner may also take the last one off.
    await person(visited, 'drita@bistro.example').getByRole('link', { name: 'Edit' }).click();
    await button(visited, 'Remove').click();
    await visited.page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
    await said(visited, 'drita@bistro.example was removed.').waitFor();
    await people.getByText('Nobody yet.').waitFor();
  });

  it('says that a person was removed, also when the history takes longer than the people', async () => {
    const customer = await seedBistro();
    await putOnList(customer, BESNIK, 'viewer');
    const visited = await start(`/customers/${customer}#person/${BESNIK}`);
    await button(visited, 'Remove').click();
    await visited.page.route('**/admin/api/history*', async (route: Route) => {
      await new Promise((done) => setTimeout(done, 1_000));
      return route.fallback();
    });
    await visited.page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
    await said(visited, /was removed\.$/).waitFor({ timeout: 5_000 });
    await section(visited, 'People').getByText('Nobody yet.').waitFor();
  });

  it('the longest address and id stay inside the page', async () => {
    const { customer } = await seedLongest();
    await database.db.insert(members).values([
      { customerId: customer, userId: '9'.repeat(30), role: 'manager' },
      { customerId: customer, userId: '8', role: 'manager', email: `${'a'.repeat(64)}@${'b'.repeat(60)}.example` },
    ]);
    const visited = await start(`/customers/${customer}`);
    await person(visited, 'Not signed in yet').waitFor();
    await visited.looksRight();
    await button(visited, 'Remove this customer').click();
    await visited.looksRight();
    await visited.page.goto(`/customers/${customer}#person/8`);
    await button(visited, 'Remove').click();
    await visited.looksRight();
  });
});

describe('removing a customer', () => {
  it('asks for the exact name, says what is lost, and shows that it is going on until it is done', async () => {
    const customer = await seedBistro();
    await addMail(customer);
    const visited = await prepare();
    const { page } = visited;
    await page.clock.install();
    await page.goto(`/customers/${customer}`);
    await section(visited, 'People').waitFor();
    await section(visited, 'History').getByRole('listitem').first().waitFor();
    // Away from what is used every day.
    const remove = button(visited, 'Remove this customer');
    const { y } = (await remove.boundingBox())!;
    for (const name of ['Accounts that send', 'Apps', 'People', 'History']) {
      const box = (await section(visited, name).boundingBox())!;
      expect(box.y + box.height, name).toBeLessThanOrEqual(y);
    }
    await remove.click();
    const dialog = page.getByRole('dialog', { name: 'Remove Bistro Group?' });
    const text = await dialog.innerText();
    for (const part of [
      'bookings and menuqr',
      'the people of Bistro Group',
      'at once',
      "can't be undone",
      'One line',
      "can't be used again",
    ]) {
      expect(text).toContain(part);
    }
    const name = dialog.getByLabel('Name of the customer');
    const confirm = dialog.getByRole('button', { name: 'Remove for good' });
    await visited.looksRight();
    let asked = 0;
    page.on('request', (request) => (asked += Number(request.url().endsWith('/removal'))));
    for (const wrong of ['', 'bistro group', 'Bistro']) {
      await name.fill(wrong);
      expect(await confirm.isDisabled()).toBe(true);
      await name.press('Enter');
    }
    expect(asked).toBe(0);
    expect(await dialog.isVisible()).toBe(true);
    await name.fill('Bistro Group');
    await visited.looksRight();
    await confirm.click();
    await dialog.waitFor({ state: 'detached' });
    await main(visited).getByText('Bistro Group is being removed.').waitFor();
    await expect.poll(() => hasFocus(heading(visited, 'Bistro Group'))).toBe(true);
    expect(await controls(visited)).toEqual([]);
    await visited.looksRight();

    await link(visited, 'All customers').click();
    const row = page.getByRole('row', { name: /Bistro Group/ });
    await row.getByText('Being removed').waitFor();
    await visited.looksRight();
    // A form of it has nothing left to change either.
    await page.goto(`/customers/${customer}#app/menuqr`);
    await main(visited).getByText('Bistro Group is being removed.').waitFor();
    expect(await controls(visited)).toEqual([]);

    // What the worker does. None runs here. Its history may be asked for once more.
    visited.expected.add('404');
    for (const table of [accounts, retiredApps, adminLog, apps, customers]) await database.db.delete(table);
    await page.clock.fastForward(5_000);
    await heading(visited, 'Bistro Group was removed').waitFor();
    await visited.looksRight();
    await link(visited, 'All customers').click();
    await main(visited).getByText('No customers yet.').waitFor();
  });

  it('a name that was changed meanwhile is refused at its field', async () => {
    const customer = await seedBistro();
    const visited = await start(`/customers/${customer}`);
    await button(visited, 'Remove this customer').click();
    // Without its title, which has the name too.
    const dialog = visited.page.getByRole('dialog');
    await dialog.getByLabel('Name of the customer').fill('Bistro Group');
    await send('PATCH', customer, { name: 'Bistro Two' });
    visited.expected.add('422');
    await dialog.getByLabel('Name of the customer').press('Enter');
    await visited.page.getByText('This is not the name of the customer').waitFor();
    await dialog.getByText('To go on, enter it exactly: Bistro Two').waitFor();
    await visited.looksRight();
    expect((await database.db.select().from(customers))[0]!.removingSince).toBeNull();
    await dialog.getByLabel('Name of the customer').fill('Bistro Two');
    await dialog.getByRole('button', { name: 'Remove for good' }).click();
    await main(visited).getByText('Bistro Two is being removed.').waitFor();
  });

  it('its people see nothing of it from then on', async () => {
    const customer = await seedBistro();
    await putOnList(customer, DRITA, 'manager');
    const visited = await start('/', await loginOf(DRITA));
    await heading(visited, 'Bistro Group').waitFor();
    // On its own request: one that comes after the removal already takes the page away.
    await section(visited, 'History').getByText('Nothing yet.').waitFor();
    await send('POST', `${customer}/removal`, { name: 'Bistro Group' });
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    visited.expected.add('404');
    await link(visited, 'Add an account').click();
    await heading(visited, "You are not on any customer's list").waitFor();
  });
});

describe('the login', () => {
  it('says that it has ended, and offers a new one', async () => {
    const visited = await prepare(await admin.zitadel.loginToken('owner', { ...OWNER, expiresIn: -60 }));
    visited.expected.add('401');
    await visited.page.goto('/');
    const dialog = visited.page.getByRole('dialog', { name: 'Your login has ended' });
    await dialog.waitFor();
    expect(await dialog.getByRole('link', { name: 'Sign in again' }).getAttribute('href')).toBe('/oauth2/start?rd=/');
    await visited.looksRight();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await dialog.waitFor({ state: 'detached' });
    // Nobody knows yet whose page it is.
    await button(visited, 'Try again').waitFor();
    visited.login.token = owner;
    await button(visited, 'Try again').click();
    await heading(visited, 'Customers').waitFor();
  });

  it('stays quiet once it was read, until something is asked for, and goes on when the login works', async () => {
    const customer = await seedBistro();
    const visited = await prepare();
    const { page } = visited;
    await page.clock.install();
    await page.goto(`/customers/${customer}`);
    await heading(visited, 'Bistro Group').waitFor();
    // On its own request: it would find the login ended too, and offer its own "Try again".
    await section(visited, 'History').getByText('Nothing yet.').waitFor();
    visited.login.token = await admin.zitadel.loginToken('owner', { ...OWNER, expiresIn: -60 });
    visited.expected.add('401');
    await page.clock.runFor(30_000);
    const dialog = page.getByRole('dialog', { name: 'Your login has ended' });
    await dialog.getByRole('button', { name: 'Close' }).click();
    await dialog.waitFor({ state: 'detached' });
    let asked = 0;
    page.on('request', (request) => (asked += Number(request.url().endsWith('/customers'))));
    await page.clock.runFor(90_000);
    expect(asked).toBe(0);
    expect(await dialog.count()).toBe(0);

    await button(visited, 'Pause sending').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Pause sending' }).click();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await dialog.waitFor({ state: 'detached' });

    // Signed in again in another tab.
    visited.login.token = owner;
    await button(visited, 'Try again').click();
    await page.getByText('This may be out of date.').waitFor({ state: 'detached' });
    asked = 0;
    await page.clock.runFor(30_000);
    await expect.poll(() => asked).toBe(1);
  });

  it('says that a page may be out of date after a save found the login ended, and asks once at each return', async () => {
    const customer = await seedBistro();
    const visited = await prepare();
    const { page } = visited;
    await page.clock.install();
    await page.goto(`/customers/${customer}`);
    await heading(visited, 'Bistro Group').waitFor();
    // On its own request: it would find the login ended too, and offer its own "Try again".
    await section(visited, 'History').getByText('Nothing yet.').waitFor();
    visited.login.token = await admin.zitadel.loginToken('owner', { ...OWNER, expiresIn: -60 });
    visited.expected.add('401');
    await button(visited, 'Pause sending').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Pause sending' }).click();
    const dialog = page.getByRole('dialog', { name: 'Your login has ended' });
    await dialog.getByRole('button', { name: 'Close' }).click();
    await dialog.waitFor({ state: 'detached' });
    const old = page.getByText('This may be out of date.');
    await old.waitFor();
    await visited.looksRight();

    let asked = 0;
    page.on('request', (request) => (asked += Number(request.url().endsWith('/customers'))));
    const comeBack = async () => {
      const answered = page.waitForResponse('**/admin/api/customers');
      await page.evaluate("document.dispatchEvent(new Event('visibilitychange'))");
      await (await answered).finished();
    };
    await comeBack();
    await page.clock.runFor(90_000);
    expect(asked).toBe(1);
    // It was read already.
    expect(await dialog.count()).toBe(0);
    expect(await old.count()).toBe(1);

    // Signed in again in another tab, where somebody also changed the name.
    visited.login.token = owner;
    await database.db.update(customers).set({ name: 'Bistro Two' });
    await comeBack();
    await heading(visited, 'Bistro Two').waitFor();
    await old.waitFor({ state: 'detached' });
  });

  it('says that the role is missing, and nothing else', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const visited = await prepare(await admin.zitadel.loginToken('owner', { roles: [] }));
    visited.expected.add('403');
    await visited.page.goto('/');
    await heading(visited, 'You may not open this page').waitFor();
    const text = await main(visited).innerText();
    expect(text).toContain('Your login works, but you have no access here yet. Ask whoever gave you this address.');
    expect(text).not.toMatch(/notify:|quarantine/);
    expect(await visited.page.getByRole('navigation').count()).toBe(0);
    expect(await link(visited, 'Sign out').getAttribute('href')).toBe('/oauth2/sign_out');
    await visited.looksRight();
  });
});
