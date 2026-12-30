import { createTransport, type Transporter } from 'nodemailer';
import { MAIL_REST_SECONDS } from '../channel-status/rest.js';
import { failureOf } from '../common/failures.js';
import type { EmailConfig } from '../config.js';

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
    super(`The mail server did not take it (${detail})`);
    this.name = 'SmtpError';
  }

  // Whether the account doesn't work, and not only this one address.
  get channelDown(): boolean {
    return failureOf(this.code).channelDown;
  }

  // Undefined when the server only refused this one mail.
  get restAtMostSeconds(): number | undefined {
    return ['mail-unreachable', 'mail-login-refused'].includes(this.code) ? MAIL_REST_SECONDS : undefined;
  }
}

// nodemailer's codes for a server that isn't there, breaks off, can't encrypt
// or doesn't greet like a mail server, and for our own time that is over.
const UNREACHABLE = ['EPROTOCOL', 'ECONNECTION', 'ESOCKET', 'ETIMEDOUT', 'EDNS', 'ETLS', 'EABORT'];

// How long the mail server may be silent, and how long one mail may take in
// all, also when the server is only slow at every step.
export interface MailTimes {
  answerMs: number;
  totalMs: number;
}

// The only file that knows how emails are sent. Another provider is a change
// of settings (design, Email in detail).
export class Smtp {
  private readonly transport: Transporter;

  constructor(
    private readonly config: EmailConfig,
    // notify's own address; its host name ends each Message-ID.
    private readonly publicUrl: string,
    // A server may take minutes to answer once it has the mail (RFC 5321).
    // We give up sooner, since its customer's other mails wait. If the server
    // took the mail after all, it goes out again with the next try.
    private readonly times: MailTimes,
  ) {
    this.transport = createTransport({
      host: config.host,
      port: config.port,
      secure: config.security === 'tls',
      // Never the password or a person's mail in the clear.
      requireTLS: config.security === 'starttls',
      ignoreTLS: config.security === 'none',
      auth: { user: config.login.user, pass: config.login.password },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: times.answerMs,
    });
  }

  async send(email: Email): Promise<void> {
    try {
      await this.transport.sendMail({
        // nodemailer closes the connection then.
        signal: AbortSignal.timeout(this.times.totalMs),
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
      throw new SmtpError(codeOf(refusal), `${refusal.code ?? 'unknown'}, ${refusal.responseCode ?? '-'}`);
    }
  }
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
