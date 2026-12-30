import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import type { Browser } from 'playwright';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { BUILT_PAGE } from '../../src/admin/page.js';
import { openBrowser, startAdmin, type Visit, visit } from '../support/browser.js';
import type { Harness } from '../support/harness.js';

const OWNER = { roles: ['notify:admin'], email: 'owner@example.test' };

let browser: Browser;
let admin: Harness;
let open: Visit[] = [];

beforeAll(async () => {
  [browser, admin] = await Promise.all([openBrowser(), startAdmin()]);
});

afterAll(async () => {
  await browser?.close();
  await admin?.close();
});

afterEach(async () => {
  vi.restoreAllMocks();
  const visits = open;
  open = [];
  for (const one of visits) await one.close();
});

// `expected`: what the browser will note in its console.
const start = async (login: Parameters<Harness['zitadel']['loginToken']>[1], expected?: string): Promise<Visit> => {
  const visited = await visit(browser, admin, await admin.zitadel.loginToken('owner', login));
  open.push(visited);
  if (expected) visited.expected.add(expected);
  await visited.page.goto('/');
  return visited;
};
const heading = ({ page }: Visit, name: string) => page.getByRole('heading', { level: 1, name, exact: true });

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

it('opens at the customers, and says who is signed in', async () => {
  const visited = await start(OWNER);
  await heading(visited, 'Customers').waitFor();
  await visited.page.getByText(OWNER.email).waitFor({ state: 'attached' });
  expect(await visited.page.title()).toBe('Customers - notify');
  expect(await visited.page.getByRole('navigation').getByRole('link').allInnerTexts()).toEqual(['Customers']);
  await visited.looksRight();
});

it('says that the login has ended, and offers a new one', async () => {
  const visited = await start({ ...OWNER, expiresIn: -60 }, '401');
  const dialog = visited.page.getByRole('dialog', { name: 'Your login has ended' });
  await dialog.waitFor();
  expect(await dialog.getByRole('link', { name: 'Sign in again' }).getAttribute('href')).toBe('/oauth2/start?rd=/');
  await visited.looksRight();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await dialog.waitFor({ state: 'detached' });
  expect(await heading(visited, 'Customers').isVisible()).toBe(true);
});

it('says that the role is missing, and nothing else', async () => {
  vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  const visited = await start({ roles: [] }, '403');
  await heading(visited, 'You may not open this page').waitFor();
  expect(await visited.page.getByRole('navigation').count()).toBe(0);
  expect(await visited.page.getByRole('link', { name: 'Sign out' }).getAttribute('href')).toBe('/oauth2/sign_out');
  await visited.looksRight();
});
