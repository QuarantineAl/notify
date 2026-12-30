import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import type { Browser, Route } from 'playwright';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILT_PAGE } from '../../src/admin/page.js';
import { ChannelStatus } from '../../src/channel-status/channel-status.service.js';
import { FAILURES } from '../../src/common/failures.js';
import type { Database } from '../../src/db/database.js';
import { DATABASE } from '../../src/db/db.module.js';
import { adminLog, channelStatus, mailSettings, pushSettings } from '../../src/db/schema.js';
import { DESKTOP, hasFocus, openBrowser, PHONE, startAdmin, TIME_ZONE, type Visit, visit } from '../support/browser.js';
import { call, eventually, FakeExpo, FakeSmtp, type Harness, PAGE_LOGIN, startService } from '../support/harness.js';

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
  for (const table of [mailSettings, pushSettings, adminLog, channelStatus]) await database.db.delete(table);
});

afterEach(async () => {
  vi.restoreAllMocks();
  const visits = open;
  open = [];
  for (const one of visits) await one.close();
});

const start = async (path: string, token: string | null = owner, size = PHONE): Promise<Visit> => {
  const visited = await visit(browser, admin, token, { size });
  open.push(visited);
  await visited.page.goto(path);
  return visited;
};
const heading = ({ page }: Visit, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
const button = ({ page }: Visit, name: string) => page.getByRole('button', { name, exact: true });
const section = ({ page }: Visit, name: string) => page.getByRole('region', { name, exact: true });
// What the page itself would send.
const change = async (method: string, path: string, body?: unknown) => {
  const { status } = await call(admin.url, method, `/admin/api/settings/${path}`, {
    bearer: owner,
    origin: admin.url,
    body: body ?? {},
  });
  expect(status).toBe(204);
};
const ACCOUNT = { host: '127.0.0.1', port: 587, from: 'mail@example.test', ...PAGE_LOGIN };
const saveMail = () => change('PUT', 'email', ACCOUNT);
const savePush = () => change('PUT', 'push', { accessToken: 'fake-token' });

type Status = typeof channelStatus.$inferInsert;
// What the worker would have written. None runs beside most of these tests.
const report = async (changes: Partial<Record<Status['channel'], Partial<Status>>> = {}) => {
  const works = { seenAt: new Date(), settingsAt: new Date(), lastSuccessAt: minutesAgo(3) };
  await database.db.delete(channelStatus);
  await database.db.insert(channelStatus).values([
    { ...works, channel: 'bell', ...changes.bell },
    { ...works, channel: 'push', variables: true, ...changes.push },
    { ...works, channel: 'email', variables: true, ...changes.email },
  ]);
};
const failing = (failureCode: string, since = minutesAgo(130)) => ({
  lastSuccessAt: null,
  lastFailureAt: new Date(),
  failureCode,
  failingSince: since,
});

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

describe('Overview', () => {
  it('says that everything is working', async () => {
    const lastSuccessAt = minutesAgo(3);
    await report({ push: { lastSuccessAt } });
    const visited = await start('/');
    await heading(visited, 'Everything is working').waitFor();
    expect(await visited.page.getByRole('status').allInnerTexts()).toEqual(['Everything is working']);
    expect(await visited.page.title()).toBe('Overview - notify');
    expect(await section(visited, 'Channels').getByRole('listitem').count()).toBe(3);
    expect(await section(visited, 'Channels').innerText()).toContain(clock(lastSuccessAt));
    expect(await visited.page.getByRole('link', { name: 'Overview' }).getAttribute('aria-current')).toBe('page');
    expect(await visited.page.getByRole('navigation').getByRole('link').allInnerTexts()).toEqual([
      'Overview',
      'Settings',
    ]);
    await visited.looksRight();
  });

  it('says what fails, since when, and what to do', async () => {
    const since = minutesAgo(130);
    await report({ push: failing('UNAUTHORIZED', since) });
    const visited = await start('/');
    await heading(visited, 'Push is failing').waitFor();
    const text = await visited.page.getByRole('main').innerText();
    expect(text).toContain(FAILURES.UNAUTHORIZED!.meaning);
    expect(text).toContain(clock(since));
    // Read out: the first line, without its button.
    expect(await visited.page.getByRole('status').allInnerTexts()).toEqual(['Push is failing']);
    await visited.looksRight();

    await visited.page.getByRole('link', { name: 'Replace the token' }).click();
    await heading(visited, 'Settings').waitFor();
    expect(new URL(visited.page.url()).pathname).toBe('/settings');
    expect(await visited.page.title()).toBe('Settings - notify');
    // It leads to the channel, below the bar.
    const push = section(visited, 'Push').getByRole('heading', { name: 'Push' });
    await expect.poll(() => hasFocus(push)).toBe(true);
    const { y } = (await push.boundingBox())!;
    expect(y).toBeGreaterThan(56);
    expect(y).toBeLessThan(200);

    await visited.page.goBack();
    await heading(visited, 'Push is failing').waitFor();
    await visited.page.getByRole('link', { name: 'Settings' }).click();
    await expect.poll(() => hasFocus(heading(visited, 'Settings'))).toBe(true);
    expect(new URL(visited.page.url()).hash).toBe('');
  });

  it('says when the worker was not seen for five minutes', async () => {
    const gone = { seenAt: minutesAgo(12.5) };
    await report({ bell: gone, push: gone, email: gone });
    const visited = await start('/');
    await heading(visited, 'The worker does not answer').waitFor();
    expect(await visited.page.getByRole('main').innerText()).toContain('12 min ago');
    // What the rows say is as old as that.
    expect(await section(visited, 'Channels').getByText('Last known: working').count()).toBe(3);
    await visited.looksRight();
  });

  it('says that a saved account cannot send without its variable', async () => {
    await saveMail();
    await report({ email: { variables: false, missing: 'NOTIFY_PUBLIC_URL' } });
    const visited = await start('/');
    await heading(visited, "Email can't be sent").waitFor();
    expect(await visited.page.getByRole('main').innerText()).toContain('the variable NOTIFY_PUBLIC_URL');
    await visited.looksRight();
  });

  it('waits for the first worker, without calling anything off', async () => {
    const visited = await start('/');
    await heading(visited, 'Waiting for the worker').waitFor();
    expect(await visited.page.getByRole('main').innerText()).not.toMatch(/\bOff\b|Set up/);
    await visited.looksRight();
  });

  it('shows every other state too', async () => {
    await report({
      bell: failing('event-failed'),
      push: { variables: false },
      email: { lastSuccessAt: null },
    });
    const visited = await start('/');
    await heading(visited, 'The bell is failing').waitFor();
    expect(await section(visited, 'Channels').getByRole('listitem').allInnerTexts()).toEqual([
      expect.stringContaining('Failing'),
      expect.stringContaining('Off'),
      expect.stringContaining('Untested'),
    ]);
    await visited.looksRight();
  });

  it('is loading, then has an error, then tries again', async () => {
    await report();
    const visited = await visit(browser, admin, owner);
    open.push(visited);
    const answer = gate();
    let broken = true;
    await visited.page.route('**/admin/api/channels', async (route: Route) => {
      if (!broken) return route.fallback();
      await answer.opened;
      return route.fulfill({ status: 500, json: { code: 'internal-error', message: 'Something went wrong' } });
    });
    visited.expected.add('500');
    await visited.page.goto('/');
    await visited.page.getByText('Loading…').waitFor();
    await visited.looksRight();
    answer.release();
    await button(visited, 'Try again').waitFor();
    expect(await visited.page.getByRole('main').innerText()).toContain('notify-admin');
    await visited.looksRight();
    broken = false;
    await button(visited, 'Try again').click();
    await heading(visited, 'Everything is working').waitFor();
    await expect.poll(() => hasFocus(heading(visited, 'Everything is working'))).toBe(true);
  });

  it('asks again every 30 seconds, and keeps the old answer when that fails', async () => {
    await report();
    const visited = await visit(browser, admin, owner);
    open.push(visited);
    await visited.page.clock.install();
    await visited.page.goto('/');
    await heading(visited, 'Everything is working').waitFor();

    await report({ push: failing('UNAUTHORIZED') });
    await visited.page.clock.fastForward(30_000);
    await heading(visited, 'Push is failing').waitFor();

    visited.expected.add('500');
    await visited.page.route('**/admin/api/channels', (route) => route.fulfill({ status: 500, json: {} }));
    await visited.page.clock.fastForward(30_000);
    await visited.page.getByText('This may be out of date.').waitFor();
    expect(await heading(visited, 'Push is failing').isVisible()).toBe(true);
    await visited.looksRight();
  });
});

describe('Settings, with a worker', () => {
  let worker: Harness;
  let smtp: FakeSmtp;
  let expo: FakeExpo;

  beforeAll(async () => {
    [smtp, expo] = await Promise.all([new FakeSmtp().start(), new FakeExpo().start()]);
    smtp.login = PAGE_LOGIN;
    // Without a mail account or a token in the variables.
    worker = await startService('worker', admin.database, undefined, undefined, {
      expo: { url: expo.url, perSecond: 600 },
    });
  });

  afterAll(async () => {
    await worker?.close();
    await smtp?.stop();
    await expo?.stop();
  });

  beforeEach(async () => {
    await worker.app.get(ChannelStatus).beat();
  });

  // The page allows only real mail ports; the fake server has any.
  const useFakePort = () => database.db.update(mailSettings).set({ port: smtp.port });

  it.each([
    ['a phone', PHONE],
    ['a wide screen', DESKTOP],
  ])('takes a mail account and tests it, with the keyboard only, on %s', async (_what, size) => {
    const visited = await start('/settings', owner, size);
    const { page, tabTo } = visited;
    const email = section(visited, 'Email');
    await email.getByText('Off', { exact: true }).waitFor();
    expect(await section(visited, 'History').innerText()).toContain('Nothing yet');
    await visited.looksRight();

    for (const [label, value] of [
      ['Mail server', ACCOUNT.host],
      ['User', ACCOUNT.user],
      ['Password', ACCOUNT.password],
      ['Emails come from', ACCOUNT.from],
    ] as const) {
      await tabTo(email.getByLabel(label));
      await page.keyboard.type(value);
    }
    await tabTo(email.getByRole('button', { name: 'Save' }));
    await page.keyboard.press('Enter');
    await email.getByRole('status').getByText('Saved.').waitFor();
    await section(visited, 'History').getByText('Saved the mail account').waitFor();
    expect(await email.getByLabel('Password').inputValue()).toBe('');
    expect(await email.getByLabel('Mail server').inputValue()).toBe(ACCOUNT.host);
    await visited.looksRight();

    await useFakePort();
    await tabTo(email.getByRole('button', { name: 'Send me a test' }));
    await page.keyboard.press('Enter');
    await email
      .getByRole('status')
      .getByText(/^The test email was sent to owner@example\.test at \d\d:\d\d\.$/)
      .waitFor();
    await section(visited, 'History').getByText('Tested email').waitFor();
    await email.getByText('Working', { exact: true }).waitFor();
    expect(await section(visited, 'History').getByRole('listitem').count()).toBe(2);
    expect(await section(visited, 'History').innerText()).toContain('owner@example.test');
    await visited.looksRight();
  });

  it('says why a test failed', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    await savePush();
    const visited = await start('/settings');
    const push = section(visited, 'Push');
    await push.getByRole('button', { name: 'Check it' }).click();
    await push.getByRole('status').getByText(FAILURES.AUTHENTICATION_ERROR!.meaning).waitFor();
    await push.getByText('Failing', { exact: true }).waitFor();
    await visited.looksRight();

    await push.getByLabel('Expo access token').fill(expo.accessToken);
    await push.getByRole('button', { name: 'Save' }).click();
    await push.getByRole('status').getByText('Saved.').waitFor();
    expect(await push.getByLabel('Expo access token').inputValue()).toBe('');
    await push.getByRole('button', { name: 'Check it' }).click();
    await push.getByRole('status').getByText('Expo accepts the token.').waitFor();
  });

  it('says what goes on when the saved secret is removed, and asks first', async () => {
    await savePush();
    const visited = await start('/settings');
    // Typed elsewhere and not saved: none of this may touch it.
    await section(visited, 'Email').getByLabel('User').fill('typed');
    const push = section(visited, 'Push');
    const dialog = visited.page.getByRole('dialog', { name: 'Remove the Expo token?' });
    const remove = push.getByRole('button', { name: 'Remove' });

    await remove.click();
    await dialog.getByText('Push stops').waitFor();
    await visited.looksRight();
    await visited.page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    expect(await hasFocus(remove)).toBe(true);

    await remove.click();
    await dialog.getByRole('button', { name: 'Remove' }).click();
    await push.getByRole('status').getByText('Removed.').waitFor();
    await push.getByText('Off', { exact: true }).waitFor();
    expect(await remove.count()).toBe(0);
    expect(await section(visited, 'Email').getByLabel('User').inputValue()).toBe('typed');
    await expect.poll(() => hasFocus(push.getByRole('heading', { name: 'Push' }))).toBe(true);
  });
});

