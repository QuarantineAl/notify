import { createServer, type AddressInfo } from 'node:net';
import axe from 'axe-core';
import { type Browser, chromium, type Locator, type Page } from 'playwright';
import { expect } from 'vitest';
import { BUILT_PAGE } from '../../src/admin/page.js';
import type { Harness } from './harness.js';
import { startService } from './harness.js';

// The page is on 127.0.0.1 here, and only the public address may change
// something. So the port has to be known before the service starts.
export async function startAdmin(): Promise<Harness> {
  const port = await freePort();
  const publicUrl = `http://127.0.0.1:${port}`;
  return startService('admin', undefined, undefined, undefined, { port, publicUrl }, BUILT_PAGE);
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

export const openBrowser = (): Promise<Browser> => chromium.launch();

export const PHONE = { width: 390, height: 844 };
export const DESKTOP = { width: 1280, height: 900 };
// Far from any machine that runs this: a time in the wrong zone shows.
export const TIME_ZONE = 'Pacific/Auckland';

const LOOKS = [PHONE, DESKTOP].flatMap((size) =>
  (['light', 'dark'] as const).map((colorScheme) => ({ size, colorScheme })),
);

export interface Visit {
  page: Page;
  // What the login proxy adds. Null: it adds nothing.
  login: { token: string | null };
  // Statuses and errors the test provokes: the browser notes them in its console.
  expected: Set<string>;
  // Of the state that is open now, in every size and both themes.
  looksRight: () => Promise<void>;
  // Presses Tab until the control has the focus.
  tabTo: (control: Locator) => Promise<void>;
  // Nothing in the console, and nothing asked from another address.
  close: () => Promise<void>;
}

export async function visit(
  browser: Browser,
  service: Harness,
  token: string | null,
  { size = PHONE }: { size?: typeof PHONE } = {},
): Promise<Visit> {
  const context = await browser.newContext({ viewport: size, timezoneId: TIME_ZONE, baseURL: service.url });
  const login = { token };
  const expected = new Set<string>();
  const problems: string[] = [];
  await context.route(
    (url) => url.origin === service.url,
    (route) =>
      route.continue({
        headers: {
          ...route.request().headers(),
          ...(login.token ? { authorization: `Bearer ${login.token}` } : {}),
        },
      }),
  );
  context.on('request', (request) => {
    if (new URL(request.url()).origin !== service.url) problems.push(`asked ${request.url()}`);
  });
  context.on('console', (message) => {
    const failed = /^Failed to load resource: .*?(\d{3}|net::\w+)/.exec(message.text())?.[1];
    if (!failed || !expected.has(failed)) problems.push(message.text());
  });
  context.on('weberror', (error) => problems.push(String(error.error())));
  const page = await context.newPage();

  return {
    page,
    login,
    expected,
    looksRight: async () => {
      for (const { size: viewport, colorScheme } of LOOKS) {
        await page.setViewportSize(viewport);
        await page.emulateMedia({ colorScheme });
        await page.evaluate(axe.source);
        const found = (await page.evaluate(AXE)) as string[];
        const crooked = (await page.evaluate(CROOKED)) as string[];
        expect([...found, ...crooked], `${viewport.width} px, ${colorScheme}`).toEqual([]);
      }
      // Narrower than any phone sold today, but it is what zooming in gives.
      await page.setViewportSize({ width: 320, height: 640 });
      expect(await page.evaluate(CROOKED), '320 px').toEqual([]);
      await page.setViewportSize(size);
    },
    tabTo: async (control) => {
      for (let presses = 0; presses < 30; presses++) {
        if (await hasFocus(control)) return;
        await page.keyboard.press('Tab');
      }
      throw new Error(`Tab never reached ${control.toString()}`);
    },
    close: async () => {
      await context.close();
      expect(problems).toEqual([]);
    },
  };
}

export const hasFocus = (control: Locator): Promise<boolean> =>
  control.evaluate((element: any) => element === element.ownerDocument.activeElement);

// Text, not functions: they run in the page, and this program has no types for it.
const AXE = `axe.run().then(({ violations }) =>
  violations.map(({ id, nodes }) => id + ': ' + nodes.map(({ html, failureSummary }) => html + ' ' + failureSummary).join(', ')))`;
const CROOKED = `[
  ...(document.documentElement.scrollWidth > innerWidth ? ['scrolls sideways'] : []),
  ...[...document.querySelectorAll('a, button, input, select')]
    .filter((control) => control.checkVisibility() && control.getBoundingClientRect().height < 43.9)
    .map((control) => 'too low: ' + control.outerHTML),
]`;
