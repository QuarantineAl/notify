import { isIP } from 'node:net';
import { createTransport, type Transporter } from 'nodemailer';
import { MAIL_REST_SECONDS } from '../channel-status/rest.js';
import { failureOf } from '../common/failures.js';
import type { EmailConfig } from '../config.js';
import { PrivateAddress, publicAddressOf } from './public-address.js';

export interface Email {
  // The same id each time one email is tried, so a copy can be told.
  id: string;
  fromName: string;
  to: string;
  subject: string;
  text: string;
  // A test email has neither of these two.
  html?: string;
  unsubscribeUrl?: string;
}

// `code` is one of FAILURES. The message is for the log, and holds codes
// only: a mail server's own words can quote the address.
export class SmtpError extends Error {
  constructor(
    readonly code: string,
    detail: string,
  ) {
    super(`The mail server did not take or confirm it (${detail})`);
    this.name = 'SmtpError';
  }

  // Whether the account doesn't work, and not only this one address.
  get channelDown(): boolean {
    return failureOf(this.code).channelDown;
  }

  // Undefined when the server only refused this one mail.
  get restAtMostSeconds(): number | undefined {
    return RESTS_AFTER.includes(this.code) ? MAIL_REST_SECONDS : undefined;
  }
}

const RESTS_AFTER = ['mail-unreachable', 'mail-address-private', 'mail-login-refused'];

// nodemailer's codes for a server that isn't there, breaks off, can't encrypt
// or doesn't greet like a mail server, and for our own time that is over.
const UNREACHABLE = ['EPROTOCOL', 'ECONNECTION', 'ESOCKET', 'ETIMEDOUT', 'EDNS', 'ETLS', 'EABORT'];

// The server had the whole mail, but we never heard what became of it.
export const UNCONFIRMED = 'mail-unconfirmed';

// How long the mail server may be silent, and how long one mail may take in
// all, also when the server is only slow at every step.
export interface MailTimes {
  answerMs: number;
  totalMs: number;
}

// The only file that knows how emails are sent. Another provider is a change
// of settings (design, Email in detail).
export class Smtp {
  constructor(
    private readonly config: EmailConfig,
    // notify's own address; its host name ends each Message-ID.
    private readonly publicUrl: string,
    // A server may take minutes to answer once it has the mail (RFC 5321).
    // We give up sooner, since its customer's other mails wait.
    private readonly times: MailTimes,
  ) {}

  async send(email: Email): Promise<void> {
    const signal = AbortSignal.timeout(this.times.totalMs);
    const transport = this.transport(await this.server());
    let handedOver = false;
    // nodemailer's errors don't say whether the server had the mail already.
    transport.use('stream', ({ message }, done) => {
      message.processFunc((source) => source.once('end', () => (handedOver = true)));
      done();
    });
    try {
      await transport.sendMail({
        // nodemailer closes the connection then.
        signal,
        messageId: `<${email.id}@${new URL(this.publicUrl).hostname}>`,
        from: { name: email.fromName, address: this.config.from },
        // As an object: a string would be read as a list of addresses.
        to: { name: '', address: email.to },
        subject: email.subject,
        text: email.text,
        html: email.html,
        headers: {
          ...(email.unsubscribeUrl && {
            'List-Unsubscribe': { prepared: true, value: `<${email.unsubscribeUrl}>` },
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
          }),
          // So that nobody's holiday answer comes back.
          'Auto-Submitted': 'auto-generated',
        },
      });
    } catch (error) {
      const refusal = error as Refusal;
      const code = codeOf(refusal);
      throw new SmtpError(
        code === 'mail-unreachable' && handedOver ? UNCONFIRMED : code,
        `${refusal.code ?? 'unknown'}, ${refusal.responseCode ?? '-'}`,
      );
    }
  }

  // Where to connect to. For a customer's own server that is the very address
  // that was checked: nodemailer looks nothing up when it gets a number.
  private async server(): Promise<Server> {
    const { host, privateAllowed } = this.config;
    if (privateAllowed) return { host };
    try {
      const { address } = await publicAddressOf(host);
      // The certificate is still checked against the name.
      return isIP(host) ? { host: address } : { host: address, tls: { servername: host } };
    } catch (error) {
      if (error instanceof PrivateAddress) throw new SmtpError('mail-address-private', 'private address');
      throw new SmtpError('mail-unreachable', 'the name was not found');
    }
  }

  private transport(server: Server): Transporter {
    const { port, security, login } = this.config;
    return createTransport({
      ...server,
      port,
      secure: security === 'tls',
      // Never the password or a person's mail in the clear.
      requireTLS: security === 'starttls',
      ignoreTLS: security === 'none',
      auth: { user: login.user, pass: login.password },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: this.times.answerMs,
    });
  }
}

// The part of nodemailer's settings that says where to connect to.
interface Server {
  host: string;
  tls?: { servername: string };
}

// What nodemailer says about a mail that didn't go.
interface Refusal {
  code?: string;
  command?: string;
  responseCode?: number;
  response?: string;
}

function codeOf({ code = '', command, response = '' }: Refusal): string {
  // Only the codes about the recipient's address. 5.1.7 and 5.1.8 are
  // about ours, and others (5.4.5, a day's limit) about the account.
  if (command === 'RCPT TO' && /^5\d\d[ -]5\.1\.(1|2|3|6|10)\b/.test(response)) return 'no-such-address';
  if (code === 'EAUTH') return 'mail-login-refused';
  return UNREACHABLE.includes(code) ? 'mail-unreachable' : 'mail-refused';
}
