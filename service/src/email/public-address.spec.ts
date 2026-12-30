import { afterEach, describe, expect, it, vi } from 'vitest';
import { isPublic, PrivateAddress, publicAddressOf } from './public-address.js';

// The first and the last address of each range that is not public, with the
// one before and the one after it. Null: that one is not public either.
const V4: [range: string, before: string | null, first: string, last: string, after: string | null][] = [
  ['0.0.0.0/8', null, '0.0.0.0', '0.255.255.255', '1.0.0.0'],
  ['10.0.0.0/8', '9.255.255.255', '10.0.0.0', '10.255.255.255', '11.0.0.0'],
  ['100.64.0.0/10', '100.63.255.255', '100.64.0.0', '100.127.255.255', '100.128.0.0'],
  ['127.0.0.0/8', '126.255.255.255', '127.0.0.0', '127.255.255.255', '128.0.0.0'],
  ['169.254.0.0/16', '169.253.255.255', '169.254.0.0', '169.254.255.255', '169.255.0.0'],
  ['172.16.0.0/12', '172.15.255.255', '172.16.0.0', '172.31.255.255', '172.32.0.0'],
  ['192.0.0.0/24', '191.255.255.255', '192.0.0.0', '192.0.0.255', '192.0.1.0'],
  ['192.0.2.0/24', '192.0.1.255', '192.0.2.0', '192.0.2.255', '192.0.3.0'],
  ['192.88.99.0/24', '192.88.98.255', '192.88.99.0', '192.88.99.255', '192.88.100.0'],
  ['192.168.0.0/16', '192.167.255.255', '192.168.0.0', '192.168.255.255', '192.169.0.0'],
  ['198.18.0.0/15', '198.17.255.255', '198.18.0.0', '198.19.255.255', '198.20.0.0'],
  ['198.51.100.0/24', '198.51.99.255', '198.51.100.0', '198.51.100.255', '198.51.101.0'],
  ['203.0.113.0/24', '203.0.112.255', '203.0.113.0', '203.0.113.255', '203.0.114.0'],
  ['224.0.0.0/4', '223.255.255.255', '224.0.0.0', '239.255.255.255', null],
  ['240.0.0.0/4', null, '240.0.0.0', '255.255.255.255', null],
];

const V6: typeof V4 = [
  ['::', null, '::', '::', null],
  ['::1', null, '::1', '::1', null],
  ['the space before 2000::/3', null, '::2', '1fff:ffff:ffff:ffff:ffff:ffff:ffff:ffff', '2000::'],
  [
    '2001::/23',
    '2000:ffff:ffff:ffff:ffff:ffff:ffff:ffff',
    '2001::',
    '2001:1ff:ffff:ffff:ffff:ffff:ffff:ffff',
    '2001:200::',
  ],
  [
    '2001:db8::/32',
    '2001:db7:ffff:ffff:ffff:ffff:ffff:ffff',
    '2001:db8::',
    '2001:db8:ffff:ffff:ffff:ffff:ffff:ffff',
    '2001:db9::',
  ],
  [
    '3fff::/20',
    '3ffe:ffff:ffff:ffff:ffff:ffff:ffff:ffff',
    '3fff::',
    '3fff:fff:ffff:ffff:ffff:ffff:ffff:ffff',
    '3fff:1000::',
  ],
  [
    'the space after 2000::/3',
    '3fff:ffff:ffff:ffff:ffff:ffff:ffff:ffff',
    '4000::',
    'fbff:ffff:ffff:ffff:ffff:ffff:ffff:ffff',
    null,
  ],
  ['fc00::/7', null, 'fc00::', 'fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff', null],
  ['fe80::/10', null, 'fe80::', 'febf:ffff:ffff:ffff:ffff:ffff:ffff:ffff', null],
  ['ff00::/8', null, 'ff00::', 'ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff', null],
];

// The ways to write an IPv4 address inside an IPv6 one.
const hex = (address: string) => {
  const [a, b, c, d] = address.split('.').map(Number) as [number, number, number, number];
  return `${(a * 256 + b).toString(16)}:${(c * 256 + d).toString(16)}`;
};
const INSIDE: [prefix: string, wrap: (address: string) => string][] = [
  ['::ffff:', (address) => `::ffff:${address}`],
  ['::ffff: in hex', (address) => `::ffff:${hex(address)}`],
  ['64:ff9b::/96', (address) => `64:ff9b::${address}`],
  ['2002::/16', (address) => `2002:${hex(address)}::1`],
];

describe('isPublic', () => {
  it.each([...V4, ...V6])('%s is not, and what is next to it is', (_range, before, first, last, after) => {
    expect([first, last].map(isPublic)).toEqual([false, false]);
    for (const next of [before, after]) if (next) expect(isPublic(next), next).toBe(true);
  });

  it.each(INSIDE)('an IPv4 address inside %s counts as that address', (_prefix, wrap) => {
    for (const [, before, first, last, after] of V4) {
      for (const inside of [first, last]) expect(isPublic(wrap(inside)), wrap(inside)).toBe(false);
      for (const next of [before, after]) if (next) expect(isPublic(wrap(next)), wrap(next)).toBe(true);
    }
  });

  it.each(['8.8.8.8', '2606:4700::1111', '2A00:1450:4001:81B::200E', '2003::1'])('%s is', (address) => {
    expect(isPublic(address)).toBe(true);
  });

  it.each(['', 'localhost', '8.8.8', 'fe80::1%eth0'])('"%s" is not', (address) => {
    expect(isPublic(address)).toBe(false);
  });
});

describe('publicAddressOf', () => {
  const found = (...addresses: string[]) =>
    vi.fn(async () => addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })));

  afterEach(() => {
    vi.useRealTimers();
  });

  it('is the first address of the name, looked up once', async () => {
    const lookup = found('2606:4700::1111', '8.8.8.8');
    expect(await publicAddressOf('smtp.example.test', lookup)).toEqual({ address: '2606:4700::1111', family: 6 });
    expect(lookup.mock.calls).toEqual([['smtp.example.test']]);
  });

  it.each([
    ['last', ['8.8.8.8', '10.0.0.7']],
    ['first', ['10.0.0.7', '8.8.8.8']],
  ])('a name with one public and one private address is refused (private one %s)', async (_where, addresses) => {
    const refused = publicAddressOf('smtp.example.test', found(...addresses));
    await expect(refused).rejects.toThrow(PrivateAddress);
    // It may end up in front of a customer.
    await expect(refused).rejects.not.toThrow('10.0.0.7');
  });

  it('a number is not looked up', async () => {
    const lookup = found('8.8.8.8');
    expect(await publicAddressOf('9.9.9.9', lookup)).toEqual({ address: '9.9.9.9', family: 4 });
    await expect(publicAddressOf('::1', lookup)).rejects.toThrow(PrivateAddress);
    expect(lookup).not.toHaveBeenCalled();
  });

  it('a name without an address is not found, and not private', async () => {
    const nothing = publicAddressOf('smtp.example.test', found());
    await expect(nothing).rejects.toThrow('no address');
    await expect(nothing).rejects.not.toBeInstanceOf(PrivateAddress);
  });

  it('does not wait forever for an answer', async () => {
    vi.useFakeTimers();
    const waiting = expect(publicAddressOf('smtp.example.test', () => new Promise(() => {}))).rejects.toThrow(
      'too long',
    );
    await vi.advanceTimersByTimeAsync(5_000);
    await waiting;
  });
});
