import { createTransport, type Transporter } from 'nodemailer';
import type { EmailConfig } from '../config.js';

export interface Email {
  // The same id each time one email is tried, so a copy can be told.
  id: string;
  fromName: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  unsubscribeUrl: string;
}

// The message holds codes only: a mail server's own words can quote the
// address.
export class SmtpError extends Error {
  constructor(
    readonly noSuchAddress: boolean,
    code: string,
  ) {
    super(`The mail server did not take it (${code})`);
    this.name = 'SmtpError';
  }
}

// The only file that knows how emails are sent. Another provider is a change
// of settings (design, Email in detail).
export class Smtp {
  private readonly transport: Transporter;

  constructor(
    private readonly config: EmailConfig,
    // notify's own address; its host name ends each Message-ID.
    private readonly publicUrl: string,
  ) {
    this.transport = createTransport({
      host: config.host,
      port: config.port,
      secure: config.security === 'tls',
      // Never the password or a person's mail in the clear.
      requireTLS: config.security === 'starttls',
      ignoreTLS: config.security === 'none',
      auth: config.login ? { user: config.login.user, pass: config.login.password } : undefined,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      // A server may take minutes to answer once it has the mail (RFC 5321);
      // giving up sooner sends it again. Less than a job may take (15 min).
      socketTimeout: 600_000,
    });
  }

  async send(email: Email): Promise<void> {
    try {
      await this.transport.sendMail({
        messageId: `<${email.id}@${new URL(this.publicUrl).hostname}>`,
        from: { name: email.fromName, address: this.config.from },
        // As an object: a string would be read as a list of addresses.
        to: { name: '', address: email.to },
        subject: email.subject,
        text: email.text,
        html: email.html,
        headers: {
          'List-Unsubscribe': { prepared: true, value: `<${email.unsubscribeUrl}>` },
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
          // So that nobody's holiday answer comes back.
          'Auto-Submitted': 'auto-generated',
        },
      });
    } catch (error) {
      const { code, command, responseCode, response } = error as {
        code?: string;
        command?: string;
        responseCode?: number;
        response?: string;
      };
      // Only the codes about the recipient's address. 5.1.7 and 5.1.8 are
      // about ours, and others (5.4.5, a day's limit) about the account.
      const noSuchAddress = command === 'RCPT TO' && /^5\d\d[ -]5\.1\.(1|2|3|6|10)\b/.test(response ?? '');
      throw new SmtpError(noSuchAddress, `${code ?? 'unknown'}, ${responseCode ?? '-'}`);
    }
  }
}
