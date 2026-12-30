import type { LookupAddress } from 'node:dns';
import dns from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

// Whether a mail server is on the internet. A customer's must be: otherwise
// they could make the worker talk to machines inside our own network
// (INSEC-06).

// All addresses of a name.
export type Lookup = (host: string) => Promise<LookupAddress[]>;

// Its message holds no address: nobody outside should learn ours.
export class PrivateAddress extends Error {
  constructor() {
    super('The mail server has a private address');
    this.name = 'PrivateAddress';
  }
}

const LOOKUP_MS = 5_000;

// IANA's special-purpose registry for IPv4, with multicast and the retired
// 192.88.99.0/24.
const SPECIAL_V4: [network: string, prefix: number][] = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];

// The only IPv6 addresses given out for the internet, and two ways to write
// an IPv4 address as one. All others are not public.
const GLOBAL_V6 = new BlockList();
GLOBAL_V6.addSubnet('2000::', 3, 'ipv6');
GLOBAL_V6.addSubnet('::ffff:0:0', 96, 'ipv6');
GLOBAL_V6.addSubnet('64:ff9b::', 96, 'ipv6');

const SPECIAL = new BlockList();
// What IANA keeps for special purposes within 2000::/3.
SPECIAL.addSubnet('2001::', 23, 'ipv6');
SPECIAL.addSubnet('2001:db8::', 32, 'ipv6');
SPECIAL.addSubnet('3fff::', 20, 'ipv6');
for (const [network, prefix] of SPECIAL_V4) {
  SPECIAL.addSubnet(network, prefix, 'ipv4');
  // The same machines, reached by an IPv6 address with theirs inside.
  SPECIAL.addSubnet(`::ffff:${network}`, 96 + prefix, 'ipv6');
  SPECIAL.addSubnet(`64:ff9b::${network}`, 96 + prefix, 'ipv6');
  SPECIAL.addSubnet(`2002:${inHex(network)}::`, 16 + prefix, 'ipv6');
}

export function isPublic(address: string): boolean {
  switch (isIP(address)) {
    case 4:
      return !SPECIAL.check(address, 'ipv4');
    case 6:
      return GLOBAL_V6.check(address, 'ipv6') && !SPECIAL.check(address, 'ipv6');
    default:
      return false;
  }
}

// Where to connect to for this name or number. Whoever connects must use this
// address and not the name: a second lookup could answer something else.
export async function publicAddressOf(host: string, lookup: Lookup = systemLookup): Promise<LookupAddress> {
  const family = isIP(host);
  const addresses = family ? [{ address: host, family }] : await inTime(lookup(host));
  const [first] = addresses;
  if (!first) throw new Error('The name has no address');
  // All of them, or it would be luck which one the next lookup gives first.
  if (!addresses.every(({ address }) => isPublic(address))) throw new PrivateAddress();
  return first;
}

function systemLookup(host: string): Promise<LookupAddress[]> {
  return dns.lookup(host, { all: true });
}

// The system's lookup has no limit of its own. Giving up doesn't stop it: it
// keeps one of Node's four threads for such work until the system answers.
// That is accepted: there are few accounts, and one that failed rests before
// it is asked again.
async function inTime<T>(answer: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('The lookup took too long')), LOOKUP_MS);
  });
  try {
    return await Promise.race([answer, limit]);
  } finally {
    clearTimeout(timer);
  }
}

// "10.0.0.0" as "a00:0".
function inHex(address: string): string {
  const [a, b, c, d] = address.split('.').map(Number) as [number, number, number, number];
  return `${(a * 256 + b).toString(16)}:${(c * 256 + d).toString(16)}`;
}
