import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Place } from './address.js';

let navAddress: typeof import('./address.js').navAddress;

// address.ts reads the browser's address as soon as it is loaded.
beforeAll(async () => {
  vi.stubGlobal('window', { location: { pathname: '/', search: '', hash: '' }, addEventListener: () => {} });
  ({ navAddress } = await import('./address.js'));
});

const at = (path: Place['path'], search = ''): Place => ({ path, search, customerId: null, form: '' });

describe('the menu', () => {
  it.each([
    [
      'takes the filters along to Activity',
      '/activity',
      at('/', '?days=7&app=menuqr&channel=push'),
      '?days=7&app=menuqr&channel=push',
    ],
    [
      'and back to the dashboard',
      '/',
      at('/activity', '?days=7&app=menuqr&channel=push'),
      '?days=7&app=menuqr&channel=push',
    ],
    ['leaves nonsense behind', '/activity', at('/', '?days=8&utm=1'), ''],
    ['clears the filters of the dashboard that is open', '/', at('/', '?days=7&app=menuqr'), ''],
    // Those that Activity doesn't show would be lost unseen.
    [
      'clears on Activity only what is seen there',
      '/activity',
      at('/activity', '?days=7&app=menuqr&channel=push'),
      '?days=7&channel=push',
    ],
    ['has none for other pages', '/history', at('/', '?days=7'), ''],
    ['has none from other pages', '/activity', at('/history'), ''],
  ] as const)('%s', (_what, href, place, search) => {
    expect(navAddress(href, place)).toBe(`${href}${search}`);
  });
});