describe('Settings', () => {
  it.each(['Email', 'Push'])('opens at %s when the address says so', async (name) => {
    const visited = await start(`/settings#${name.toLowerCase()}`);
    await expect.poll(() => hasFocus(section(visited, name).getByRole('heading', { name }))).toBe(true);
  });

  it('forgets a first account once it is removed', async () => {
    const visited = await start('/settings');
    const email = section(visited, 'Email');
    await email.getByLabel('Mail server').fill(ACCOUNT.host);
    await email.getByLabel('User').fill(ACCOUNT.user);
    await email.getByLabel('Password').fill('x');
    await email.getByLabel('Emails come from').fill(ACCOUNT.from);
    await email.getByRole('button', { name: 'Save' }).click();
    await email.getByRole('button', { name: 'Remove' }).click();
    await visited.page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
    await email.getByText('Nothing is saved here.').waitFor();
    expect(await email.getByLabel('Mail server').inputValue()).toBe('');
  });

  it('knows what is saved when it could not be read again', async () => {
    await saveMail();
    const visited = await start('/settings');
    const email = section(visited, 'Email');
    const from = email.getByLabel('Emails come from');
    const test = button(visited, 'Send me a test');
    await from.fill('other@example.test');
    expect(await test.isDisabled()).toBe(true);
    // Back to what is saved: nothing to save first.
    await from.fill(ACCOUNT.from);
    await email.getByLabel('Password').fill('x');
    await email.getByLabel('Password').fill('');
    expect(await test.isDisabled()).toBe(false);

    await from.fill('other@example.test');
    visited.expected.add('500');
    await visited.page.route('**/admin/api/settings', (route) => route.fulfill({ status: 500, json: {} }));
    await email.getByRole('button', { name: 'Save' }).click();
    await email.getByRole('status').getByText('Saved.').waitFor();
    await visited.page.getByText('This may be out of date.').waitFor();
    expect(await from.inputValue()).toBe('other@example.test');
    expect(await visited.page.getByText('Save first').count()).toBe(0);
    expect(await test.isDisabled()).toBe(false);
  });

  it('shows a refusal at its field and goes there, and forgets nothing', async () => {
    await saveMail();
    const visited = await start('/settings');
    visited.expected.add('422');
    const email = section(visited, 'Email');
    const password = email.getByLabel('Password');
    await email.getByLabel('Mail server').fill('smtp.other.test');
    await email.getByRole('button', { name: 'Save' }).click();
    await email.getByText('Needed the first time, and when the server, port or user changes').waitFor();
    expect(await hasFocus(password)).toBe(true);
    expect(await password.getAttribute('aria-invalid')).toBe('true');
    expect(
      await password.evaluate((field: any) => field.ariaDescribedByElements.map((one: any) => one.id).length),
    ).toBe(1);
    // One message, not three.
    expect(await email.getByText('Needed again').count()).toBe(0);
    expect(await email.locator('.notice').count()).toBe(0);
    expect(await email.getByLabel('Mail server').inputValue()).toBe('smtp.other.test');
    await visited.looksRight();
  });

  it('asks for what is missing before it sends anything', async () => {
    const visited = await start('/settings');
    const email = section(visited, 'Email');
    await email.getByRole('button', { name: 'Save' }).click();
    await email.getByText('Enter the mail server.').waitFor();
    expect(await hasFocus(email.getByLabel('Mail server'))).toBe(true);
    await visited.looksRight();
  });

  // The focus doesn't move then, so a screen reader has nothing to read out.
  it.each([
    ['the page finds it', 'Mail server', 'Enter the mail server.', false],
    ['the service refuses it', 'Password', 'Needed the first time, and when the server, port or user changes', true],
  ])('says that nothing was saved when Enter is pressed in the wrong field: %s', async (_who, label, message, sent) => {
    if (sent) await saveMail();
    const visited = await start('/settings');
    visited.expected.add('422');
    const email = section(visited, 'Email');
    const field = email.getByLabel(label);
    if (sent) await email.getByLabel('Mail server').fill('smtp.other.test');
    const status = email.getByRole('status', { includeHidden: true });
    await field.focus();
    // Each time: the same words again are only read out when they are put in anew.
    for (let times = 1; times <= 2; times++) {
      await status.evaluate((element: any) => element.firstElementChild?.setAttribute('data-old', ''));
      await field.press('Enter');
      await status.locator('p:not([data-old])').waitFor({ state: 'attached' });
      expect(await status.textContent()).toBe('Not saved. See the marked field.');
      expect(await hasFocus(field)).toBe(true);
    }
    await email.getByText(message).waitFor();
    // Only for who can't see the field's own message.
    expect((await status.locator('p').boundingBox())?.width).toBeLessThanOrEqual(1);
    // It would say that the password may stay empty.
    if (sent) expect(await field.getAttribute('placeholder')).toBeNull();
    await visited.looksRight();
  });

  it('gives up on a test when no worker answers', async () => {
    await saveMail();
    const visited = await visit(browser, admin, owner);
    open.push(visited);
    await visited.page.clock.install();
    await visited.page.goto('/settings');
    const looked = visited.page.waitForResponse(/\/admin\/api\/tests\/.+/);
    await button(visited, 'Send me a test').click();
    // It works on it: the button says so and does nothing more.
    const sending = button(visited, 'Sending…');
    await sending.waitFor();
    expect(await sending.isDisabled()).toBe(true);
    await visited.page.clock.fastForward(1_000);
    await looked;
    await visited.page.clock.fastForward(30_000);
    await visited.page.getByText('The worker does not answer. The test may still arrive.').waitFor();
    await visited.looksRight();
  });

  it('says that the login has ended, and keeps what was typed', async () => {
    const visited = await start('/settings');
    const email = section(visited, 'Email');
    await email.getByLabel('Mail server').fill('smtp.example.test');
    await email.getByLabel('User').fill('mailer');
    await email.getByLabel('Password').fill('typed');
    await email.getByLabel('Emails come from').fill('mail@example.test');
    visited.login.token = await admin.zitadel.loginToken('owner', { ...OWNER, expiresIn: -60 });
    visited.expected.add('401');
    await email.getByRole('button', { name: 'Save' }).click();
    const dialog = visited.page.getByRole('dialog', { name: 'Your login has ended' });
    await dialog.waitFor();
    expect(await dialog.getByRole('link', { name: 'Sign in again' }).getAttribute('href')).toBe(
      '/oauth2/start?rd=/settings',
    );
    await visited.looksRight();
    await dialog.getByRole('button', { name: 'Close' }).click();
    expect(await email.getByLabel('Mail server').inputValue()).toBe('smtp.example.test');
    expect(await email.getByLabel('Password').inputValue()).toBe('typed');

    visited.login.token = owner;
    await email.getByRole('button', { name: 'Save' }).click();
    await email.getByRole('status').getByText('Saved.').waitFor();
  });

  it('says that the role is missing, and nothing else', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const visited = await visit(browser, admin, await admin.zitadel.loginToken('someone', { roles: [] }));
    open.push(visited);
    visited.expected.add('403');
    await visited.page.goto('/settings');
    await heading(visited, 'You may not open this page').waitFor();
    expect(await visited.page.getByRole('navigation').count()).toBe(0);
    expect(await visited.page.getByRole('link', { name: 'Sign out' }).getAttribute('href')).toBe('/oauth2/sign_out');
    await visited.looksRight();
  });

  it('has no test email without a confirmed address, and says why', async () => {
    await saveMail();
    await report();
    const visited = await start(
      '/settings',
      await admin.zitadel.loginToken('owner', { ...OWNER, emailVerified: false }),
    );
    await visited.page.getByText('your login has none').waitFor();
    expect(await button(visited, 'Send me a test').isDisabled()).toBe(true);
    expect(await button(visited, 'Check it').isDisabled()).toBe(false);
    await visited.looksRight();
  });

  it('says what is in use, and that the variables take over', async () => {
    await report();
    const visited = await start('/settings');
    const push = section(visited, 'Push');
    await push.getByText('In use: the variable NOTIFY_EXPO_ACCESS_TOKEN').waitFor();
    await savePush();
    await report({ push: { unreadable: true, variables: true, seenAt: new Date(Date.now() + 1_000) } });
    await visited.page.reload();
    await push.getByText(FAILURES.unreadable!.meaning).waitFor();
    await push.getByRole('button', { name: 'Remove' }).click();
    await visited.page.getByRole('dialog').getByText('Push goes on with the variable').waitFor();
    await visited.page.keyboard.press('Escape');
    await visited.looksRight();
  });

  it('is loading, then has an error, then tries again', async () => {
    const visited = await visit(browser, admin, owner);
    open.push(visited);
    const answer = gate();
    let broken = true;
    await visited.page.route('**/admin/api/{settings,history}', async (route: Route) => {
      if (!broken) return route.fallback();
      await answer.opened;
      return route.abort();
    });
    visited.expected.add('net::ERR_FAILED');
    await visited.page.goto('/settings');
    await visited.page.getByText('Loading…').first().waitFor();
    await visited.looksRight();
    answer.release();
    await button(visited, 'Try again').first().waitFor();
    expect(await visited.page.getByText("notify can't be reached").count()).toBe(2);
    await visited.looksRight();
    broken = false;
    for (const again of [section(visited, 'History'), visited.page.getByRole('main')]) {
      await again.getByRole('button', { name: 'Try again' }).last().click();
    }
    await section(visited, 'Email').waitFor();
    await section(visited, 'History').getByText('Nothing yet').waitFor();
    await expect.poll(() => hasFocus(heading(visited, 'Settings'))).toBe(true);
  });

  it('shows the history 20 at a time', async () => {
    const who = { adminId: 'owner', adminEmail: OWNER.email, result: 'ok', requestId: 'r' } as const;
    await database.db
      .insert(adminLog)
      .values(Array.from({ length: 25 }, () => ({ ...who, action: 'tested' as const, object: 'push' as const })));
    const visited = await start('/settings');
    const entries = section(visited, 'History').getByRole('listitem');
    await entries.first().waitFor();
    expect(await entries.count()).toBe(20);
    await button(visited, 'Show older').click();
    await eventually(async () => (await entries.count()) === 25);
    expect(await button(visited, 'Show older').count()).toBe(0);
    expect(await hasFocus(entries.nth(20))).toBe(true);
    await visited.looksRight();
  });
});
