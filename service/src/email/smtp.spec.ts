import dns from 'node:dns/promises';
import tls from 'node:tls';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeSmtp, MAIL_LOGIN, PUBLIC_URL } from '../../test/support/harness.js';
import { certificateFor, type FakeNetwork, fakeNetwork } from '../../test/support/network.js';
import type { EmailConfig } from '../config.js';
import { Smtp, SmtpError } from './smtp.js';

const NAME = 'smtp.example.test';
const PUBLIC = '8.8.8.8';
const TIMES = { answerMs: 5_000, totalMs: 10_000 };
const mail = { id: 'm1', fromName: 'notify', to: 'ana@example.test', subject: 'S', text: 'T' };

// What a test's certificate signs is trusted until its end.
const trusted = tls.getCACertificates('default');

describe('where a mail goes', () => {
  let server: FakeSmtp;
  let network: FakeNetwork;

  const send = (config: Partial<EmailConfig> = {}) => {
    const { port } = server;
    const usual = { host: NAME, port, login: MAIL_LOGIN, from: 'mail@example.test', privateAllowed: false } as const;
    return new Smtp({ ...usual, security: 'none', ...config }, PUBLIC_URL, TIMES).send(mail);
  };
  const failure = async (sending: Promise<void>): Promise<SmtpError> => {
    const error: unknown = await sending.then(
      () => null,
      (reason: unknown) => reason,
    );
    if (!(error instanceof SmtpError)) throw new Error(`Not an SmtpError: ${String(error)}`);
    return error;
  };

  beforeEach(async () => {
    server = await new FakeSmtp().start();
    network = fakeNetwork({ [NAME]: [PUBLIC] });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    tls.setDefaultCACertificates(trusted);
    await server.stop();
  });

  it('to the address that was checked, looked up once', async () => {
    network.names[NAME] = [PUBLIC, '9.9.9.9'];
    await send();
    expect(server.mails).toHaveLength(1);
    expect(network).toMatchObject({ lookups: [NAME], connections: [PUBLIC] });
  });

  it('only to the first address, also when that does not answer', async () => {
    network.names[NAME] = [PUBLIC, '9.9.9.9'];
    await server.stop();
    expect(await failure(send())).toMatchObject({ code: 'mail-unreachable' });
    expect(network).toMatchObject({ lookups: [NAME], connections: [PUBLIC] });
  });

  it.each<[string, string, string[]]>([
    ['a name with a private address', NAME, ['127.0.0.1']],
    ['a name with a public and a private one', NAME, [PUBLIC, '10.0.0.7']],
    ['a private number', '127.0.0.1', []],
    ['a private number in another form', '::ffff:127.0.0.1', []],
  ])('nowhere: %s', async (_what, host, addresses) => {
    network.names[NAME] = addresses;
    const error = await failure(send({ host }));
    expect(error).toMatchObject({ code: 'mail-address-private', channelDown: true, restAtMostSeconds: 900 });
    for (const address of ['127.0.0.1', '10.0.0.7']) expect(error.message).not.toContain(address);
    expect(server.opened).toBe(0);
    expect(network.connections).toEqual([]);
  });

  it('nowhere when the name does not exist', async () => {
    delete network.names[NAME];
    expect(await failure(send())).toMatchObject({ code: 'mail-unreachable' });
    expect(network).toMatchObject({ lookups: [NAME], connections: [] });
  });

  it('nowhere when the lookup alone took all the time there is', async () => {
    vi.spyOn(dns, 'lookup').mockImplementation((async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      return [{ address: PUBLIC, family: 4 }];
    }) as never);
    const { port } = server;
    const config = { host: NAME, port, login: MAIL_LOGIN, from: 'mail@example.test', privateAllowed: false } as const;
    const smtp = new Smtp({ ...config, security: 'none' }, PUBLIC_URL, { answerMs: 5_000, totalMs: 20 });
    expect(await failure(smtp.send(mail))).toMatchObject({ code: 'mail-unreachable' });
    expect(server.opened).toBe(0);
  });

  it('to a private address when the owner chose it', async () => {
    await send({ host: '127.0.0.1', privateAllowed: true });
    expect(server.mails).toHaveLength(1);
  });

  describe.each(['tls', 'starttls'] as const)('encrypted (%s)', (security) => {
    const serverWith = (subject: string) => {
      server.certificate = certificateFor(subject);
      server.encrypted = security === 'tls';
      tls.setDefaultCACertificates([server.certificate.cert]);
    };

    it('the certificate is checked against the name, not the number', async () => {
      serverWith(`DNS:${NAME}`);
      await send({ security });
      expect(server.mails).toHaveLength(1);
      expect(server.askedFor).toEqual([NAME]);
      expect(network).toMatchObject({ lookups: [NAME], connections: [PUBLIC] });
    });

    it.each(['DNS:smtp.other.test', `IP:${PUBLIC}`])('a certificate for %s is refused', async (subject) => {
      serverWith(subject);
      expect(await failure(send({ security }))).toMatchObject({ code: 'mail-unreachable' });
      expect(server.mails).toEqual([]);
    });

    it('a server entered as a number needs a certificate for that number', async () => {
      serverWith(`IP:${PUBLIC}`);
      await send({ host: PUBLIC, security });
      expect(server.mails).toHaveLength(1);
      serverWith('IP:9.9.9.9');
      expect(await failure(send({ host: PUBLIC, security }))).toMatchObject({ code: 'mail-unreachable' });
      expect(server.mails).toHaveLength(1);
    });
  });
});
