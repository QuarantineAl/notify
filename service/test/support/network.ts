import { execFileSync } from 'node:child_process';
import dns from 'node:dns';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { vi } from 'vitest';

const isThisMachine = (host: string) => ['127.0.0.1', '::1', 'localhost'].includes(host);

export interface FakeNetwork {
  // What each name leads to. Change it to move a name. Others don't exist.
  names: Record<string, string[]>;
  // Which names were looked up, and where a connection went, in order.
  lookups: string[];
  connections: string[];
}

// Instead of the real DNS and internet: every address out there is this
// machine, at the same port, so a fake server here can stand at a public
// address. Ends with vi.restoreAllMocks().
export function fakeNetwork(names: FakeNetwork['names'] = {}): FakeNetwork {
  const network: FakeNetwork = { names, lookups: [], connections: [] };
  const find = (host: string) => {
    network.lookups.push(host);
    const found = network.names[host];
    if (!found) throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: 'ENOTFOUND' });
    return found.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));
  };
  vi.spyOn(dns.promises, 'lookup').mockImplementation((async (host: string) => find(host)) as never);
  // nodemailer looks names up by itself with these, when it gets a name.
  const answer = (family: number) =>
    function (this: unknown, host: string, ...rest: unknown[]) {
      const done = rest.at(-1) as (error: unknown, found?: string[]) => void;
      try {
        done(
          null,
          find(host).flatMap((one) => (one.family === family ? [one.address] : [])),
        );
      } catch (error) {
        done(error);
      }
    } as never;
  vi.spyOn(dns.Resolver.prototype, 'resolve4').mockImplementation(answer(4));
  vi.spyOn(dns.Resolver.prototype, 'resolve6').mockImplementation(answer(6));
  const { lookup } = dns as unknown as { lookup: (...all: unknown[]) => void };
  vi.spyOn(dns, 'lookup').mockImplementation(((host: string, ...rest: unknown[]) => {
    if (isThisMachine(host)) return lookup(host, ...rest);
    network.lookups.push(host);
    (rest.at(-1) as (error: Error) => void)(Object.assign(new Error('not found'), { code: 'ENOTFOUND' }));
  }) as never);
  const { connect } = Socket.prototype as unknown as { connect: (this: Socket, ...all: unknown[]) => Socket };
  vi.spyOn(Socket.prototype, 'connect').mockImplementation(function (this: Socket, ...all: unknown[]) {
    // Node calls it with a list of its own, and TLS with the options alone.
    const list = Array.isArray(all[0]) ? all[0] : all;
    const options = list[0] as { host?: string } | undefined;
    if (typeof options?.host !== 'string' || isThisMachine(options.host)) return connect.apply(this, all);
    network.connections.push(options.host);
    return connect.call(this, { ...options, host: '127.0.0.1' }, list[1]);
  } as never);
  return network;
}

export interface Certificate {
  key: string;
  cert: string;
}

// Signed by itself, for one name or number ("DNS:…" or "IP:…"). Made anew
// each time, so that no private key is in the repository.
export function certificateFor(subject: string): Certificate {
  const folder = mkdtempSync(join(tmpdir(), 'notify-certificate-'));
  const [key, cert] = [join(folder, 'key.pem'), join(folder, 'cert.pem')];
  try {
    const curve = ['-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1'];
    const names = ['-subj', '/CN=notify-test', '-addext', `subjectAltName=${subject}`];
    const files = ['-keyout', key, '-out', cert];
    execFileSync('openssl', ['req', '-x509', ...curve, '-nodes', '-days', '2', ...names, ...files], { stdio: 'pipe' });
    return { key: readFileSync(key, 'utf8'), cert: readFileSync(cert, 'utf8') };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
