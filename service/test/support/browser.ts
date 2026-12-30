import { createServer, type AddressInfo } from 'node:net';
import axe from 'axe-core';
import { type Browser, chromium, type Locator, type Page, type Route } from 'playwright';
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

export const PHONE = { width: 375, height: 812 };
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
  { size = PHONE, hasTouch = false }: { size?: typeof PHONE; hasTouch?: boolean } = {},
): Promise<Visit> {
  const context = await browser.newContext({ viewport: size, hasTouch, timezoneId: TIME_ZONE, baseURL: service.url });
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

  // It learns that with the next frame, which a busy machine may put off for
  // long. A screenshot asks for one now.
  const drawn = async () => {
    await page.screenshot();
    // Asked from here: the page's own rules refuse a wait that runs inside it.
    await expect
      .poll(() => page.evaluate(DRAWN), { message: 'the charts have their new width', timeout: CHART_MS })
      .toBe(true);
  };

  return {
    page,
    login,
    expected,
    looksRight: async () => {
      for (const { size: viewport, colorScheme } of LOOKS) {
        await page.setViewportSize(viewport);
        await drawn();
        await page.emulateMedia({ colorScheme });
        await page.evaluate(axe.source);
        const found = (await page.evaluate(AXE)) as string[];
        const crooked = [
          ...((await page.evaluate(CROOKED)) as string[]),
          ...((await page.evaluate(COVERED)) as string[]),
        ];
        expect([...found, ...crooked], `${viewport.width} px, ${colorScheme}`).toEqual([]);
      }
      // Narrower than any phone sold today, but it is what zooming in gives.
      await page.setViewportSize({ width: 320, height: 640 });
      await drawn();
      expect(await page.evaluate(CROOKED), '320 px').toEqual([]);
      expect(await page.evaluate(COVERED), '320 px').toEqual([]);
      await page.setViewportSize(size);
      await drawn();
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

export const heading = ({ page }: Visit, name: string) => page.getByRole('heading', { level: 1, name, exact: true });
// The answer to it, for a test that holds it back or looks into it. Asked from
// here it goes past the route that adds the login.
export const fetchAs = ({ login }: Visit, route: Route) =>
  route.fetch({ headers: { ...route.request().headers(), authorization: `Bearer ${login.token}` } });

export const button = ({ page }: Visit, name: string) => page.getByRole('button', { name, exact: true });
export const link = ({ page }: Visit, name: string) => page.getByRole('link', { name, exact: true });
export const section = ({ page }: Visit, name: string) => page.getByRole('region', { name, exact: true });
export const field = ({ page }: Visit, name: string) => page.getByLabel(name, { exact: true });
export const said = ({ page }: Visit, text: string | RegExp) => page.getByRole('status').getByText(text);
export const main = ({ page }: Visit) => page.getByRole('main');

// Holds an answer back until the test has seen what is shown meanwhile.
export const gate = () => {
  let open = () => {};
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { opened, release: () => open() };
};

export const OWNER = { roles: ['notify:admin'], email: 'owner@example.test' };

// As a clock where the reader is shows it.
export const clock = (at: Date) =>
  new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TIME_ZONE }).format(at);

// Text, not functions: they run in the page, and this program has no types for it.
const AXE = `axe.run().then(({ violations }) =>
  violations.map(({ id, nodes }) => id + ': ' + nodes.map(({ html, failureSummary }) => html + ' ' + failureSummary).join(', ')))`;
// Longer, and a reader would see a wrong chart after turning their phone.
const CHART_MS = 2_000;
// A chart draws itself again once it knows its new width.
const DRAWN = `[...document.querySelectorAll('.plot')].every((plot) =>
  plot.firstElementChild?.getAttribute('width') === String(plot.clientWidth))`;
const CROOKED = `[
  ...(document.documentElement.scrollWidth > innerWidth ? ['scrolls sideways'] : []),
  ...[...document.querySelectorAll('a, button, input, select')]
    .filter((control) => control.checkVisibility() && control.getBoundingClientRect().height < 43.9)
    .map((control) => 'too low: ' + control.outerHTML),
]`;
// Text that lies on other text or on a control, or leaves the box it is in.
// Not in the bar and the menu: the page scrolls under those.
const COVERED = `(() => {
  const root = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.querySelector('main');
  const parts = [];
  const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const { data, parentElement: parent } = texts.currentNode;
    if (!data.trim() || !parent.checkVisibility() || parent.closest('.unseen, thead, select')) continue;
    const range = document.createRange();
    range.selectNodeContents(texts.currentNode);
    for (const box of range.getClientRects()) parts.push({ what: data, element: parent, box, isText: true });
  }
  for (const control of root.querySelectorAll('a.button, button, input:not([type=radio]), select')) {
    if (control.checkVisibility()) parts.push({ what: control.outerHTML, element: control, box: control.getBoundingClientRect() });
  }
  const cover = (a, b) =>
    Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
  const found = [];
  parts.forEach((one, index) => {
    if (!one.isText) return;
    const frame = one.element.closest('.panel, .alert, .button, dialog, main').getBoundingClientRect();
    if (one.box.left < frame.left - 1 || one.box.right > frame.right + 1) found.push('leaves its box: ' + one.what);
    parts.forEach((other, position) => {
      if (other.isText ? position <= index || other.what === one.what : other.element.contains(one.element)) return;
      if (cover(one.box, other.box)) found.push('covered: ' + one.what + ' and ' + other.what);
    });
  });
  return found;
})()`;
